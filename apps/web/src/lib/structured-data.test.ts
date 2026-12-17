import { describe, expect, it } from "bun:test";
import type { PostCard } from "@boguan/database/web-read";
import { collectionJsonLd, feedPageJsonLd, homeJsonLd } from "./structured-data";

const samplePost: PostCard = {
  id: 1,
  title: "多级缓存架构实践",
  summary: "从本地缓存到分布式缓存的分层设计与一致性处理。",
  url: "https://tech.meituan.com/post-1.html",
  author: "美团基础技术部",
  publishedAt: "2024-03-01T02:00:00.000Z",
  publishedYear: 2024,
  lang: "zh-CN",
  readingMinutes: 7,
  hasCode: true,
  companySlug: "meituan",
  companyName: "美团",
  companyNameEn: "Meituan",
  companyLogoUrl: null,
  tags: [
    { slug: "architecture", name: "架构" },
    { slug: "cache", name: "缓存" },
  ],
};

describe("Schema.org 结构化数据", () => {
  it("首页输出完整 @graph，包含 Organization、WebSite 与 TechArticle 列表，无嵌套 @context", () => {
    const ld = homeJsonLd({
      items: [samplePost],
      total: 2178,
      name: "Latest entries",
      description: "Index description",
      url: "https://boguan.org.cn/en/",
      searchUrl: "https://boguan.org.cn/en/search",
      inLanguage: "en",
      dateModified: "2026-11-29T10:27:26.823Z",
    });

    expect(ld["@context"]).toBe("https://schema.org");
    const graph = ld["@graph"] as Record<string, unknown>[];
    expect(graph).toHaveLength(3);
    expect(graph.some((node) => "@context" in node)).toBe(false);

    const org = graph.find((node) => node["@type"] === "Organization");
    expect(org?.alternateName).toBe("Boguan");

    const webSite = graph.find((node) => node["@type"] === "WebSite");
    expect(webSite?.inLanguage).toBe("en");

    const collection = graph.find((node) => node["@type"] === "CollectionPage");
    expect(collection?.url).toBe("https://boguan.org.cn/en/");
    expect(collection?.dateModified).toBe("2026-11-29T10:27:26.823Z");

    const mainEntity = collection?.mainEntity as Record<string, unknown>;
    expect(mainEntity.numberOfItems).toBe(2178);
    const listItems = mainEntity.itemListElement as Record<string, unknown>[];
    const firstItem = listItems[0]?.item as Record<string, unknown>;
    expect(firstItem["@type"]).toBe("TechArticle");
    expect(firstItem.headline).toBe("多级缓存架构实践");
    expect(firstItem.timeRequired).toBe("PT7M");
    expect(firstItem.keywords).toBe("架构, 缓存");
  });

  it("分页集合页正确计算 position 偏移，并输出 BreadcrumbList 与公司实体", () => {
    const ld = collectionJsonLd({
      name: "美团技术团队博客（第 2 页）",
      description: "描述",
      url: "https://boguan.org.cn/company/meituan/page/2",
      inLanguage: "zh-CN",
      items: [samplePost],
      total: 367,
      positionOffset: 20,
      dateModified: "2026-11-26T02:43:51.000Z",
      breadcrumbs: [
        { name: "首页", url: "https://boguan.org.cn/" },
        { name: "公司", url: "https://boguan.org.cn/companies" },
        { name: "美团", url: "https://boguan.org.cn/company/meituan" },
      ],
      aboutCompany: {
        name: "美团",
        alternateName: "Meituan",
        homepage: "https://tech.meituan.com/",
      },
    });

    const graph = ld["@graph"] as Record<string, unknown>[];
    const page = graph.find((node) => node["@type"] === "CollectionPage") as Record<
      string,
      unknown
    >;
    expect(page.url).toBe("https://boguan.org.cn/company/meituan/page/2");
    expect((page.about as Record<string, unknown>)["@type"]).toBe("Organization");
    expect((page.about as Record<string, unknown>).url).toBe("https://tech.meituan.com/");

    const mainEntity = page.mainEntity as Record<string, unknown>;
    expect(mainEntity.numberOfItems).toBe(367);
    const items = mainEntity.itemListElement as Record<string, unknown>[];
    expect(items[0]?.position).toBe(21);

    const crumb = graph.find((node) => node["@type"] === "BreadcrumbList");
    expect(crumb).toBeDefined();
    expect(JSON.stringify(ld)).not.toContain("materialType");
  });

  it("期页声明 PublicationIssue，RSS 页输出 DataFeed", () => {
    const editionLd = collectionJsonLd({
      name: "第 48 期",
      description: "收录描述",
      url: "https://boguan.org.cn/edition/48",
      inLanguage: "zh-CN",
      total: 10,
      issue: { issueNumber: 48, datePublished: "2026-12-17" },
    });
    const editionGraph = editionLd["@graph"] as Record<string, unknown>[];
    const editionPage = editionGraph.find((node) => Array.isArray(node["@type"]));
    expect(editionPage?.["@type"]).toEqual(["CollectionPage", "PublicationIssue"]);
    expect(editionPage?.issueNumber).toBe(48);

    const feedLd = feedPageJsonLd({
      name: "通过 RSS 追踪更新",
      description: "RSS 说明",
      url: "https://boguan.org.cn/feeds",
      inLanguage: "zh-CN",
      feedUrl: "https://boguan.org.cn/rss.xml",
    });
    const feedGraph = feedLd["@graph"] as Record<string, unknown>[];
    const feedPage = feedGraph.find((node) => node["@type"] === "WebPage");
    const mainEntity = feedPage?.mainEntity as Record<string, unknown> | undefined;
    expect(mainEntity?.["@type"]).toBe("DataFeed");
  });
});
