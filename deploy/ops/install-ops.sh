#!/usr/bin/env bash
set -euo pipefail
APP=/srv/boguan-app
OPS_SRC="$APP/deploy/ops"
OPS_DST=/opt/boguan/ops
[[ -d $OPS_SRC && -d $OPS_DST ]] || { echo '运维脚本源或目标目录不存在' >&2; exit 1; }

copy_one() {
  local src=$1 dst=$2 mode=$3 tmp
  tmp="$dst.tmp.$$"
  install -o root -g root -m "$mode" "$src" "$tmp"
  mv -f -- "$tmp" "$dst"
}

sync_ops_scripts() {
  local src
  for src in "$OPS_SRC"/*.sh; do
    [[ -e $src ]] || continue
    copy_one "$src" "$OPS_DST/$(basename -- "$src")" 0755
  done
  for src in "$OPS_SRC"/*.py "$OPS_SRC"/requirements.txt; do
    [[ -e $src ]] || continue
    copy_one "$src" "$OPS_DST/$(basename -- "$src")" 0644
  done
}

sync_systemd() {
  local changed=0 src dst
  for src in "$APP"/deploy/systemd/*; do
    [[ -e $src ]] || continue
    dst="/etc/systemd/system/$(basename -- "$src")"
    if ! cmp -s "$src" "$dst"; then
      copy_one "$src" "$dst" 0644
      changed=1
    fi
  done
  if [[ $changed == 1 ]]; then
    systemctl daemon-reload
  fi
}

sync_caddy() {
  local src="$APP/deploy/Caddyfile" dst=/etc/caddy/Caddyfile tmp
  [[ -f $src && -f $dst ]] || return 0
  cmp -s "$src" "$dst" && return 0
  tmp="$dst.tmp.$$"
  install -o root -g root -m 0644 "$src" "$tmp"
  if ! caddy validate --config "$tmp" >/dev/null 2>&1; then
    rm -f -- "$tmp"
    echo 'Caddyfile 校验失败，保留现有配置' >&2
    return 1
  fi
  mv -f -- "$tmp" "$dst"
  systemctl reload caddy
}

sync_env_example() {
  if [[ ! -e /etc/boguan/ops.env && -f $APP/deploy/ops.env.example ]]; then
    install -o root -g boguan-ops -m 0640 "$APP/deploy/ops.env.example" /etc/boguan/ops.env
  fi
}

sync_sentry_env() {
  if [[ ! -e /etc/boguan/sentry.env ]]; then
    local tmp
    tmp=$(mktemp)
    printf 'SENTRY_DSN=\nSENTRY_TRACES_SAMPLE_RATE=\n' > "$tmp"
    install -o root -g boguan-ops -m 0640 "$tmp" /etc/boguan/sentry.env
    rm -f -- "$tmp"
  fi
}

if ! cmp -s "$OPS_SRC/bootstrap.sh" "$OPS_DST/bootstrap.sh"; then
  copy_one "$OPS_SRC/bootstrap.sh" "$OPS_DST/bootstrap.sh" 0755
  bash "$OPS_SRC/bootstrap.sh"
fi
sync_ops_scripts
sync_systemd
sync_caddy
sync_env_example
sync_sentry_env
