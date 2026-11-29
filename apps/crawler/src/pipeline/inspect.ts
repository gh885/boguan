import { Effect } from "effect";
import { openDatabase } from "@boguan/database/crawler";
import { brandNamesOf } from "@boguan/domain";
import { DatabaseError, DiscoveryError, dbFail } from "../core/errors";
import { PoliteFetcher } from "../net/fetch";
import { normalizePost } from "../content/normalize";
import {
  adapterForSource,
  companyOf,
  consoleLog,
  effectLog,
  selectEnabledSources,
  sourceLog,
} from "./shared";
import type { AdapterContext } from "../adapters/types";
import type { Detail } from "../core/model";

export const inspect = Effect.fnUntraced(function* (
  options: { only?: string; page?: number; log?: (message: string) => void } = {},
): Effect.fn.Return<void, DiscoveryError | DatabaseError> {
  const log = options.log ?? consoleLog;
  const logFn = effectLog(log);
  const db = yield* Effect.try({ try: () => openDatabase(), catch: dbFail });
  const fetcher = new PoliteFetcher(db);

  const selected = yield* selectEnabledSources(db, options.only);

  for (const source of selected) {
    const adapter = yield* adapterForSource(source);
    const ctx: AdapterContext = {
      fetcher,
      log: sourceLog(logFn, source.slug),
      source: { slug: source.slug, name: source.name, listUrl: source.listUrl },
    };
    const page = options.page ?? 1;
    const company = yield* companyOf(db, source);
    log(`\n== ${company?.name ?? "?"} / ${source.name}（adapter=${source.adapter}）`);
    const robotsNote = yield* Effect.tryPromise({
      try: () => fetcher.robotsNote(source.listUrl),
      catch: dbFail,
    });
    log(`   robots：${robotsNote ?? "?"}`);
    const items = yield* adapter.fetchList(ctx, page);
    log(`   第 ${page} 页解析出 ${items.length} 条，来源 ${adapter.pageUrl(source.listUrl, page)}`);
    const canDetail =
      adapter.capabilities.detail !== "none" && typeof adapter.fetchDetail === "function";
    const urlOnly = items.length > 0 && !items[0]!.title;
    if (urlOnly) log("   列表只给 URL（sitemap），标题与时间取自详情页");

    let detailCalls = 0;
    const detailBudget = urlOnly ? 2 : 1;
    for (const [index, item] of items.slice(0, urlOnly ? 2 : 5).entries()) {
      let detail: Detail | undefined;
      if (canDetail && (urlOnly || index === 0) && detailCalls < detailBudget) {
        detailCalls += 1;
        const attempted = yield* adapter.fetchDetail!(ctx, item.url).pipe(
          Effect.map((value): Detail | undefined => value),
          Effect.catch((detailError) => {
            log(`   ✗ 详情页失败：${item.url}（${detailError.message}）`);
            return Effect.succeed<Detail | undefined>(undefined);
          }),
        );
        if (attempted === undefined) continue;
        detail = attempted;
        log(
          `   详情页样例：${detail.title ? `「${detail.title}」` : ""}正文 ${detail.body?.length ?? 0} 字 / 作者 ${detail.author ?? "无"} / 时间 ${detail.publishedAtRaw ?? "无"} / 标签 ${detail.tags?.map((tag) => tag.raw).join("、") || "无"}`,
        );
      }

      const verdict = normalizePost({
        item,
        detail,
        timezone: source.timezone,
        base: source.listUrl,
        brands: brandNamesOf(company?.name, company?.nameEn),
      });
      if (verdict._tag === "Rejected") {
        log(`   ✗ 归一失败：${item.url}`);
        continue;
      }
      const normalized = verdict.post;
      log(
        `   · ${normalized.title}
     ${normalized.canonicalUrl}
     时间 ${normalized.publishedAt ?? "（解析不出来）"}（源串 ${normalized.publishedAtRaw ?? "无"}） 摘要 ${Array.from(normalized.summary).length} 字 正文 ${normalized.body.length} 字 标签 ${normalized.tags.map((tag) => tag.raw).join("/") || "无"}`,
      );
    }
    log(`   请求 ${fetcher.stats.requests} 次，robots 拦截 ${fetcher.stats.denied} 次`);
  }
});
