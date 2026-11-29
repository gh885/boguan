import { Effect } from "effect";
import { and, desc, eq, isNotNull, ne } from "drizzle-orm";
import {
  companies,
  crawlFailures,
  crawlRuns,
  posts,
  sources,
  type Db,
} from "@boguan/database/crawler";
import { touchPost, commitPost, type CommitEnv, type CommitOutcome } from "../persist/commit";
import { Bodies, CrawlDb, CrawlLog, HttpFetcher, type Deps } from "../core/context";
import { DatabaseError, DiscoveryError, errorMessage, type FailureCategory } from "../core/errors";
import { normalizePost } from "../content/normalize";
import { planDecision, type PlanEnv, type ProceedDecision } from "./plan";
import { TagResolver } from "../persist/tags";
import { adapterFor } from "../adapters";
import type { AdapterContext, SourceAdapter } from "../adapters/types";
import type { CrawlOptions, Detail, KnownPost, SourceReport, SourceRow } from "../core/model";

const WATERMARK_SLACK_MS = 6 * 60 * 60 * 1000;

const dbFail = (cause: unknown) => new DatabaseError({ message: errorMessage(cause) });

export const isForbidden = (message: string): boolean => /\bHTTP 403\b/.test(message);

export const brandNames = (company: typeof companies.$inferSelect | undefined): string[] =>
  [company?.name, company?.nameEn].filter((name): name is string => !!name);

export const knownPosts = (db: Db): Map<string, KnownPost> => {
  const rows = db
    .select({
      id: posts.id,
      canonicalUrl: posts.canonicalUrl,
      title: posts.title,
      summary: posts.summary,
      publishedAt: posts.publishedAt,
      publishedYear: posts.publishedYear,
      readingMinutes: posts.readingMinutes,
      hasCode: posts.hasCode,
      contentHash: posts.contentHash,
      hiddenReason: posts.hiddenReason,
    })
    .from(posts)
    .all();
  return new Map(rows.map((row) => [row.canonicalUrl, row]));
};

function wasForbiddenLastRun(db: Db, sourceId: number, runId: number): boolean {
  const prev = db
    .select({ error: crawlRuns.error })
    .from(crawlRuns)
    .where(
      and(eq(crawlRuns.sourceId, sourceId), ne(crawlRuns.id, runId), isNotNull(crawlRuns.error)),
    )
    .orderBy(desc(crawlRuns.id))
    .get();
  return !!prev?.error && isForbidden(prev.error);
}

