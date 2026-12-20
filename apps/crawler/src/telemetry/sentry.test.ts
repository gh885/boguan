import { describe, expect, it } from "bun:test";
import { sanitizeSentryEvent, stripUrlSecrets } from "./sentry";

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
});
