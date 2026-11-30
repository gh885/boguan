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
import sys
import time
from urllib.parse import urlsplit

app = Path(os.environ.get("BOGUAN_APP", "/srv/boguan-app"))
backup_dir = Path(os.environ.get("BOGUAN_BACKUP_DIR", "/var/backups/boguan"))
public_url = os.environ.get("BOGUAN_PUBLIC_URL", "https://boguan.org.cn")
access_log = Path(
    os.environ.get("BOGUAN_ACCESS_LOG", "/var/log/caddy/boguan-access.json")
)
issues = []
usage = shutil.disk_usage(app)
if usage.free < 2 * 1024 ** 3 or usage.used / usage.total > 0.85:
    issues.append(f"磁盘空间不足，可用 {usage.free // 1024 ** 2} MiB")
backups = sorted(backup_dir.glob("boguan-*.db.gz"), reverse=True)
if not backups or time.time() - backups[0].stat().st_mtime > 36 * 3600:
    issues.append("最近 36 小时没有本机备份")
with sqlite3.connect((app / "data/boguan.db").resolve().as_uri() + "?mode=ro", uri=True) as db:
    job = db.execute(
        "SELECT status, finished_at FROM crawl_jobs WHERE status = 'ok' ORDER BY id DESC LIMIT 1"
    ).fetchone()
    if not job or not job[1] or (
        datetime.now(timezone.utc) - datetime.fromisoformat(job[1].replace("Z", "+00:00"))
    ).total_seconds() > 36 * 3600:
        issues.append("最近 36 小时没有成功抓取批次")
    added = db.execute(
        "SELECT count(*) FROM posts WHERE first_seen_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')"
    ).fetchone()[0]
    if added == 0:
        issues.append("最近 7 天没有新文章入库")
    for slug, last_run, blocked in db.execute(
        "SELECT slug, last_run_at, blocked_at FROM sources WHERE enabled = 1"
    ):
        if blocked:
            issues.append(f"数据源被阻止: {slug}")
        elif not last_run or (
            datetime.now(timezone.utc) - datetime.fromisoformat(last_run.replace("Z", "+00:00"))
        ).total_seconds() > 36 * 3600:
            issues.append(f"数据源超过 36 小时未运行: {slug}")
if os.environ.get("BOGUAN_OSS_BUCKET"):
    offsite = app / ".ops/offsite-success"
    if not offsite.exists() or time.time() - offsite.stat().st_mtime > 36 * 3600:
        issues.append("最近 36 小时没有验证成功的异地备份")


def tls_days_left(url: str) -> int | None:
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        return None
    context = ssl.create_default_context()
    with socket.create_connection((parts.hostname, parts.port or 443), timeout=5) as sock:
        with context.wrap_socket(sock, server_hostname=parts.hostname) as tls:
            expires = tls.getpeercert()["notAfter"]
    not_after = datetime.strptime(expires, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)
    return (not_after - datetime.now(timezone.utc)).days


try:
    days = tls_days_left(public_url)
except OSError as error:
    issues.append(f"证书检查失败: {error.__class__.__name__}")
else:
    if days is not None and days < 14:
        issues.append(f"HTTPS 证书将在 {days} 天后过期")


def publish_moments() -> list[float]:
    moments = []
    try:
        moments.append((app / "dist/REVISION").stat().st_mtime)
    except OSError:
        pass
    try:
        moments.extend(
            float(line)
            for line in (app / ".ops/publish-times").read_text().split()
            if line.strip()
        )
    except (OSError, ValueError):
        pass
    return moments


def status_5xx(moments: list[float]) -> tuple[int, int, int]:
    total = inside = outside = 0
    cutoff = time.time() - 86400
    with access_log.open(errors="replace") as lines:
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
    return total, inside, outside


try:
    total, inside, outside = status_5xx(publish_moments())
except OSError as error:
    issues.append(f"访问日志不可读: {error.__class__.__name__}")
else:
    if outside >= 5:
        issues.append(
            f"发布窗口外 5xx {outside} 条（窗口内 {inside} 条，总请求 {total}）"
        )

if issues:
    sys.exit("; ".join(issues))
print("watchdog OK: 磁盘、备份、抓取、证书与 5xx 正常")