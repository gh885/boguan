import { readFileSync } from "node:fs";

const path = process.argv[2];
if (!path)
  throw new Error("用法：bun apps/ops/src/commands/product-metrics.ts <导出的 Web 日志文件>");
const counts = new Map<string, number>();
for (const line of readFileSync(path, "utf8").split("\n")) {
  const start = line.indexOf('{"metric":"boguan-product"');
  if (start < 0) continue;
  try {
    const value: unknown = JSON.parse(line.slice(start));
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    if (
      row.metric !== "boguan-product" ||
      !["view", "search", "outbound"].includes(String(row.event))
    )
      continue;
    const key = `${String(row.event)} / ${String(row.surface)}${row.event === "search" ? ` / ${String(row.results)}` : ""}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  } catch {
    continue;
  }
}
console.table(
  [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([event, count]) => ({ event, count })),
);
const zero = counts.get("search / search / zero") ?? 0;
const searches = [...counts]
  .filter(([key]) => key.startsWith("search / "))
  .reduce((sum, [, count]) => sum + count, 0);
console.log(
  `搜索零结果比例：${searches ? `${((zero / searches) * 100).toFixed(1)}% (${zero}/${searches})` : "暂无数据"}`,
);
console.log("以上为匿名事件次数，不是独立用户数或阅读完成率；机器人、重复点击和丢包可能影响统计。");
