import { describe, expect, it } from "bun:test";
import { groupTags, tagGroupOf } from "./index";

describe("标签分组", () => {
  it("已知标签进对应组，未知标签落到其他", () => {
    expect(tagGroupOf("ai")).toBe("ai");
    expect(tagGroupOf("big-data")).toBe("data");
    expect(tagGroupOf("not-mapped-yet")).toBe("other");
  });

  it("空组不出现，组内保持输入顺序", () => {
    const groups = groupTags([
      { slug: "ai", name: "人工智能", count: 8 },
      { slug: "big-data", name: "大数据", count: 6 },
      { slug: "not-mapped-yet", name: "新标签", count: 1 },
    ]);
    expect(groups.map((group) => group.id)).toEqual(["ai", "data", "other"]);
    expect(groups[0]?.tags.map((tag) => tag.slug)).toEqual(["ai"]);
  });
});
