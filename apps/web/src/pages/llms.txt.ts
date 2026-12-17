import {
  companyCards,
  openWebDatabase,
  postYears,
  siteStats,
  tagIndex,
} from "@boguan/database/web-read";
import { groupTags, isIndexableTag } from "@boguan/domain";
import type { APIRoute } from "astro";
import { useTranslations } from "../lib/i18n";
import { tagGroupLabels } from "../lib/sheet";
import { localizedAbsoluteUrl, site } from "../lib/site";

export const GET: APIRoute = () => {
  const db = openWebDatabase();
  const stats = siteStats(db);
  const companies = companyCards(db).filter((company) => company.count > 0);
  const tags = tagIndex(db).filter((tag) => isIndexableTag(tag.slug, tag.count));
  const groups = groupTags(tags);
  const years = postYears(db);
  const groupLabelsZh = tagGroupLabels(useTranslations("zh-CN"));
  const groupLabelsEn = tagGroupLabels(useTranslations("en"));

  const lines: string[] = [
    `# ${site.name} (${site.nameEn})`,
    "",
    `> Chinese tech teams engineering blog index aggregating ${stats.posts} posts across ${stats.companies} companies and ${tags.length} indexed engineering topics. Metadata index only (titles, <=200-char summaries, authors, dates, tags, and direct links to originals; no full-text republishing).`,
    "",
    "## Core Navigation",
    "",
    `- [Home (zh-CN)](${localizedAbsoluteUrl("/", "zh-CN")}): Latest indexed engineering blog posts`,
    `- [Home (English)](${localizedAbsoluteUrl("/", "en")}): English UI for the engineering blog index`,
    `- [Engineering Teams Directory](${localizedAbsoluteUrl("/companies", "zh-CN")}): Browse all ${companies.length} tech teams`,
    `- [Engineering Topics Directory](${localizedAbsoluteUrl("/tags", "zh-CN")}): Browse all ${tags.length} indexed topics`,
    `- [Indexing Archive](${localizedAbsoluteUrl("/editions", "zh-CN")}): Browse daily indexing editions`,
    `- [RSS Guide](${localizedAbsoluteUrl("/feeds", "zh-CN")}): Global and per-company RSS feeds`,
    `- [Sitemap Index](${site.url}/sitemap-index.xml): XML sitemap for search engines`,
    "",
    "## Indexed Engineering Teams",
    "",
    ...companies.map((company) => {
      const displayName =
        company.nameEn && company.nameEn !== company.name
          ? `${company.name} (${company.nameEn})`
          : company.name;
      const homepageNote = company.homepage ? `, official: ${company.homepage}` : "";
      return `- [${displayName}](${localizedAbsoluteUrl(`/company/${company.slug}`, "zh-CN")}): ${company.count} posts, RSS: ${localizedAbsoluteUrl(`/company/${company.slug}/rss.xml`, "zh-CN")}${homepageNote}`;
    }),
    "",
    "## Indexed Engineering Topics",
    "",
    ...groups.flatMap((group) => [
      `### ${groupLabelsZh[group.id]} / ${groupLabelsEn[group.id]}`,
      "",
      ...group.tags
        .slice(0, 15)
        .map(
          (tag) =>
            `- [${tag.name}](${localizedAbsoluteUrl(`/tag/${tag.slug}`, "zh-CN")}): ${tag.count} posts`,
        ),
      "",
    ]),
    "## Yearly Archives",
    "",
    ...years.map(
      (entry) =>
        `- [${entry.year}](${localizedAbsoluteUrl(`/year/${entry.year}`, "zh-CN")}): ${entry.count} posts`,
    ),
    "",
    "## Feeds",
    "",
    `- [Global RSS (zh-CN)](${localizedAbsoluteUrl("/rss.xml", "zh-CN")})`,
    `- [Global RSS (en)](${localizedAbsoluteUrl("/rss.xml", "en")})`,
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};
