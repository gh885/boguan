import type { Db } from "../connection";
import {
  editionNumber,
  canonicalTagSlug,
  canonicalTagName,
  isIndexableTag,
  TAG_MERGES,
} from "@boguan/domain";

function tagSlugs(slug: string): string[] {
  const canonical = canonicalTagSlug(slug);
  return [
    canonical,
    ...Object.keys(TAG_MERGES).filter((alias) => canonicalTagSlug(alias) === canonical),
  ];
}

interface ReadCache {
  version: number;
  entries: Map<string, unknown>;
}

const readCaches = new WeakMap<object, ReadCache>();

function memoized<T>(db: Db, key: string, compute: () => T): T {
  const client = db.$client;
  if (!client.readonly) return compute();
  let cache = readCaches.get(client);
  if (!cache) {
    cache = { version: -1, entries: new Map() };
    readCaches.set(client, cache);
  }
  const version = client.pragma("data_version", { simple: true }) as unknown as number;
  if (version !== cache.version) {
    cache.version = version;
    cache.entries.clear();
  }
  if (cache.entries.has(key)) return cache.entries.get(key) as T;
  const value = compute();
  if (cache.entries.size >= 8192) cache.entries.clear();
  cache.entries.set(key, value);
  return value;
}

function filterKey(filters: ListFilters): string {
  return JSON.stringify([
    filters.companySlug ?? null,
    filters.tagSlug ?? null,
    filters.year ?? null,
    filters.hasCode ?? null,
    filters.firstSeenFrom ?? null,
    filters.firstSeenTo ?? null,
  ]);
}

export interface PostCardTag {
  slug: string;
  name: string;
}

export interface PostCard {
  id: number;
  title: string;
  summary: string;
  url: string;
  author: string | null;
  publishedAt: string | null;
  publishedYear: number | null;
  lang: string;
  readingMinutes: number | null;
  hasCode: boolean | null;
  companySlug: string;
  companyName: string;
  companyNameEn: string | null;
  companyLogoUrl: string | null;
  tags: PostCardTag[];
}

export interface Paged<T> {
  items: T[];
  total: number;
}

export interface PageOptions {
  limit?: number;
  offset?: number;
}

export interface ListFilters {
  companySlug?: string;
  tagSlug?: string;
  year?: number;
  hasCode?: boolean;
  firstSeenFrom?: string;
  firstSeenTo?: string;
}

export const VISIBLE = "p.is_visible = 1 and p.duplicate_of_id is null";
const ORDER = "order by p.published_at desc, p.id desc";

export const CARD_COLUMNS = `p.id as id,
       p.title as title,
       p.summary as summary,
       p.canonical_url as url,
       p.author as author,
       p.published_at as publishedAt,
       p.published_year as publishedYear,
       p.lang as lang,
       p.reading_minutes as readingMinutes,
       p.has_code as hasCode,
       c.slug as companySlug,
       c.name as companyName,
       c.name_en as companyNameEn,
       c.logo_url as companyLogoUrl`;

const FROM = "from posts p join companies c on c.id = p.company_id";

function fromFor(filters: ListFilters): string {
  return filters.companySlug ? FROM : "from posts p";
}

export function page(options: PageOptions): { limit: number; offset: number } {
  return {
    limit: Math.max(1, Math.min(options.limit ?? 20, 100)),
    offset: Math.max(0, options.offset ?? 0),
  };
}

export function filterSql(filters: ListFilters): { where: string; params: (string | number)[] } {
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (filters.companySlug) {
    clauses.push("c.slug = ?");
    params.push(filters.companySlug);
  }
  if (filters.tagSlug) {
    const slugs = tagSlugs(filters.tagSlug);
    clauses.push(`p.id in (
       select pt.post_id from post_tags pt join tags t on t.id = pt.tag_id
       where t.slug in (${slugs.map(() => "?").join(",")})
     )`);
    params.push(...slugs);
  }
  if (filters.year !== undefined) {
    clauses.push("p.published_year = ?");
    params.push(filters.year);
  }
  if (filters.hasCode !== undefined) {
    clauses.push("p.has_code = ?");
    params.push(filters.hasCode ? 1 : 0);
  }
  if (filters.firstSeenFrom) {
    clauses.push("p.first_seen_at >= ?");
    params.push(filters.firstSeenFrom);
  }
  if (filters.firstSeenTo) {
    clauses.push("p.first_seen_at < ?");
    params.push(filters.firstSeenTo);
  }

  return {
    where: clauses.length > 0 ? `and ${clauses.join(" and ")}` : "",
    params,
  };
}

