#!/usr/bin/env bash
# 被运维脚本 source；配置由 systemd EnvironmentFile 注入，不执行配置文件。
OPS_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
APP=${BOGUAN_APP:-/srv/boguan-app}
APP_FALLBACK=${BOGUAN_APP_FALLBACK:-/srv/boguan-app}

export PATH=/usr/local/bin:/usr/bin:/bin:$PATH

log() { echo "[$(date -Is)] $*"; }

# 迁移应用目录时 ops.env 与单元 ExecStart 很容易分叉；探针必须在这种漂移下
# 仍然能运行，否则它和被测服务一起失效，自愈与告警同时缺席。
resolve_app() {
  [[ -f $APP/package.json ]] && return 0
  if [[ -f $APP_FALLBACK/package.json ]]; then
    log "BOGUAN_APP=$APP 不是应用目录，改用 $APP_FALLBACK（核对 /etc/boguan/ops.env）"
    APP=$APP_FALLBACK
    return 0
  fi
  log "BOGUAN_APP=$APP 与 $APP_FALLBACK 都不是应用目录"
  return 1
}

resolve_app || exit 1

export CRAWL_STATE=${BOGUAN_CRAWL_STATE:-/var/lib/boguan-crawler/last-crawl}

task_source() {
  local release src
  if release=$(readlink -f "$APP/dist" 2>/dev/null) \
    && src=$(dirname -- "$release")/src \
    && [[ -f $src/package.json && -d $src/node_modules ]]; then
    printf '%s' "$src"
    return 0
  fi
  log '当前 release 缺少源码与依赖副本，改用工作区依赖' >&2
  printf '%s' "$APP"
}

PUBLIC_URL=${BOGUAN_PUBLIC_URL:-https://boguan.org.cn}
LOCAL_URL=${BOGUAN_LOCAL_URL:-http://127.0.0.1:4321}
LIST_PATH=${BOGUAN_LIST_PATH:-/companies}
SEARCH_PATH='/search?q=MySQL'
HEARTBEAT=${BOGUAN_PROBE_HEARTBEAT:-$APP/.ops/probe-success}

http_code() {
  local code
  if code=$(curl --silent --output /dev/null --write-out '%{http_code}' \
    --connect-timeout 3 --max-time "${BOGUAN_PROBE_TIMEOUT:-8}" "$1" 2>/dev/null); then
    printf '%s' "$code"
  else
    printf '000'
  fi
}

probe_site() {
  local base=$1 home list search
  home=$(http_code "${base%/}/")
  list=$(http_code "${base%/}$LIST_PATH")
  search=$(http_code "${base%/}$SEARCH_PATH")
  log "probe $base home=$home list=$list search=$search"
  [[ $home == 200 && $list == 200 && $search == 200 ]]
}

mark_healthy() {
  printf '%s\n' "$(date -Is)" >"$HEARTBEAT" 2>/dev/null \
    || log "无法写入探活心跳 $HEARTBEAT"
}

probe_all() {
  local failed=0
  probe_site "$LOCAL_URL" || failed=1
  probe_site "$PUBLIC_URL" || failed=1
  return "$failed"
}

wait_ready() {
  local attempt
  for ((attempt = 1; attempt <= ${BOGUAN_READY_ATTEMPTS:-3}; attempt++)); do
    if probe_all; then return 0; fi
    if (( attempt < ${BOGUAN_READY_ATTEMPTS:-3} )); then
      sleep "${BOGUAN_READY_DELAY:-3}"
    fi
  done
  return 1
}

restart_web() {
  # 故障版本可能触发启动速率限制；回滚旧版本前必须解除该限制。
  sudo -n /usr/bin/systemctl reset-failed boguan-web
  sudo -n /usr/bin/systemctl restart boguan-web
  record_restart
}

record_restart() {
  mkdir -p "$APP/.ops"
  local cutoff=$(( $(date +%s) - 86400 ))
  { cat "$APP/.ops/publish-times" 2>/dev/null || true; printf '%s\n' "$(date +%s)"; } \
    | awk -v cutoff="$cutoff" '$1 ~ /^[0-9]+$/ && $1 >= cutoff' \
    | tail -n 200 >"$APP/.ops/publish-times.new"
  mv -f "$APP/.ops/publish-times.new" "$APP/.ops/publish-times"
}

lock_deploy() {
  local wait=${1:-0}
  mkdir -p "$APP/.ops"
  exec 9>"$APP/.ops/deploy.lock"
  if (( wait > 0 )); then
    flock -w "$wait" 9 || { log "等待发布锁 ${wait}s 超时，本次不执行"; return 1; }
  else
    flock -n 9 || { log '已有发布或探活正在执行，请稍后重试'; return 1; }
  fi
}

verify_database() {
  python3 "$OPS_DIR/verify-db.py" "$1"
}
