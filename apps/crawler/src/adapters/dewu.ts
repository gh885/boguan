import { Effect } from "effect";
import { collapseWhitespace, hasCodeInHtml } from "@boguan/domain";
import { load, type Cheerio } from "cheerio";
import type { Element } from "domhandler";
import { ensureFirstPage, fetchDetailContent, fetchListText } from "./detail";
import { discoveryFail } from "../core/errors";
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
    const fail = discoveryFail(ctx.source.slug, url);

    return Effect.gen(function* () {
      const text = yield* fetchListText(ctx, url, "列表页");

      const items = yield* Effect.try({
        try: () => {
          const $ = load(text);
          const parsed: ListItem[] = [];

          $("li.article-item").each((_, element) => {
            const card = $(element);
            const anchor = card.find("h3 a").first();
            const title = collapseWhitespace(anchor.text());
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

      yield* ensureFirstPage(ctx, url, items, page, "列表页");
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
