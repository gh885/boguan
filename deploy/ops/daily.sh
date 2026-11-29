#!/usr/bin/env bash
# 抓取与发布共享锁；源站失败不丢旧数据，但任务必须保留失败状态。
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
export BOGUAN_DB="${BOGUAN_DB:-$APP/data/boguan.db}"
cd "$APP"
lock_deploy
trap 'exit 130' INT
trap 'exit 143' TERM

CRAWL_FAILED=0
log 'crawl start'
if ! bun apps/crawler/src/cli.ts --mode=incremental; then
  CRAWL_FAILED=1
  log '抓取失败：继续校验已有数据，本次任务最终返回失败供告警'
fi

log 'db check --fix --prune --strict'
# --strict 要求最近抓取批次为 ok；失败仍继续发布已有数据，由 publish.sh 的
# verify_database 拦截数据库异常，本任务最终以失败退出供 OnFailure 告警。
if ! bun apps/ops/src/commands/check.ts --fix --prune --strict; then
  CRAWL_FAILED=1
  log '抓取批次未通过或数据校验失败：继续发布已有数据，任务最终返回失败'
fi

sqlite3 -cmd '.timeout 5000' "$BOGUAN_DB" 'PRAGMA wal_checkpoint(PASSIVE);'
bash "$OPS_DIR/publish.sh" --locked
log 'daily update finished'
exit "$CRAWL_FAILED"
