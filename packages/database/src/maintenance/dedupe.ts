import { eq } from "drizzle-orm";
import { sameArticle } from "@boguan/domain";
import type { Db } from "../connection";
import { posts } from "../schema";
import { VISIBLE } from "../queries/posts";

interface DedupeRow {
  id: number;
  sourceId: number;
  companyId: number;
  title: string;
  summary: string;
  publishedAt: string | null;
}

export function dedupe(db: Db, log: (message: string) => void = () => {}, dryRun = false): number {
  const rows = db.$client
    .prepare(`select p.id, p.source_id as sourceId, p.company_id as companyId,
    p.title, p.summary, p.published_at as publishedAt
    from posts p join sources s on s.id = p.source_id
    where ${VISIBLE}
    order by p.company_id, s.priority, p.id`)
    .all() as DedupeRow[];
  let marked = 0;
  const winners = new Map<number, DedupeRow[]>();
  const apply = db.$client.transaction(() => {
    for (const row of rows) {
      const candidates = winners.get(row.companyId) ?? [];
      const winner = candidates.find(
        (candidate) => candidate.sourceId !== row.sourceId && sameArticle(candidate, row),
      );
      if (winner) {
        log(`同文：${row.title} → ${winner.title} (${row.id} → ${winner.id})`);
        if (!dryRun)
          db.update(posts).set({ duplicateOfId: winner.id }).where(eq(posts.id, row.id)).run();
        marked += 1;
      } else {
        candidates.push(row);
        winners.set(row.companyId, candidates);
      }
    }
  });
  apply();
  if (marked > 0) log(`跨源去重：${marked} 条${dryRun ? "待判" : "判为"}重复`);
  return marked;
}
