import { expect, it } from "bun:test";
import { freshDb } from "@boguan/database/testing";
import { posts, tags, postTags } from "@boguan/database/ops";
import { postsByTag, tagBySlug } from "@boguan/database/web-read";
import { curateTags } from "./tags";
import { canonicalTagSlug } from "@boguan/domain";
import { seedDewuSource } from "../testing";

it("非标签的原型属性名不会被解释成映射", () => {
  expect(canonicalTagSlug("constructor")).toBe("constructor");
  expect(canonicalTagSlug("toString")).toBe("toString");
});

it("尚未清理且规范标签不存在时，旧标签仍可查询并生成规范目录", () => {
  const db = freshDb();
  const { company, source } = seedDewuSource(db);
  const post = db
    .insert(posts)
    .values({
      sourceId: source.id,
      companyId: company.id,
      canonicalUrl: "https://example.com/legacy",
      title: "机器学习",
      titleNorm: "机器学习",
      contentHash: "hash",
    })
    .returning()
    .get();
  const alias = db
    .insert(tags)
    .values({ slug: "ji-qi-xue-xi", name: "机器学习" })
    .returning()
    .get();
  db.insert(postTags).values({ postId: post.id, tagId: alias.id, origin: "source" }).run();
  expect(postsByTag(db, "machine-learning").total).toBe(1);
  expect(postsByTag(db, "ji-qi-xue-xi").total).toBe(1);
  expect(tagBySlug(db, "machine-learning")).toEqual({
    slug: "machine-learning",
    name: "机器学习",
    count: 1,
  });
});

it("归并别名保留人工关联、旧标签查询与幂等性，预演不写库", () => {
  const db = freshDb();
  const { company, source } = seedDewuSource(db);
  const post = db
    .insert(posts)
    .values({
      sourceId: source.id,
      companyId: company.id,
      canonicalUrl: "https://example.com/1",
      title: "React",
      titleNorm: "react",
      contentHash: "hash",
    })
    .returning()
    .get();
  const canonical = db.insert(tags).values({ slug: "react", name: "React" }).returning().get();
  const alias = db.insert(tags).values({ slug: "react-js", name: "React.js" }).returning().get();
  db.insert(postTags)
    .values([
      { postId: post.id, tagId: canonical.id, origin: "rule" },
      { postId: post.id, tagId: alias.id, origin: "manual" },
    ])
    .run();
  expect(curateTags(db, true)).toBe(1);
  expect(db.select().from(postTags).all()).toHaveLength(2);
  expect(curateTags(db)).toBe(1);
  expect(db.select().from(postTags).all()).toEqual([
    { postId: post.id, tagId: canonical.id, origin: "manual" },
  ]);
  expect(postsByTag(db, "react-js").total).toBe(1);
  expect(tagBySlug(db, "react-js")?.slug).toBe("react");
  expect(curateTags(db)).toBe(0);
});
