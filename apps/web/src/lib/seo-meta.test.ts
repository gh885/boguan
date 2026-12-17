import { describe, expect, it } from "bun:test";
import { useTranslations } from "./i18n";
import {
  companiesMetaDescription,
  companyMetaDescription,
  companyMetaTitle,
  editionsMetaDescription,
  homeMetaDescription,
  pagedMetaDescription,
  tagMetaDescription,
  tagMetaTitle,
  tagsMetaDescription,
  yearMetaDescription,
  yearMetaTitle,
} from "./seo-meta";
import { canonicalPathname, canonicalUrl, localizedAbsoluteUrl, siteDisplayName } from "./site";

describe("规范 URL 归一化", () => {
  it("保留中英文根路径尾斜杠，其他路径剥离尾斜杠", () => {
    expect(canonicalPathname("/")).toBe("/");
    expect(canonicalPathname("/en")).toBe("/en/");
    expect(canonicalPathname("/en/")).toBe("/en/");
    expect(canonicalPathname("/companies/")).toBe("/companies");
    expect(canonicalPathname("/company/meituan/")).toBe("/company/meituan");
    expect(canonicalPathname("/en/company/meituan/")).toBe("/en/company/meituan");
    expect(canonicalPathname("//tag//ai///")).toBe("/tag/ai");
  });

  it("canonicalUrl 与 localizedAbsoluteUrl 输出完全一致", () => {
    expect(canonicalUrl("/company/meituan/")).toBe("https://boguan.org.cn/company/meituan");
    expect(localizedAbsoluteUrl("/company/meituan", "zh-CN")).toBe(
      "https://boguan.org.cn/company/meituan",
    );
    expect(localizedAbsoluteUrl("/", "zh-CN")).toBe("https://boguan.org.cn/");
    expect(localizedAbsoluteUrl("/", "en")).toBe("https://boguan.org.cn/en/");
    expect(localizedAbsoluteUrl("/tag/ai", "en")).toBe("https://boguan.org.cn/en/tag/ai");
  });
});

describe("动态 Meta Description 生成", () => {
  it("首页在中英文下注入真实数据量与主题，空数据时回退基础描述", () => {
    const tZh = useTranslations("zh-CN");
    const tEn = useTranslations("en");

    const zhRich = homeMetaDescription(tZh, "zh-CN", {
      companies: 7,
      posts: 2178,
      topics: ["前端", "后端", "人工智能"],
    });
    expect(zhRich).toContain("7");
    expect(zhRich).toContain("2,178");
    expect(zhRich).toContain("前端、后端、人工智能");

    const enRich = homeMetaDescription(tEn, "en", {
      companies: 7,
      posts: 2178,
      topics: ["AI", "Architecture"],
    });
    expect(enRich).toContain("2,178");
    expect(enRich).toContain("AI, Architecture");

    expect(homeMetaDescription(tZh, "zh-CN", { companies: 0, posts: 0, topics: [] })).toBe(
      tZh("meta.home.description"),
    );
  });

  it("公司页、标签页、年份页与目录页均按数据完整度分级生成描述", () => {
    const tZh = useTranslations("zh-CN");

    const companyDesc = companyMetaDescription(tZh, "zh-CN", {
      name: "美团",
      count: 367,
      years: [{ year: 2026 }, { year: 2018 }],
      topics: ["人工智能", "后端", "算法"],
    });
    expect(companyDesc).toContain("367");
    expect(companyDesc).toContain("2018–2026");
    expect(companyDesc).toContain("人工智能、后端、算法");

    const companyMinimal = companyMetaDescription(tZh, "zh-CN", {
      name: "美团",
      count: 5,
      years: [],
      topics: [],
    });
    expect(companyMinimal).toContain("5");

    const tagDesc = tagMetaDescription(tZh, "zh-CN", {
      name: "架构",
      count: 176,
      group: "架构与稳定性",
      companies: ["美团", "字节跳动"],
    });
    expect(tagDesc).toContain("176");
    expect(tagDesc).toContain("架构与稳定性");
    expect(tagDesc).toContain("美团、字节跳动");

    const yearDesc = yearMetaDescription(tZh, "zh-CN", {
      year: 2026,
      count: 138,
      companies: ["vivo", "字节跳动"],
      topics: ["人工智能", "前端"],
    });
    expect(yearDesc).toContain("2026");
    expect(yearDesc).toContain("138");
    expect(yearDesc).toContain("vivo、字节跳动");

    expect(
      companiesMetaDescription(tZh, "zh-CN", {
        companies: 7,
        posts: 2178,
        topCompanies: ["vivo", "字节跳动"],
      }),
    ).toContain("2,178");

    expect(tagsMetaDescription(tZh, "zh-CN", { tags: 132 })).toContain("132");
    expect(editionsMetaDescription(tZh, "zh-CN", { issues: 48, posts: 2178 })).toContain("48");
  });

  it("品牌名随语言切换，标题注入篇数，分页描述嵌入当页代表文章标题", () => {
    const tZh = useTranslations("zh-CN");
    const tEn = useTranslations("en");

    expect(siteDisplayName("zh-CN")).toBe("博观");
    expect(siteDisplayName("en")).toBe("Boguan");

    expect(companyMetaTitle(tZh, "zh-CN", "美团", 367)).toBe("美团技术团队博客（367 篇）");
    expect(companyMetaTitle(tEn, "en", "Meituan", 367)).toBe("Meituan Tech Blog (367 Posts)");
    expect(tagMetaTitle(tEn, "en", "NSQ", 12)).toBe("NSQ Engineering Articles (12)");
    expect(yearMetaTitle(tZh, "zh-CN", 2026, 138)).toBe("2026 年工程博客归档（138 篇）");

    const pagedZh = pagedMetaDescription(tZh, "zh-CN", {
      baseTitle: "字节跳动技术团队博客",
      page: 17,
      itemTitles: ["多级缓存架构实践", "分布式事务在订单系统的落地"],
      fallback: "回退描述",
    });
    expect(pagedZh).toContain("第 17 页");
    expect(pagedZh).toContain("《多级缓存架构实践》");
    expect(pagedZh).toContain("《分布式事务在订单系统的落地》");

    const pagedEn = pagedMetaDescription(tEn, "en", {
      baseTitle: "ByteDance Tech Team Blog",
      page: 2,
      itemTitles: [],
      fallback: "Fallback description.",
    });
    expect(pagedEn).toBe("Fallback description. (Page 2)");
  });
});
