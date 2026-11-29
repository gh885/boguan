import { Effect } from "effect";
import { collapseWhitespace } from "@boguan/domain";
import { DiscoveryError, discoveryFail } from "../core/errors";
import { ensureFirstPage, fetchListText } from "./detail";
import type { ListItem, TagRef } from "../core/model";
import type { SourceAdapter } from "./types";

export const JUEJIN_PAGE_SIZE = 10;

const POST_URL_BASE = "https://juejin.cn/post/";

interface JuejinArticleInfo {
  article_id?: string;
  title?: string;
  brief_content?: string;
  ctime?: number | string;
  visible_level?: number;
}

interface JuejinEntry {
  article_info?: JuejinArticleInfo;
  tags?: { tag_name?: string }[];
  author_user_info?: { user_name?: string };
}

interface JuejinListResponse {
  err_no?: number;
  err_msg?: string;
  data?: JuejinEntry[] | null;
}

export function juejinUserId(listUrl: string): string {
  const userId = new URL(listUrl).searchParams.get("user_id");
  if (!userId) {
    throw new Error(`listUrl 缺少 user_id 查询参数：${listUrl}`);
  }
  return userId;
}

export function juejinRequestCursor(page: number): string {
  return String((page - 1) * JUEJIN_PAGE_SIZE);
}

export function juejinListUrl(listUrl: string, page: number): string {
  const url = new URL(listUrl);
  if (page > 1) url.searchParams.set("cursor", juejinRequestCursor(page));
  return url.toString();
}

export function parseJuejinList(payload: JuejinListResponse): ListItem[] {
  const entries = payload.data ?? [];
  const parsed: ListItem[] = [];
  for (const entry of entries) {
    const info = entry.article_info;
    const articleId = info?.article_id;
    if (!articleId) continue;
    if (info.visible_level !== undefined && info.visible_level !== 0) continue;

    const tags: TagRef[] = (entry.tags ?? [])
      .map((tag) => tag.tag_name?.trim())
      .filter((name): name is string => !!name)
      .map((name) => ({ raw: name, name }));

    const title = info.title ? collapseWhitespace(info.title) : undefined;
    const ctime = typeof info.ctime === "string" ? Number(info.ctime) : info.ctime;
    parsed.push({
      url: `${POST_URL_BASE}${articleId}`,
      title: title || undefined,
      summary: info.brief_content?.trim() || undefined,
      author: entry.author_user_info?.user_name?.trim() || undefined,
      publishedAtRaw:
        typeof ctime === "number" && Number.isFinite(ctime) && ctime > 0
          ? new Date(ctime * 1000).toISOString()
          : undefined,
      tags: tags.length > 0 ? tags : undefined,
    });
  }
  return parsed;
}

export const juejinAdapter: SourceAdapter = {
  slug: "juejin",
  capabilities: { list: "json", detail: "none" },

  pageUrl(listUrl, page) {
    return juejinListUrl(listUrl, page);
  },

  fetchList(ctx, page) {
    const url = juejinListUrl(ctx.source.listUrl, page);
    const fail = discoveryFail(ctx.source.slug, url);

    return Effect.gen(function* () {
      const userId = yield* Effect.try({
        try: () => juejinUserId(ctx.source.listUrl),
        catch: fail,
      });

      const text = yield* fetchListText(ctx, url, "列表接口", {
        method: "POST",
        conditional: false,
        contentType: "application/json",
        body: JSON.stringify({
          user_id: userId,
          sort_type: 2,
          cursor: juejinRequestCursor(page),
          limit: JUEJIN_PAGE_SIZE,
        }),
      });

      const payload = yield* Effect.try({
        try: () => JSON.parse(text) as JuejinListResponse,
        catch: fail,
      });
      if ((payload.err_no ?? 0) !== 0) {
        return yield* new DiscoveryError({
          source: ctx.source.slug,
          url,
          message: `列表接口返回错误 ${payload.err_no}：${payload.err_msg ?? "无错误信息"}`,
          category: "parse",
        });
      }

      const items = parseJuejinList(payload);
      yield* ensureFirstPage(ctx, url, items, page, "列表接口");
      return items;
    });
  },
};