export function attachPostTags(rows: Omit<PostCard, "tags">[], db: Db): PostCard[] {
  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => "?").join(",");
  const tagRows = db.$client
    .prepare(
      `select pt.post_id as postId, t.slug as slug, t.name as name
       from post_tags pt join tags t on t.id = pt.tag_id
       where pt.post_id in (${placeholders})
       order by t.name asc`,
    )
    .all(...ids) as { postId: number; slug: string; name: string }[];

  const tagsByPost = new Map<number, PostCardTag[]>();
  const seenByPost = new Map<number, Set<string>>();
  for (const tag of tagRows) {
    const slug = canonicalTagSlug(tag.slug);
    const seen = seenByPost.get(tag.postId) ?? new Set<string>();
    if (seen.has(slug)) continue;
    seen.add(slug);
    seenByPost.set(tag.postId, seen);
    const list = tagsByPost.get(tag.postId) ?? [];
    list.push({ slug, name: canonicalTagName(slug, tag.name) });
    tagsByPost.set(tag.postId, list);
  }

  return rows.map((row) => ({
    ...row,
    hasCode: row.hasCode === null ? null : Boolean(row.hasCode),
    tags: tagsByPost.get(row.id) ?? [],
  }));
}

export function countPosts(db: Db, filters: ListFilters = {}): number {
  return memoized(db, `count:${filterKey(filters)}`, () => {
    const { where, params } = filterSql(filters);
    return (
      db.$client
        .prepare(`select count(*) as n ${fromFor(filters)} where ${VISIBLE} ${where}`)
        .get(...params) as { n: number }
    ).n;
  });
}

export function listPosts(
  db: Db,
  filters: ListFilters = {},
  options: PageOptions = {},
): Paged<PostCard> {
  const { limit, offset } = page(options);
  return memoized(db, `list:${filterKey(filters)}:${limit}:${offset}`, () => {
    const { where, params } = filterSql(filters);
    const total = countPosts(db, filters);
    const rows = db.$client
      .prepare(`select ${CARD_COLUMNS} ${FROM} where ${VISIBLE} ${where} ${ORDER} limit ? offset ?`)
      .all(...params, limit, offset) as Omit<PostCard, "tags">[];
    return { items: attachPostTags(rows, db), total };
  });
}

export function latestPosts(db: Db, options: PageOptions = {}): Paged<PostCard> {
  return listPosts(db, {}, options);
}

export function postsByEdition(
  db: Db,
  range: { startIso: string; endIso: string },
  options: PageOptions = {},
): Paged<PostCard> {
  return listPosts(db, { firstSeenFrom: range.startIso, firstSeenTo: range.endIso }, options);
}

export interface EditionSummary {
  number: number;
  day: string;
  count: number;
}

const EDITION_DAY_SQL = "+8 hours";

export function editionSummaries(db: Db): EditionSummary[] {
  return memoized(db, "editionSummaries", () => {
    const rows = db.$client
      .prepare(
        `select date(p.first_seen_at, '${EDITION_DAY_SQL}') as day, count(*) as count
       from posts p
       where ${VISIBLE}
       group by day
       order by day desc`,
      )
      .all() as { day: string | null; count: number }[];

    return rows.flatMap((row) => {
      const number = row.day === null ? null : editionNumber(row.day);
      return row.day !== null && number !== null && number >= 1
        ? [{ number, day: row.day, count: row.count }]
        : [];
    });
  });
}

export function postsByCompany(
  db: Db,
  companySlug: string,
  options: PageOptions = {},
): Paged<PostCard> {
  return listPosts(db, { companySlug }, options);
}

export function postsByTag(db: Db, tagSlug: string, options: PageOptions = {}): Paged<PostCard> {
  return listPosts(db, { tagSlug }, options);
}

