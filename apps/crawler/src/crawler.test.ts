import {
  dedupe,
  postTags,
  upsertPostFts,
  type Db,
  companies,
  posts,
  sources,
  tags,
} from "@boguan/database/crawler";
import { freshDb } from "@boguan/database/testing";
import { openBodyStore } from "@boguan/body-store";
import { contentHash, titleNorm } from "@boguan/domain";
import { Cause, Effect, Exit } from "effect";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isPostUrl } from "./adapters/youzan";
import {
  JUEJIN_PAGE_SIZE,
  juejinListUrl,
  juejinRequestCursor,
  parseJuejinList,
} from "./adapters/juejin";
import { fetchPageText, type FetchedPage, type PoliteFetcher } from "./net/fetch";
import { TagResolver } from "./persist/tags";
import { parseSitemapUrls } from "./net/sitemap";
import { normalizePost } from "./content/normalize";
import { touchPost, type CommitEnv } from "./persist/commit";
import { ruleTags } from "@boguan/catalog";

const TIMEZONE = "Asia/Shanghai";

describe("normalizePost", () => {
  it("列表页缺的时间按源站时区补，标题与摘要都过归一", () => {
    const verdict = normalizePost({
      item: {
        url: "/2026/10/29/AI-Coding.html?utm_source=wx#top",
        title: "  如何在“不能出错”的系统里使用 AI Coding？ ",
        publishedAtRaw: "2026-10-29",
        summary: "<p>本文结合美团基础技术部在 AI 评审中的实践&hellip;</p>",
      },
      timezone: TIMEZONE,
      base: "https://tech.meituan.com/rss.xml",
    });
    const post = verdict._tag === "Accepted" ? verdict.post : undefined;

    expect(post?.canonicalUrl).toBe("https://tech.meituan.com/2026/10/29/AI-Coding.html");
    expect(post?.title).toBe("如何在“不能出错”的系统里使用 AI Coding？");
    expect(post?.publishedAt).toBe("2026-10-28T16:00:00.000Z");
    expect(post?.publishedYear).toBe(2026);
    expect(post?.summary).toBe("本文结合美团基础技术部在 AI 评审中的实践…");
  });

  it("没有标题或 URL 不合法时丢弃整条，而不是写半个记录", () => {
    expect(
      normalizePost({
        item: { url: "/x", title: "  " },
        timezone: TIMEZONE,
        base: "https://a.com",
      }),
    ).toEqual({ _tag: "Rejected", reason: "missing-title" });
    expect(
      normalizePost({
        item: { url: "mailto:a@b.c", title: "t" },
        timezone: TIMEZONE,
        base: "https://a.com",
      }),
    ).toEqual({ _tag: "Rejected", reason: "invalid-url" });
  });

  it("详情页字段优先于列表页，正文超长会被截断", () => {
    const verdict = normalizePost({
      item: { url: "https://a.com/p", title: "标题", author: "列表作者", body: "列表正文" },
      detail: {
        author: "详情作者",
        body: "字".repeat(70_000),
        tags: [{ raw: "big-data", name: "大数据" }],
      },
      timezone: TIMEZONE,
      base: "https://a.com",
    });
    const post = verdict._tag === "Accepted" ? verdict.post : undefined;
    expect(post?.author).toBe("详情作者");
    expect(post?.body.length).toBe(60_000);
    expect(post?.tags).toEqual([{ raw: "big-data", name: "大数据" }]);
  });

  it("指纹对内容敏感：摘要变化会让 contentHash 变，供增量判定", () => {
    const a = contentHash("标题", "摘要 A", "正文");
    expect(a).toBe(contentHash("标题", "摘要 A", "正文"));
    expect(a).not.toBe(contentHash("标题", "摘要 B", "正文"));
  });
});

