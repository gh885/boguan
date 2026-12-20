#!/usr/bin/env bash
# 从检出的仓库安装运维文件；不拉代码、不安装依赖、不覆盖数据和私有配置。
set -euo pipefail
DEPLOY_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
[[ -d $DEPLOY_DIR/systemd ]] || { echo '请从 deploy/ops/bootstrap.sh 执行' >&2; exit 1; }
APP=/srv/boguan-app
OPS_ROOT=/opt/boguan
BACKUP_DIR=/var/backups/boguan
CRAWL_HOME=/var/lib/boguan-crawler
OPS_HOME=/var/lib/boguan-ops
[[ -f $APP/package.json && -d $APP/dist/server ]] || { echo '缺少应用或首构建产物' >&2; exit 1; }

if ! command -v setfacl >/dev/null 2>&1; then
  echo '缺少 setfacl（apt install acl），无法完成权限分离' >&2
  exit 1
fi

ensure_system_user() {
  local name=$1 home=$2
  if id "$name" >/dev/null 2>&1; then return 0; fi
  if [[ $home == /nonexistent ]]; then
    sudo useradd --system --user-group --no-create-home --home-dir /nonexistent \
      --shell /usr/sbin/nologin "$name"
  else
    sudo useradd --system --user-group --create-home --home-dir "$home" \
      --shell /usr/sbin/nologin "$name"
  fi
}

# 四个账号，一人一域：公网渲染、抓取、运维自动化、人工登录。
ensure_system_user boguan-web /nonexistent
ensure_system_user boguan-crawler /nonexistent
ensure_system_user boguan-ops "$OPS_HOME"
# 强制命令仍经登录 shell 执行，因此运维账号保留 /bin/bash：边界在 authorized_keys 的
# restrict + command=，不在 shell。抓取与 Web 账号无 SSH 需求，继续 nologin。
sudo usermod -s /bin/bash boguan-ops
sudo install -d -m 0750 -o boguan-ops -g boguan-ops "$OPS_HOME"

# 应用目录属主是人工账号，运维账号在它上面执行 git 会被 dubious-ownership 拒绝；
# 显式把该路径加入运维账号的 safe.directory，作用域只到这个仓库。
GITCONFIG=$(mktemp)
printf '[safe]\n\tdirectory = %s\n' "$APP" > "$GITCONFIG"
sudo install -m 0640 -o boguan-ops -g boguan-ops "$GITCONFIG" "$OPS_HOME/.gitconfig"
rm -f "$GITCONFIG"

# 数据库需要三方共读：Web 只读、运维只读（备份与校验）、人工只读（排查）。
# 用共享组表达，避免给每个数据库文件逐个补 ACL——新建的 WAL 会漏。
sudo groupadd --system boguan-data 2>/dev/null || true
for member in boguan-web boguan-ops "$(stat -c %U "$APP")"; do
  sudo usermod -aG boguan-data "$member"
done

sudo install -d -m 2750 -o root -g boguan-ops /etc/boguan
sudo install -d -m 0750 -o boguan-crawler -g boguan-ops "$CRAWL_HOME"
sudo install -d -m 0700 -o boguan-ops -g boguan-ops "$BACKUP_DIR"

if ! sudo test -e /etc/boguan/ops.env; then
  sudo install -m 640 -o root -g boguan-ops "$DEPLOY_DIR/ops.env.example" /etc/boguan/ops.env
fi
if ! sudo test -e /etc/boguan/sentry.env; then
  SENTRY_TMP=$(mktemp)
  printf 'SENTRY_DSN=\nSENTRY_TRACES_SAMPLE_RATE=\n' > "$SENTRY_TMP"
  sudo install -m 640 -o root -g boguan-ops "$SENTRY_TMP" /etc/boguan/sentry.env
  rm -f -- "$SENTRY_TMP"
fi
sudo chown root:boguan-ops /etc/boguan/ops.env
sudo chmod 0640 /etc/boguan/ops.env
if sudo test -e /etc/boguan/ossutilconfig; then
  sudo chown root:boguan-ops /etc/boguan/ossutilconfig
  sudo chmod 0640 /etc/boguan/ossutilconfig
fi

