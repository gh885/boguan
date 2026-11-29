export const HIDDEN_NON_ARTICLE = "non-article";

const SUFFIX_PATTERN = /^(.*?)\s*[｜|]\s*([^｜|]*)$/;

const SUFFIX_DECORATION = /(技术团队|技术|团队|互联网|开发者|社区|博客|专栏|官方|研究院)/g;

const SUFFIX_RESIDUE_TRIM = /[｜|·・—–\-~～!！?？:：。,，\s]/g;

export function stripSiteSuffix(title: string, brands: readonly string[]): string {
  const match = SUFFIX_PATTERN.exec(title.trim());
  if (!match) return title;

  const [, head, tail] = match;
  const normalizedTail = tail.replace(/\s+/g, "");
  const isSiteName = brands.some((brand) => {
    const normalizedBrand = brand.replace(/\s+/g, "");
    if (!normalizedBrand || !normalizedTail.includes(normalizedBrand)) return false;
    const residue = normalizedTail
      .replace(normalizedBrand, "")
      .replace(SUFFIX_DECORATION, "")
      .replace(SUFFIX_RESIDUE_TRIM, "");
    return residue.length === 0;
  });
  if (!isSiteName) return title;

  const stripped = head.trim();
  return stripped.length > 0 ? stripped : title;
}

export function brandNamesOf(
  name: string | null | undefined,
  nameEn: string | null | undefined,
): string[] {
  return [name, nameEn].filter((brand): brand is string => !!brand);
}

export function isAutoHideReason(reason: string | null | undefined): boolean {
  return reason == null || reason === HIDDEN_NON_ARTICLE;
}

export const NON_ARTICLE_TAG = "tech-activity";

const EVENT_TITLE = /技术活动|沙龙|开放日|报名|meetup|马拉松|赛后回顾/i;

const TEAM_TITLE = /团队|介绍/;

export function isNonArticle(title: string, tagSlugs: readonly string[]): boolean {
  if (tagSlugs.includes(NON_ARTICLE_TAG)) return true;
  if (EVENT_TITLE.test(title)) return true;
  return tagSlugs.includes("team-introduction") && TEAM_TITLE.test(title);
}
