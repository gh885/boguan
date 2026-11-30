#!/usr/bin/env python3
"""资源及任务新鲜度检查；告警只含统计信息，不包含正文或凭证。"""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import ssl
import subprocess
import sys
import time
from urllib.parse import urlsplit

APP = Path(os.environ.get("BOGUAN_APP", "/srv/boguan-app"))
BACKUP_DIR = Path(os.environ.get("BOGUAN_BACKUP_DIR", "/var/backups/boguan"))
PUBLIC_URL = os.environ.get("BOGUAN_PUBLIC_URL", "https://boguan.org.cn")
ACCESS_LOG = Path(
    os.environ.get("BOGUAN_ACCESS_LOG", "/var/log/caddy/boguan-access.json")
)
HEARTBEAT = Path(os.environ.get("BOGUAN_PROBE_HEARTBEAT", APP / ".ops/probe-success"))
FRESH_SECONDS = 36 * 3600
HEARTBEAT_STALE = 20 * 60
FIVE_XX_THRESHOLD = 5
DISK_FREE_MB = int(os.environ.get("BOGUAN_DISK_FREE_MB", 2048))
DISK_USED_PCT = float(os.environ.get("BOGUAN_DISK_USED_PCT", 85))
DATABASE = APP / "data/boguan.db"
FIVE_XX_MARKER = APP / ".ops/5xx-alerted"

issues = []
app_ready = True


def stamp_age(seconds: float) -> str:
    return f"{int(seconds // 3600)} 小时" if seconds >= 3600 else f"{int(seconds // 60)} 分钟"