describe("sitemap 当列表入口", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>https://tech.youzan.com/web-https-engineering/</loc>
        <lastmod>2026-03-18T08:00:17.491Z</lastmod></url>
      <url><loc>https://tech.youzan.com/cut-boy/</loc></url>
      <url><loc>https://tech.youzan.com/cut-boy/</loc></url>
      <url><loc>/relative-slug/</loc></url>
      <url><loc></loc></url>
    </urlset>`;

  it("抓全部 loc、相对地址按 sitemap 地址补全、重复去掉", () => {
    expect(parseSitemapUrls(xml, "https://tech.youzan.com/sitemap-posts.xml")).toEqual([
      "https://tech.youzan.com/web-https-engineering/",
      "https://tech.youzan.com/cut-boy/",
      "https://tech.youzan.com/relative-slug/",
    ]);
  });

  it("只留单段路径的文章页，标签页 / 分页 / 子站点地图都排掉", () => {
    const urls = parseSitemapUrls(xml, "https://tech.youzan.com/sitemap-posts.xml", {
      keep: isPostUrl,
    });
    expect(urls).toHaveLength(3);

    const kept = (path: string) => isPostUrl(new URL(path, "https://tech.youzan.com"));
    expect(kept("/cut-boy/")).toBe(true);
    expect(kept("/tag/big-data/")).toBe(false);
    expect(kept("/page/2/")).toBe(false);
    expect(kept("/sitemap-pages.xml")).toBe(false);
    expect(kept("/a/b/")).toBe(false);
  });
});

describe("列表只给 URL 的源", () => {
  it("标题与时间由详情页补", () => {
    const verdict = normalizePost({
      item: { url: "https://tech.youzan.com/cut-boy/" },
      detail: {
        title: "  《切男孩》—— 一次图片服务重构 ",
        publishedAtRaw: "28 Oct 2022",
        body: "正文".repeat(300),
      },
      timezone: TIMEZONE,
      base: "https://tech.youzan.com/sitemap-posts.xml",
    });
    const post = verdict._tag === "Accepted" ? verdict.post : undefined;

    expect(post?.title).toBe("《切男孩》—— 一次图片服务重构");
    expect(post?.publishedAt).toBe("2022-10-27T16:00:00.000Z");
    expect(post?.publishedYear).toBe(2022);
    expect(post?.summary.length).toBeLessThanOrEqual(200);
  });

  it("列表与详情页都没有标题就不入库", () => {
    expect(
      normalizePost({
        item: { url: "https://tech.youzan.com/cut-boy/" },
        timezone: TIMEZONE,
        base: "https://tech.youzan.com/sitemap-posts.xml",
      }),
    ).toEqual({ _tag: "Rejected", reason: "missing-title" });
  });
});

describe("关键词打标", () => {
  it("标题命中直接算数，正文要多次出现才计入", () => {
    const tags = ruleTags("多级缓存架构实践", "介绍一下分层设计", "缓存".repeat(5));
    expect(tags.map((tag) => tag.slug)).toContain("cache");
    expect(tags.map((tag) => tag.slug)).toContain("architecture");
  });

  it("只提了一次的主题不硬塞标签", () => {
    const tags = ruleTags("团队年度总结", "今年做了不少事", "顺便提了一次缓存，然后就没有了");
    expect(tags.map((tag) => tag.slug)).not.toContain("cache");
  });

  it("最多三个，且不重复", () => {
    const title = "缓存 数据库 前端 移动端 架构 性能 安全 监控";
    const tags = ruleTags(title, "", "");
    expect(tags.length).toBe(3);
    expect(new Set(tags.map((tag) => tag.slug)).size).toBe(3);
  });
});

interface SeedArgs {
  company: string;
  source: string;
  priority: number;
  title: string;
  publishedAt: string | null;
}

function seedPost(db: Db, args: SeedArgs): number {
  const company =
    db.select().from(companies).where(eq(companies.slug, args.company)).get() ??
    db.insert(companies).values({ slug: args.company, name: args.company }).returning().get();
  const source =
    db.select().from(sources).where(eq(sources.slug, args.source)).get() ??
    db
      .insert(sources)
      .values({
        companyId: company.id,
        slug: args.source,
        name: args.source,
        adapter: "youzan",
        listUrl: "https://example.com/",
        priority: args.priority,
      })
      .returning()
      .get();
  const row = db
    .insert(posts)
    .values({
      sourceId: source.id,
      companyId: company.id,
      canonicalUrl: `https://example.com/${args.source}-${args.title.length}-${args.publishedAt ?? "null"}`,
      title: args.title,
      titleNorm: titleNorm(args.title),
      summary: "摘要",
      publishedAt: args.publishedAt,
      contentHash: `hash-${args.source}`,
    })
    .returning()
    .get();
  upsertPostFts(db, row.id, row.title, "正文");
  return row.id;
}

