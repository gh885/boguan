#!/usr/bin/env bash
set -euo pipefail
umask 022
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
cd "$APP"

if [[ ${1:-} != --locked ]]; then
  lock_deploy
elif ! flock -n 9; then
  log '未持有发布锁'
  exit 1
fi

[[ -L dist && -d dist/server && -d dist/client ]] || { log 'dist 必须指向完整 release'; exit 1; }
PREVIOUS=$(readlink dist)
verify_database "${BOGUAN_DB:-$APP/data/boguan.db}"
mkdir -p "$APP/releases"
OUT=$(mktemp -d "$APP/releases/$(date +%Y%m%d-%H%M%S)-XXXXXX")
SRC="$OUT/src"
mkdir -p "$SRC"
chmod 755 "$OUT" "$SRC"
git archive HEAD | tar -x -C "$SRC"
REL=${OUT#"$APP/"}
SWITCHED=0

rollback_on_exit() {
  local status=$?
  trap - EXIT
  if (( status != 0 && SWITCHED == 1 )); then
    log "发布失败，自动回滚 -> $PREVIOUS"
    if ln -sfn "$PREVIOUS" dist.new && mv -Tf dist.new dist \
      && restart_web && wait_ready; then
      log 'rollback verified: 旧版本已恢复；本次发布仍记失败'
    else
      log 'CRITICAL: 回滚校验失败，需要人工处理'
    fi
  fi
  exit "$status"
}
trap rollback_on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

log "install immutable release dependencies -> $SRC"
VP_GIT_HOOKS=0 bun install --cwd "$SRC" --frozen-lockfile
(
  cd "$SRC"
  node --input-type=module -e "import 'better-sqlite3'; await import('@node-rs/jieba')"
)
log "build -> $OUT/dist"
BOGUAN_DB=${BOGUAN_DB:-$APP/data/boguan.db} BOGUAN_OUT_DIR="$OUT/dist" bun run --cwd "$SRC/apps/web" build
[[ -s $OUT/dist/server/entry.mjs && -s $OUT/dist/client/index.html ]] || { log '构建产物不完整'; exit 1; }
ln -s src/node_modules "$OUT/node_modules"
ln -s ../node_modules "$OUT/dist/node_modules"
printf '%s\n' "$(git rev-parse HEAD)" > "$OUT/dist/REVISION"

# 旧 HTML 仍会请求上一版哈希资源；切链前把上一版静态文件挂进新 release，避免缓存页面 404。
if [[ -d $PREVIOUS/client/_astro ]]; then
  mkdir -p "$OUT/dist/client/_astro"
  cp -al "$PREVIOUS/client/_astro/." "$OUT/dist/client/_astro/" 2>/dev/null \
    || cp -a "$PREVIOUS/client/_astro/." "$OUT/dist/client/_astro/"
fi

SWITCHED=1
ln -sfn "$REL/dist" dist.new
mv -Tf dist.new dist
restart_web
wait_ready
SWITCHED=0
log "published and verified -> $OUT"

python3 - "$APP" "$PREVIOUS" <<'PY'
from pathlib import Path
import shutil
import sys
root = Path(sys.argv[1])
protected = {(root / 'dist').resolve(), (root / sys.argv[2]).resolve()}
releases = sorted((root / 'releases').iterdir(), key=lambda p: p.name, reverse=True)
kept = len(protected)
for release in releases:
    if not release.is_dir() or release.is_symlink() or release.resolve() in protected:
        continue
    if kept < 3:
        kept += 1
    else:
        shutil.rmtree(release)
PY
