import { describe, expect, it } from "bun:test";
import { sanitizeSentryEvent, stripUrlSecrets } from "./sentry.server";

describe("Sentry 服务端隐私过滤", () => {
  it("剥离 URL 查询与片段，包括站内相对路径", () => {
    expect(stripUrlSecrets("https://boguan.org.cn/search?q=private#part")).toBe(
      "https://boguan.org.cn/search",
    );
    expect(stripUrlSecrets("失败 /search?q=private&page=2#part")).toBe("失败 /search");
    expect(stripUrlSecrets("https://a.com/a.js?token=secret")).toBe("https://a.com/a.js");
  });

  it("移除用户、面包屑、请求头与敏感字段，保留堆栈信息", () => {
    const clean = sanitizeSentryEvent({
      event_id: "abc",
      message: "请求失败 https://boguan.org.cn/search?q=private-query#x",
      user: { id: "u", ip_address: "127.0.0.1", email: "a@b.c" },
      breadcrumbs: [{ message: "private-body" }],
      server_name: "ecs-internal",
      request: {
        method: "GET",
        url: "https://boguan.org.cn/search?q=private-query#x",
        headers: { cookie: "session=secret" },
        query_string: "q=private-query",
        data: "private-body",
      },
      tags: { service: "boguan-web", title: "private-title", url: "/search?q=x" },
      extra: {
        body: "private-body",
        summary: "private-summary",
        search: "private-query",
        note: "见 https://example.com/a?token=secret#part",
        count: 3,
      },
      exception: {
        values: [
          {
            type: "Error",
            value: "boom https://example.com/a?token=secret",
            stacktrace: {
              frames: [{ filename: "/srv/boguan-app/apps/web/src/pages/search.astro", lineno: 1 }],
            },
          },
        ],
      },
    });
    const encoded = JSON.stringify(clean);
    expect(encoded).not.toMatch(
      /private-query|private-body|private-title|private-summary|secret|ecs-internal|127\.0\.0\.1|a@b\.c|#part|#x/,
    );
    expect(encoded).not.toContain('"user"');
    expect(encoded).not.toContain('"breadcrumbs"');
    expect(encoded).not.toContain('"headers"');
    expect(clean.request).toEqual({ method: "GET", url: "https://boguan.org.cn/search" });
    expect(clean.tags).toEqual({ service: "boguan-web", url: "/search" });
    expect(clean.extra).toEqual({ note: "见 https://example.com/a", count: 3 });
    expect(encoded).toContain("/srv/boguan-app/apps/web/src/pages/search.astro");
  });
});
