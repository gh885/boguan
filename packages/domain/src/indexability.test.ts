import { describe, expect, it } from "bun:test";
import { isIndexableCollection, isIndexableTag, MIN_POSTS_FOR_INDEX } from "./index";

describe("薄期与标签索引门槛", () => {
  it("门槛是 3 篇，与薄标签页同一套思路", () => {
    expect(MIN_POSTS_FOR_INDEX).toBe(3);
    expect(isIndexableCollection(2)).toBe(false);
    expect(isIndexableCollection(3)).toBe(true);
  });

  it("isIndexableTag 同时要求篇数达标且为技术标签", () => {
    expect(isIndexableTag("architecture", 3)).toBe(true);
    expect(isIndexableTag("jia-gou", 5)).toBe(true);
    expect(isIndexableTag("architecture", 2)).toBe(false);
    expect(isIndexableTag("you-zan", 20)).toBe(false);
    expect(isIndexableTag("team-introduction", 10)).toBe(false);
    expect(isIndexableTag("google", 8)).toBe(false);
  });
});
