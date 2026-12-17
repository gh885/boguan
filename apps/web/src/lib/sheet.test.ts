import { expect, it } from "bun:test";
import { isSearchHref, searchHref } from "./sheet";

it("isSearchHref 仅识别中英文搜索页链接", () => {
  expect(isSearchHref(searchHref("zh-CN", { has_code: true }))).toBe(true);
  expect(isSearchHref(searchHref("en", { company: "meituan", tag: "ai" }))).toBe(true);
  expect(isSearchHref("/search")).toBe(true);
  expect(isSearchHref("/en/search/")).toBe(true);
  expect(isSearchHref("/company/meituan")).toBe(false);
  expect(isSearchHref("/en/tag/ai")).toBe(false);
  expect(isSearchHref("/search-archive")).toBe(false);
  expect(isSearchHref(undefined)).toBe(false);
});
