#!/usr/bin/env bash
# Actions 经 SSH 传完整 SHA 与 Git bundle；服务器不主动联网拉取代码。
set -euo pipefail
umask 022
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
POLICY="$OPS_DIR/deploy-policy.py"
if [[ ${1:-} == --ssh ]]; then
  [[ ${SSH_ORIGINAL_COMMAND:-} =~ ^deploy\ ([0-9a-f]{40})$ ]] || { log '只接受 deploy <完整 SHA>'; exit 1; }
  TARGET=${BASH_REMATCH[1]}
  UNIT="boguan-deploy@$TARGET.service"
  mkdir -p "$APP/.ops/incoming"
  chmod 700 "$APP/.ops/incoming"
  exec 8>"$APP/.ops/incoming.lock"
  flock -w 300 8 || { log '等待代码包接收锁超时'; exit 1; }
  cd "$APP"
  # 先完整接收并核对 bundle，断线或超限不启动发布。
  UPLOAD=$(mktemp "$APP/.ops/incoming/upload-XXXXXX")
  FINAL_BUNDLE="$APP/.ops/incoming/$TARGET.bundle"
  trap 'rm -f -- "$UPLOAD"' EXIT
  if [[ -e $FINAL_BUNDLE ]]; then
    if systemctl is-active --quiet "$UNIT"; then
      log '该提交已有待处理 bundle'
      exit 1
    fi
    rm -f -- "$FINAL_BUNDLE"
  fi
  timeout 120 head -c 52428801 > "$UPLOAD"
  [[ $(stat -c %s "$UPLOAD") -le 52428800 ]] || { log '代码包超过 50 MiB'; exit 1; }
  git bundle verify "$UPLOAD" >/dev/null 2>&1
  [[ $(git bundle list-heads "$UPLOAD" HEAD) == "$TARGET HEAD" ]] || { log '代码包与提交不符'; exit 1; }
  mv "$UPLOAD" "$FINAL_BUNDLE"
  trap 'rm -f -- "$UPLOAD" "$FINAL_BUNDLE"' EXIT
  # 人工升级类变更在 SSH 会话内拒绝：CI 失败即通知提交人，发布单元不失败、不触发服务器告警。
  PREVIOUS=$(git rev-parse HEAD)
  git fetch --no-write-fetch-head --quiet "$APP/.ops/incoming/$TARGET.bundle" HEAD
  git cat-file -e "$TARGET^{commit}" || { log '代码包与提交不符'; exit 1; }
  if ! python3 "$POLICY" "$PREVIOUS" "$TARGET"; then
    log '检测到需人工审批的变更；运行版本未改变'
    exit 1
  fi
  # 代码包交由发布单元消费；SSH 会话断开不得删除单元仍需要的文件。
  trap 'rm -f -- "$UPLOAD"' EXIT
  # systemd 独立管理发布；接收完成后 SSH 断开不会打断切换或回滚。
  if systemctl is-failed --quiet "$UNIT"; then
    sudo -n /usr/bin/systemctl reset-failed "$UNIT"
  fi
  sudo -n /usr/bin/systemctl start "$UNIT"
  systemctl show "$UNIT" -p Result -p ExecMainStatus
  [[ -r $APP/dist/REVISION && $(<"$APP/dist/REVISION") == "$TARGET" ]]
  log "Actions deploy verified: $TARGET"
  exit 0
fi
TARGET=${1:-}
[[ $TARGET =~ ^[0-9a-f]{40}$ ]] || { log '必须提供完整提交 SHA'; exit 1; }
cd "$APP"
mkdir -p .ops
exec 9>"$APP/.ops/deploy.lock"
flock -w 300 9 || { log '等待抓取/发布锁超时'; exit 1; }
if [[ -n ${GITHUB_SHA:-} && $TARGET != "$GITHUB_SHA" ]]; then
  log '目标 SHA 与 Actions 运行 SHA 不一致'
  exit 1
fi
BUNDLE="$APP/.ops/incoming/$TARGET.bundle"
trap 'rm -f -- "$BUNDLE"' EXIT
[[ -z $(git status --porcelain) ]] || { log '工作区存在改动，拒绝部署'; exit 1; }
[[ -f $BUNDLE ]] || { log '缺少 Actions 代码包'; exit 1; }
git bundle verify "$BUNDLE" >/dev/null 2>&1
[[ $(git bundle list-heads "$BUNDLE" HEAD) == "$TARGET HEAD" ]] || { log '代码包与提交不符'; exit 1; }
git fetch --no-write-fetch-head --quiet "$BUNDLE" HEAD
git cat-file -e "$TARGET^{commit}" || exit 1
rm -f -- "$BUNDLE"
PREVIOUS=$(git rev-parse HEAD)
git merge-base --is-ancestor "$PREVIOUS" "$TARGET" || { log '拒绝自动降级或分叉'; exit 1; }
if ! python3 "$POLICY" "$PREVIOUS" "$TARGET"; then
  log '检测到需人工审批的变更；运行版本未改变'
  exit 1
fi
if [[ $PREVIOUS == "$TARGET" && -r dist/REVISION && $(<dist/REVISION) == "$TARGET" ]]; then
  wait_ready
  log "已运行 $TARGET"
  exit 0
fi
bash "$OPS_DIR/backup.sh"
SOURCE_CHANGED=0
MIGRATION_SRC=''
restore_source_on_exit() {
  local status=$?
  trap - EXIT
  if [[ -n $MIGRATION_SRC ]]; then
    rm -rf -- "$MIGRATION_SRC" || true
  fi
  if (( status != 0 && SOURCE_CHANGED == 1 )); then
    if git checkout --quiet --detach "$PREVIOUS" && git diff --quiet HEAD --; then
      log "源码已恢复到 $PREVIOUS；产物回滚由 publish.sh 校验"
    else
      log 'CRITICAL: 源码回退失败，需要人工处理'
    fi
  fi
  exit "$status"
}
trap restore_source_on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
SOURCE_CHANGED=1
git checkout --quiet --detach "$TARGET"
[[ $(git rev-parse HEAD) == "$TARGET" && -z $(git status --porcelain) ]] \
  || { log '检出不完整，拒绝安装配置与发布'; exit 1; }
git diff --quiet HEAD -- || { log '源码与目标提交不一致，拒绝发布'; exit 1; }
DEPLOY_CHANGED=$(git diff --name-only "$PREVIOUS" "$TARGET" -- deploy/)
if [[ -n $DEPLOY_CHANGED ]]; then
  sudo -n /opt/boguan/ops/install-ops.sh
fi
MIGRATIONS_CHANGED=$(git diff --name-only "$PREVIOUS" "$TARGET" -- packages/database/drizzle/)
if [[ -n $MIGRATIONS_CHANGED ]]; then
  MIGRATION_SRC=$(mktemp -d "$APP/.ops/migration-src-XXXXXX")
  git archive HEAD | tar -x -C "$MIGRATION_SRC"
  VP_GIT_HOOKS=0 bun install --cwd "$MIGRATION_SRC" --frozen-lockfile
  bash "$OPS_DIR/migrate-safe.sh" "${BOGUAN_DB:-$APP/data/boguan.db}" "$MIGRATION_SRC"
  rm -rf -- "$MIGRATION_SRC"
  MIGRATION_SRC=''
fi
bash "$OPS_DIR/publish.sh" --locked
[[ $(<dist/REVISION) == "$TARGET" ]] || { log '发布版本不匹配'; exit 1; }
SOURCE_CHANGED=0
log "deploy verified: $TARGET"
