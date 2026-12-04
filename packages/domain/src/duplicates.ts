import { titleNorm } from "./identity";

function overlap(a: string, b: string): number {
  const pairs = (value: string) =>
    new Set(
      Array.from(value)
        .slice(1)
        .map((_, i) => value.slice(i, i + 2)),
    );
  const left = pairs(a);
  const right = pairs(b);
  if (!left.size || !right.size) return 0;
  return [...left].filter((pair) => right.has(pair)).length / Math.min(left.size, right.size);
}

export function sameArticle(
  a: { title: string; summary: string; publishedAt: string | null },
  b: { title: string; summary: string; publishedAt: string | null },
): boolean {
  const window = 3 * 24 * 60 * 60 * 1000;
  if (
    a.publishedAt &&
    b.publishedAt &&
    Math.abs(Date.parse(a.publishedAt) - Date.parse(b.publishedAt)) > window
  )
    return false;
  const left = titleNorm(a.title);
  const right = titleNorm(b.title);
  if (left && left === right) return true;
  if (!a.publishedAt || !b.publishedAt) return false;
  const numbers = (value: string) => (value.match(/\d+/g) ?? []).join("|");
  const leftNumbers = numbers(left);
  const rightNumbers = numbers(right);
  if (leftNumbers && rightNumbers && leftNumbers !== rightNumbers) return false;
  const sa = titleNorm(a.summary);
  const sb = titleNorm(b.summary);
  return (
    Math.min(left.length, right.length) >= 16 &&
    Math.min(sa.length, sb.length) >= 40 &&
    Math.min(left.length, right.length) / Math.max(left.length, right.length) >= 0.7 &&
    overlap(left, right) >= 0.8 &&
    overlap(sa, sb) >= 0.92
  );
}