describe("fetchPageText", () => {
  const fetcherOf = (overrides: Partial<FetchedPage>): PoliteFetcher =>
    ({
      page: async () => ({
        url: "https://a.com/",
        status: 200,
        text: "正文",
        notModified: false,
        denied: false,
        error: null,
        ...overrides,
      }),
    }) as unknown as PoliteFetcher;

  it("200 返回正文，304 返回 null（走跳过路径，不当成错误）", async () => {
    expect(await Effect.runPromise(fetchPageText(fetcherOf({}), "https://a.com/", "feed"))).toBe(
      "正文",
    );
    expect(
      await Effect.runPromise(
        fetchPageText(
          fetcherOf({ status: 304, text: null, notModified: true }),
          "https://a.com/",
          "feed",
        ),
      ),
    ).toBeNull();
  });

  it("其他失败进 FetchError，错误串用 fetch 层给出的", async () => {
    const denied = await Effect.runPromiseExit(
      fetchPageText(fetcherOf({ text: null, error: "HTTP 403" }), "https://a.com/", "feed"),
    );
    if (!Exit.isFailure(denied)) throw new Error("应当失败");
    const cause = Cause.findErrorOption(denied.cause);
    if (cause._tag !== "Some") throw new Error("没有错误对象");
    expect(cause.value.message).toBe("HTTP 403");

    const empty = await Effect.runPromiseExit(
      fetchPageText(fetcherOf({ text: null, error: null }), "https://a.com/", "feed"),
    );
    if (!Exit.isFailure(empty)) throw new Error("应当失败");
    const emptyCause = Cause.findErrorOption(empty.cause);
    if (emptyCause._tag !== "Some") throw new Error("没有错误对象");
    expect(emptyCause.value.message).toBe("feed为空");
  });
});

describe("TagResolver", () => {
  it("alias 命中、按中文名建 alias、未映射收集，且 slug 一并给出", () => {
    const db = freshDb();
    const resolver = new TagResolver(db);
    db.insert(tags).values({ slug: "frontend", name: "前端" }).returning().get();

    const unmapped = new Set<string>();
    const resolved = resolver.resolve(
      [
        { raw: "前端", name: "前端" },
        { raw: "Da-Shu-Ju", name: "大数据" },
        { raw: "内部拼音别名" },
      ],
      unmapped,
    );

    expect(resolved.map((tag) => tag.slug)).toEqual(["frontend", "da-shu-ju"]);
    expect(unmapped.has("内部拼音别名")).toBe(true);
    const second = resolver.resolve([{ raw: "大数据", name: "大数据" }], new Set());
    expect(second.map((tag) => tag.slug)).toEqual(["da-shu-ju"]);
    expect(db.select().from(tags).all()).toHaveLength(2);
  });
});

const noop = () => {};

function touchDecision(db: Db, postId: number, listTags: { raw: string; name?: string }[]) {
  const row = db.select().from(posts).where(eq(posts.id, postId)).get();
  if (!row) throw new Error("post 不存在");
  const listLevel = normalizePost({
    item: {
      url: row.canonicalUrl,
      title: row.title,
      summary: row.summary,
      publishedAtRaw: row.publishedAtRaw ?? undefined,
      tags: listTags,
    },
    timezone: TIMEZONE,
    base: "https://api.juejin.cn/content_api/v1/article/query_list",
  });
  if (listLevel._tag !== "Accepted") throw new Error("listLevel 归一失败");
  return {
    canonicalUrl: row.canonicalUrl,
    existing: {
      id: row.id,
      title: row.title,
      summary: row.summary,
      publishedAt: row.publishedAt,
      publishedYear: row.publishedYear,
      readingMinutes: row.readingMinutes,
      hasCode: row.hasCode,
      contentHash: row.contentHash,
      hiddenReason: row.hiddenReason,
    },
    listLevel: listLevel.post,
  };
}

const postTagSlugs = (db: Db, postId: number): string[] =>
  db
    .select({ slug: tags.slug })
    .from(postTags)
    .innerJoin(tags, eq(tags.id, postTags.tagId))
    .where(eq(postTags.postId, postId))
    .all()
    .map((row) => row.slug)
    .sort();

