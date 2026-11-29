import { describe, expect, it } from "bun:test";
import { isIndexableCollection, MIN_POSTS_FOR_INDEX } from "./index";

describe("薄期门槛", () => {
  it("门槛是 3 篇，与薄标签页同一套思路", () => {
    expect(MIN_POSTS_FOR_INDEX).toBe(3);
    expect(isIndexableCollection(2)).toBe(false);
    expect(isIndexableCollection(3)).toBe(true);
  });
});
