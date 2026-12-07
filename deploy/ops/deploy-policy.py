import json
import re
import subprocess
import sys
from pathlib import PurePosixPath


def changed_paths(previous, target):
    result = subprocess.run(
        ["git", "diff", "--name-status", "-z", previous, target],
        check=True,
        capture_output=True,
    )
    fields = [field.decode() for field in result.stdout.split(b"\0") if field]
    changed = []
    index = 0
    while index < len(fields):
        status = fields[index]
        index += 1
        if status.startswith(("R", "C")):
            changed.append((status, fields[index]))
            index += 2
        else:
            changed.append((status, fields[index]))
            index += 1
    return changed


def migration_is_additive(path, target):
    result = subprocess.run(
        ["git", "show", f"{target}:{path}"],
        check=True,
        capture_output=True,
        text=True,
    )
    sql = result.stdout.strip()
    if ";" in sql.rstrip(";") or not sql.endswith(";"):
        return False
    normalized = " ".join(sql[:-1].split())
    return re.fullmatch(
        r"(?is)ALTER TABLE [`\"\[]?[a-z_][\w]*[`\"\]]? ADD(?: COLUMN)? [`\"\[]?[a-z_][\w]*[`\"\]]? "
        r"(?:INTEGER|TEXT|REAL|BLOB)(?: NOT NULL DEFAULT (?:'[^']*'|\"[^\"]*\"|[-+]?\d+(?:\.\d+)?|NULL))?",
        normalized,
    ) is not None


def journal_entries(revision):
    result = subprocess.run(
        ["git", "show", f"{revision}:packages/database/drizzle/meta/_journal.json"],
        check=True,
        capture_output=True,
        text=True,
    )
    entries = json.loads(result.stdout).get("entries", [])
    if not isinstance(entries, list) or any(not isinstance(entry, dict) for entry in entries):
        raise ValueError("invalid migration journal")
    return entries


def journal_migrations(entries):
    return {
        f"packages/database/drizzle/{entry['tag']}.sql"
        for entry in entries
        if isinstance(entry.get("tag"), str)
    }


def classify(previous, target):
    manual = []
    migrations = []
    changed = changed_paths(previous, target)
    paths = [path for _, path in changed]
    sql_paths = {path for path in paths if path.startswith("packages/database/drizzle/") and path.endswith(".sql")}
    try:
        previous_journal = journal_entries(previous)
        target_journal = journal_entries(target)
        journal_paths = journal_migrations(target_journal)
        previous_journal_valid = target_journal[: len(previous_journal)] == previous_journal
        appended_tags = [entry.get("tag") for entry in target_journal[len(previous_journal) :]]
        appended_paths = {f"packages/database/drizzle/{tag}.sql" for tag in appended_tags if isinstance(tag, str)}
        journal_append_valid = (
            all(isinstance(tag, str) for tag in appended_tags)
            and len(appended_tags) == len(set(appended_tags))
            and appended_paths == sql_paths
        ) if sql_paths else not appended_tags
    except (subprocess.CalledProcessError, json.JSONDecodeError, KeyError, TypeError, ValueError):
        journal_paths = set()
        previous_journal_valid = False
        journal_append_valid = False
    for status, path in changed:
        pure = PurePosixPath(path)
        if status.startswith(("R", "C")):
            manual.append((path, "重命名或复制文件需人工核验发布语义"))
            continue
        if path.startswith(".github/workflows/"):
            continue
        elif (
            path.startswith("deploy/ops/")
            and (
                (pure.parent == PurePosixPath("deploy/ops") and pure.suffix in {".sh", ".py"})
                or path == "deploy/ops/requirements.txt"
            )
        ):
            continue
        elif path.startswith("deploy/ops/") and path not in {
            "deploy/ops/test_ops.py",
            "deploy/ops/test_deploy_policy.py",
            "deploy/ops/external-check.sh",
        }:
            manual.append((path, "服务器运维脚本需经 bootstrap 审核安装"))
        elif path in {"package.json", "bun.lock", "bun.lockb", "bunfig.toml", ".npmrc"} or path.endswith("/package.json") or path.startswith("patches/"):
            if status == "D":
                manual.append((path, "删除依赖清单或补丁需要人工审核 workspace 完整性"))
        elif path.startswith("deploy/systemd/") or path.startswith("deploy/Caddyfile") or path in {
            "deploy/ops.env.example",
            "deploy/ossutilconfig.example",
        }:
            continue
        elif path.startswith("packages/database/drizzle/meta/") and pure.name == "_journal.json":
            if not previous_journal_valid or not journal_append_valid or not sql_paths or not sql_paths.issubset(journal_paths):
                manual.append((path, "迁移 journal 必须保留历史并仅登记本次新增迁移"))
        elif path.startswith("packages/database/drizzle/meta/") and "snapshot" in pure.name:
            if status != "A" or not previous_journal_valid or not journal_append_valid or not sql_paths or not sql_paths.issubset(journal_paths):
                manual.append((path, "schema 快照只能新增且必须配套登记的追加迁移"))
        elif path.startswith("packages/database/drizzle/") and path.endswith(".sql"):
            if status != "A" or not previous_journal_valid or not journal_append_valid or path not in journal_paths or not migration_is_additive(path, target):
                manual.append((path, "迁移必须是新增、journal 已登记且可安全重试的纯追加 SQL"))
            else:
                migrations.append(path)
        elif path.startswith("packages/database/drizzle/"):
            manual.append((path, "迁移元数据变更需人工核验"))
        elif path == "packages/database/src/schema.ts":
            snapshots = {candidate for candidate in paths if candidate.startswith("packages/database/drizzle/meta/") and "snapshot" in PurePosixPath(candidate).name}
            if not sql_paths or not sql_paths.issubset(journal_paths) or not snapshots:
                manual.append((path, "schema 变更必须配套已登记迁移和 Drizzle 快照"))
        elif path in {"packages/database/src/migrate.ts", "packages/database/src/connection.ts"}:
            manual.append((path, "数据库启动或迁移执行机制变更需人工审批"))
        elif path in {"deploy/ops/test_ops.py", "deploy/ops/test_deploy_policy.py", "deploy/ops/external-check.sh"}:
            continue
        elif path.startswith(("apps/", "packages/", "docs/", "lint/")) or (
            path.startswith("deploy/") and path.endswith(".md")
        ) or path in {
            "README.md",
            "CONTRIBUTING.md",
            "AGENTS.md",
            "DESIGN.md",
            "drizzle.config.ts",
            "tsconfig.json",
            "vite.config.ts",
            "x18n.config.ts",
            ".gitattributes",
            ".gitignore",
        }:
            continue
        else:
            manual.append((path, "未识别路径按高风险处理，需人工核验"))
    return manual, migrations


def main():
    if len(sys.argv) != 3:
        raise SystemExit("usage: deploy-policy.py <previous-sha> <target-sha>")
    manual, migrations = classify(sys.argv[1], sys.argv[2])
    for path in migrations:
        print(f"AUTO-MIGRATION {path}")
    for path, reason in manual:
        print(f"MANUAL {path}: {reason}")
    raise SystemExit(1 if manual else 0)


if __name__ == "__main__":
    main()
