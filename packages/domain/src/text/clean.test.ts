import { describe, expect, it } from "bun:test";
import {
  collapseWhitespace,
  decodeEntities,
  stripHtml,
  SUMMARY_MAX,
  truncateSummary,
} from "../index";

describe("文本归一", () => {
  it("解实体 + 去标签 + 折叠空白", () => {
    expect(stripHtml("<p>知识&amp;图谱</p><br/>　　第二段&hellip;</p>")).toBe("知识&图谱 第二段…");
    expect(decodeEntities("&#20013;&#x6587;")).toBe("中文");
    expect(decodeEntities("&ldquo;引号&rdquo; &trade; &mdash; &hellip;")).toBe("“引号” ™ — …");
    expect(decodeEntities("&zzzUnknown;")).toBe("&zzzUnknown;");
    expect(decodeEntities("R&D 与 Tom&Jerry")).toBe("R&D 与 Tom&Jerry");
    expect(collapseWhitespace("a\u3000b\u200bc\n")).toBe("a bc");
  });

  it("摘要不超过上限，且尽量在句末收口", () => {
    const long = "第一句话讲背景。".repeat(25);
    const summary = truncateSummary(long);
    expect(Array.from(summary).length).toBeLessThanOrEqual(SUMMARY_MAX);
    expect(summary.endsWith("。")).toBe(true);
  });

  it("短文本原样返回，超长硬切也不超过上限", () => {
    expect(truncateSummary("很短的一句话")).toBe("很短的一句话");
    const noPunctuation = "字".repeat(500);
    expect(Array.from(truncateSummary(noPunctuation)).length).toBe(SUMMARY_MAX);
  });

  it("按码点计数，emoji 不会让长度翻倍", () => {
    const text = "🚀".repeat(300);
    expect(Array.from(truncateSummary(text)).length).toBe(SUMMARY_MAX);
  });
});