export const crawlSource = Effect.fnUntraced(function* (
  source: SourceRow,
  options: CrawlOptions,
  jobId: number,
): Effect.fn.Return<SourceReport, DatabaseError, Deps> {
  const db = yield* CrawlDb;
  const fetcher = yield* HttpFetcher;
  const bodies = yield* Bodies;
  const log = yield* CrawlLog;

  const base: SourceReport = {
    slug: source.slug,
    name: source.name,
    status: "ok",
    inserted: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
    skipped: 0,
    rejected: 0,
    requests: 0,
    notModified: 0,
    pages: 0,
  };

  if (source.blockedAt && !options.force) {
    yield* log(`跳过 ${source.slug}：${source.blockedReason ?? "blocked"}（${source.blockedAt}）`);
    return { ...base, status: "skipped", note: `blocked: ${source.blockedReason}` };
  }

  const run = yield* Effect.try({
    try: () =>
      db
        .insert(crawlRuns)
        .values({ jobId, sourceId: source.id, mode: options.mode })
        .returning()
        .get(),
    catch: dbFail,
  });

  const startedAt = Date.now();
  const ctx: AdapterContext = {
    fetcher,
    log: (message) => log(`  [${source.slug}] ${message}`),
    source: { slug: source.slug, name: source.name, listUrl: source.listUrl },
  };

  fetcher.resetStats();
  const unmapped = new Set<string>();
  const offSite = new Set<string>();
  const seen = new Set<string>();
  const skippedByReason = new Map<string, number>();
  const failuresByKey = new Map<string, number>();
  let rejectedNoTitle = 0;
  const commitEnv: CommitEnv = { db, bodies, resolver: new TagResolver(db), unmapped };
  let watermark = source.watermarkAt;
  let maxSeen = source.watermarkAt;
  let denied = false;
  let forbidden = false;
  let stopSignals = 0;
  let page = 1;
  let stopped = false;
  let error: string | null = null;
  let adapter: SourceAdapter | undefined;
  let pageLimit: number = options.maxPages;

  const recordFailure = (
    stage: "list" | "detail",
    url: string,
    message: string,
    category: FailureCategory,
  ): Effect.Effect<void, DatabaseError> => {
    const key = `${stage}.${category}`;
    failuresByKey.set(key, (failuresByKey.get(key) ?? 0) + 1);
    return Effect.try({
      try: () =>
        db
          .insert(crawlFailures)
          .values({
            runId: run.id,
            stage,
            url,
            status: null,
            message: message.slice(0, 500),
            category,
          })
          .run(),
      catch: dbFail,
    });
  };

  const runProceed = (
    resolved: SourceAdapter,
    env: PlanEnv,
    decision: ProceedDecision,
  ): Effect.Effect<CommitOutcome | null, DatabaseError> =>
    Effect.gen(function* () {
      let post = decision.listLevel;
      let detailFailed = false;
      if (decision.needsDetail && resolved.fetchDetail) {
        const detail = yield* resolved.fetchDetail(ctx, decision.fetchUrl).pipe(
          Effect.map((value): Detail | null => value),
          Effect.catch((detailError) =>
            Effect.gen(function* () {
              detailFailed = true;
              yield* recordFailure(
                "detail",
                decision.canonicalUrl,
                detailError.message,
                detailError.category as FailureCategory,
              );
              yield* log(
                `  [${source.slug}] 详情页失败：${decision.canonicalUrl}（${detailError.message}）`,
              );
              return null;
            }),
          ),
        );
        if (detail) {
          const verdict = normalizePost({
            item: decision.item,
            detail,
            timezone: env.facts.timezone,
            base: env.facts.base,
            brands: env.facts.brands,
          });
          if (verdict._tag === "Accepted") post = verdict.post;
        }
      }

      if (!post) {
        if (!detailFailed) {
          rejectedNoTitle += 1;
          if (!decision.needsDetail) {
            yield* recordFailure(
              "detail",
              decision.canonicalUrl,
              "列表与详情页都没有标题",
              "title",
            );
            yield* log(`  [${source.slug}] 拿不到标题，跳过：${decision.canonicalUrl}`);
          }
        }
        return null;
      }

      return yield* commitPost(commitEnv, { source, post, existing: decision.existing });
    });

  const guarded = Effect.gen(function* () {
    const resolved = yield* Effect.try({
      try: () => adapterFor(source.adapter),
      catch: (cause) =>
        new DiscoveryError({
          source: source.slug,
          url: source.listUrl,
          message: errorMessage(cause),
          category: "config",
        }),
    });
    adapter = resolved;
    const urlOnlyList = resolved.capabilities.list === "sitemap";
    pageLimit =
      options.mode === "incremental" && urlOnlyList ? Number.POSITIVE_INFINITY : options.maxPages;

    const known = yield* Effect.try({ try: () => knownPosts(db), catch: dbFail });
    const brands = yield* Effect.try({
      try: () =>
        brandNames(db.select().from(companies).where(eq(companies.id, source.companyId)).get()),
      catch: dbFail,
    });

    const env: PlanEnv = {
      facts: {
        timezone: source.timezone,
        base: source.listUrl,
        brands,
        force: options.force ?? false,
      },
      known,
      bodyIds: new Set(bodies.ids()),
      seen,
      canDetail:
        resolved.capabilities.detail !== "none" && typeof resolved.fetchDetail === "function",
    };

    while (page <= pageLimit && !stopped) {
      const items = yield* resolved.fetchList(ctx, page);
      if (items.length === 0) break;
      base.pages = page;

      const hasListTimes = items.some((item) => !!item.publishedAtRaw);
      const olderThanWatermark = (iso: string | null) =>
        !!iso && !!watermark && Date.parse(iso) <= Date.parse(watermark) - WATERMARK_SLACK_MS;
      let pageHasNew = false;

      const apply = (outcome: CommitOutcome): void => {
        seen.add(outcome.canonicalUrl);
        base[outcome.kind] += 1;
        if (outcome.publishedAt && (!maxSeen || outcome.publishedAt > maxSeen)) {
          maxSeen = outcome.publishedAt;
        }
        if (!olderThanWatermark(outcome.publishedAt)) pageHasNew = true;
        if (
          options.mode === "incremental" &&
          hasListTimes &&
          olderThanWatermark(outcome.publishedAt)
        ) {
          stopSignals += 1;
        } else {
          stopSignals = 0;
        }
      };

      for (const item of items) {
        const decision = planDecision({ item, page }, env);

        if (decision._tag === "Skip") {
          skippedByReason.set(decision.reason, (skippedByReason.get(decision.reason) ?? 0) + 1);
          if (decision.reason === "off-site" && decision.canonicalUrl) {
            offSite.add(decision.canonicalUrl);
          }
          continue;
        }

        let outcome: CommitOutcome;
        if (decision._tag === "UnchangedNoWrite") {
          outcome = {
            kind: "unchanged",
            canonicalUrl: decision.canonicalUrl,
            publishedAt: decision.publishedAt,
          };
        } else if (decision._tag === "Touch") {
          yield* touchPost(commitEnv, decision);
          outcome = {
            kind: "unchanged",
            canonicalUrl: decision.canonicalUrl,
            publishedAt: decision.listLevel.publishedAt,
          };
        } else {
          const committed = yield* runProceed(resolved, env, decision);
          if (!committed) continue;
          outcome = committed;
        }
        apply(outcome);
      }

      if (options.mode === "incremental" && hasListTimes && watermark && !pageHasNew) {
        yield* log(`  [${source.slug}] 第 ${page} 页全部早于水位，停止翻页`);
        stopped = true;
      }
      if (stopSignals >= (options.stopAfter ?? 10)) {
        yield* log(`  [${source.slug}] 连续 ${stopSignals} 条早于水位，停止翻页`);
        stopped = true;
      }

      page += 1;
    }
  });

  const attempt = yield* guarded.pipe(
    Effect.map((): null => null),
    Effect.catch((failure) => Effect.succeed(failure)),
  );

  if (attempt !== null) {
    error = attempt.message;
    if (error.startsWith("robots:")) denied = true;
    if (isForbidden(error)) forbidden = wasForbiddenLastRun(db, source.id, run.id);
    if (attempt instanceof DiscoveryError) {
      yield* recordFailure(
        "list",
        adapter
          ? adapter.pageUrl(
              source.listUrl,
              pageLimit === Number.POSITIVE_INFINITY ? page : Math.min(page, pageLimit),
            )
          : source.listUrl,
        error,
        attempt.category as FailureCategory,
      );
    }
    yield* log(`  [${source.slug}] 抓取中断：${error}`);
  }

  const status: SourceReport["status"] =
    error && base.inserted + base.updated + base.unchanged === 0
      ? "failed"
      : error || base.failed > 0
        ? "partial"
        : "ok";

  const skippedTotal = [...skippedByReason.values()].reduce((sum, count) => sum + count, 0);
  const dispositions: Record<string, Record<string, number>> = {};
  if (skippedByReason.size > 0) dispositions.skipped = Object.fromEntries(skippedByReason);
  if (rejectedNoTitle > 0) dispositions.rejected = { "no-title": rejectedNoTitle };
  if (failuresByKey.size > 0) dispositions.failures = Object.fromEntries(failuresByKey);
  const dispositionsJson =
    Object.keys(dispositions).length > 0 ? JSON.stringify(dispositions) : null;

  yield* Effect.try({
    try: () => {
      db.update(crawlRuns)
        .set({
          finishedAt: new Date().toISOString(),
          status,
          requests: fetcher.stats.requests,
          notModified: fetcher.stats.notModified,
          listed: seen.size,
          inserted: base.inserted,
          updated: base.updated,
          unchanged: base.unchanged,
          failed: base.failed,
          error,
          dispositions: dispositionsJson,
        })
        .where(eq(crawlRuns.id, run.id))
        .run();

      db.update(sources)
        .set({
          lastRunAt: new Date().toISOString(),
          watermarkAt: error ? source.watermarkAt : maxSeen,
          blockedAt: denied || forbidden ? new Date().toISOString() : null,
          blockedReason: denied ? "robots" : forbidden ? "forbidden" : null,
        })
        .where(eq(sources.id, source.id))
        .run();
    },
    catch: dbFail,
  });

  if (unmapped.size > 0) {
    yield* log(
      `  [${source.slug}] 未映射的源站标签（需要人工加映射）：${[...unmapped].join("、")}`,
    );
  }

  if (offSite.size > 0) {
    yield* log(
      `  [${source.slug}] 跳过 ${offSite.size} 条站外候选（与来源不同站）：${[...offSite].slice(0, 5).join("、")}`,
    );
  }

  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  yield* log(
    `  [${source.slug}] ${status}：列 ${seen.size} / 增 ${base.inserted} / 更 ${base.updated} / 未变 ${base.unchanged} / 失败 ${base.failed}，${fetcher.stats.requests} 次请求（304 × ${fetcher.stats.notModified}），${seconds}s`,
  );

  return {
    ...base,
    status,
    skipped: skippedTotal,
    rejected: rejectedNoTitle,
    requests: fetcher.stats.requests,
    notModified: fetcher.stats.notModified,
    note: error ?? (denied ? "robots 拒绝" : forbidden ? "连续 403，标记 forbidden" : undefined),
  };
});
