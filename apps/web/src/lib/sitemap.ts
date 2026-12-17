import {
  companyCards,
  editionSummaries,
  postYears,
  siteFreshness,
  tagIndex,
  type Db,
} from "@boguan/database/web-read";
import { isIndexableCollection, isIndexableTag } from "@boguan/domain";
import { defaultLocale, locales } from "./i18n/config";
import { localizedAbsoluteUrl, site } from "./site";

export type ChangeFreq = "daily" | "weekly" | "monthly";

export interface SitemapPathEntry {
  path: string;
  lastmod?: string | null;
  changefreq: ChangeFreq;
  priority: string;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function normalizeLastmod(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function collectSitemapEntries(
  db: Db,
  currentYear = new Date().getUTCFullYear(),
): SitemapPathEntry[] {
  const freshness = siteFreshness(db);
  const siteLastmod = freshness.latestActivityAt;
  const entries: SitemapPathEntry[] = [
    { path: "/", lastmod: siteLastmod, changefreq: "daily", priority: "1.0" },
    { path: "/companies", lastmod: siteLastmod, changefreq: "daily", priority: "0.9" },
    { path: "/tags", lastmod: siteLastmod, changefreq: "daily", priority: "0.9" },
    { path: "/editions", lastmod: siteLastmod, changefreq: "daily", priority: "0.8" },
    { path: "/feeds", lastmod: siteLastmod, changefreq: "monthly", priority: "0.4" },
  ];

  for (const company of companyCards(db)) {
    if (!isIndexableCollection(company.count)) continue;
    entries.push({
      path: `/company/${company.slug}`,
      lastmod: freshness.companyLastMod[company.slug] ?? siteLastmod,
      changefreq: "daily",
      priority: "0.8",
    });
  }

  for (const tag of tagIndex(db)) {
    if (!isIndexableTag(tag.slug, tag.count)) continue;
    entries.push({
      path: `/tag/${tag.slug}`,
      lastmod: freshness.tagLastMod[tag.slug] ?? siteLastmod,
      changefreq: tag.count >= 20 ? "daily" : "weekly",
      priority: tag.count >= 20 ? "0.8" : "0.7",
    });
  }

  for (const entry of postYears(db)) {
    const isRecent = entry.year >= currentYear - 1;
    entries.push({
      path: `/year/${entry.year}`,
      lastmod: freshness.yearLastMod[entry.year] ?? siteLastmod,
      changefreq: isRecent ? "weekly" : "monthly",
      priority: isRecent ? "0.7" : "0.5",
    });
  }

  const editions = editionSummaries(db).filter((row) => isIndexableCollection(row.count));
  editions.forEach((row, index) => {
    const isRecent = index < 7;
    entries.push({
      path: `/edition/${row.number}`,
      lastmod: row.day,
      changefreq: isRecent ? "weekly" : "monthly",
      priority: isRecent ? "0.7" : "0.5",
    });
  });

  return entries;
}

export function renderSitemapXml(entries: readonly SitemapPathEntry[]): string {
  const urls: string[] = [];

  for (const entry of entries) {
    const lastmod = normalizeLastmod(entry.lastmod);
    const defaultHref = localizedAbsoluteUrl(entry.path, defaultLocale);
    const alternates = [
      ...locales.map(
        (locale) =>
          `<xhtml:link rel="alternate" hreflang="${locale}" href="${escapeXml(localizedAbsoluteUrl(entry.path, locale))}"/>`,
      ),
      `<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(defaultHref)}"/>`,
    ].join("");

    for (const locale of locales) {
      const loc = escapeXml(localizedAbsoluteUrl(entry.path, locale));
      const lastmodXml = lastmod ? `<lastmod>${escapeXml(lastmod)}</lastmod>` : "";
      urls.push(
        `<url><loc>${loc}</loc>${lastmodXml}<changefreq>${entry.changefreq}</changefreq><priority>${entry.priority}</priority>${alternates}</url>`,
      );
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join("")}</urlset>`;
}

export function renderSitemapIndexXml(lastmod?: string | null): string {
  const normalized = normalizeLastmod(lastmod);
  const lastmodXml = normalized ? `<lastmod>${escapeXml(normalized)}</lastmod>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${escapeXml(`${site.url}/sitemap-0.xml`)}</loc>${lastmodXml}</sitemap></sitemapindex>`;
}
