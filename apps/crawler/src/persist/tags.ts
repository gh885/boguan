import { and, eq, ne } from "drizzle-orm";
import { ruleTags } from "@boguan/catalog";
import { normalizeRawTag, slugify } from "@boguan/domain";
import { tagAliases, tags, postTags, type Db } from "@boguan/database/crawler";
import type { NormalizedPost } from "../content/normalize";
import type { TagRef } from "../core/model";

interface TagRecord {
  id: number;
  slug: string;
}

export interface ResolvedTag extends TagRecord {
  origin: "source" | "rule";
}

export class TagResolver {
  private aliases = new Map<string, TagRecord | null>();
  private byName = new Map<string, TagRecord>();

  constructor(private readonly db: Db) {}

  resolve(refs: TagRef[], unmapped: Set<string>): ResolvedTag[] {
    const resolved: ResolvedTag[] = [];
    const seen = new Set<number>();
    const push = (record: TagRecord) => {
      if (seen.has(record.id)) return;
      seen.add(record.id);
      resolved.push({ ...record, origin: "source" });
    };

    for (const ref of refs) {
      const raw = normalizeRawTag(ref.raw);
      if (!raw) continue;

      const alias = this.aliasFor(raw);
      if (alias) {
        push(alias);
        continue;
      }

      let known = ref.name ? this.byName.get(ref.name) : undefined;
      if (!known && ref.name) {
        known =
          this.db
            .select({ id: tags.id, slug: tags.slug })
            .from(tags)
            .where(eq(tags.name, ref.name))
            .get() ?? undefined;
        if (known) this.byName.set(ref.name, known);
      }
      if (known) {
        this.db
          .insert(tagAliases)
          .values({ raw, tagId: known.id, source: "auto" })
          .onConflictDoUpdate({ target: tagAliases.raw, set: { tagId: known.id } })
          .run();
        this.aliases.set(raw, known);
        push(known);
        continue;
      }

      const slug = slugify(ref.raw) ?? (ref.name ? slugify(ref.name) : null);
      if (!ref.name || !slug) {
        unmapped.add(raw);
        continue;
      }

      const tag = this.db
        .insert(tags)
        .values({ slug, name: ref.name })
        .onConflictDoUpdate({ target: tags.slug, set: { name: ref.name } })
        .returning()
        .get();
      this.db
        .insert(tagAliases)
        .values({ raw, tagId: tag.id, source: "auto" })
        .onConflictDoUpdate({ target: tagAliases.raw, set: { tagId: tag.id } })
        .run();
      const record = { id: tag.id, slug: tag.slug };
      this.aliases.set(raw, record);
      this.byName.set(ref.name, record);
      push(record);
    }

    return resolved;
  }

  private aliasFor(raw: string): TagRecord | null {
    const cached = this.aliases.get(raw);
    if (cached !== undefined) return cached;
    const row = this.db
      .select({ id: tags.id, slug: tags.slug })
      .from(tagAliases)
      .innerJoin(tags, eq(tags.id, tagAliases.tagId))
      .where(eq(tagAliases.raw, raw))
      .get();
    const record = row ?? null;
    this.aliases.set(raw, record);
    return record;
  }
}

export function writePostTags(
  db: Db,
  postId: number,
  resolved: ResolvedTag[],
  normalized: NormalizedPost,
): void {
  const final: ResolvedTag[] =
    resolved.length > 0
      ? resolved
      : ruleTags(normalized.title, normalized.summary, normalized.body).map((tag) => {
          const row = db
            .insert(tags)
            .values({ slug: tag.slug, name: tag.name })
            .onConflictDoUpdate({ target: tags.slug, set: { name: tag.name } })
            .returning()
            .get();
          return { id: row.id, slug: row.slug, origin: "rule" as const };
        });

  db.delete(postTags)
    .where(and(eq(postTags.postId, postId), ne(postTags.origin, "manual")))
    .run();

  if (final.length === 0) return;
  db.insert(postTags)
    .values(final.map((tag) => ({ postId, tagId: tag.id, origin: tag.origin })))
    .onConflictDoNothing()
    .run();
}
