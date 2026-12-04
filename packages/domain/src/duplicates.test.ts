import { describe, expect, it } from "bun:test";
import { sameArticle } from "./duplicates";

const summary =
  "本文以商家 AI 助手的巡检任务为贯穿案例，介绍如何构建业务 Benchmark，通过评测器校准和错误分析，同时推动评测体系完善与 Agent 能力提升，并借助图灵支撑持续回归与模型选型";
const first = {
  title: "《Agent评测白皮书》系列02：商家 AI 助手的评测与优化闭环实践",
  summary,
  publishedAt: "2026-11-17T00:00:00.000Z",
};

describe("跨渠道同文判定", () => {
  it("允许渠道更改栏目标题以及截短摘要", () => {
    expect(
      sameArticle(first, {
        ...first,
        title: "《Agent评测白皮书》业务实践篇：商家 AI 助手的评测与优化闭环实践",
        summary: summary + "，为上述方法的落地提供参考。",
      }),
    ).toBe(true);
  });
  it("同系列不同期即使摘要相同也不归并", () => {
    expect(sameArticle(first, { ...first, title: first.title.replace("02", "03") })).toBe(false);
  });
  it("相似标题、缺失时间、摘要不同或间隔过长不自动归并", () => {
    for (const changes of [
      { summary: "另一篇文章，讨论智能体工具调用的安全性与权限管理。" },
      { publishedAt: "2026-12-17T00:00:00.000Z" },
      { publishedAt: null },
    ])
      expect(sameArticle(first, { ...first, title: first.title + "（续）", ...changes })).toBe(
        false,
      );
  });
});
