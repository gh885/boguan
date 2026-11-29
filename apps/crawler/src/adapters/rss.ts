import { Effect } from "effect";
import { hasCodeInHtml } from "@boguan/domain";
import Parser from "rss-parser";
import { DetailError, DiscoveryError, errorCategory, errorMessage } from "../core/errors";
import { htmlToText } from "../content/text";
import { fetchPageText } from "../net/fetch";
import type { ListItem, TagRef } from "../core/model";
import type { SourceAdapter } from "./types";

export interface RssAdapterOptions {
  slug: string;
  detail?: "none" | "html";
  dateFromUrl?: boolean;
}

const parser = new Parser();

function str(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = str(item);
      if (found) return found;
    }
  }
  return undefined;
}

function dateFromPath(url: string): string | undefined {
  const match = url.match(/\/(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[/.]|$)/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : undefined;
}

export function createRssAdapter(options: RssAdapterOptions): SourceAdapter {
  const { slug, detail = "html", dateFromUrl = false } = options;

  return {
    slug,
    capabilities: { list: "rss", detail },

    pageUrl(listUrl) {
      return listUrl;
    },

    fetchList(ctx, page) {
      const listUrl = ctx.source.listUrl;
      const fail = (cause: unknown) =>
        new DiscoveryError({
          source: ctx.source.slug,
          url: listUrl,
          message: errorMessage(cause),
          category: errorCategory(cause, "parse"),
        });

      return Effect.gen(function* () {
        if (page > 1) return [];

        const xml = yield* fetchPageText(ctx.fetcher, listUrl, "feed").pipe(Effect.mapError(fail));
        if (xml === null) return [];

        const feed = yield* Effect.tryPromise({ try: () => parser.parseString(xml), catch: fail });
        if (feed.items.length === 0) {
          yield* ctx.log("feed 里没有条目，检查 listUrl 是否还是订阅地址");
          return [];
        }

        const items: ListItem[] = [];
        for (const entry of feed.items) {
          const url = str(entry.link) ?? str(entry.guid);
          const title = str(entry.title);
          if (!url || !title) continue;

          const encoded = str(entry["content:encoded"]);
          const body = detail === "none" && encoded ? htmlToText(encoded) : undefined;
          const hasCode = detail === "none" && encoded ? hasCodeInHtml(encoded) : undefined;

          const categories: TagRef[] = (entry.categories ?? [])
            .map((category) => str(category))
            .filter((category): category is string => !!category)
            .map((raw) => ({ raw }));

          items.push({
            url,
            title,
            publishedAtRaw: str(entry.pubDate) ?? (dateFromUrl ? dateFromPath(url) : undefined),
            summary: str(entry.contentSnippet) ?? str(entry.summary),
            author: str(entry.creator) ?? str(entry.author),
            tags: categories,
            body,
            hasCode,
          });
        }
        return items;
      });
    },

    fetchDetail(ctx, url) {
      return Effect.gen(function* () {
        const html = yield* fetchPageText(ctx.fetcher, url, "详情页", {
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
        return { body: htmlToText(html), hasCode: hasCodeInHtml(html) };
      });
    },
  };
}
