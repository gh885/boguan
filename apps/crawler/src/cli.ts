import { parseArgs } from "node:util";
import { Effect } from "effect";
import { inspect } from "./pipeline/inspect";
import { crawl } from "./pipeline/crawl";
import type { CrawlMode } from "./core/model";
import {
  captureSentryException,
  flushSentry,
  initSentry,
  withSentrySpan,
} from "./telemetry/sentry";

initSentry();

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    mode: { type: "string", default: "incremental" },
    "max-pages": { type: "string" },
    source: { type: "string" },
    page: { type: "string", default: "1" },
    "dry-run": { type: "boolean", default: false },
    force: { type: "boolean", default: false },
  },
  strict: true,
  allowPositionals: false,
});

const mode = values.mode;
if (mode !== "incremental" && mode !== "backfill") {
  throw new Error(`--mode 只接受 incremental / backfill，收到：${String(mode)}`);
}

const defaultPages = mode === "backfill" ? 20 : 5;
const rawMaxPages = values["max-pages"];
const maxPages = rawMaxPages === undefined ? defaultPages : Number(rawMaxPages);
if (!Number.isInteger(maxPages) || maxPages < 0) {
  throw new Error("--max-pages 需要非负整数（0 = 翻到底）");
}

const page = Number(values.page);
if (!Number.isInteger(page) || page < 1) {
  throw new Error("--page 需要正整数");
}

const command = values["dry-run"] ? "inspect" : "crawl";

try {
  await withSentrySpan(
    {
      name: command === "inspect" ? "crawl.inspect" : "crawl.batch",
      op: "crawl",
      attributes: {
        command,
        mode,
        ...(values.source ? { source: values.source } : {}),
      },
    },
    async () => {
      if (values["dry-run"]) {
        await Effect.runPromise(inspect({ only: values.source, page }));
      } else {
        const report = await Effect.runPromise(
          crawl({
            mode: mode satisfies CrawlMode,
            maxPages: maxPages === 0 ? Number.POSITIVE_INFINITY : maxPages,
            only: values.source,
            force: values.force,
          }),
        );
        process.exitCode = report.inserted + report.updated === 0 && report.failed > 0 ? 1 : 0;
      }
    },
  );
} catch (error) {
  captureSentryException(error, { command });
  throw error;
} finally {
  await flushSentry();
}
