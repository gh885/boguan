#!/usr/bin/env bash
# 抓取与校验阶段，以抓取账号运行；失败写入状态文件后正常退出，由发布阶段汇总为一次告警。
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
export BOGUAN_DB="${BOGUAN_DB:-$APP/data/boguan.db}"
cd "$APP"
lock_deploy 600
trap 'exit 130' INT
trap 'exit 143' TERM
SRC=$(task_source)

run_task() {
  local script=$1
  shift
  bun "$SRC/$script" "$@"
}

STATUS=ok
log 'db seed'
if ! run_task apps/ops/src/commands/seed.ts; then
  STATUS=failed
  log '种子同步失败：继续尝试抓取，状态交由发布阶段汇总'
fi

log 'crawl start'
if ! run_task apps/crawler/src/cli.ts --mode=incremental; then
  STATUS=failed
  log '抓取失败：继续校验已有数据，状态交由发布阶段汇总'
fi

log 'db check --fix --prune --strict'
# --strict 要求最近抓取批次为 ok；失败仍继续发布已有数据，由 publish.sh 的
# verify_database 拦截数据库异常，最终状态由发布阶段汇总为一次告警。
if ! run_task apps/ops/src/commands/check.ts --fix --prune --strict; then
  STATUS=failed
  log '抓取批次未通过或数据校验失败：状态交由发布阶段汇总'
fi

sqlite3 -cmd '.timeout 5000' "$BOGUAN_DB" 'PRAGMA wal_checkpoint(PASSIVE);'
mkdir -p -- "$(dirname -- "$CRAWL_STATE")"
printf '%s %s\n' "$(date -Is)" "$STATUS" > "$CRAWL_STATE.new"
mv -f -- "$CRAWL_STATE.new" "$CRAWL_STATE"
log "crawl finished status=$STATUS"
exit 0