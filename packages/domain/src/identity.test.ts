import { describe, expect, it } from "bun:test";
import { canonicalizeUrl, normalizeRawTag, normalizeRawTags, slugify, titleNorm } from "./index";

describe("canonicalizeUrl", () => {
  it("去掉追踪参数、锚点与末尾斜杠", () => {
    expect(
      canonicalizeUrl("https://tech.meituan.com/2026/10/29/x.html?utm_source=wx&from=timeline#top"),
    ).toBe("https://tech.meituan.com/2026/10/29/x.html");
  });

  it("相对链接按 base 补成绝对地址", () => {
    expect(canonicalizeUrl("/spark-app/", "https://tech.youzan.com/")).toBe(
      "https://tech.youzan.com/spark-app",
    );
  });

  it("保留有语义的 query，参数顺序归一", () => {
    expect(canonicalizeUrl("https://a.com/p?id=2&tab=1")).toBe("https://a.com/p?id=2&tab=1");
    expect(canonicalizeUrl("https://a.com/p?tab=1&id=2")).toBe("https://a.com/p?id=2&tab=1");
  });

  it("根路径的斜杠保留，非 http(s) 返回 null", () => {
    expect(canonicalizeUrl("https://a.com/")).toBe("https://a.com/");
    expect(canonicalizeUrl("mailto:hi@a.com")).toBeNull();
    expect(canonicalizeUrl("javascript:void(0)")).toBeNull();
  });

  it("不跨域改协议（http 不擅自升 https）", () => {
    expect(canonicalizeUrl("http://a.com/p")).toBe("http://a.com/p");
  });
});

describe("标题与标签归一", () => {
  it("标题归一吃掉标点、空格与全半角差异", () => {
    expect(titleNorm("如何在“不能出错”的系统里使用 AI Coding？")).toBe(
      titleNorm("如何在不能出错的系统里使用AI Coding"),
    );
  });

  it("slugify 只产出 ASCII，中文返回 null 交给人工", () => {
    expect(slugify("Big Data")).toBe("big-data");
    expect(slugify("C++")).toBe("c");
    expect(slugify("C++ 优化")).toBeNull();
    expect(slugify("大数据")).toBeNull();
  });

  it("源站标签归一后去重", () => {
    expect(normalizeRawTags(["Big Data", "#big data", "  ", "Big Data"])).toEqual(["big data"]);
    expect(normalizeRawTag("＃大数据")).toBe("大数据");
  });
});
