import { expect, it } from "bun:test";
import { discoverySurface, isAutomatedUserAgent, parseProductMetric } from "./product-metrics";

it("指标只接受固定枚举，丢弃查询词、URL 与身份字段", () => {
  expect(
    parseProductMetric({
      event: "search",
      surface: "search",
      results: "zero",
      q: "private",
      url: "https://example.com/?secret=1",
      user: "identity",
    }),
  ).toEqual({ event: "search", surface: "search", results: "zero" });
  expect(parseProductMetric({ event: "search", surface: "search", results: "private" })).toBeNull();
  expect(parseProductMetric({ event: "outbound", surface: "private" })).toBeNull();
  expect(discoverySurface("/en/company/meituan")).toBe("company");
  expect(discoverySurface("/edition/35")).toBe("archive");
});

it("识别渲染型搜索引擎与自动化爬虫，不误伤普通浏览器", () => {
  expect(
    isAutomatedUserAgent(
      "Mozilla/5.0 (compatible; Baiduspider-render/2.0; +http://www.baidu.com/search/spider.html)",
    ),
  ).toBe(true);
  expect(
    isAutomatedUserAgent(
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ),
  ).toBe(true);
  expect(
    isAutomatedUserAgent(
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Reflectionbot/1.0; +https://example.com)",
    ),
  ).toBe(true);
  expect(
    isAutomatedUserAgent(
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0.0.0 Safari/537.36",
    ),
  ).toBe(true);
  expect(
    isAutomatedUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
    ),
  ).toBe(false);
  expect(isAutomatedUserAgent(null)).toBe(false);
});