export function postsByYear(db: Db, year: number, options: PageOptions = {}): Paged<PostCard> {
  return listPosts(db, { year }, options);
}

export function postYears(db: Db): { year: number; count: number }[] {
  return memoized(
    db,
    "postYears",
    () =>
      db.$client
        .prepare(
          `select p.published_year as year, count(*) as count
       from posts p
       where ${VISIBLE} and p.published_year is not null
       group by p.published_year
       order by p.published_year desc`,
        )
        .all() as { year: number; count: number }[],
  );
}

export interface CompanyCard {
  slug: string;
  name: string;
  nameEn: string | null;
  homepage: string | null;
  logoUrl: string | null;
  count: number;
}

export function companyCards(db: Db): CompanyCard[] {
  return memoized(
    db,
    "companyCards",
    () =>
      db.$client
        .prepare(
          `select c.slug as slug,
              c.name as name,
              c.name_en as nameEn,
              c.homepage as homepage,
              c.logo_url as logoUrl,
              coalesce(x.count, 0) as count
       from companies c
       left join (
         select p.company_id as companyId, count(*) as count
         from posts p
         where ${VISIBLE}
         group by p.company_id
       ) x on x.companyId = c.id
       order by count desc, c.name asc`,
        )
        .all() as CompanyCard[],
  );
}

export function companyBySlug(db: Db, slug: string): CompanyCard | null {
  return memoized(db, `companyBySlug:${JSON.stringify(slug)}`, () => {
    const row = db.$client
      .prepare(
        `select c.slug as slug,
              c.name as name,
              c.name_en as nameEn,
              c.homepage as homepage,
              c.logo_url as logoUrl,
              count(p.id) as count
       from companies c
       left join posts p on p.company_id = c.id and ${VISIBLE}
       where c.slug = ?
       group by c.id`,
      )
      .get(slug) as CompanyCard | undefined;
    return row ?? null;
  });
}

export interface SourceCoverage {
  name: string;
  metadataOnly: boolean;
  lastSuccessfulAt: string | null;
  enabled: boolean;
  blocked: boolean;
}

export function companySources(db: Db, companySlug: string): SourceCoverage[] {
  return memoized(db, `companySources:${JSON.stringify(companySlug)}`, () => {
    const rows = db.$client
      .prepare(`select s.name, s.adapter, s.enabled, s.blocked_at as blockedAt,
    (select max(r.finished_at) from crawl_runs r where r.source_id = s.id and r.status = 'ok') as lastSuccessfulAt
    from sources s join companies c on c.id = s.company_id where c.slug = ? order by s.priority, s.id`)
      .all(companySlug) as {
      name: string;
      adapter: string;
      enabled: number;
      blockedAt: string | null;
      lastSuccessfulAt: string | null;
    }[];
    return rows.map((row) => ({
      name: row.name,
      metadataOnly: row.adapter === "juejin",
      lastSuccessfulAt: row.lastSuccessfulAt,
      enabled: Boolean(row.enabled),
      blocked: row.blockedAt !== null,
    }));
  });
}

export interface TagCard {
  slug: string;
  name: string;
  count: number;
}

export function tagIndex(db: Db): TagCard[] {
  return memoized(db, "tagIndex", () => {
    const aliases = Object.entries(TAG_MERGES);
    const canonical = `case t.slug ${aliases.map(() => "when ? then ?").join(" ")} else t.slug end`;
    const rows = db.$client
      .prepare(`select ${canonical} as slug, min(t.name) as name, count(distinct p.id) as count
    from tags t join post_tags pt on pt.tag_id = t.id
    join posts p on p.id = pt.post_id and ${VISIBLE}
    group by 1 order by count desc, name asc`)
      .all(...aliases.flat()) as TagCard[];
    return rows.map((row) => ({ ...row, name: canonicalTagName(row.slug, row.name) }));
  });
}