describe("touchPost 重算标签", () => {
  it("映射表变化后按列表标签重写，再跑一次不再变化", async () => {
    const db = freshDb();
    const backend = db.insert(tags).values({ slug: "backend", name: "后端" }).returning().get();
    const cloud = db.insert(tags).values({ slug: "cloud", name: "云计算" }).returning().get();
    const postId = seedPost(db, {
      company: "bytedance",
      source: "juejin",
      priority: 40,
      title: "云原生架构实践",
      publishedAt: "2025-07-21T02:09:20.000Z",
    });
    db.insert(postTags).values({ postId, tagId: backend.id, origin: "source" }).run();

    const bodies = openBodyStore(mkdtempSync(join(tmpdir(), "boguan-bodies-")));
    const env: CommitEnv = { db, bodies, resolver: new TagResolver(db), unmapped: new Set() };
    const decision = {
      ...touchDecision(db, postId, [{ raw: "云计算", name: "云计算" }]),
      _tag: "Touch" as const,
    };

    await Effect.runPromise(touchPost(env, decision));
    expect(postTagSlugs(db, postId)).toEqual(["cloud"]);

    const rowsAfterFirst = db.select().from(postTags).where(eq(postTags.postId, postId)).all();
    await Effect.runPromise(touchPost(env, decision));
    expect(postTagSlugs(db, postId)).toEqual(["cloud"]);
    expect(db.select().from(postTags).where(eq(postTags.postId, postId)).all()).toEqual(
      rowsAfterFirst,
    );
    expect(cloud.id).toBeGreaterThan(0);
  });

  it("列表标签全未映射时落到关键词兜底，且结果稳定不抖动", async () => {
    const db = freshDb();
    const postId = seedPost(db, {
      company: "bytedance",
      source: "juejin",
      priority: 40,
      title: "多级缓存架构实践",
      publishedAt: "2025-07-21T02:09:20.000Z",
    });

    const bodies = openBodyStore(mkdtempSync(join(tmpdir(), "boguan-bodies-")));
    const env: CommitEnv = { db, bodies, resolver: new TagResolver(db), unmapped: new Set() };
    const decision = {
      ...touchDecision(db, postId, [{ raw: "内部拼音别名" }]),
      _tag: "Touch" as const,
    };

    await Effect.runPromise(touchPost(env, decision));
    const first = postTagSlugs(db, postId);
    expect(first.length).toBeGreaterThan(0);
    expect(env.unmapped.has("内部拼音别名")).toBe(true);

    await Effect.runPromise(touchPost(env, decision));
    expect(postTagSlugs(db, postId)).toEqual(first);
  });
});

describe("掘金列表接口", () => {
  const payload = {
    err_no: 0,
    err_msg: "success",
    data: [
      {
        article_id: "7528706324262797346",
        article_info: {
          article_id: "7528706324262797346",
          title: "Simple Editor - 高效智能地设计动效",
          brief_content: "一、概述 动效设计已成为用户体验设计中不可或缺的一环。",
          ctime: "1753063760",
          visible_level: 0,
        },
        tags: [{ tag_name: "人工智能" }, { tag_name: "前端" }],
        author_user_info: { user_name: "字节跳动技术团队" },
      },
      {
        article_info: {
          article_id: "7351301965031161890",
          title: "火山引擎国际深度学习图像压缩挑战赛视频赛道蝉联冠军",
          ctime: 1711574400,
          visible_level: 1,
        },
        tags: [{ tag_name: "人工智能" }],
      },
      { article_info: { title: "没有 id 的条目会被跳过" } },
    ],
  };

  it("解析出文章 URL、标题、ctime 时间、标签与作者，非公开与缺 id 的条目跳过", () => {
    expect(parseJuejinList(payload)).toEqual([
      {
        url: "https://juejin.cn/post/7528706324262797346",
        title: "Simple Editor - 高效智能地设计动效",
        summary: "一、概述 动效设计已成为用户体验设计中不可或缺的一环。",
        author: "字节跳动技术团队",
        publishedAtRaw: "2025-07-21T02:09:20.000Z",
        tags: [
          { raw: "人工智能", name: "人工智能" },
          { raw: "前端", name: "前端" },
        ],
      },
    ]);
  });

  it("ctime 为数字时同样解析", () => {
    expect(
      parseJuejinList({
        data: [{ article_info: { article_id: "1", title: "t", ctime: 1753063760 } }],
      }),
    ).toEqual([
      {
        url: "https://juejin.cn/post/1",
        title: "t",
        publishedAtRaw: "2025-07-21T02:09:20.000Z",
      },
    ]);
  });

  it("越界 cursor 的 data 为 null 视为翻到底，返回空数组", () => {
    expect(parseJuejinList({ err_no: 0, data: null })).toEqual([]);
  });

  it("翻页 cursor 是每页 10 条的偏移量，listUrl 只带 user_id", () => {
    expect(JUEJIN_PAGE_SIZE).toBe(10);
    expect(juejinRequestCursor(1)).toBe("0");
    expect(juejinRequestCursor(47)).toBe("460");
    expect(
      juejinListUrl(
        "https://api.juejin.cn/content_api/v1/article/query_list?user_id=1838039172387262",
        2,
      ),
    ).toBe(
      "https://api.juejin.cn/content_api/v1/article/query_list?user_id=1838039172387262&cursor=10",
    );
  });
});

