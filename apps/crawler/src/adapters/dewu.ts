import { Effect } from "effect";
import { hasCodeInHtml } from "@boguan/domain";
import { load, type Cheerio } from "cheerio";
import type { Element } from "domhandler";
import { fetchDetailContent } from "./detail";
import { DiscoveryError, errorCategory, errorMessage, type FailureCategory } from "../core/errors";
import { failureCategory, fetchPage } from "../net/fetch";
import type { ListItem, TagRef } from "../core/model";
import type { SourceAdapter } from "./types";

function stripLabel(text: string, label: string): string {
  return text.replace(new RegExp(`^${label}[:：]\\s*`), "").trim();
}

function cardTags(card: Cheerio<Element>): TagRef[] {
  const name = card.find("p.other a").first().text().trim();
  return name ? [{ raw: name, name }] : [];
}

export const dewuAdapter: SourceAdapter = {
  slug: "dewu",
  capabilities: { list: "html", detail: "html" },

  pageUrl(listUrl, page) {
    if (page <= 1) return listUrl;
    const url = new URL(listUrl);
    url.searchParams.set("page", String(page));
    return url.toString();
  },

  fetchList(ctx, page) {
    const url = this.pageUrl(ctx.source.listUrl, page);
    const fail = (cause: unknown) =>
      new DiscoveryError({
        source: ctx.source.slug,
        url,
        message: errorMessage(cause),
        category: errorCategory(cause, "parse"),
      });

    return Effect.gen(function* () {
      const response = yield* fetchPage(ctx.fetcher, url).pipe(Effect.mapError(fail));
      const text = response.text;
      if (!text) {
        const message = response.error ?? `列表页为空：${url}`;
        return yield* new DiscoveryError({
          source: ctx.source.slug,
          url,
          message,
          category: failureCategory(message),
        });
      }

      const items = yield* Effect.try({
        try: () => {
          const $ = load(text);
          const parsed: ListItem[] = [];

          $("li.article-item").each((_, element) => {
            const card = $(element);
            const anchor = card.find("h3 a").first();
            const title = anchor.text().replace(/\s+/g, " ").trim();
            const href = anchor.attr("href");
            if (!title || !href) return;

            const other = card.find("p.other span");
            parsed.push({
              url: new URL(href, url).toString(),
              title,
              summary: card.find("p.description").first().text().trim() || undefined,
              author: stripLabel(other.eq(1).text().trim(), "编辑") || undefined,
              publishedAtRaw: other.last().text().trim() || undefined,
              tags: cardTags(card),
            });
          });
          return parsed;
        },
        catch: fail,
      });

      if (items.length === 0 && page === 1) {
        return yield* new DiscoveryError({
          source: ctx.source.slug,
          url,
          message: `列表页解析出 0 条，选择器可能失效：${url}`,
          category: "parse" as FailureCategory,
        });
      }
      return items;
    });
  },

  fetchDetail(ctx, url) {
    return Effect.gen(function* () {
      const { $, contentHtml, body } = yield* fetchDetailContent(ctx, url, "#articleCont");
      const category = stripLabel($(".category").first().text().trim(), "归类");
      return {
        title: $("h1.title").first().text().trim() || undefined,
        body,
        hasCode: hasCodeInHtml(contentHtml),
        author: stripLabel($(".author").first().text().trim(), "编辑") || undefined,
        publishedAtRaw: $(".created-at").first().text().trim() || undefined,
        tags: category ? [{ raw: category, name: category }] : [],
      };
    });
  },
};