export function tagBySlug(db: Db, slug: string): TagCard | null {
  return memoized(db, `tagBySlug:${JSON.stringify(slug)}`, () => {
    const canonical = canonicalTagSlug(slug);
    const slugs = tagSlugs(slug);
    const row = db.$client
      .prepare(
        `select min(t.name) as name, count(distinct p.id) as count
       from tags t join post_tags pt on pt.tag_id = t.id
       join posts p on p.id = pt.post_id and ${VISIBLE}
       where t.slug in (${slugs.map(() => "?").join(",")})`,
      )
      .get(...slugs) as { name: string | null; count: number } | undefined;
    if (!row || row.name === null) return null;
    return {
      slug: canonical,
      name: canonicalTagName(canonical, row.name),
      count: row.count,
    };
  });
}

export function companyTopTags(db: Db, companySlug: string, limit = 10): TagCard[] {
  return memoized(db, `companyTopTags:${JSON.stringify([companySlug, limit])}`, () => {
    const aliases = Object.entries(TAG_MERGES);
    const canonical = `case t.slug ${aliases.map(() => "when ? then ?").join(" ")} else t.slug end`;
    const rows = db.$client
      .prepare(
        `select ${canonical} as slug, min(t.name) as name, count(distinct p.id) as count
       from post_tags pt
       join tags t on t.id = pt.tag_id
       join posts p on p.id = pt.post_id
       join companies c on c.id = p.company_id
       where ${VISIBLE} and c.slug = ?
       group by 1
       order by count desc, name asc
       limit ?`,
      )
      .all(...aliases.flat(), companySlug, limit) as TagCard[];
    return rows.map((row) => ({ ...row, name: canonicalTagName(row.slug, row.name) }));
  });
}

export function companiesByTag(db: Db, tagSlug: string, limit = 12): CompanyCard[] {
  return memoized(db, `companiesByTag:${JSON.stringify([tagSlug, limit])}`, () => {
    const slugs = tagSlugs(tagSlug);
    return db.$client
      .prepare(
        `select c.slug as slug,
              c.name as name,
              c.name_en as nameEn,
              c.homepage as homepage,
              c.logo_url as logoUrl,
              count(p.id) as count
       from post_tags pt
       join tags t on t.id = pt.tag_id
       join posts p on p.id = pt.post_id
       join companies c on c.id = p.company_id
       where ${VISIBLE} and t.slug in (${slugs.map(() => "?").join(",")})
       group by c.id
       order by count(p.id) desc, c.name asc
       limit ?`,
      )
      .all(...slugs, limit) as CompanyCard[];
  });
}

export function postYearsByFilters(
  db: Db,
  filters: ListFilters = {},
): { year: number; count: number }[] {
  return memoized(db, `postYearsByFilters:${filterKey(filters)}`, () => {
    const { where, params } = filterSql(filters);
    return db.$client
      .prepare(
        `select p.published_year as year, count(*) as count
       ${fromFor(filters)}
       where ${VISIBLE} ${where} and p.published_year is not null
       group by p.published_year
       order by p.published_year desc`,
      )
      .all(...params) as { year: number; count: number }[];
  });
}

export function topTags(db: Db, limit = 12): TagCard[] {
  return memoized(db, `topTags:${limit}`, () => tagIndex(db).slice(0, limit));
}

export function topTagsByYear(db: Db, year: number, limit = 8): TagCard[] {
  return memoized(db, `topTagsByYear:${JSON.stringify([year, limit])}`, () => {
    const aliases = Object.entries(TAG_MERGES);
    const canonical = `case t.slug ${aliases.map(() => "when ? then ?").join(" ")} else t.slug end`;
    const rows = db.$client
      .prepare(
        `select ${canonical} as slug, min(t.name) as name, count(distinct p.id) as count
       from tags t
       join post_tags pt on pt.tag_id = t.id
       join posts p on p.id = pt.post_id
       where ${VISIBLE} and p.published_year = ?
       group by 1
       order by count desc, name asc
       limit ?`,
      )
      .all(...aliases.flat(), year, limit) as TagCard[];
    return rows.map((row) => ({ ...row, name: canonicalTagName(row.slug, row.name) }));
  });
}

