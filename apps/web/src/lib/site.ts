import { localizePath } from "./i18n";
import type { Locale } from "./i18n/config";

export const site = {
  name: "博观",
  url: "https://boguan.org.cn",
  repo: "https://github.com/gh885/boguan",
  issues: "https://github.com/gh885/boguan/issues",
  icp: "晋ICP备2026019879号",
  icpUrl: "https://beian.miit.gov.cn/",
} as const;

export const siteHostnames: readonly string[] = [
  new URL(site.url).hostname,
  `www.${new URL(site.url).hostname}`,
];

export function localizedAbsoluteUrl(path: string, locale: Locale): string {
  return new URL(localizePath(path, locale), site.url).href;
}
