import { describe, expect, it } from "bun:test";
import { parsePublishedAt, yearInTimeZone } from "../index";

describe("parsePublishedAt", () => {
  it("带时区偏移的串按偏移解析", () => {
    expect(parsePublishedAt("Thu, 29 Oct 2026 07:43:52 GMT")).toBe("2026-10-29T07:43:52.000Z");
    expect(parsePublishedAt("2026-10-29T10:00:00+08:00")).toBe("2026-10-29T02:00:00.000Z");
  });

  it("无时区的串按源站时区解释（有赞的 `28 Oct 2022` 与得物的 `YYYY-MM-DD HH:mm:ss`）", () => {
    expect(parsePublishedAt("28 Oct 2022", "Asia/Shanghai")).toBe("2022-10-27T16:00:00.000Z");
    expect(parsePublishedAt("2022年10月28日 09:30", "Asia/Shanghai")).toBe(
      "2022-10-28T01:30:00.000Z",
    );
    expect(parsePublishedAt("2026-11-09 11:15:06", "Asia/Shanghai")).toBe(
      "2026-11-09T03:15:06.000Z",
    );
    expect(parsePublishedAt("2026/11/09 11:15:06", "Asia/Shanghai")).toBe(
      "2026-11-09T03:15:06.000Z",
    );
    expect(parsePublishedAt("2026年11月09日 11:15:06", "Asia/Shanghai")).toBe(
      "2026-11-09T03:15:06.000Z",
    );
    expect(parsePublishedAt("2026-11-09T11:15:06", "Asia/Shanghai")).toBe(
      "2026-11-09T03:15:06.000Z",
    );
  });

  it("按源站时区切年：UTC 还是 2023 时，北京已经是 2024", () => {
    const iso = parsePublishedAt("2023-12-31 20:30", "Asia/Shanghai");
    expect(iso).toBe("2023-12-31T12:30:00.000Z");
    expect(yearInTimeZone(iso, "Asia/Shanghai")).toBe(2023);
    expect(yearInTimeZone("2023-12-31T16:30:00.000Z", "Asia/Shanghai")).toBe(2024);
    expect(yearInTimeZone("2023-12-31T16:30:00.000Z", "UTC")).toBe(2023);
  });

  it("跨夏令时的时区也能算对", () => {
    expect(parsePublishedAt("2024-03-10 12:00", "America/Los_Angeles")).toBe(
      "2024-03-10T19:00:00.000Z",
    );
  });

  it("解析不出来就返回 null，不编造", () => {
    for (const raw of ["", "   ", "昨天", "2023", "2023-13-01", "31 Feb 2023", "0000-00-00"]) {
      expect(parsePublishedAt(raw), raw).toBeNull();
    }
  });

  it("yearInTimeZone 对空值与非法值返回 null", () => {
    expect(yearInTimeZone(null)).toBeNull();
    expect(yearInTimeZone("not-a-date")).toBeNull();
  });
});