describe("跨源去重", () => {
  it("预演不改可见性，正式去重幂等", () => {
    const db = freshDb();
    const first = seedPost(db, {
      company: "meituan",
      source: "official",
      priority: 10,
      title: "缓存架构",
      publishedAt: "2024-03-01T00:00:00.000Z",
    });
    const second = seedPost(db, {
      company: "meituan",
      source: "juejin",
      priority: 20,
      title: "缓存架构",
      publishedAt: "2024-03-01T00:00:00.000Z",
    });
    expect(dedupe(db, noop, true)).toBe(1);
    expect(
      db
        .select()
        .from(posts)
        .all()
        .every((post) => post.duplicateOfId === null),
    ).toBe(true);
    expect(dedupe(db, noop)).toBe(1);
    expect(
      db
        .select()
        .from(posts)
        .all()
        .find((post) => post.id === second)?.duplicateOfId,
    ).toBe(first);
    expect(dedupe(db, noop)).toBe(0);
  });
  it("同公司 + 同标题 + 3 天内：priority 小的胜出，输家被标记（索引保留，查询时过滤）", () => {
    const db = freshDb();
    const official = seedPost(db, {
      company: "meituan",
      source: "official",
      priority: 10,
      title: "多级缓存架构实践",
      publishedAt: "2024-03-01T02:00:00.000Z",
    });
    const repost = seedPost(db, {
      company: "meituan",
      source: "juejin",
      priority: 20,
      title: "多级缓存架构实践！",
      publishedAt: "2024-03-02T02:00:00.000Z",
    });

    expect(dedupe(db, noop)).toBe(1);
    const rows = db.select().from(posts).all();
    expect(rows.find((row) => row.id === repost)?.duplicateOfId).toBe(official);
    expect(rows.find((row) => row.id === official)?.duplicateOfId).toBeNull();

    const indexed = db.$client
      .prepare("select rowid as id from posts_fts")
      .all()
      .map((row) => (row as { id: number }).id)
      .sort((a, b) => a - b);
    expect(indexed).toEqual([official, repost].sort((a, b) => a - b));
  });

  it("超过时间窗口不判重", () => {
    const db = freshDb();
    seedPost(db, {
      company: "meituan",
      source: "s1",
      priority: 10,
      title: "同名文章",
      publishedAt: "2024-03-01T00:00:00.000Z",
    });
    seedPost(db, {
      company: "meituan",
      source: "s2",
      priority: 20,
      title: "同名文章",
      publishedAt: "2024-03-20T00:00:00.000Z",
    });
    expect(dedupe(db, noop)).toBe(0);
  });

  it("不同公司不判重：同一个技术在两家公司都发是正常现象", () => {
    const db = freshDb();
    seedPost(db, {
      company: "meituan",
      source: "s1",
      priority: 10,
      title: "缓存实践",
      publishedAt: "2024-03-01T00:00:00.000Z",
    });
    seedPost(db, {
      company: "youzan",
      source: "s2",
      priority: 10,
      title: "缓存实践",
      publishedAt: "2024-03-01T00:00:00.000Z",
    });
    expect(dedupe(db, noop)).toBe(0);
  });
});
