import { Effect, Layer } from "effect";
import { eq } from "drizzle-orm";
import { crawlJobs, dedupe, openDatabase } from "@boguan/database/crawler";
import { openBodyStore } from "@boguan/body-store";
import { Bodies, CrawlDb, CrawlLog, HttpFetcher, type Deps, type LogFn } from "../core/context";
import { DatabaseError, NoSourcesError, dbFail } from "../core/errors";
import { PoliteFetcher } from "../net/fetch";
import { crawlSource } from "./source-run";
import { consoleLog, effectLog, selectEnabledSources } from "./shared";
import { captureSentryException, logSentry } from "../telemetry/sentry";
import {
  emptyReport,
  type CrawlOptions,
  type CrawlReport,
  type SourceReport,
  type SourceRow,
} from "../core/model";

const failedReport = (source: SourceRow, note: string): SourceReport => ({
  ...emptyReport(source),
  status: "failed",
  note,
});

const crawlPlan = Effect.fnUntraced(function* (
  options: CrawlOptions,
): Effect.fn.Return<CrawlReport, NoSourcesError | DatabaseError, Deps> {
  const db = yield* CrawlDb;
  const log = yield* CrawlLog;

  const selected = yield* selectEnabledSources(db, options.only);

  if (selected.length === 0) {
    return yield* new NoSourcesError({
      message: options.only ? `没有这个源：${options.only}` : "没有启用的源，先跑 vpr db:seed",
    });
  }

  const job = yield* Effect.try({
    try: () => db.insert(crawlJobs).values({ mode: options.mode }).returning().get(),
    catch: dbFail,
  });
  yield* log(`抓取批次 #${job.id}（${options.mode}，${selected.length} 个源）`);
  yield* Effect.sync(() =>
    logSentry("info", "crawl batch started", {
      job_id: job.id,
      mode: options.mode,
      sources: selected.length,
    }),
  );

  const reports: SourceReport[] = [];
  for (const source of selected) {
    const report = yield* crawlSource(source, options, job.id).pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          yield* Effect.sync(() => {
            captureSentryException(error, { source: source.slug, mode: options.mode });
            logSentry("error", "crawl source crashed", {
              job_id: job.id,
              source: source.slug,
              mode: options.mode,
            });
          });
          yield* log(`[${source.slug}] 单源处理崩溃，跳过：${error.message}`);
          return failedReport(source, error.message);
        }),
      ),
    );
    reports.push(report);
    yield* Effect.sync(() =>
      logSentry(report.status === "failed" ? "warn" : "info", "crawl source finished", {
        job_id: job.id,
        source: source.slug,
        status: report.status,
        pages: report.pages,
        requests: report.requests,
        inserted: report.inserted,
        updated: report.updated,
        unchanged: report.unchanged,
        failed: report.failed,
        skipped: report.skipped,
        rejected: report.rejected,
      }),
    );
  }

  const totals = reports.reduce(
    (sum, report) => ({
      inserted: sum.inserted + report.inserted,
      updated: sum.updated + report.updated,
      failed: sum.failed + report.failed,
      skipped: sum.skipped + report.skipped,
      rejected: sum.rejected + report.rejected,
      requests: sum.requests + report.requests,
    }),
    { inserted: 0, updated: 0, failed: 0, skipped: 0, rejected: 0, requests: 0 },
  );

  const duplicates =
    totals.inserted + totals.updated > 0
      ? yield* Effect.try({
          try: () => dedupe(db, (message) => Effect.runSync(log(message))),
          catch: dbFail,
        })
      : 0;

  const status = reports.every((report) => report.status === "failed")
    ? "failed"
    : reports.some((report) => report.status !== "ok")
      ? "partial"
      : "ok";

  yield* Effect.try({
    try: () =>
      db
        .update(crawlJobs)
        .set({
          finishedAt: new Date().toISOString(),
          status,
          sources: reports.length,
          requests: totals.requests,
          inserted: totals.inserted,
          updated: totals.updated,
          duplicates,
          failed: totals.failed,
        })
        .where(eq(crawlJobs.id, job.id))
        .run(),
    catch: dbFail,
  });

  yield* log(
    `批次 #${job.id} 完成：新增 ${totals.inserted} / 更新 ${totals.updated} / 跳过 ${totals.skipped} / 拒绝 ${totals.rejected} / 重复 ${duplicates} / 失败 ${totals.failed}`,
  );
  yield* Effect.sync(() =>
    logSentry("info", "crawl batch finished", {
      job_id: job.id,
      mode: options.mode,
      status,
      sources: reports.length,
      requests: totals.requests,
      inserted: totals.inserted,
      updated: totals.updated,
      skipped: totals.skipped,
      rejected: totals.rejected,
      failed: totals.failed,
      duplicates,
    }),
  );
  if (totals.inserted + totals.updated > 0) {
    yield* log("数据有变化，重新构建站点即可发布：vpr build");
  }

  return { jobId: job.id, mode: options.mode, sources: reports, duplicates, ...totals };
});

export const crawl = (
  options: CrawlOptions,
): Effect.Effect<CrawlReport, NoSourcesError | DatabaseError> =>
  Effect.gen(function* () {
    const log = options.log ?? consoleLog;
    const logFn: LogFn = effectLog(log);
    const db = yield* Effect.try({ try: () => openDatabase(), catch: dbFail });
    const bodies = yield* Effect.sync(() => openBodyStore());
    const fetcher = new PoliteFetcher(db);

    return yield* crawlPlan(options).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(CrawlDb, db),
          Layer.succeed(HttpFetcher, fetcher),
          Layer.succeed(Bodies, bodies),
          Layer.succeed(CrawlLog, logFn),
        ),
      ),
    );
  });
