// @ts-check
import { editionSummaries, openWebDatabase, tagIndex } from "@boguan/database/web-read";
import { isIndexableCollection, isTechnologyTag, TAG_MERGES } from "@boguan/domain";
import sitemap from "@astrojs/sitemap";
import node from "@astrojs/node";
import { defineConfig } from "astro/config";
import { defaultLocale, locales } from "./src/lib/i18n/config";
import { site } from "./src/lib/site";

const webDb = openWebDatabase();

const allTags = tagIndex(webDb);

const indexableTags = new Set(
  allTags
    .filter((tag) => isIndexableCollection(tag.count) && isTechnologyTag(tag.slug))
    .map((tag) => tag.slug),
);

const tagBySlugValue = new Map(allTags.map((tag) => [tag.slug, tag]));

const indexableEditions = new Set(
  editionSummaries(webDb)
    .filter((row) => isIndexableCollection(row.count))
    .map((row) => row.number),
);

const redirects = Object.fromEntries(
  Object.entries(TAG_MERGES).flatMap(([oldSlug, slug]) => {
    const target = tagBySlugValue.get(slug);
    if (!target || target.count === 0) return [];
    return ["", "/en"].flatMap((prefix) =>
      Array.from({ length: Math.ceil(target.count / 20) }, (_, index) => {
        const suffix = index === 0 ? "" : `/page/${index + 1}`;
        return [`${prefix}/tag/${oldSlug}${suffix}`, `${prefix}/tag/${slug}${suffix}`];
      }),
    );
  }),
);

export default defineConfig({
  redirects,
  site: site.url,
  outDir: process.env.BOGUAN_OUT_DIR ?? "./dist",
  i18n: {
    defaultLocale,
    locales: [...locales],
    routing: {
      prefixDefaultLocale: false,
    },
  },
  adapter: node({ mode: "standalone" }),
  vite: {
    build: {
      rollupOptions: {
        external: [/@node-rs\/jieba/],
      },
    },
  },
  integrations: [
    sitemap({
      i18n: {
        defaultLocale,
        locales: Object.fromEntries(locales.map((locale) => [locale, locale])),
      },
      filter: (page) => {
        const path = new URL(page).pathname;
        if (/(^|\/)404(\.html)?\/?$/.test(path)) return false;
        if (/(^|\/)search\/?$/.test(path) || path.startsWith("/api/")) return false;
        const edition = path.match(/\/(?:en\/)?edition\/(\d+)/);
        if (edition) return indexableEditions.has(Number(edition[1]));
        const tag = path.match(/\/(?:en\/)?tag\/([^/]+)/);
        return tag ? indexableTags.has(tag[1]) : true;
      },
    }),
  ],
});
