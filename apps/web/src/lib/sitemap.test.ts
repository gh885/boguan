import { describe, expect, it } from "bun:test";
import { renderSitemapIndexXml, renderSitemapXml } from "./sitemap";

describe("精准多语言 Sitemap 渲染", () => {
  it("输出规范无尾斜杠 URL、精确 lastmod 与对称 x-default hreflang", () => {
    const xml = renderSitemapXml([
      {
        path: "/",
        lastmod: "2026-11-29T10:27:26.823Z",
        changefreq: "daily",
        priority: "1.0",
      },
      {
        path: "/company/meituan",
        lastmod: "2026-11-26T02:43:51.000Z",
        changefreq: "daily",
        priority: "0.8",
      },
      {
        path: "/edition/48",
        lastmod: "2026-12-17",
        changefreq: "weekly",
        priority: "0.7",
      },
    ]);

    expect(xml).toContain("<loc>https://boguan.org.cn/</loc>");
    expect(xml).toContain("<loc>https://boguan.org.cn/en/</loc>");
    expect(xml).toContain("<loc>https://boguan.org.cn/company/meituan</loc>");
    expect(xml).toContain("<loc>https://boguan.org.cn/en/company/meituan</loc>");
    expect(xml).not.toContain("/company/meituan/</loc>");
    expect(xml).toContain("<lastmod>2026-11-29T10:27:26.823Z</lastmod>");
    expect(xml).toContain("<lastmod>2026-12-17</lastmod>");
    expect(xml).toContain(
      '<xhtml:link rel="alternate" hreflang="x-default" href="https://boguan.org.cn/company/meituan"/>',
    );
    expect(xml).toContain("<priority>1.0</priority>");
  });

  it("sitemap-index.xml 包含 sitemap-0.xml 与 lastmod", () => {
    const indexXml = renderSitemapIndexXml("2026-11-29T10:27:26.823Z");
    expect(indexXml).toContain("<loc>https://boguan.org.cn/sitemap-0.xml</loc>");
    expect(indexXml).toContain("<lastmod>2026-11-29T10:27:26.823Z</lastmod>");
  });
});
