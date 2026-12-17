import { latestPosts, openWebDatabase } from "@boguan/database/web-read";
import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { localeRoutes, useTranslations } from "../../lib/i18n";
import { companyDisplayName } from "../../lib/i18n/company";
import type { Locale } from "../../lib/i18n/config";
import { localizedAbsoluteUrl } from "../../lib/site";

const FEED_LIMIT = 30;

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export const getStaticPaths = () => localeRoutes();

export const GET: APIRoute = ({ props }) => {
  const { locale } = props as { locale: Locale };
  const t = useTranslations(locale);

  const { items } = latestPosts(openWebDatabase(), { limit: FEED_LIMIT });
  const channelLink = localizedAbsoluteUrl("/", locale);
  const selfLink = localizedAbsoluteUrl("/rss.xml", locale);
  const newestDate = items.find((item) => item.publishedAt)?.publishedAt;
  const lastBuildDate = newestDate ? new Date(newestDate).toUTCString() : new Date().toUTCString();

  return rss({
    title: t("feed.title"),
    description: t("feed.description"),
    site: channelLink,
    xmlns: {
      atom: "http://www.w3.org/2005/Atom",
      dc: "http://purl.org/dc/elements/1.1/",
    },
    items: items.map((item) => {
      const company = companyDisplayName(
        { name: item.companyName, nameEn: item.companyNameEn },
        locale,
      );
      const categories = [...new Set([company, ...item.tags.map((tag) => tag.name)])];
      return {
        title: item.title,
        link: item.url,
        description: item.summary,
        pubDate: item.publishedAt ? new Date(item.publishedAt) : undefined,
        categories,
        customData: item.author ? `<dc:creator>${escapeXml(item.author)}</dc:creator>` : undefined,
      };
    }),
    customData: [
      `<language>${locale}</language>`,
      `<lastBuildDate>${lastBuildDate}</lastBuildDate>`,
      `<ttl>720</ttl>`,
      `<atom:link href="${escapeXml(selfLink)}" rel="self" type="application/rss+xml"/>`,
    ].join(""),
  });
};
