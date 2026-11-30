#!/usr/bin/env bash
# 构建、切换与验证阶段，以运维账号运行；本次任务唯一的退出状态出口。
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
export BOGUAN_DB="${BOGUAN_DB:-$APP/data/boguan.db}"
cd "$APP"
lock_deploy
trap 'exit 130' INT
trap 'exit 143' TERM

CRAWL_STATUS=unknown
if [[ -r $CRAWL_STATE ]]; then
  CRAWL_STATUS=$(awk 'NF { print $NF }' "$CRAWL_STATE" | tail -n 1)
  [[ -n $CRAWL_STATUS ]] || CRAWL_STATUS=unknown
fi
log "crawl status: $CRAWL_STATUS"

bash "$OPS_DIR/publish.sh" --locked
log 'daily update finished'

if [[ $CRAWL_STATUS == failed ]]; then
  log '抓取阶段未通过：保留任务失败状态供告警'
  exit 1
fi
exit 0