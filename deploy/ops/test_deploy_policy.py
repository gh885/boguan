import json
import subprocess
import tempfile
import unittest
from pathlib import Path

POLICY = Path(__file__).with_name("deploy-policy.py")


class DeployPolicyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="boguan-policy-test-")
        self.repo = Path(self.temp.name)
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True)
        subprocess.run(["git", "-C", str(self.repo), "config", "user.name", "Policy Test"], check=True)
        subprocess.run(["git", "-C", str(self.repo), "config", "user.email", "policy@example.invalid"], check=True)
        self.write("package.json", '{"name":"fixture"}\n')
        self.write("packages/database/drizzle/meta/_journal.json", '{"entries": []}\n')
        self.previous = self.commit("baseline")

    def tearDown(self):
        self.temp.cleanup()

    def write(self, path, content):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)

    def commit(self, message):
        subprocess.run(["git", "-C", str(self.repo), "add", "-f", "-A"], check=True)
        subprocess.run(["git", "-C", str(self.repo), "commit", "-qm", message], check=True)
        return subprocess.check_output(["git", "-C", str(self.repo), "rev-parse", "HEAD"], text=True).strip()

    def add_migration(self, path, sql):
        self.write(path, sql)
        journal = self.repo / "packages/database/drizzle/meta/_journal.json"
        entries = json.loads(journal.read_text())["entries"]
        entries.append({"tag": Path(path).stem})
        journal.write_text(json.dumps({"entries": entries}) + "\n")

    def classify(self):
        return subprocess.run(
            ["python3", str(POLICY), self.previous, "HEAD"], cwd=self.repo,
            capture_output=True, text=True, check=False,
        )

    def test_normal_application_and_query_changes_are_automatic(self):
        self.write("packages/database/src/queries/posts.ts", "export const query = true;\n")
        self.write("apps/web/src/pages/index.astro", "---\n---\n")
        self.commit("application")
        result = self.classify()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_deploy_documentation_is_automatic(self):
        for path in ["deploy/README.md", "deploy/ACCEPTANCE.md", "deploy/CLOUD-REVIEW.md"]:
            self.write(path, "changed\n")
        self.commit("deploy docs")
        result = self.classify()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_lint_tooling_and_gitignore_are_automatic(self):
        self.write("lint/no-comments.js", "export default {};\n")
        self.write(".gitignore", "changed\n")
        self.commit("lint tooling")
        result = self.classify()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_additive_nullable_column_migration_is_automatic(self):
        self.add_migration("packages/database/drizzle/0001_add_note.sql", "ALTER TABLE posts ADD note text;\n")
        self.commit("add column")
        result = self.classify()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("AUTO-MIGRATION", result.stdout)

    def test_additive_migration_with_constant_default_is_automatic(self):
        self.add_migration("packages/database/drizzle/0001_add_note.sql", "ALTER TABLE posts ADD note text NOT NULL DEFAULT '';\n")
        self.commit("add defaulted column")
        self.assertEqual(self.classify().returncode, 0)

    def test_renamed_migration_is_rejected(self):
        path = "packages/database/drizzle/0001_add_note.sql"
        self.add_migration(path, "ALTER TABLE posts ADD note text;\n")
        self.commit("add migration")
        subprocess.run(["git", "-C", str(self.repo), "mv", path, path.replace("0001", "0002")], check=True)
        self.commit("rename migration")
        result = self.classify()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("MANUAL", result.stdout)

    def test_schema_change_without_migration_is_rejected(self):
        self.write("packages/database/src/schema.ts", "export const schema = true;\n")
        self.commit("schema without migration")
        result = self.classify()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("配套已登记迁移和 Drizzle 快照", result.stdout)

    def test_drop_or_mixed_migrations_require_review(self):
        for sql in [
            "ALTER TABLE posts DROP COLUMN obsolete;\n",
            "ALTER TABLE posts ADD note text; DROP TABLE posts;\n",
            "ALTER TABLE posts ADD note text NOT NULL;\n",
        ]:
            with self.subTest(sql=sql):
                self.add_migration("packages/database/drizzle/0001_change.sql", sql)
                self.commit("unsafe migration")
                result = self.classify()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("MANUAL", result.stdout)
                subprocess.run(["git", "-C", str(self.repo), "reset", "--hard", self.previous], check=True)

    def test_mixed_additive_migration_and_db_bootstrap_is_rejected(self):
        self.add_migration("packages/database/drizzle/0001_add_note.sql", "ALTER TABLE posts ADD note text;\n")
        self.write("packages/database/src/connection.ts", "changed\n")
        self.commit("mixed change")
        result = self.classify()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("AUTO-MIGRATION", result.stdout)
        self.assertIn("MANUAL packages/database/src/connection.ts", result.stdout)

    def test_ops_scripts_are_automatic_but_nested_paths_require_review(self):
        for path in [
            "deploy/ops/publish.sh",
            "deploy/ops/lib.sh",
            "deploy/ops/healthcheck.sh",
            "deploy/ops/verify-db.py",
            "deploy/ops/requirements.txt",
            "deploy/ops/bootstrap.sh",
            "deploy/ops/install-ops.sh",
        ]:
            with self.subTest(path=path):
                self.write(path, "changed\n")
                self.commit("ops script")
                self.assertEqual(self.classify().returncode, 0, path)
                subprocess.run(["git", "-C", str(self.repo), "reset", "--hard", self.previous], check=True)
        for path in ["deploy/ops/sub/nested.sh"]:
            with self.subTest(path=path):
                self.write(path, "changed\n")
                self.commit("protected ops change")
                result = self.classify()
                self.assertNotEqual(result.returncode, 0, path)
                self.assertIn("MANUAL", result.stdout)
                subprocess.run(["git", "-C", str(self.repo), "reset", "--hard", self.previous], check=True)

    def test_ops_script_deletion_is_automatic(self):
        self.write("deploy/ops/publish.sh", "#!/usr/bin/env bash\n")
        self.commit("add ops script")
        published = subprocess.check_output(
            ["git", "-C", str(self.repo), "rev-parse", "HEAD"], text=True
        ).strip()
        subprocess.run(["git", "-C", str(self.repo), "rm", "-q", "deploy/ops/publish.sh"], check=True)
        self.commit("delete ops script")
        result = subprocess.run(
            ["python3", str(POLICY), published, "HEAD"], cwd=self.repo,
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_host_config_and_workflows_are_automatic_but_db_bootstrap_requires_review(self):
        self.write("bun.lock", "changed\n")
        subprocess.run(["git", "-C", str(self.repo), "add", "-f", "bun.lock"], check=True)
        self.commit("dependency lock change")
        self.assertEqual(self.classify().returncode, 0)
        subprocess.run(["git", "-C", str(self.repo), "reset", "--hard", self.previous], check=True)
        for path in [
            "deploy/Caddyfile",
            "deploy/systemd/boguan-web.service",
            ".github/workflows/ci.yml",
            "deploy/ops.env.example",
        ]:
            with self.subTest(path=path):
                self.write(path, "changed\n")
                self.commit("host config change")
                self.assertEqual(self.classify().returncode, 0, path)
                subprocess.run(["git", "-C", str(self.repo), "reset", "--hard", self.previous], check=True)
        self.write("packages/database/src/connection.ts", "changed\n")
        self.commit("db bootstrap change")
        result = self.classify()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("MANUAL", result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
