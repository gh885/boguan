import * as Sentry from "@sentry/bun";
import { readFileSync } from "node:fs";

const SENSITIVE_KEY =
  /(?:^|[_.-])(?:user|title|snapshot|body|content|summary|headers?|cookies?|authorization|password|passwd|secret|tokens?|params|query|search|keywords?|credentials?|data|ip_address|email)(?:$|[_.-])/i;

export function stripUrlSecrets(value: string): string {
  return value
    .replace(/(?:https?:)?\/\/[^\s<>"']+/gi, (url) => url.split(/[?#]/, 1)[0] ?? "")
    .replace(/(^|[\s"'=(])(\/[^\s<>"'?#]*)[?#][^\s<>"')]+/g, (_, prefix, path) => prefix + path);
}

function sanitizeValue(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === "string") return stripUrlSecrets(value);
  if (Array.isArray(value)) {
    if (seen.has(value)) return undefined;
    seen.add(value);
    return value.map((entry) => sanitizeValue(entry, seen)).filter((entry) => entry !== undefined);
  }
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return undefined;
  seen.add(value);
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) continue;
    const clean = sanitizeValue(entry, seen);
    if (clean !== undefined) result[key] = clean;
  }
  return result;
}

function sanitizeRequest(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object") return {};
  const source = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  if (typeof source.method === "string") result.method = source.method;
  if (typeof source.url === "string") result.url = stripUrlSecrets(source.url);
  return result;
}

export function sanitizeSentryEvent(event: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    if (key === "user" || key === "breadcrumbs" || key === "server_name") continue;
    if (key === "request") {
      const request = sanitizeRequest(value);
      if (Object.keys(request).length > 0) result.request = request;
      continue;
    }
    if (SENSITIVE_KEY.test(key)) continue;
    const clean = sanitizeValue(value, new WeakSet());
    if (clean !== undefined) result[key] = clean;
  }
  return result;
}

export function sanitizeSentrySpan<T>(span: T): T {
  const clean = sanitizeValue(span, new WeakSet());
  return clean as T;
}

export function sanitizeSentryLog<T>(log: T): T {
  const clean = sanitizeValue(log, new WeakSet());
  return clean as T;
}

export function parseSampleRate(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(1, Math.max(0, parsed));
}

function releaseName(): string | undefined {
  const configured = process.env.BOGUAN_RELEASE ?? process.env.SENTRY_RELEASE;
  if (configured) return configured;
  try {
    const value = readFileSync(`${process.cwd()}/dist/REVISION`, "utf8").trim();
    return value || undefined;
  } catch {
    return undefined;
  }
}

let initialized = false;

export function initSentry(): boolean {
  if (initialized) return true;
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return false;
  initialized = true;
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "production",
    release: releaseName(),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    tracesSampleRate: parseSampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE, 1),
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    beforeSend: (event) =>
      sanitizeSentryEvent(event as unknown as Record<string, unknown>) as unknown as typeof event,
    beforeSendSpan: (span) =>
      sanitizeSentrySpan(span as unknown as Record<string, unknown>) as unknown as typeof span,
    beforeSendLog: (log) =>
      sanitizeSentryLog(log as unknown as Record<string, unknown>) as unknown as typeof log,
    initialScope: { tags: { service: "boguan-crawler" } },
  });
  return true;
}

export function captureSentryException(error: unknown, extra: Record<string, unknown> = {}): void {
  if (!initSentry()) return;
  Sentry.withScope((scope) => {
    for (const [key, value] of Object.entries(extra)) scope.setExtra(key, value);
    Sentry.captureException(error);
  });
}

export function logSentry(
  level: "info" | "warn" | "error",
  message: string,
  attributes: Record<string, unknown> = {},
): void {
  if (!initSentry()) return;
  Sentry.logger[level](message, attributes);
}

export async function withSentrySpan<T>(
  options: {
    name: string;
    op: string;
    attributes?: Record<string, string | number | boolean | undefined>;
  },
  callback: () => Promise<T>,
): Promise<T> {
  if (!initSentry()) return callback();
  return Sentry.startSpan(options, callback);
}

export async function flushSentry(timeout = 2000): Promise<void> {
  if (!initialized) return;
  Sentry.getClient()?.emit("flush");
  await Sentry.flush(timeout);
}
