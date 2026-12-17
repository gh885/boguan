import { localizePath } from "./i18n";
import { defaultLocale, localePathSegments, locales, type Locale } from "./i18n/config";

export const site = {
  name: "博观",
  nameEn: "Boguan",
  url: "https://boguan.org.cn",
  repo: "https://github.com/gh885/boguan",
  issues: "https://github.com/gh885/boguan/issues",
  icp: "晋ICP备2026019879号",
  icpUrl: "https://beian.miit.gov.cn/",
} as const;

export function siteDisplayName(locale: Locale): string {
  return locale === "en" ? site.nameEn : site.name;
}

export const siteHostnames: readonly string[] = [
  new URL(site.url).hostname,
  `www.${new URL(site.url).hostname}`,
];

const localeRootPaths = new Set(
  locales
    .filter((locale) => locale !== defaultLocale)
    .map((locale) => `/${localePathSegments[locale]}`),
);

export function canonicalPathname(pathname: string): string {
  const normalized = pathname.trim().replace(/\/{2,}/g, "/");
  if (normalized === "" || normalized === "/") return "/";
  const withLeading = normalized.startsWith("/") ? normalized : `/${normalized}`;
  const withoutTrailing = withLeading.replace(/\/+$/, "");
  if (withoutTrailing === "") return "/";
  if (localeRootPaths.has(withoutTrailing.toLowerCase())) {
    return `${withoutTrailing.toLowerCase()}/`;
  }
  return withoutTrailing;
}

export function canonicalUrl(pathname: string): string {
  return new URL(canonicalPathname(pathname), site.url).href;
}

export function localizedAbsoluteUrl(path: string, locale: Locale): string {
  return canonicalUrl(localizePath(path, locale));
}