# 运维脚本由 root 拥有、运维账号只读：持有免密的账号不得改写自己要执行的脚本。
# 脚本是公开代码，不需要保密；要防的是持有免密的账号改写自己下一步执行的脚本，
# 因此归 root 拥有、对所有账号可读。仅虚拟环境保持运维账号专属。
sudo install -d -m 0755 -o root -g root "$OPS_ROOT"
sudo install -d -m 0755 -o root -g root "$OPS_ROOT/ops"
sudo install -d -m 0750 -o root -g boguan-ops "$OPS_ROOT/ops-python"
sudo install -o root -g root -m 0755 "$DEPLOY_DIR"/ops/*.sh "$OPS_ROOT/ops/"
sudo install -o root -g root -m 0644 "$DEPLOY_DIR"/ops/*.py "$DEPLOY_DIR"/ops/requirements.txt "$OPS_ROOT/ops/"
# notify.sh 已并入 notify.py（脚本自行切换到 SDK 虚拟环境解释器）；清理旧服务器上的残留文件。
sudo rm -f "$OPS_ROOT/ops/notify.sh" "$OPS_ROOT/ops/daily.sh"
sudo install -m 0644 "$DEPLOY_DIR"/systemd/*.service "$DEPLOY_DIR"/systemd/*.timer /etc/systemd/system/

# 单元 ExecStart 与 ops.env 的 BOGUAN_APP 必须指向同一目录。2026-11-30 18:29 的事故
# 就是两者同时指向迁移前的路径：Web 起不来，探针也起不来，21 分钟无人自愈。
UNIT_APP=$(grep -m1 '^ExecStart=' /etc/systemd/system/boguan-web.service | sed 's|^ExecStart=/usr/local/bin/node ||; s|/dist/server/entry.mjs$||')
OPS_APP=$(sudo sed -n 's|^BOGUAN_APP=||p' /etc/boguan/ops.env | tail -n 1)
if [[ -n $OPS_APP && $OPS_APP != "$UNIT_APP" ]]; then
  echo "ops.env 的 BOGUAN_APP=$OPS_APP 与单元 ExecStart 的 $UNIT_APP 不一致，先对齐再安装" >&2
  exit 1
fi
sudo rm -f /etc/systemd/system/boguan-daily.service /etc/systemd/system/boguan-daily.timer

# 只有本项目白名单；不改动服务器上其它项目或管理员的 sudo 规则。
TEMP=$(mktemp)
trap 'rm -f -- "$TEMP"' EXIT
printf '%s\n' 'boguan-ops ALL=(root) NOPASSWD: /usr/bin/systemctl restart boguan-web, /usr/bin/systemctl stop boguan-web, /usr/bin/systemctl start boguan-web, /usr/bin/systemctl reset-failed boguan-web, /usr/bin/systemctl restart caddy, /usr/bin/systemctl start boguan-deploy@*.service, /usr/bin/systemctl reset-failed boguan-deploy@*.service, /usr/bin/systemctl restart fail2ban, /usr/bin/fail2ban-client -t, /opt/boguan/ops/install-ops.sh' > "$TEMP"
sudo visudo -cf "$TEMP"
sudo install -m 440 -o root -g root "$TEMP" /etc/sudoers.d/boguan-ops
sudo rm -f /etc/sudoers.d/boguan-xun

# 观测面：SSH 防护规则显式对齐 ssh.service，并让人工账号能读访问日志、系统 journal 与内核日志。
if [[ -d /etc/fail2ban/jail.d ]]; then
  sudo install -m 644 "$DEPLOY_DIR/fail2ban/boguan-sshd.local" /etc/fail2ban/jail.d/
  sudo -n /usr/bin/fail2ban-client -t >/dev/null
  sudo -n /usr/bin/systemctl restart fail2ban
fi
HUMAN_USER=$(stat -c %U "$APP")
for group in adm systemd-journal caddy; do
  sudo usermod -aG "$group" "$HUMAN_USER" || true
done
# 访问日志属 caddy 组，watchdog 的 5xx 判据以运维账号读取；缺组成员会让该判据
# 每小时都因 EACCES 失败，变成只看得到登不进去的监测。
sudo usermod -aG caddy boguan-ops

cd "$APP"
# 应用源码与依赖：运维账号按组写（发布要落 releases 与检出），抓取与 Web 只读。
sudo mkdir -p releases
sudo chown -R "$HUMAN_USER":boguan-ops "$APP"
sudo chmod 2775 "$APP"
sudo python3 - "$APP" "$HUMAN_USER" <<'PY'
import grp
import os
from pathlib import Path
import pwd
import subprocess
import sys

app = Path(sys.argv[1])
owner = pwd.getpwnam(sys.argv[2]).pw_uid
group = grp.getgrnam("boguan-ops").gr_gid
paths = subprocess.check_output(["git", "-c", f"safe.directory={app}", "-C", str(app), "ls-files", "-z"])
directories = {app}
for name in paths.decode().split("\0"):
    if not name:
        continue
    path = app / name
    if path.exists() and not path.is_symlink():
        os.chown(path, owner, group)
        os.chmod(path, path.stat().st_mode | 0o060)
    directories.update(parent for parent in path.parents if parent == app or app in parent.parents)
for directory in directories:
    if directory.is_dir() and not directory.is_symlink():
        os.chown(directory, owner, group)
        os.chmod(directory, directory.stat().st_mode | 0o2070)
PY
# git 元数据：属主留人工账号（否则人工账号自己被 dubious-ownership 拦住），
# 组权限给运维账号——发布要往 .git 里建对象、改写索引，靠组的写权限与 setgid 继承。
sudo chown -R "$HUMAN_USER":boguan-ops "$APP/.git" 2>/dev/null || true
sudo find "$APP/.git" -type d -exec chmod g+ws {} + 2>/dev/null || true
sudo find "$APP/.git" -type f -exec chmod g+w {} + 2>/dev/null || true
# 私有环境文件不进公共读：单一属组，且清掉可能继承来的 ACL。
sudo find "$APP" -maxdepth 2 -name '.env*' -exec chown root:boguan-ops {} + -exec chmod 0640 {} + -exec setfacl -b {} + 2>/dev/null || true
# releases 归运维账号：它是发布产物，整树 chown 给人工账号会让旧版本目录不可删，
# 清理阶段因 node_modules 无写权限失败。属主与执行发布的身份一致，Web 仍可穿过只读。
sudo chown -R boguan-ops:boguan-ops "$APP/releases" 2>/dev/null || true
sudo chmod 2775 "$APP/releases"

# 数据库与正文：抓取账号可写，运维账号只读（备份与校验），Web 只读。
# 默认 ACL 让新 WAL 与正文文件保持同样的只读边界。
DATA="$APP/data"
mkdir -p "$DATA" "$DATA/bodies"
sudo chown -R boguan-crawler:boguan-crawler "$DATA"
sudo chgrp boguan-crawler "$DATA"
sudo chmod 2750 "$DATA"
sudo setfacl -b "$DATA"
sudo chgrp boguan-data "$DATA"
sudo setfacl -m g:boguan-data:r-x \
  -m d:u::rw- -m d:g::r-- -m d:m::r-- -m d:o::--- \
  -m d:g:boguan-data:r-- "$DATA"
sudo chgrp boguan-data "$DATA"/boguan.db* 2>/dev/null || true
sudo chmod 0640 "$DATA"/boguan.db* 2>/dev/null || true
sudo chown -R boguan-crawler:boguan-ops "$DATA/bodies"
sudo chmod 0750 "$DATA/bodies"
sudo setfacl -b "$DATA/bodies" 2>/dev/null || true

# 发布锁与通知节流归运维账号；抓取账号只能打开锁文件，不能在 .ops 里造文件。
sudo install -d -m 2750 -o boguan-ops -g boguan-ops "$APP/.ops"
sudo chown -R boguan-ops:boguan-ops "$APP/.ops"
sudo setfacl -b "$APP/.ops"
sudo setfacl -m g:boguan-crawler:r-x "$APP/.ops"
sudo touch "$APP/.ops/deploy.lock"
sudo chown boguan-ops:boguan-crawler "$APP/.ops/deploy.lock"
sudo chmod 0660 "$APP/.ops/deploy.lock"

if [[ ! -L dist ]]; then
  INITIAL="releases/$(date +%Y%m%d-%H%M%S)-initial"
  mv dist "$INITIAL"
  ln -s "$INITIAL" dist
fi
sudo systemd-analyze verify /etc/systemd/system/boguan-*.service /etc/systemd/system/boguan-*.timer
sudo systemctl daemon-reload
sudo systemctl enable boguan-web.service
sudo systemctl enable --now boguan-health.timer boguan-backup.timer boguan-crawl.timer boguan-watchdog.timer
sudo systemctl reset-failed boguan-web
sudo systemctl restart boguan-web
bash -c 'source /opt/boguan/ops/lib.sh; wait_ready'
# 立即跑一轮探针：写入心跳，否则 watchdog 在首次心跳前会报「心跳缺失」。
sudo systemctl start boguan-health.service \
  || echo '探针首轮失败，见 journalctl -u boguan-health' >&2
systemctl list-timers 'boguan-*' --no-pager
echo '基础服务已安装；异地备份、通知与外部探测的验收步骤见 deploy/README.md'
