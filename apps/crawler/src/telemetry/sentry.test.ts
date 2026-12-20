import { describe, expect, it } from "bun:test";
import {
  parseSampleRate,
  sanitizeSentryEvent,
  sanitizeSentryLog,
  sanitizeSentrySpan,
  stripUrlSecrets,
} from "./sentry";

describe("抓取进程 Sentry 隐私过滤", () => {
  it("剥离 URL 查询与片段", () => {
    expect(stripUrlSecrets("https://tech.example.com/post?utm_source=wx#top")).toBe(
      "https://tech.example.com/post",
    );
    expect(stripUrlSecrets("robots 失败 /search?q=私密词")).toBe("robots 失败 /search");
  });

  it("不发送正文、标题、请求头与用户信息", () => {
    const clean = sanitizeSentryEvent({
      event_id: "abc",
      message: "抓取失败 https://tech.example.com/post?token=secret",
      user: { id: "crawler" },
      breadcrumbs: [{ message: "private-body" }],
      request: {
        method: "GET",
        url: "https://tech.example.com/post?token=secret",
        headers: { authorization: "Bearer secret" },
        cookies: { session: "secret" },
      },
      tags: { source: "meituan", body: "private-body" },
      extra: {
        title: "private-title",
        body: "private-body",
        content: "private-content",
        summary: "private-summary",
        url: "https://tech.example.com/post?token=secret#part",
        count: 2,
      },
      exception: {
        values: [
          {
            type: "Error",
            value: "timeout https://tech.example.com/post?token=secret",
            stacktrace: {
              frames: [{ filename: "/srv/boguan-app/apps/crawler/src/net/fetch.ts", lineno: 9 }],
            },
          },
        ],
      },
    });
    const encoded = JSON.stringify(clean);
    expect(encoded).not.toMatch(
      /private-title|private-body|private-content|private-summary|secret|Bearer|#part/,
    );
    expect(encoded).not.toContain('"user"');
    expect(encoded).not.toContain('"breadcrumbs"');
    expect(clean.request).toEqual({ method: "GET", url: "https://tech.example.com/post" });
    expect(clean.tags).toEqual({ source: "meituan" });
    expect(clean.extra).toEqual({ url: "https://tech.example.com/post", count: 2 });
    expect(encoded).toContain("/srv/boguan-app/apps/crawler/src/net/fetch.ts");
  });

  it("过滤 span 与 log 中的 URL 查询和敏感字段", () => {
    const span = sanitizeSentrySpan({
      trace_id: "t",
      span_id: "s",
      name: "HTTP GET https://tech.example.com/post?token=secret",
      attributes: {
        "http.request.method": "GET",
        "url.full": "https://tech.example.com/post?token=secret#top",
        "http.route": "/post",
        "http.request.header.authorization": "Bearer secret",
        body: "private-body",
        attempt: 1,
      },
    });
    const encodedSpan = JSON.stringify(span);
    expect(encodedSpan).not.toMatch(/secret|private-body|#top|authorization|body/);
    expect(span.name).toBe("HTTP GET https://tech.example.com/post");
    expect(span.attributes as unknown).toEqual({
      "http.request.method": "GET",
      "url.full": "https://tech.example.com/post",
      "http.route": "/post",
      attempt: 1,
    });

    const log = sanitizeSentryLog({
      level: "info",
      message: "crawl batch finished https://tech.example.com/list?page=2#x",
      attributes: {
        job_id: 9,
        title: "private-title",
        content: "private-body",
        summary: "private-summary",
        source: "meituan",
      },
    });
    const encodedLog = JSON.stringify(log);
    expect(encodedLog).not.toMatch(/private-title|private-body|private-summary|#x|page=2/);
    expect(log.message).toBe("crawl batch finished https://tech.example.com/list");
    expect(log.attributes as unknown).toEqual({ job_id: 9, source: "meituan" });
  });

  it("解析采样率并限制在 0 到 1", () => {
    expect(parseSampleRate(undefined, 1)).toBe(1);
    expect(parseSampleRate("", 1)).toBe(1);
    expect(parseSampleRate("0.1", 1)).toBe(0.1);
    expect(parseSampleRate("oops", 1)).toBe(1);
    expect(parseSampleRate("2", 1)).toBe(1);
    expect(parseSampleRate("-1", 1)).toBe(0);
  });
});
