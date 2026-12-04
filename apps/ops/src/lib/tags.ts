import { TAG_MERGES, normalizeRawTag, canonicalTagName } from "@boguan/domain";
import type { Db } from "@boguan/database/ops";

export function curateTags(db: Db, dryRun = false): number {
  let merged = 0;
  const apply = db.$client.transaction(() => {
    for (const [slug, target] of Object.entries(TAG_MERGES)) {
      const from = db.$client.prepare("select id, name from tags where slug = ?").get(slug) as
        | { id: number; name: string }
        | undefined;
      if (!from) continue;
      let to = db.$client.prepare("select id from tags where slug = ?").get(target) as
        | { id: number }
        | undefined;
      merged += (
        db.$client.prepare("select count(*) as n from post_tags where tag_id = ?").get(from.id) as {
          n: number;
        }
      ).n;
      if (dryRun) continue;
      if (!to) {
        db.$client
          .prepare("insert into tags(slug,name) values (?,?)")
          .run(target, canonicalTagName(target, from.name));
        to = db.$client.prepare("select id from tags where slug = ?").get(target) as { id: number };
      }
      db.$client
        .prepare(`insert into post_tags(post_id,tag_id,origin) select post_id,?,origin from post_tags where tag_id = ?
        on conflict(post_id,tag_id) do update set origin = case when post_tags.origin = 'manual' or excluded.origin = 'manual' then 'manual' else post_tags.origin end`)
        .run(to.id, from.id);
      db.$client.prepare("delete from post_tags where tag_id = ?").run(from.id);
      db.$client.prepare("update tag_aliases set tag_id = ? where tag_id = ?").run(to.id, from.id);
      for (const raw of [slug, normalizeRawTag(from.name)])
        db.$client
          .prepare(
            "insert into tag_aliases(raw,tag_id,source) values (?,?,'manual') on conflict(raw) do update set tag_id=excluded.tag_id,source='manual'",
          )
          .run(raw, to.id);
    }
  });
  apply();
  return merged;
}
