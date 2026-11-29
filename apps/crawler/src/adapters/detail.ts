import { Effect } from "effect";
import { load, type CheerioAPI } from "cheerio";
import { DetailError, errorCategory, errorMessage } from "../core/errors";
import { htmlToText } from "../content/text";
import { fetchPageText } from "../net/fetch";
import type { AdapterContext } from "./types";

export const MIN_BODY_CHARS = 200;

export interface DetailContent {
  $: CheerioAPI;
  contentHtml: string;
  body: string;
}

export const fetchDetailContent = Effect.fnUntraced(function* (
  ctx: AdapterContext,
  url: string,
  selector: string,
): Effect.fn.Return<DetailContent, DetailError> {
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