def parse_utc(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def check_disk() -> None:
    global app_ready
    try:
        usage = shutil.disk_usage(APP)
    except OSError:
        app_ready = False
        issues.append(f"应用路径不可用 {APP}：核对 ops.env 的 BOGUAN_APP 与目录权限")
        return
    if usage.free < DISK_FREE_MB * 1024**2 or usage.used / usage.total * 100 > DISK_USED_PCT:
        issues.append(f"磁盘空间不足，可用 {usage.free // 1024 ** 2} MiB")


def check_backup() -> None:
    try:
        backups = sorted(BACKUP_DIR.glob("boguan-*.db.gz"), reverse=True)
        age = time.time() - backups[0].stat().st_mtime if backups else None
    except OSError:
        issues.append(f"备份目录不可读 {BACKUP_DIR}：核对目录权限")
        return
    if age is None or age > FRESH_SECONDS:
        issues.append("最近 36 小时没有本机备份")


def check_database() -> None:
    try:
        db = sqlite3.connect(DATABASE.resolve().as_uri() + "?mode=ro", uri=True)
    except (sqlite3.Error, OSError):
        issues.append(f"数据库不可读 {DATABASE}：核对 boguan-data 组与文件权限")
        return
    with db:
        try:
            job = db.execute(
                "SELECT status, finished_at FROM crawl_jobs"
                " WHERE status = 'ok' ORDER BY id DESC LIMIT 1"
            ).fetchone()
            added = db.execute(
                "SELECT count(*) FROM posts"
                " WHERE first_seen_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')"
            ).fetchone()[0]
            sources = db.execute(
                "SELECT slug, last_run_at, blocked_at FROM sources WHERE enabled = 1"
            ).fetchall()
        except sqlite3.Error:
            issues.append("数据库结构异常：读不到 crawl_jobs / posts / sources")
            return
    if not job or not job[1] or (
        datetime.now(timezone.utc) - parse_utc(job[1])
    ).total_seconds() > FRESH_SECONDS:
        issues.append("最近 36 小时没有成功抓取批次")
    if added == 0:
        issues.append("最近 7 天没有新文章入库")
    for slug, last_run, blocked in sources:
        if blocked:
            issues.append(f"数据源被阻止: {slug}")
        elif not last_run or (
            datetime.now(timezone.utc) - parse_utc(last_run)
        ).total_seconds() > FRESH_SECONDS:
            issues.append(f"数据源超过 36 小时未运行: {slug}")


def check_offsite() -> None:
    if not os.environ.get("BOGUAN_OSS_BUCKET"):
        return
    marker = APP / ".ops/offsite-success"
    try:
        age = time.time() - marker.stat().st_mtime
    except OSError:
        issues.append("最近 36 小时没有验证成功的异地备份")
        return
    if age > FRESH_SECONDS:
        issues.append("最近 36 小时没有验证成功的异地备份")


def check_probe() -> None:
    try:
        age = time.time() - HEARTBEAT.stat().st_mtime
    except OSError:
        issues.append("探活心跳缺失：确认 boguan-health.timer 已启用且探针能写 .ops")
        return
    if age > HEARTBEAT_STALE:
        issues.append(f"探活 {stamp_age(age)} 没有成功记录，探针可能已停止工作")


def tls_days_left(url: str) -> int | None:
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        return None
    context = ssl.create_default_context()
    with socket.create_connection((parts.hostname, parts.port or 443), timeout=5) as sock:
        with context.wrap_socket(sock, server_hostname=parts.hostname) as tls:
            expires = tls.getpeercert()["notAfter"]
    not_after = datetime.strptime(expires, "%b %d %H:%M:%S %Y %Z").replace(
        tzinfo=timezone.utc
    )
    return (not_after - datetime.now(timezone.utc)).days


def check_certificate() -> None:
    try:
        days = tls_days_left(PUBLIC_URL)
    except OSError as error:
        issues.append(f"证书检查失败: {error.__class__.__name__}")
        return
    if days is not None and days < 14:
        issues.append(f"HTTPS 证书将在 {days} 天后过期")


def web_start_moment() -> float | None:
    try:
        out = subprocess.run(
            [
                "systemctl",
                "show",
                "boguan-web",
                "-p",
                "ExecMainStartTimestamp",
                "--timestamp=unix",
            ],
            capture_output=True,
            text=True,
            timeout=10,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    try:
        return float(out.strip().split("=", 1)[-1].lstrip("@"))
    except ValueError:
        return None


def publish_moments() -> list[float]:
    moments = []
    start = web_start_moment()
    if start:
        moments.append(start)
    try:
        moments.append((APP / "dist/REVISION").stat().st_mtime)
    except OSError:
        pass
    try:
        moments.extend(
            float(line)
            for line in (APP / ".ops/publish-times").read_text().split()
            if line.strip()
        )
    except (OSError, ValueError):
        pass
    return moments


def status_5xx(moments: list[float]) -> tuple[int, int, int, int]:
    total = inside = outside = latest = 0
    cutoff = time.time() - 86400
    recent = time.time() - 3600
    with ACCESS_LOG.open(errors="replace") as lines:
        for line in lines:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            stamp = entry.get("ts") or 0
            if stamp < cutoff:
                continue
            total += 1
            if (entry.get("status") or 0) < 500:
                continue
            if any(abs(stamp - moment) <= 20 * 60 for moment in moments):
                inside += 1
            else:
                outside += 1
                if stamp >= recent:
                    latest += 1
    return total, inside, outside, latest


def check_5xx() -> None:
    try:
        total, inside, outside, latest = status_5xx(publish_moments())
    except OSError as error:
        issues.append(
            f"访问日志不可读 {ACCESS_LOG}: {error.__class__.__name__}"
            "（确认运维账号在 caddy 组，bootstrap.sh 负责加入）"
        )
        return
    if outside < FIVE_XX_THRESHOLD:
        FIVE_XX_MARKER.unlink(missing_ok=True)
        return
    if latest >= FIVE_XX_THRESHOLD:
        FIVE_XX_MARKER.write_text(f"{time.time():.0f} {outside}\n")
        issues.append(
            f"最近 1 小时窗口外 5xx {latest} 条"
            f"（24 小时累计 {outside} 条，窗口内 {inside} 条，总请求 {total}）"
        )
        return
    if FIVE_XX_MARKER.exists():
        return
    FIVE_XX_MARKER.write_text(f"{time.time():.0f} {outside}\n")
    issues.append(
        f"发布窗口外 5xx {outside} 条（窗口内 {inside} 条，总请求 {total}）"
    )


def main() -> None:
    check_disk()
    check_probe()
    if app_ready:
        check_database()
    check_backup()
    check_offsite()
    check_certificate()
    check_5xx()
    if issues:
        sys.exit("; ".join(issues))
    print("watchdog OK: 磁盘、备份、抓取、探针、证书与 5xx 正常")


if __name__ == "__main__":
    main()
