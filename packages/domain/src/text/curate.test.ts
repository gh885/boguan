import { describe, expect, it } from "bun:test";
import { stripSiteSuffix } from "../index";

describe("stripSiteSuffix", () => {
  const brands = ["美团", "快手", "vivo", "字节跳动"];

  it("尾段只剩品牌名（含技术团队等装饰词）时剥掉", () => {
    expect(stripSiteSuffix("实践分享｜美团技术团队", brands)).toBe("实践分享");
    expect(stripSiteSuffix("实践分享 | vivo互联网技术", brands)).toBe("实践分享");
    expect(stripSiteSuffix("实践分享｜快手技术！", brands)).toBe("实践分享");
    expect(stripSiteSuffix("实践分享｜字节跳动", brands)).toBe("实践分享");
  });

  it("尾段虽含品牌名但有实质内容时保留整题", () => {
    expect(stripSiteSuffix("征集令｜快手探索者LLM-Rec挑战赛正式发布！", brands)).toBe(
      "征集令｜快手探索者LLM-Rec挑战赛正式发布！",
    );
    expect(
      stripSiteSuffix("免费报名｜生成式推荐技术如何演进？快手技术沙龙第四期开启！", brands),
    ).toBe("免费报名｜生成式推荐技术如何演进？快手技术沙龙第四期开启！");
    expect(stripSiteSuffix("一文搞懂 | 大模型为什么出现幻觉？", brands)).toBe(
      "一文搞懂 | 大模型为什么出现幻觉？",
    );
  });

  it("没有分隔符或尾段剥完还有实词，都不动", () => {
    expect(stripSiteSuffix("纯标题", brands)).toBe("纯标题");
    expect(stripSiteSuffix("外卖调度实践｜美团外卖架构", brands)).toBe(
      "外卖调度实践｜美团外卖架构",
    );
  });
});
