import { type Db, companies, crawlJobs, posts, sources } from "@boguan/database/ops";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "bun:test";
import * as schema from "@boguan/database/ops";
import { migrationsFolder } from "@boguan/database/ops";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function freshDb(dir: string): Db {
  const raw = new Database(join(dir, "boguan.db"));
  raw.pragma("foreign_keys = ON");
  const db = drizzle(raw, { schema });
  migrate(db, { migrationsFolder });

  const company = db
    .insert(companies)
    .values({ slug: "dewu", name: "得物", nameEn: "Dewu" })
    .returning()
    .get();
  const source = db
    .insert(sources)
    .values({
      companyId: company.id,
      slug: "dewu-tech",
      name: "得物技术团队",
      adapter: "dewu",
      listUrl: "https://tech.dewu.com/",
    })
    .returning()
    .get();
  db.insert(posts)
    .values({
      sourceId: source.id,
      companyId: company.id,
      canonicalUrl: "https://tech.dewu.com/article?id=1",
      title: "一次慢查的分析｜归因篇",
      titleNorm: "一次慢查的分析",
      summary: "摘要",
      contentHash: "hash-1",
      publishedAt: "2024-01-01T00:00:00.000Z",
      publishedYear: 2024,
    })
    .run();
  db.insert(crawlJobs).values({ mode: "incremental", status: "ok" }).run();
  return db;
}

function runCheck(args: string[], dir: string) {
  const proc = Bun.spawnSync(["bun", join(import.meta.dir, "check.ts"), ...args], {
    env: { ...process.env, BOGUAN_DB: join(dir, "boguan.db"), BOGUAN_BODIES: join(dir, "bodies") },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: proc.exitCode,
    output: `${new TextDecoder().decode(proc.stdout)}\n${new TextDecoder().decode(proc.stderr)}`,
  };
}

describe("check --strict", () => {
  it("最近批次 ok 时通过", () => {
    const dir = mkdtempSync(join(tmpdir(), "boguan-check-"));
    const db = freshDb(dir);
    try {
      const result = runCheck(["--fix", "--prune", "--strict"], dir);
      expect(result.code).toBe(0);
      expect(result.output).toContain("一切正常");
    } finally {
      db.$client.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("最近批次非 ok 时 --strict 失败，非 strict 不受影响", () => {
    const dir = mkdtempSync(join(tmpdir(), "boguan-check-"));
    const db = freshDb(dir);
    try {
      db.update(crawlJobs).set({ status: "partial" }).where(eq(crawlJobs.id, 1)).run();
      expect(runCheck(["--fix", "--prune", "--strict"], dir).code).toBe(1);
      const relaxed = runCheck(["--fix", "--prune"], dir);
      expect(relaxed.code).toBe(0);
      expect(relaxed.output).toContain("一切正常");
    } finally {
      db.$client.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
