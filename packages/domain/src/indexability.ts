import { canonicalTagSlug, isTechnologyTag } from "./tag-policy";

export const MIN_POSTS_FOR_INDEX = 3;

export function isIndexableCollection(postCount: number): boolean {
  return postCount >= MIN_POSTS_FOR_INDEX;
}

export function isIndexableTag(slug: string, postCount: number): boolean {
  const canonical = canonicalTagSlug(slug);
  return isIndexableCollection(postCount) && isTechnologyTag(canonical);
}
