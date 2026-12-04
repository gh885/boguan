import { expect, it } from "bun:test";
import { discoverySurface, parseProductMetric } from "./product-metrics";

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
