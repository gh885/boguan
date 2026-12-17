import { formatNumber, withPageSuffix, type Locale, type Translate } from "./i18n";

function joinList(items: readonly string[], locale: Locale, limit = 3): string {
  const picked = items.filter((item) => item.trim().length > 0).slice(0, limit);
  const sep = locale === "zh-CN" ? "、" : ", ";
  return picked.join(sep);
}

function formatHighlights(titles: readonly string[], locale: Locale): string {
  const picked = titles
    .map((title) => title.trim())
    .filter((title) => title.length > 0)
    .slice(0, 2)
    .map((title) => (title.length > 28 ? `${title.slice(0, 28)}…` : title))
    .map((title) => (locale === "zh-CN" ? `《${title}》` : `“${title}”`));
  const sep = locale === "zh-CN" ? "、" : ", ";
  return picked.join(sep);
}

export function companyMetaTitle(
  t: Translate,
  locale: Locale,
  name: string,
  count: number,
): string {
  if (count > 0) {
    return t("meta.company.titleWithCount", { name, count: formatNumber(locale, count) });
  }
  return t("meta.company.title", { name });
}

export function tagMetaTitle(t: Translate, locale: Locale, name: string, count: number): string {
  if (count > 0) {
    return t("meta.tag.titleWithCount", { name, count: formatNumber(locale, count) });
  }
  return t("meta.tag.title", { name });
}

export function yearMetaTitle(t: Translate, locale: Locale, year: number, count: number): string {
  if (count > 0) {
    return t("meta.year.titleWithCount", { year, count: formatNumber(locale, count) });
  }
  return t("meta.year.title", { year });
}

export function pagedMetaDescription(
  t: Translate,
  locale: Locale,
  input: {
    baseTitle: string;
    page: number;
    itemTitles: readonly string[];
    fallback: string;
  },
): string {
  const highlights = formatHighlights(input.itemTitles, locale);
  if (highlights) {
    return t("meta.page.description", {
      baseTitle: input.baseTitle,
      page: input.page,
      highlights,
    });
  }
  return withPageSuffix(t, input.fallback, input.page);
}

function formatYearRange(years: readonly { year: number }[]): string {
  if (years.length === 0) return "";
  const sorted = years.map((entry) => entry.year).sort((a, b) => a - b);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === undefined || last === undefined) return "";
  return first === last ? String(first) : `${first}–${last}`;
}

export function homeMetaDescription(
  t: Translate,
  locale: Locale,
  input: { companies: number; posts: number; topics: readonly string[] },
): string {
  const topics = joinList(input.topics, locale, 3);
  if (input.posts > 0 && input.companies > 0 && topics) {
    return t("meta.home.descriptionRich", {
      companies: formatNumber(locale, input.companies),
      posts: formatNumber(locale, input.posts),
      topics,
    });
  }
  return t("meta.home.description");
}

export function companiesMetaDescription(
  t: Translate,
  locale: Locale,
  input: { companies: number; posts: number; topCompanies: readonly string[] },
): string {
  const topCompanies = joinList(input.topCompanies, locale, 4);
  if (input.companies > 0 && input.posts > 0 && topCompanies) {
    return t("meta.companies.descriptionRich", {
      companies: formatNumber(locale, input.companies),
      posts: formatNumber(locale, input.posts),
      topCompanies,
    });
  }
  return t("meta.companies.description");
}

export function companyMetaDescription(
  t: Translate,
  locale: Locale,
  input: {
    name: string;
    count: number;
    years: readonly { year: number }[];
    topics: readonly string[];
  },
): string {
  const yearRange = formatYearRange(input.years);
  const topics = joinList(input.topics, locale, 3);
  if (input.count > 0 && yearRange && topics) {
    return t("meta.company.descriptionRich", {
      name: input.name,
      count: formatNumber(locale, input.count),
      yearRange,
      topics,
    });
  }
  if (input.count > 0) {
    return t("meta.company.descriptionWithCount", {
      name: input.name,
      count: formatNumber(locale, input.count),
    });
  }
  return t("meta.company.description", { name: input.name });
}

export function tagsMetaDescription(t: Translate, locale: Locale, input: { tags: number }): string {
  if (input.tags > 0) {
    return t("meta.tags.descriptionRich", {
      tags: formatNumber(locale, input.tags),
    });
  }
  return t("meta.tags.description");
}

export function tagMetaDescription(
  t: Translate,
  locale: Locale,
  input: {
    name: string;
    count: number;
    group: string;
    companies: readonly string[];
  },
): string {
  const companies = joinList(input.companies, locale, 3);
  if (input.count > 0 && companies) {
    return t("meta.tag.descriptionRich", {
      name: input.name,
      count: formatNumber(locale, input.count),
      group: input.group,
      companies,
    });
  }
  if (input.count > 0) {
    return t("meta.tag.descriptionWithCount", {
      name: input.name,
      count: formatNumber(locale, input.count),
      group: input.group,
    });
  }
  return t("meta.tag.description", { name: input.name });
}

export function yearMetaDescription(
  t: Translate,
  locale: Locale,
  input: {
    year: number;
    count: number;
    companies: readonly string[];
    topics: readonly string[];
  },
): string {
  const companies = joinList(input.companies, locale, 3);
  const topics = joinList(input.topics, locale, 3);
  if (input.count > 0 && companies && topics) {
    return t("meta.year.descriptionRich", {
      year: input.year,
      count: formatNumber(locale, input.count),
      companies,
      topics,
    });
  }
  if (input.count > 0) {
    return t("meta.year.descriptionWithCount", {
      year: input.year,
      count: formatNumber(locale, input.count),
    });
  }
  return t("meta.year.description", { year: input.year });
}

export function editionsMetaDescription(
  t: Translate,
  locale: Locale,
  input: { issues: number; posts: number },
): string {
  if (input.issues > 0 && input.posts > 0) {
    return t("meta.editions.descriptionRich", {
      issues: formatNumber(locale, input.issues),
      posts: formatNumber(locale, input.posts),
    });
  }
  return t("meta.editions.description");
}
