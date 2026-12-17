import { openWebDatabase, siteFreshness } from "@boguan/database/web-read";
import type { APIRoute } from "astro";
import { renderSitemapIndexXml } from "../lib/sitemap";

export const GET: APIRoute = () => {
  const { latestActivityAt } = siteFreshness(openWebDatabase());
  return new Response(renderSitemapIndexXml(latestActivityAt), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
};
