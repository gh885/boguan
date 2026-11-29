import { sources } from "@boguan/database/crawler";

export type ListKind = "html" | "rss" | "json" | "sitemap";

export interface TagRef {
  raw: string;
  name?: string;
}

export interface ListItem {
  url: string;
  title?: string;
  publishedAtRaw?: string;
  summary?: string;
  author?: string;
  tags?: TagRef[];
  body?: string;
  hasCode?: boolean;
  coverUrl?: string;
}

export interface Detail {
  title?: string;
  publishedAtRaw?: string;
  author?: string;
  tags?: TagRef[];
  body?: string;
  hasCode?: boolean;
  coverUrl?: string;
}

export interface Candidate {
  readonly item: ListItem;
  readonly page: number;
}

export type CrawlMode = "incremental" | "backfill";

export interface CrawlOptions {
  mode: CrawlMode;
  maxPages: number;
  only?: string;
  force?: boolean;
  stopAfter?: number;
  log?: (message: string) => void;
}

export interface SourceReport {
  slug: string;
  name: string;
  status: "ok" | "partial" | "failed" | "skipped";
  inserted: number;
  updated: number;
  unchanged: number;
  failed: number;
  skipped: number;
  rejected: number;
  requests: number;
  notModified: number;
  pages: number;
  note?: string;
}

export const emptyReport = (source: Pick<SourceRow, "slug" | "name">): SourceReport => ({
  slug: source.slug,
  name: source.name,
  status: "ok",
  inserted: 0,
  updated: 0,
  unchanged: 0,
  failed: 0,
  skipped: 0,
  rejected: 0,
  requests: 0,
  notModified: 0,
  pages: 0,
});

export interface CrawlReport {
  jobId: number;
  mode: CrawlMode;
  sources: SourceReport[];
  duplicates: number;
  inserted: number;
  updated: number;
  failed: number;
  skipped: number;
  rejected: number;
  requests: number;
}

export type SourceRow = typeof sources.$inferSelect;

export interface KnownPost {
  id: number;
  title: string;
  summary: string;
  publishedAt: string | null;
  publishedYear: number | null;
  readingMinutes: number | null;
  hasCode: boolean | null;
  contentHash: string;
  hiddenReason: string | null;
}
