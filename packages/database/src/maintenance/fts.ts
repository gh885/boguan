import { segment } from "@boguan/search";
import type { Db } from "../connection";

type Statement = {
  run: (...params: unknown[]) => unknown;
};

const ftsStatements = new WeakMap<object, { del: Statement; ins: Statement }>();

function statementsOf(db: Db): { del: Statement; ins: Statement } {
  const existing = ftsStatements.get(db.$client);
  if (existing) return existing;
  const created = {
    del: db.$client.prepare("delete from posts_fts where rowid = ?") as unknown as Statement,
    ins: db.$client.prepare(
      "insert into posts_fts (rowid, title_tokens, body_tokens) values (?, ?, ?)",
    ) as unknown as Statement,
  };
  ftsStatements.set(db.$client, created);
  return created;
}

export function deletePostFts(db: Db, postId: number): void {
  statementsOf(db).del.run(postId);
}

function insertPostFts(db: Db, postId: number, title: string, body: string): void {
  statementsOf(db).ins.run(postId, segment(title), segment(body));
}

export function upsertPostFts(db: Db, postId: number, title: string, body: string): void {
  deletePostFts(db, postId);
  insertPostFts(db, postId, title, body);
}

export function postIds(db: Db): number[] {
  return (db.$client.prepare("select id from posts").all() as { id: number }[]).map(
    (row) => row.id,
  );
}

export interface FtsReport {
  missing: number[];
  orphan: number[];
}

export function checkFts(db: Db): FtsReport {
  const indexed = new Set(
    (db.$client.prepare("select rowid as id from posts_fts").all() as { id: number }[]).map(
      (row) => row.id,
    ),
  );
  const posts = new Set(postIds(db));

  const report: FtsReport = { missing: [], orphan: [] };
  for (const id of posts) if (!indexed.has(id)) report.missing.push(id);
  for (const id of indexed) if (!posts.has(id)) report.orphan.push(id);

  report.missing.sort((a, b) => a - b);
  report.orphan.sort((a, b) => a - b);
  return report;
}

export function rebuildAllPostFts(db: Db, loadBody: (postId: number) => string | null): number {
  const rows = db.$client.prepare("select id, title from posts").all() as {
    id: number;
    title: string;
  }[];

  const run = db.$client.transaction(() => {
    db.$client.prepare("delete from posts_fts").run();
    for (const row of rows) {
      const body = loadBody(row.id) ?? "";
      insertPostFts(db, row.id, row.title, body);
    }
    return rows.length;
  });

  return run();
}
