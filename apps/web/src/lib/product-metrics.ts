export const discoverySurfaces = [
  "home",
  "search",
  "company",
  "tag",
  "year",
  "archive",
  "other",
] as const;
export const resultBuckets = ["zero", "one-to-ten", "many"] as const;
export type DiscoverySurface = (typeof discoverySurfaces)[number];
export type ProductMetric =
  | { event: "view" | "outbound"; surface: DiscoverySurface }
  | { event: "search"; surface: "search"; results: (typeof resultBuckets)[number] };

const AUTOMATED_UA =
  /(?:bot|spider|crawler)\b|slurp|mediapartners|apis-google|google-inspectiontool|bingpreview|facebookexternalhit|meta-externalagent|headlesschrome|lighthouse|playwright|puppeteer|phantomjs|selenium|webdriver/i;

export function isAutomatedUserAgent(userAgent: string | null | undefined): boolean {
  return !!userAgent && AUTOMATED_UA.test(userAgent);
}

export function discoverySurface(pathname: string): DiscoverySurface {
  const path = pathname.replace(/^\/en(?=\/|$)/, "");
  if (path === "/" || path === "" || path.startsWith("/page/")) return "home";
  if (/^\/search\/?$/.test(path)) return "search";
  if (path.startsWith("/company/")) return "company";
  if (path.startsWith("/tag/")) return "tag";
  if (path.startsWith("/year/")) return "year";
  if (/^\/editions?\b/.test(path)) return "archive";
  return "other";
}

export function parseProductMetric(value: unknown): ProductMetric | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (!discoverySurfaces.some((surface) => surface === row.surface)) return null;
  const surface = row.surface as DiscoverySurface;
  if (row.event === "view" || row.event === "outbound") return { event: row.event, surface };
  if (
    row.event === "search" &&
    surface === "search" &&
    resultBuckets.some((bucket) => bucket === row.results)
  ) {
    return { event: "search", surface, results: row.results as (typeof resultBuckets)[number] };
  }
  return null;
}
