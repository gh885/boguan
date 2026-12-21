#!/usr/bin/env python3
"""运维回归测试：所有重启、HTTP 和构建均在临时目录中模拟。"""
from pathlib import Path
import fcntl
import importlib.util
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import time
from datetime import datetime, timezone
from types import SimpleNamespace
import unittest
from unittest import mock

OPS = Path(__file__).resolve().parent
MOCKS = r'''
curl() {
  local url=${!#}
  if [[ ${SCENARIO:-} == search-fails && $url == *'/search?'* ]]; then
    printf '500'
  elif [[ ${SCENARIO:-} == curl-fails ]]; then
    printf '000'; return 7
  elif [[ ${SCENARIO:-} == edge-fails && $url == https:* && ! -e $APP/.ops/restarted-caddy ]]; then
    printf '502'
  elif [[ ${SCENARIO:-} == rollback && $(readlink "$APP/dist") != releases/old ]]; then
    printf '500'
  else
    printf '200'
  fi
}
sudo() {
  echo "$*" >> "$APP/.ops/restarts"
  local unit=${!#}
  touch "$APP/.ops/restarted-$unit"
}
sleep() { :; }
git() {
  if [[ $1 == archive ]]; then tar -cf - -C "$APP" package.json; else printf 'test-revision\n'; fi
}
node() { :; }
bun() {
  if [[ $1 == install ]]; then return 0; fi
  printf '%s\n' "$*" >> "$APP/.ops/bun-calls"
  if [[ $* == *"apps/web"* && $* == *"build"* ]]; then
    [[ ${SCENARIO:-} != build-fails ]] || return 1
    [[ $BOGUAN_OUT_DIR == /* ]] || { echo "BOGUAN_OUT_DIR 必须是绝对路径：$BOGUAN_OUT_DIR" >&2; return 1; }
    mkdir -p "$BOGUAN_OUT_DIR/server" "$BOGUAN_OUT_DIR/client"
    echo server > "$BOGUAN_OUT_DIR/server/entry.mjs"
    echo html > "$BOGUAN_OUT_DIR/client/index.html"
    if [[ ${SCENARIO:-} == asset-overlap ]]; then
      mkdir -p "$BOGUAN_OUT_DIR/client/_astro"
      echo current > "$BOGUAN_OUT_DIR/client/_astro/Shared.css"
    fi
    return 0
  fi
  if [[ ${SCENARIO:-} == crawl-fails && $* == *crawler* ]]; then return 1; fi
  if [[ $* == *init.ts* ]]; then
    local n
    n=$(($(cat "$APP/.ops/init-calls" 2>/dev/null || echo 0) + 1))
    echo "$n" > "$APP/.ops/init-calls"
    [[ ${SCENARIO:-} != migration-fails || $n -lt 3 ]] || return 1
    return 0
  fi
  if [[ $* == *check.ts* ]]; then
    local status
    status=$(sqlite3 "$BOGUAN_DB" 'select status from crawl_jobs order by id desc limit 1' 2>/dev/null || true)
    [[ $status == ok ]] || return 1
    return 0
  fi
  return 0
}
export -f curl sudo sleep git bun
'''


class OpsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="boguan-ops-test-")
        self.root = Path(self.temp.name)
        self.app = self.root / "app"
        self.app.mkdir()
        for directory in [".ops", "data", "releases/old/server", "releases/old/client", "node_modules/.bin"]:
            (self.app / directory).mkdir(parents=True, exist_ok=True)
        (self.app / "dist").symlink_to("releases/old", target_is_directory=True)
        (self.app / "package.json").write_text('{"name":"ops-test"}\n')
        self.mocks = self.root / "mocks.sh"
        self.mocks.write_text(MOCKS)
        self.env = dict(os.environ, BOGUAN_APP=str(self.app), BASH_ENV=str(self.mocks),
                        BOGUAN_CRAWL_STATE=str(self.app / ".ops/last-crawl"),
                        BOGUAN_READY_ATTEMPTS="1", BOGUAN_READY_DELAY="0")
        for key in [name for name in self.env if name.startswith("GITHUB_")]:
            self.env.pop(key)
        self.database = self.app / "data/boguan.db"
        with sqlite3.connect(self.database) as db:
            db.executescript("""
                CREATE TABLE posts(id INTEGER PRIMARY KEY);
                CREATE VIRTUAL TABLE posts_fts USING fts5(title_tokens, body_tokens, content='');
                INSERT INTO posts VALUES(1);
                INSERT INTO posts_fts(rowid,title_tokens,body_tokens) VALUES(1,'mysql','test');
                CREATE TABLE crawl_jobs(id INTEGER PRIMARY KEY, status TEXT);
                INSERT INTO crawl_jobs VALUES(1,'ok');
            """)

    def tearDown(self):
        self.temp.cleanup()

    def run_script(self, name, *args, scenario=""):
        return subprocess.run(["bash", str(OPS / name), *map(str, args)],
                              env=dict(self.env, SCENARIO=scenario), capture_output=True,
                              text=True, timeout=30)

    def run_daily(self, scenario=""):
        crawl = self.run_script("crawl.sh", scenario=scenario)
        if crawl.returncode != 0:
            return crawl
        release = self.run_script("release.sh", scenario=scenario)
        release.stdout = crawl.stdout + release.stdout
        release.stderr = crawl.stderr + release.stderr
        return release

    def restarts(self):
        path = self.app / ".ops/restarts"
        return path.read_text() if path.exists() else ""

    def test_healthy_site_does_not_restart(self):
        result = self.run_script("healthcheck.sh")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.restarts(), "")

    def test_search_failure_restarts_web_and_stays_failed(self):
        result = self.run_script("healthcheck.sh", scenario="search-fails")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("restart boguan-web", self.restarts())
        self.assertNotIn("restart caddy", self.restarts())
        self.assertNotIn("recovered", result.stdout)

    def test_public_failure_restarts_proxy_and_verifies_search(self):
        result = self.run_script("healthcheck.sh", scenario="edge-fails")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("restart caddy", self.restarts())
        self.assertNotIn("restart boguan-web", self.restarts())

    def test_curl_failure_has_one_status_code_and_stays_failed(self):
        result = self.run_script("healthcheck.sh", scenario="curl-fails")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("home=000 list=000 search=000", result.stdout)
        self.assertNotIn("000000", result.stdout)

    def test_probe_falls_back_when_app_path_drifts(self):
        env = dict(self.env, BOGUAN_APP=str(self.root / "stale"), BOGUAN_APP_FALLBACK=str(self.app))
        env.pop("BOGUAN_PROBE_HEARTBEAT", None)
        result = subprocess.run(["bash", str(OPS / "healthcheck.sh")], env=env,
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("不是应用目录，改用", result.stdout)
        self.assertTrue((self.app / ".ops/probe-success").is_file())

    def test_probe_fails_loudly_when_no_app_directory_exists(self):
        env = dict(self.env, BOGUAN_APP=str(self.root / "stale"), BOGUAN_APP_FALLBACK=str(self.root / "gone"))
        result = subprocess.run(["bash", str(OPS / "healthcheck.sh")], env=env,
                                capture_output=True, text=True, timeout=30)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("都不是应用目录", result.stdout)

    def test_healthy_probe_writes_heartbeat(self):
        result = self.run_script("healthcheck.sh")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((self.app / ".ops/probe-success").is_file())

    def test_failed_probe_does_not_write_heartbeat(self):
        result = self.run_script("healthcheck.sh", scenario="search-fails")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.app / ".ops/probe-success").exists())

    def test_restart_log_keeps_a_rolling_day(self):
        stale = int(time.time() - 30 * 3600)
        fresh = int(time.time() - 3600)
        entries = "\n".join(str(stale + i) for i in range(30)) + f"\n{fresh}\n"
        (self.app / ".ops/publish-times").write_text(entries)
        result = self.run_script("publish.sh")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        kept = [int(x) for x in (self.app / ".ops/publish-times").read_text().split()]
        self.assertEqual(len(kept), 2)
        self.assertIn(fresh, kept)

    def test_successful_publish_switches_and_keeps_previous(self):
        result = self.run_script("publish.sh")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        target = os.readlink(self.app / "dist")
        self.assertNotEqual(target, "releases/old")
        # Web 的 systemd 单元把 $APP 只读 bind 到 /srv/boguan；绝对软链在沙箱里指不到目标。
        self.assertFalse(os.path.isabs(target), target)
        self.assertTrue(target.startswith("releases/"), target)
        self.assertTrue((self.app / "releases/old").is_dir())
        self.assertEqual((self.app / "dist").stat().st_mode & 0o777, 0o755)
        self.assertEqual((self.app / "dist/REVISION").read_text(), "test-revision\n")
        self.assertEqual(len((self.app / ".ops/publish-times").read_text().split()), 1)

    @unittest.skipUnless(shutil.which("sqlite3"), "需要 sqlite3 CLI")
    def test_crawl_uses_active_release_source_and_dependencies(self):
        release = self.app / "releases/20260101-000000-active"
        src = release / "src"
        (src / "node_modules").mkdir(parents=True)
        (src / "package.json").write_text("{}\n")
        (release / "dist").mkdir(parents=True)
        (self.app / "dist").unlink()
        (self.app / "dist").symlink_to("releases/20260101-000000-active/dist", target_is_directory=True)
        result = self.run_script("crawl.sh")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        calls = (self.app / ".ops/bun-calls").read_text().splitlines()
        self.assertTrue(calls, result.stdout + result.stderr)
        self.assertTrue(all(str(src) in line for line in calls), calls)
        self.assertNotIn("当前 release 缺少", result.stdout + result.stderr)

    @unittest.skipUnless(shutil.which("sqlite3"), "需要 sqlite3 CLI")
    def test_crawl_falls_back_when_active_release_lacks_source(self):
        result = self.run_script("crawl.sh")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("当前 release 缺少源码与依赖副本", result.stderr)
        calls = (self.app / ".ops/bun-calls").read_text().splitlines()
        self.assertTrue(calls)
        self.assertTrue(all(str(self.app) + "/apps/" in line for line in calls), calls)

    def test_publish_preserves_new_assets_when_previous_names_overlap(self):
        assets = self.app / "releases/old/client/_astro"
        assets.mkdir(parents=True)
        (assets / "Shared.css").write_text("old")
        (assets / "Legacy.css").write_text("legacy")
        result = self.run_script("publish.sh", scenario="asset-overlap")
        self.assertEqual(result.returncode, 0, result.stdout)
        target = self.app / os.readlink(self.app / "dist") / "client/_astro"
        self.assertEqual((target / "Shared.css").read_text().strip(), "current")
        self.assertEqual((target / "Legacy.css").read_text(), "legacy")

    def test_publish_carries_previous_hashed_assets(self):
        assets = self.app / "releases/old/client/_astro"
        assets.mkdir(parents=True)
        legacy = assets / "App.OLDHASH.css"
        legacy.write_text("body{}")
        result = self.run_script("publish.sh")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        target = os.readlink(self.app / "dist")
        carried = self.app / target / "client/_astro/App.OLDHASH.css"
        self.assertTrue(carried.is_file(), result.stdout)
        self.assertEqual(carried.stat().st_ino, legacy.stat().st_ino)
        self.assertEqual(carried.read_text(), "body{}")

    def test_failed_build_never_switches(self):
        result = self.run_script("publish.sh", scenario="build-fails")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(os.readlink(self.app / "dist"), "releases/old")
        self.assertEqual(self.restarts(), "")

    def test_failed_new_release_rolls_back_but_returns_failure(self):
        result = self.run_script("publish.sh", scenario="rollback")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(os.readlink(self.app / "dist"), "releases/old")
        self.assertIn("rollback verified", result.stdout)
        self.assertEqual(self.restarts().count("restart boguan-web"), 2)
        self.assertEqual(self.restarts().count("reset-failed boguan-web"), 2)

    def test_inconsistent_database_blocks_publication(self):
        with sqlite3.connect(self.database) as db:
            db.execute("INSERT INTO posts VALUES(2)")
        result = self.run_script("publish.sh")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(os.readlink(self.app / "dist"), "releases/old")
        self.assertEqual(self.restarts(), "")

    @unittest.skipUnless(shutil.which("sqlite3"), "需要 sqlite3 CLI")
    def test_backup_restore_and_tamper_detection(self):
        self.env["BOGUAN_BACKUP_DIR"] = str(self.root / "backups")
        result = self.run_script("backup.sh")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        backup = next((self.root / "backups").glob("*.db.gz"))
        self.assertEqual(backup.stat().st_mode & 0o777, 0o600)
        restore = self.run_script("restore-check.sh", backup, self.root / "restore")
        self.assertEqual(restore.returncode, 0, restore.stdout + restore.stderr)
        with sqlite3.connect(self.root / "restore/boguan.db") as db:
            self.assertEqual(db.execute("SELECT count(*) FROM posts").fetchone()[0], 1)
        duplicate = self.run_script("restore-check.sh", backup, self.root / "restore")
        self.assertNotEqual(duplicate.returncode, 0)
        with backup.open("ab") as out:
            out.write(b"tampered")
        tampered = self.run_script("restore-check.sh", backup, self.root / "tampered")
        self.assertNotEqual(tampered.returncode, 0)
        self.assertFalse((self.root / "tampered").exists())

    def test_health_does_not_restart_during_publication(self):
        with (self.app / '.ops/deploy.lock').open('w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            result = self.run_script('healthcheck.sh', scenario='search-fails')
        self.assertEqual(result.returncode, 0)
        self.assertEqual(self.restarts(), '')
        self.assertIn('发布中', result.stdout)

    @unittest.skipUnless(shutil.which('sqlite3'), '需要 sqlite3 CLI')
    def test_migration_preflight_keeps_single_verified_backup(self):
        self.env['BOGUAN_BACKUP_DIR'] = str(self.root / 'premig')
        result = self.run_script('migrate-safe.sh')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        premig = self.root / 'premig' / 'pre-migration'
        backups = list(premig.glob('boguan-pre-migration-*.db.gz'))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].stat().st_mode & 0o777, 0o600)
        self.assertTrue((premig / (backups[0].name + '.sha256')).exists())
        self.assertNotIn('CRITICAL', result.stdout)
        self.assertEqual((self.app / '.ops/init-calls').read_text().strip(), '3')

    @unittest.skipUnless(shutil.which('sqlite3'), '需要 sqlite3 CLI')
    def test_failed_migration_restores_verified_database(self):
        self.env['BOGUAN_BACKUP_DIR'] = str(self.root / 'premig')
        result = self.run_script('migrate-safe.sh', scenario='migration-fails')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('CRITICAL: migration failed', result.stdout)
        self.assertIn('stop boguan-web', self.restarts())
        self.assertIn('start boguan-web', self.restarts())
        self.assertIn('verified database restore complete', result.stdout)
        with sqlite3.connect(self.database) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM posts').fetchone()[0], 1)

    @unittest.skipUnless(shutil.which('sqlite3'), '需要 sqlite3 CLI')
    def test_crawl_failure_can_publish_but_task_stays_failed(self):
        result = self.run_daily(scenario='crawl-fails')
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('published and verified', result.stdout)
        self.assertNotEqual(os.readlink(self.app / 'dist'), 'releases/old')

    @unittest.skipUnless(shutil.which('sqlite3'), '需要 sqlite3 CLI')
    def test_inconsistent_database_blocks_daily_publication(self):
        with sqlite3.connect(self.database) as db:
            db.execute("INSERT INTO posts VALUES(2)")
        result = self.run_daily()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(os.readlink(self.app / 'dist'), 'releases/old')
        self.assertEqual(self.restarts(), '')
        self.assertNotIn('published and verified', result.stdout)

    @unittest.skipUnless(shutil.which('sqlite3'), '需要 sqlite3 CLI')
    def test_partial_crawl_is_not_reported_as_success(self):
        with sqlite3.connect(self.database) as db:
            db.execute("UPDATE crawl_jobs SET status='partial'")
        result = self.run_daily()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('published and verified', result.stdout)

    def test_missing_cloudmonitor_config_fails_without_marker(self):
        spec = importlib.util.spec_from_file_location('ops_notify', OPS / 'notify.py')
        notify = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(notify)
        environment = dict(self.env, BOGUAN_CMS_GROUP_ID='', BOGUAN_CMS_REGION='', BOGUAN_RAM_ROLE='')
        with mock.patch.dict(os.environ, environment, clear=True), \
                mock.patch.object(notify.sys, 'argv', ['notify.py', 'boguan-health.service']), \
                mock.patch.object(notify.subprocess, 'run') as command:
            command.return_value.stdout = 'Result=exit-code\nExecMainStatus=1'
            with self.assertRaises(SystemExit):
                notify.main()
            self.assertFalse((self.app / '.ops/alerts/boguan-health.service').exists())

    def test_cloudmonitor_rejection_does_not_throttle_next_attempt(self):
        spec = importlib.util.spec_from_file_location('ops_notify', OPS / 'notify.py')
        notify = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(notify)
        environment = dict(self.env)
        with mock.patch.dict(os.environ, environment, clear=True), \
                mock.patch.object(notify.sys, 'argv', ['notify.py', 'boguan-health.service']), \
                mock.patch.object(notify.subprocess, 'run') as command, \
                mock.patch.object(notify, 'publish_cloudmonitor') as publish:
            command.return_value.stdout = 'Result=exit-code\nExecMainStatus=1'
            publish.side_effect = SystemExit('上报失败')
            with self.assertRaises(SystemExit):
                notify.main()
            marker = self.app / '.ops/alerts/boguan-health.service'
            self.assertFalse(marker.exists())
            publish.side_effect = None
            notify.main()
            self.assertTrue(marker.exists())
            notify.main()
            self.assertEqual(publish.call_count, 2)

    def test_cloudmonitor_validates_ack_and_never_leaks_sdk_exceptions(self):
        spec = importlib.util.spec_from_file_location('ops_notify', OPS / 'notify.py')
        notify = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(notify)
        client = mock.Mock()
        credentials = mock.Mock()
        model = mock.Mock(side_effect=lambda **kwargs: SimpleNamespace(**kwargs))
        modules = {
            'alibabacloud_cms20190101.client': SimpleNamespace(Client=client, RuntimeOptions=model),
            'alibabacloud_cms20190101.models': SimpleNamespace(
                PutCustomEventRequest=model, PutCustomEventRequestEventInfo=model),
            'alibabacloud_credentials.client': SimpleNamespace(Client=credentials),
            'alibabacloud_credentials.models': SimpleNamespace(Config=model),
            'alibabacloud_tea_openapi.models': SimpleNamespace(Config=model),
        }
        environment = dict(self.env, BOGUAN_CMS_GROUP_ID='100000001',
                           BOGUAN_CMS_REGION='cn-beijing', BOGUAN_RAM_ROLE='boguan-ops')
        with mock.patch.dict(os.environ, environment, clear=True), \
                mock.patch.dict(notify.sys.modules, modules):
            send = client.return_value.put_custom_event_with_options
            send.return_value = SimpleNamespace(status_code=200, body=SimpleNamespace(code='500'))
            with self.assertRaises(SystemExit):
                notify.publish_cloudmonitor('boguan-health.service', 'test message')
            send.return_value.body.code = '200'
            notify.publish_cloudmonitor('boguan-health.service', 'test message')
            request, runtime = send.call_args.args
            self.assertEqual(request.event_info[0].event_name, 'BoguanTaskFailed')
            self.assertEqual(request.event_info[0].group_id, '100000001')
            self.assertFalse(runtime.autoretry)
            config = credentials.call_args.args[0]
            self.assertTrue(config.enable_imds_v2)
            self.assertTrue(config.disable_imds_v1)
            send.side_effect = RuntimeError('SECRET-IN-SIGNED-REQUEST')
            with self.assertRaises(SystemExit) as error:
                notify.publish_cloudmonitor('boguan-health.service', 'test message')
            self.assertNotIn('SECRET-IN-SIGNED-REQUEST', str(error.exception))

    def test_first_ssh_deploy_does_not_reset_unloaded_unit(self):
        subprocess.run(['git', 'init', '-q', str(self.app)], check=True)
        subprocess.run(['git', '-C', str(self.app), '-c', 'user.name=Ops Test',
                        '-c', 'user.email=ops-test@example.invalid', 'commit', '-qm', 'fixture',
                        '--allow-empty'], check=True)
        revision = subprocess.check_output(['git', '-C', str(self.app), 'rev-parse', 'HEAD'], text=True).strip()
        bundle = self.root / 'fixture.bundle'
        subprocess.run(['git', '-C', str(self.app), 'bundle', 'create', str(bundle), 'HEAD'], check=True)
        (self.app / 'dist/REVISION').write_text(revision + '\n')
        self.env['SSH_ORIGINAL_COMMAND'] = 'deploy ' + revision
        mocks = self.root / 'ssh-mocks.sh'
        mocks.write_text(MOCKS + r'''
systemctl() {
  if [[ $1 == is-failed ]]; then return 1; fi
  printf 'Result=success\nExecMainStatus=0\n'
}
unset -f git
export -f systemctl
''')
        self.env['BASH_ENV'] = str(mocks)
        result = subprocess.run(['bash', str(OPS / 'deploy-ref.sh'), '--ssh'],
                                input=bundle.read_bytes(), env=self.env, capture_output=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        # bundle 交由发布单元消费；单元被 mock 时接收方不得删除它，SSH 断开不能打断发布。
        self.assertTrue((self.app / f'.ops/incoming/{revision}.bundle').exists())
        self.assertIn('start boguan-deploy@' + revision + '.service', self.restarts())
        self.assertNotIn('reset-failed', self.restarts())

    def test_deploy_rejects_invalid_commands_and_rolls_back_source(self):
        old_revision, target = 'a' * 40, 'b' * 40
        (self.app / 'dist/REVISION').write_text(old_revision + '\n')
        ops = self.root / 'deploy-ops'
        ops.mkdir()
        for name in ['deploy-ref.sh', 'deploy-policy.py', 'lib.sh']:
            shutil.copy2(OPS / name, ops / name)
        (ops / 'backup.sh').write_text('#!/usr/bin/env bash\necho backup >> "$BOGUAN_APP/.ops/steps"\n')
        (ops / 'migrate-safe.sh').write_text('''#!/usr/bin/env bash
set -eu
[[ -d $2 && -f $2/package.json ]] || exit 1
printf 'migrate %s %s\\n' "$1" "$2" >> "$BOGUAN_APP/.ops/steps"
''')
        (ops / 'publish.sh').write_text('''#!/usr/bin/env bash
set -eu
echo publish >> "$BOGUAN_APP/.ops/steps"
[[ ${SCENARIO:-} != publish-fails ]] || exit 1
printf '%s\\n' bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb > "$BOGUAN_APP/dist/REVISION"
''')
        mocks = self.root / 'deploy-mocks.sh'
        (ops / 'deploy-policy.py').write_text('''#!/usr/bin/env python3
import os
import sys
if os.environ.get("SCENARIO") == "sensitive-change":
    print("MANUAL simulated sensitive change")
    raise SystemExit(1)
''')
        mocks.write_text(MOCKS + r'''
python3() {
  if [[ $1 == *deploy-policy.py ]]; then
    [[ ${SCENARIO:-} != sensitive-change ]] || { echo 'MANUAL simulated sensitive change'; return 1; }
    return 0
  fi
  command python3 "$@"
}
git() {
  case "$1" in
    status)
      if [[ ${SCENARIO:-} == checkout-dirty && -e $APP/.ops/current-revision ]]; then
        printf ' M deploy/ops/deploy-ref.sh\n'
      fi ;;
    fetch|merge-base|cat-file) return 0 ;;
    bundle)
      if [[ $2 == list-heads ]]; then printf '%s HEAD\n' bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb; fi ;;
    rev-parse)
      if [[ $2 == FETCH_HEAD ]]; then printf '%s\n' bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
      elif [[ -e $APP/.ops/current-revision ]]; then cat "$APP/.ops/current-revision"
      else printf '%s\n' aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; fi ;;
    archive) tar -cf - -C "$APP" package.json ;;
    diff)
      [[ ${SCENARIO:-} != sensitive-change ]] || return 1
      if [[ ${SCENARIO:-} == migration-change && $* == *--name-only* && $* == *packages/database/drizzle/* ]]; then
        printf 'packages/database/drizzle/0002_change.sql\n'
        return 0
      fi
      [[ ${SCENARIO:-} != checkout-dirty || $* != *--quiet* ]] ;;
    checkout)
      echo "${!#}" >> "$APP/.ops/checkouts"
      echo "${!#}" > "$APP/.ops/current-revision" ;;
    *) return 1 ;;
  esac
}
export -f git
''')
        self.env['BASH_ENV'] = str(mocks)
        for invalid in ['', 'main', 'b' * 39, target + ';id']:
            result = self.run_script(ops / 'deploy-ref.sh', invalid)
            self.assertNotEqual(result.returncode, 0)
        self.env['SSH_ORIGINAL_COMMAND'] = 'deploy ' + target + ';id'
        result = self.run_script(ops / 'deploy-ref.sh', '--ssh')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.restarts(), '')
        self.env['SSH_ORIGINAL_COMMAND'] = 'deploy ' + target
        result = subprocess.run(
            ['bash', str(ops / 'deploy-ref.sh'), '--ssh'], input='',
            env=dict(self.env, SCENARIO='sensitive-change'), capture_output=True, text=True, timeout=15,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('需人工审批', result.stdout)
        self.assertEqual(self.restarts(), '')
        self.assertFalse((self.app / f'.ops/incoming/{target}.bundle').exists())
        result = self.run_script(ops / 'deploy-ref.sh', old_revision)
        self.assertNotEqual(result.returncode, 0)
        incoming = self.app / '.ops/incoming'
        incoming.mkdir(exist_ok=True)
        bundle = incoming / f'{target}.bundle'
        bundle.touch()
        result = self.run_script(ops / 'deploy-ref.sh', target, scenario='sensitive-change')
        self.assertNotEqual(result.returncode, 0)
        checkouts = self.app / '.ops/checkouts'
        self.assertFalse(checkouts.exists())
        bundle.touch()
        result = self.run_script(ops / 'deploy-ref.sh', target, scenario='publish-fails')
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(checkouts.exists(), result.stdout + result.stderr)
        self.assertEqual(checkouts.read_text().splitlines(), [target, old_revision])
        self.assertEqual((self.app / 'dist/REVISION').read_text().strip(), old_revision)
        checkouts.unlink()
        (self.app / '.ops/current-revision').unlink()
        bundle.touch()
        result = self.run_script(ops / 'deploy-ref.sh', target, scenario='checkout-dirty')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('检出不完整', result.stdout)
        self.assertEqual((self.app / '.ops/steps').read_text().splitlines().count('publish'), 1)
        self.assertEqual((self.app / 'dist/REVISION').read_text().strip(), old_revision)
        checkouts.unlink()
        (self.app / '.ops/current-revision').unlink()
        bundle.touch()
        result = self.run_script(ops / 'deploy-ref.sh', target)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(checkouts.read_text().splitlines(), [target])
        self.assertEqual((self.app / 'dist/REVISION').read_text().strip(), target)
        (self.app / 'dist/REVISION').write_text('stale-before-migration\n')
        bundle.touch()
        result = self.run_script(ops / 'deploy-ref.sh', target, scenario='migration-change')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        migration = [line for line in (self.app / '.ops/steps').read_text().splitlines()
                     if line.startswith('migrate ')]
        self.assertEqual(len(migration), 1, result.stdout + result.stderr)
        self.assertIn('migration-src-', migration[0])
        self.assertEqual(list((self.app / '.ops').glob('migration-src-*')), [])

    def test_unconfigured_offsite_does_not_claim_success(self):
        self.env.pop("BOGUAN_OSS_BUCKET", None)
        result = self.run_script("offsite.sh")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.app / ".ops/offsite-success").exists())


class WatchdogTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="boguan-watchdog-")
        self.root = Path(self.temp.name)
        self.app = self.root / "app"
        (self.app / "data").mkdir(parents=True)
        (self.app / ".ops").mkdir()
        (self.app / "dist").mkdir()
        (self.app / "dist/REVISION").write_text("test\n")
        self.backups = self.root / "backups"
        self.backups.mkdir()
        (self.backups / "boguan-20260101-000000.db.gz").write_bytes(b"x")
        self.log = self.root / "access.json"
        self.log.write_text("")
        with sqlite3.connect(self.app / "data/boguan.db") as db:
            db.executescript(
                """
                CREATE TABLE posts(id INTEGER PRIMARY KEY, first_seen_at TEXT);
                CREATE TABLE crawl_jobs(id INTEGER PRIMARY KEY, status TEXT, finished_at TEXT);
                CREATE TABLE sources(slug TEXT, enabled INTEGER, last_run_at TEXT, blocked_at TEXT);
                """
            )
        self.stamp_new()
        (self.app / ".ops/probe-success").write_text("now\n")

    def tearDown(self):
        self.temp.cleanup()

    def stamp_new(self):
        recent = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        with sqlite3.connect(self.app / "data/boguan.db") as db:
            db.execute("DELETE FROM posts")
            db.execute("DELETE FROM crawl_jobs")
            db.execute("DELETE FROM sources")
            db.execute("INSERT INTO posts VALUES(1, ?)", (recent,))
            db.execute("INSERT INTO crawl_jobs VALUES(1, 'ok', ?)", (recent,))
            db.execute("INSERT INTO sources VALUES('demo', 1, ?, NULL)", (recent,))

    def run_watchdog(self, app=None, extra=None):
        env = dict(os.environ, BOGUAN_APP=str(app or self.app), BOGUAN_BACKUP_DIR=str(self.backups),
                   BOGUAN_ACCESS_LOG=str(self.log), BOGUAN_PUBLIC_URL="http://127.0.0.1:9",
                   BOGUAN_DISK_FREE_MB="0", BOGUAN_DISK_USED_PCT="100")
        env.update(extra or {})
        env.pop("BOGUAN_OSS_BUCKET", None)
        return subprocess.run(["python3", str(OPS / "watchdog.py")], env=env,
                              capture_output=True, text=True, timeout=30)

    def write_log(self, count, offset_seconds):
        stamp = time.time() + offset_seconds
        lines = [json.dumps({"ts": stamp, "status": 502, "request": {"uri": "/"}})] * count
        self.log.write_text("\n".join(lines) + "\n")

    def test_clean_state_passes(self):
        result = self.run_watchdog()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_stale_content_is_reported(self):
        with sqlite3.connect(self.app / "data/boguan.db") as db:
            db.execute("UPDATE posts SET first_seen_at = '2020-01-01T00:00:00.000Z'")
        result = self.run_watchdog()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("7 天没有新文章入库", result.stderr)

    def test_5xx_outside_publish_window_is_reported(self):
        os.utime(self.app / "dist/REVISION", (time.time() - 7200, time.time() - 7200))
        self.write_log(5, -3600)
        result = self.run_watchdog()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("窗口外 5xx 5 条", result.stderr)

    def test_5xx_inside_publish_window_is_tolerated(self):
        os.utime(self.app / "dist/REVISION", (time.time(), time.time()))
        self.write_log(6, -60)
        result = self.run_watchdog()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def fake_systemctl(self, moment):
        bindir = self.root / "bin"
        bindir.mkdir(exist_ok=True)
        fake = bindir / "systemctl"
        fake.write_text("#!/bin/sh\nprintf 'ExecMainStartTimestamp=@%s\\n' " + str(moment))
        fake.chmod(0o755)
        return {"PATH": f"{bindir}:{os.environ['PATH']}"}

    def write_log_at(self, stamp, count):
        self.log.write_text(
            "\n".join(
                json.dumps({"ts": stamp, "status": 502, "request": {"uri": "/"}})
                for _ in range(count)
            )
            + "\n"
        )

    def test_web_restart_covers_its_5xx_without_recorded_publish(self):
        moment = int(time.time() - 3600)
        os.utime(self.app / "dist/REVISION", (moment - 7200, moment - 7200))
        self.write_log_at(moment + 30, 6)
        result = self.run_watchdog(extra=self.fake_systemctl(moment))
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_5xx_away_from_web_restart_is_reported(self):
        moment = int(time.time() - 3600)
        os.utime(self.app / "dist/REVISION", (moment - 7200, moment - 7200))
        self.write_log_at(moment + 30, 6)
        result = self.run_watchdog(extra=self.fake_systemctl(moment - 7200))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("窗口外 5xx 6 条", result.stderr)

    def prepare_hist(self):
        moment = int(time.time() - 30 * 3600)
        os.utime(self.app / "dist/REVISION", (moment, moment))
        return int(time.time() - 40 * 3600)

    def test_repeated_historical_5xx_alerts_only_once(self):
        stale = self.prepare_hist()
        self.write_log_at(int(time.time() - 18 * 3600), 6)
        first = self.run_watchdog(extra=self.fake_systemctl(stale))
        self.assertNotEqual(first.returncode, 0)
        self.assertIn("发布窗口外 5xx 6 条", first.stderr)
        second = self.run_watchdog(extra=self.fake_systemctl(stale))
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertTrue((self.app / ".ops/5xx-alerted").exists())

    def test_resolved_5xx_clears_the_hold_down(self):
        stale = self.prepare_hist()
        self.write_log_at(int(time.time() - 18 * 3600), 6)
        self.run_watchdog(extra=self.fake_systemctl(stale))
        self.assertTrue((self.app / ".ops/5xx-alerted").exists())
        self.log.write_text("")
        result = self.run_watchdog(extra=self.fake_systemctl(stale))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse((self.app / ".ops/5xx-alerted").exists())

    def test_fresh_burst_alerts_even_while_hold_down_exists(self):
        stale = self.prepare_hist()
        self.write_log_at(int(time.time() - 18 * 3600), 6)
        self.run_watchdog(extra=self.fake_systemctl(stale))
        self.assertTrue((self.app / ".ops/5xx-alerted").exists())
        stamps = [int(time.time() - 18 * 3600)] * 6 + [int(time.time() - 60)] * 6
        lines = [
            json.dumps({"ts": stamp, "status": 502, "request": {"uri": "/"}})
            for stamp in stamps
        ]
        self.log.write_text(chr(10).join(lines) + chr(10))
        result = self.run_watchdog(extra=self.fake_systemctl(stale))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("最近 1 小时窗口外 5xx", result.stderr)

    def test_earlier_publish_moment_covers_its_5xx(self):
        os.utime(self.app / "dist/REVISION", (time.time(), time.time()))
        moment = int(time.time() - 6 * 3600)
        (self.app / ".ops/publish-times").write_text(f"{moment}\n")
        stamp = moment + 30
        self.log.write_text(
            "\n".join(
                json.dumps({"ts": stamp, "status": 502, "request": {"uri": "/"}})
                for _ in range(6)
            )
            + "\n"
        )
        result = self.run_watchdog()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_unreadable_access_log_is_reported(self):
        self.log.unlink()
        self.log.mkdir()
        result = self.run_watchdog()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("访问日志不可读", result.stderr)

    def test_stale_probe_heartbeat_is_reported(self):
        beat = self.app / ".ops/probe-success"
        old = time.time() - 3 * 3600
        os.utime(beat, (old, old))
        result = self.run_watchdog()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("没有成功记录", result.stderr)

    def test_missing_probe_heartbeat_is_reported(self):
        (self.app / ".ops/probe-success").unlink()
        result = self.run_watchdog()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("探活心跳缺失", result.stderr)

    def test_low_disk_is_reported(self):
        result = self.run_watchdog(extra={"BOGUAN_DISK_FREE_MB": str(10**9)})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("磁盘空间不足", result.stderr)

    def test_unusable_app_path_reports_configuration_not_traceback(self):
        result = self.run_watchdog(app=self.root / "missing")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("应用路径不可用", result.stderr)
        self.assertNotIn("Traceback", result.stderr)


class PruneTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="boguan-prune-")
        self.app = Path(self.temp.name)
        self.releases = self.app / "releases"
        self.releases.mkdir()

    def tearDown(self):
        self.temp.cleanup()

    def add_release(self, name):
        target = self.releases / name / "dist"
        target.mkdir(parents=True)
        (target / "REVISION").write_text(name + "\n")
        return target

    def run_prune(self, current, previous):
        (self.app / "dist").unlink(missing_ok=True)
        (self.app / "dist").symlink_to("releases/%s/dist" % current)
        result = subprocess.run(
            ["python3", str(OPS / "prune-releases.py"), str(self.app), "releases/%s/dist" % previous],
            capture_output=True, text=True, timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return {path.name for path in self.releases.iterdir()}

    def test_previous_release_is_never_pruned(self):
        for name in ["a", "c", "d"]:
            self.add_release(name)
        remaining = self.run_prune("d", "c")
        self.assertEqual(remaining, {"a", "c", "d"})

    def test_keeps_three_at_most(self):
        for name in ["a", "b", "c", "d"]:
            self.add_release(name)
        remaining = self.run_prune("d", "c")
        self.assertEqual(remaining, {"b", "c", "d"})


class RepositoryHygieneTests(unittest.TestCase):
    """公开仓库不得包含凭证与真实主机标识；历史提交不在此测试范围内。"""

    PATTERNS = (
        (r"BEGIN (?:RSA|OPENSSH|EC|DSA) " + "PRIVATE" + " KEY", "私钥块"),
        (r"(?<![A-Z0-9])AKIA[0-9A-Z]{16}(?![A-Z0-9])", "AWS 访问密钥"),
        (r"LTAI[0-9A-Za-z]{10,}", "阿里云访问密钥"),
        (r"\bgh[pousr]_[A-Za-z0-9]{30,}\b", "GitHub 令牌"),
        (r"\bxox[baprs]-[A-Za-z0-9-]{10,}", "Slack 令牌"),
        (r"(?<![A-Za-z0-9])sk-[A-Za-z0-9]{32,}", "API 密钥"),
        (r"(?<![A-Za-z0-9])iZ[0-9A-Za-z]{14,}Z(?![A-Za-z0-9])", "ECS 实例 ID"),
        (r"password\s*[:=]\s*['\"]?[^\s'\"]{8,}", "明文密码"),
    )
    ALLOWED_IPV4 = {"127.0.0.1", "100.100.100.200", "255.255.255.255"}
    DOC_IPV4 = ("192.0.2.", "198.51.100.", "203.0.113.")
    SKIP = {"deploy/ops/test_ops.py", "bun.lock", "package-lock.json", "pnpm-lock.yaml"}
    BINARY = (".png", ".jpg", ".jpeg", ".ico", ".webp", ".gz", ".db")

    def test_tracked_files_have_no_secrets_or_public_hosts(self):
        top = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True
        )
        if top.returncode != 0:
            self.skipTest("不在 git 工作区")
        root = Path(top.stdout.strip())
        listing = subprocess.run(["git", "ls-files", "-z"], cwd=root, capture_output=True)
        problems = []
        for raw in listing.stdout.split(b"\0"):
            name = raw.decode()
            if not name or name in self.SKIP or name.endswith(self.BINARY):
                continue
            try:
                text = (root / name).read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            for pattern, label in self.PATTERNS:
                for match in re.finditer(pattern, text):
                    problems.append(f"{name}: {label} {match.group(0)[:14]}")
            for match in re.finditer(r"(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])", text):
                address = match.group(0)
                if address in self.ALLOWED_IPV4 or address.startswith(self.DOC_IPV4):
                    continue
                problems.append(f"{name}: 公网 IP {address}")
        self.assertEqual(problems, [], "公开仓库不得包含凭证与主机标识：" + "; ".join(problems[:5]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
