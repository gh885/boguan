import { isIndexableTag, tagGroupOf, isTechnologyTag, type TagGroupId } from "@boguan/domain";
import { localizePath, localeRoutes, useTranslations } from "./i18n";
import { companyDisplayName, companyZhLang, contentZhLang } from "./i18n/company";
import type { Locale } from "./i18n/config";
import { canonicalUrl } from "./site";
import type { BreadcrumbInput } from "./structured-data";

type Translate = ReturnType<typeof useTranslations>;

export const PAGE_SIZE = 10;

export const INDEX_PAGE_SIZE = 20;

export function pageCount(total: number, size = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

export function pageOffset(page: number, size = PAGE_SIZE): number {
  return (Math.max(1, page) - 1) * size;
}

export function pagePath(basePath: string, page: number): string {
  const base = basePath.replace(/\/$/, "") || "/";
  if (page <= 1) return base;
  return base === "/" ? `/page/${page}` : `${base}/page/${page}`;
}

export function secondPageHref(
  basePath: string,
  totalPages: number,
  locale: Locale,
): string | undefined {
  return totalPages > 1 ? localizePath(pagePath(basePath, 2), locale) : undefined;
}

export function yearsNavHref(years: readonly { year: number }[], locale: Locale): string {
  const latest = years[0]?.year;
  return localizePath(latest === undefined ? "/tags" : `/year/${latest}`, locale);
}

export function pagedRoutes(
  params: Record<string, string | number | undefined>,
  totalPages: number,
): ReturnType<typeof localeRoutes> {
  return Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
    localeRoutes({ ...params, page: String(index + 2) }),
  ).flat();
}

export function tagGroupLabels(t: Translate): Record<TagGroupId, string> {
  return {
    ai: t("tags.group.ai"),
    data: t("tags.group.data"),
    architecture: t("tags.group.architecture"),
    engineering: t("tags.group.engineering"),
    frontend: t("tags.group.frontend"),
    security: t("tags.group.security"),
    other: t("tags.group.other"),
  };
}

export interface TagSummary {
  slug: string;
  name: string;
  count: number;
}

export function relatedTags(
  candidates: readonly TagSummary[],
  slug: string,
  limit = 6,
): TagSummary[] {
  return candidates
    .filter((candidate) => candidate.slug !== slug)
    .filter((candidate) => isIndexableTag(candidate.slug, candidate.count))
    .filter((candidate) => tagGroupOf(candidate.slug) === tagGroupOf(slug))
    .slice(0, limit);
}

export function hasCodeFacetGroup(
  t: Translate,
  locale: Locale,
  extra: Record<string, string | number | boolean | undefined> = {},
): IndexFacetGroup {
  return {
    label: t("filter.label"),
    items: [{ label: t("filter.hasCode"), href: searchHref(locale, { ...extra, has_code: true }) }],
  };
}

export function yearsFacetGroup(
  t: Translate,
  locale: Locale,
  years: readonly { year: number; count: number }[],
  href: (year: number) => string,
): IndexFacetGroup | null {
  if (years.length <= 1) return null;
  return {
    label: t("nav.years"),
    items: years.map((entry) => ({
      label: String(entry.year),
      count: entry.count,
      href: href(entry.year),
    })),
  };
}

export function tagsRail(
  t: Translate,
  locale: Locale,
  tags: readonly TagSummary[],
  labels: { title: string; allLabel?: string; hideCounts?: boolean },
  filters?: SearchParams,
): IndexRailModule {
  const links = tags
    .filter((tag) => isTechnologyTag(tag.slug))
    .map((tag) => ({
      label: tag.name,
      href: filters
        ? searchHref(locale, { ...filters, tag: tag.slug })
        : localizePath(`/tag/${tag.slug}`, locale),
      count: labels.hideCounts ? undefined : tag.count,
      lang: contentZhLang(locale),
    }));
  if (labels.allLabel === undefined) return { title: labels.title, links };
  return {
    title: labels.title,
    links,
    allHref: localizePath("/tags", locale),
    allLabel: labels.allLabel,
  };
}

export interface CompanySummary {
  slug: string;
  name: string;
  nameEn?: string | null;
  count: number;
}

export function companiesRail(
  t: Translate,
  locale: Locale,
  companies: readonly CompanySummary[],
  labels: { title: string; allLabel?: string },
  filters?: SearchParams,
): IndexRailModule {
  const links = companies.map((company) => ({
    label: companyDisplayName(company, locale),
    href: filters
      ? searchHref(locale, { ...filters, company: company.slug })
      : localizePath(`/company/${company.slug}`, locale),
    count: company.count,
    lang: companyZhLang(locale, company.nameEn),
  }));
  if (labels.allLabel === undefined) return { title: labels.title, links };
  return {
    title: labels.title,
    links,
    allHref: localizePath("/companies", locale),
    allLabel: labels.allLabel,
  };
}

export type SearchParams = Record<string, string | number | boolean | null | undefined>;

export function searchHref(locale: Locale, params: SearchParams = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    if (value === true) {
      search.set(key, "1");
      continue;
    }
    if (value === false) continue;
    search.set(key, String(value));
  }
  const path = localizePath("/search", locale);
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

export function isSearchHref(href: string | undefined): boolean {
  return !!href && /^\/(?:en\/)?search(?:[/?#]|$)/.test(href);
}

export type PaperSection = "home" | "companies" | "tags" | "years" | "editions";

export interface IndexFacetItem {
  label: string;
  lang?: string;
  href?: string;
  active?: boolean;
  removeHref?: string;
  count?: number;
}

export interface IndexFacetGroup {
  label?: string;
  items: IndexFacetItem[];
}

export interface IndexRailLink {
  label: string;
  href: string;
  count?: number;
  lang?: string;
  active?: boolean;
  external?: boolean;
}

export interface BreadcrumbItem {
  label: string;
  href: string;
  lang?: string;
}

export function toJsonLdBreadcrumbs(items: readonly BreadcrumbItem[]): BreadcrumbInput[] {
  return items.map((item) => ({
    name: item.label,
    url: canonicalUrl(item.href),
  }));
}

export interface IndexRailModule {
  title: string;
  links?: IndexRailLink[];
  body?: string;
  allHref?: string;
  allLabel?: string;
}

export interface IndexEmptyAction {
  label: string;
  href: string;
}