export function topCompaniesByYear(db: Db, year: number, limit = 6): CompanyCard[] {
  return memoized(
    db,
    `topCompaniesByYear:${JSON.stringify([year, limit])}`,
    () =>
      db.$client
        .prepare(
          `select c.slug as slug,
              c.name as name,
              c.name_en as nameEn,
              c.homepage as homepage,
              c.logo_url as logoUrl,
              count(p.id) as count
       from companies c
       join posts p on p.company_id = c.id
       where ${VISIBLE} and p.published_year = ?
       group by c.id
       order by count(p.id) desc, c.name asc
       limit ?`,
        )
        .all(year, limit) as CompanyCard[],
  );
}

export interface SiteStats {
  posts: number;
  companies: number;
  tags: number;
  years: number;
}

export function siteStats(db: Db): SiteStats {
  return memoized(db, "siteStats", () => {
    const row = db.$client
      .prepare(
        `select count(*) as posts,
              count(distinct p.company_id) as companies,
              count(distinct p.published_year) as years
       from posts p
       where ${VISIBLE}`,
      )
      .get() as { posts: number; companies: number; years: number };
    const tags = (
      db.$client
        .prepare(
          `select count(distinct pt.tag_id) as n
         from post_tags pt join posts p on p.id = pt.post_id
         where ${VISIBLE}`,
        )
        .get() as { n: number }
    ).n;
    return { posts: row.posts, companies: row.companies, tags, years: row.years };
  });
}

export interface SiteFreshness {
  latestActivityAt: string | null;
  companyLastMod: Record<string, string>;
  tagLastMod: Record<string, string>;
  yearLastMod: Record<number, string>;
}

export function siteFreshness(db: Db): SiteFreshness {
  return memoized(db, "siteFreshness", () => {
    const latestRow = db.$client
      .prepare(
        `select max(coalesce(p.published_at, p.first_seen_at)) as latestPublished,
              max(p.first_seen_at) as latestSeen
       from posts p
       where ${VISIBLE}`,
      )
      .get() as { latestPublished: string | null; latestSeen: string | null };
    const latestActivityAt =
      latestRow.latestSeen && latestRow.latestPublished
        ? latestRow.latestSeen > latestRow.latestPublished
          ? latestRow.latestSeen
          : latestRow.latestPublished
        : (latestRow.latestSeen ?? latestRow.latestPublished ?? null);

    const companyRows = db.$client
      .prepare(
        `select c.slug as slug, max(coalesce(p.published_at, p.first_seen_at)) as lastMod
       from posts p join companies c on c.id = p.company_id
       where ${VISIBLE}
       group by c.id`,
      )
      .all() as { slug: string; lastMod: string | null }[];
    const companyLastMod: Record<string, string> = {};
    for (const row of companyRows) {
      if (row.lastMod) companyLastMod[row.slug] = row.lastMod;
    }

    const aliases = Object.entries(TAG_MERGES);
    const canonical = `case t.slug ${aliases.map(() => "when ? then ?").join(" ")} else t.slug end`;
    const tagRows = db.$client
      .prepare(
        `select ${canonical} as slug, max(coalesce(p.published_at, p.first_seen_at)) as lastMod
       from tags t
       join post_tags pt on pt.tag_id = t.id
       join posts p on p.id = pt.post_id
       where ${VISIBLE}
       group by 1`,
      )
      .all(...aliases.flat()) as { slug: string; lastMod: string | null }[];
    const tagLastMod: Record<string, string> = {};
    for (const row of tagRows) {
      if (row.lastMod) tagLastMod[row.slug] = row.lastMod;
    }

    const yearRows = db.$client
      .prepare(
        `select p.published_year as year, max(coalesce(p.published_at, p.first_seen_at)) as lastMod
       from posts p
       where ${VISIBLE} and p.published_year is not null
       group by p.published_year`,
      )
      .all() as { year: number; lastMod: string | null }[];
    const yearLastMod: Record<number, string> = {};
    for (const row of yearRows) {
      if (row.lastMod) yearLastMod[row.year] = row.lastMod;
    }

    return { latestActivityAt, companyLastMod, tagLastMod, yearLastMod };
  });
}

export function indexableTagSlugs(db: Db): ReadonlySet<string> {
  return memoized(db, "indexableTagSlugs", () => {
    const slugs = new Set<string>();
    for (const tag of tagIndex(db)) {
      if (isIndexableTag(tag.slug, tag.count)) slugs.add(tag.slug);
    }
    return slugs;
  });
}
