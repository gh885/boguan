import { discoverySurface, type ProductMetric } from "./product-metrics";

export function installProductMetrics(): void {
  const surface = discoverySurface(location.pathname);
  const report = (metric: ProductMetric) => {
    void fetch("/api/metrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(metric),
      keepalive: true,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    }).catch(() => {});
  };
  report({ event: "view", surface });
  const results =
    document.querySelector<HTMLElement>("[data-search-results]")?.dataset.searchResults;
  if (results !== undefined) {
    report({
      event: "search",
      surface: "search",
      results: Number(results) === 0 ? "zero" : Number(results) <= 10 ? "one-to-ten" : "many",
    });
  }
  const track = (event: MouseEvent) => {
    if (!(event.target instanceof Element) || (event.type === "auxclick" && event.button !== 1))
      return;
    if (event.target.closest<HTMLAnchorElement>("a[data-original-link]"))
      report({ event: "outbound", surface });
  };
  document.addEventListener("click", track);
  document.addEventListener("auxclick", track);
}
