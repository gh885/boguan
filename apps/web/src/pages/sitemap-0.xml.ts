import { openWebDatabase } from "@boguan/database/web-read";
import type { APIRoute } from "astro";
import { collectSitemapEntries, renderSitemapXml } from "../lib/sitemap";

export const GET: APIRoute = () => {
  const entries = collectSitemapEntries(openWebDatabase());
  return new Response(renderSitemapXml(entries), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
};
