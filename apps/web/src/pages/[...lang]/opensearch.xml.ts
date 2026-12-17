import type { APIRoute } from "astro";
import { localeRoutes, useTranslations } from "../../lib/i18n";
import type { Locale } from "../../lib/i18n/config";
import { localizedAbsoluteUrl, site } from "../../lib/site";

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
  const searchUrl = localizedAbsoluteUrl("/search", locale);
  const selfUrl = localizedAbsoluteUrl("/opensearch.xml", locale);

  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">`,
    `<ShortName>${escapeXml(t("opensearch.shortName"))}</ShortName>`,
    `<Description>${escapeXml(t("opensearch.description"))}</Description>`,
    `<InputEncoding>UTF-8</InputEncoding>`,
    `<OutputEncoding>UTF-8</OutputEncoding>`,
    `<Language>${locale}</Language>`,
    `<Image width="32" height="32" type="image/x-icon">${site.url}/favicon.ico</Image>`,
    `<Url type="text/html" method="get" template="${escapeXml(searchUrl)}?q={searchTerms}"/>`,
    `<Url type="application/opensearchdescription+xml" rel="self" template="${escapeXml(selfUrl)}"/>`,
    `</OpenSearchDescription>`,
  ].join("");

  return new Response(xml, {
    headers: {
      "Content-Type": "application/opensearchdescription+xml; charset=utf-8",
    },
  });
};
