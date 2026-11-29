import { Effect } from "effect";
import { load, type CheerioAPI } from "cheerio";
import { DetailError, DiscoveryError, errorCategory, errorMessage } from "../core/errors";
import { htmlToText } from "../content/text";
import { fetchPageText, type FetchPageOptions } from "../net/fetch";
import type { ListItem } from "../core/model";
import type { AdapterContext } from "./types";

export const MIN_BODY_CHARS = 200;

export interface DetailContent {
  $: CheerioAPI;
  contentHtml: string;
  body: string;
}

export const fetchListText = Effect.fnUntraced(function* (
  ctx: AdapterContext,
  url: string,
  what: string,
  options: FetchPageOptions = {},
): Effect.fn.Return<string, DiscoveryError> {
  const text = yield* fetchPageText(ctx.fetcher, url, what, options).pipe(
    Effect.mapError(
      (error) =>
        new DiscoveryError({
          source: ctx.source.slug,
          url,
          message: error.message,
          category: error.category,
        }),
    ),
  );
  if (text === null) {
    return yield* new DiscoveryError({
      source: ctx.source.slug,
      url,
      message: `${what}未变化但拿不到正文：${url}`,
      category: "network",
    });
  }
  return text;
});

export const ensureFirstPage = Effect.fnUntraced(function* (
  ctx: AdapterContext,
  url: string,
  items: readonly ListItem[],
  page: number,
  what: string,
): Effect.fn.Return<void, DiscoveryError> {
  if (items.length === 0 && page === 1) {
    return yield* new DiscoveryError({
      source: ctx.source.slug,
      url,
      message: `${what}第 1 页解析出 0 条，接口或选择器可能失效：${url}`,
      category: "parse",
    });
  }
});

export const fetchDetailHtml = Effect.fnUntraced(function* (
  ctx: AdapterContext,
  url: string,
): Effect.fn.Return<string, DetailError> {
  const html = yield* fetchPageText(ctx.fetcher, url, `详情页（${url}）`, {
    conditional: false,
  }).pipe(
    Effect.mapError(
      (error) => new DetailError({ url, message: error.message, category: error.category }),
    ),
  );

  if (html === null) {
    return yield* new DetailError({
      url,
      message: `详情页未变化但本地没有正文：${url}`,
      category: "parse",
    });
  }
  return html;
});

export const fetchDetailContent = Effect.fnUntraced(function* (
  ctx: AdapterContext,
  url: string,
  selector: string,
): Effect.fn.Return<DetailContent, DetailError> {
  const html = yield* fetchDetailHtml(ctx, url);

  return yield* Effect.try({
    try: () => {
      const $ = load(html);
      const content = $(selector).first();
      if (content.length === 0) throw new Error(`详情页缺少 ${selector}：${url}`);

      const contentHtml = content.html() ?? "";
      const body = htmlToText(contentHtml);
      if (body.length < MIN_BODY_CHARS) {
        throw new Error(`详情页正文只有 ${body.length} 字，选择器可能失效：${url}`);
      }
      return { $, contentHtml, body };
    },
    catch: (cause) =>
      new DetailError({
        url,
        message: errorMessage(cause),
        category: errorCategory(cause, "parse"),
      }),
  });
});
