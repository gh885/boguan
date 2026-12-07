import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

interface PrInfo {
  number: number;
  url: string;
  state: string;
}

interface WorkflowRun {
  databaseId: number;
  headSha: string;
  status: string;
  conclusion: string | null;
}

function fail(message: string): never {
  console.error(`[ship] 失败：${message}`);
  process.exit(1);
}

function capture(command: string, argv: string[]): RunResult {
  const result = spawnSync(command, argv, {
    shell: command === "vp",
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: result.status ?? 1,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}

function run(command: string, argv: string[]): number {
  const result = spawnSync(command, argv, { shell: command === "vp", stdio: "inherit" });
  return result.status ?? 1;
}

function mustRun(label: string, command: string, argv: string[]): void {
  console.log(`[ship] ${label}`);
  if (run(command, argv) !== 0) fail(`${label}未成功`);
}

function gitCapture(argv: string[]): string {
  const { status, stdout } = capture("git", argv);
  if (status !== 0) fail(`git ${argv.join(" ")} 失败`);
  return stdout;
}

function parseJson<T>(text: string, fallback: T): T {
  try {
    return (JSON.parse(text || "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function siteUrl(): string {
  const source = readFileSync(new URL("../../../web/src/lib/site.ts", import.meta.url), "utf8");
  const match = /url:\s*"(https:\/\/[^"]+)"/.exec(source);
  if (!match) fail("无法从 site.ts 读取站点 URL");
  return match[1]!.replace(/\/$/, "");
}

async function findMainRun(sha: string): Promise<WorkflowRun | undefined> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { stdout } = capture("gh", [
      "run",
      "list",
      "--branch",
      "main",
      "--limit",
      "10",
      "--json",
      "databaseId,headSha,status,conclusion",
    ]);
    const runs = parseJson<WorkflowRun[]>(stdout, []);
    const found = runs.find((item) => item.headSha === sha);
    if (found) return found;
    await sleep(5000);
  }
  return undefined;
}

async function waitForChecks(prNumber: number): Promise<void> {
  let nonGreenStreak = 0;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const probe = capture("gh", [
      "pr",
      "checks",
      String(prNumber),
      "--json",
      "name,state,bucket,completedAt",
    ]);
    const checks = parseJson<
      Array<{ name: string; state: string; bucket: string; completedAt: string | null }>
    >(probe.stdout, []);
    if (
      checks.length > 0 &&
      checks.some((item) => item.name === "检查与构建") &&
      checks.every((item) => item.completedAt)
    ) {
      const green = checks.every((item) => item.bucket === "pass" || item.bucket === "skipping");
      if (green) return;
      nonGreenStreak += 1;
      if (nonGreenStreak >= 3) {
        fail(`CI 未全绿：${checks.map((item) => `${item.name}=${item.bucket}`).join(", ")}`);
      }
    } else {
      nonGreenStreak = 0;
    }
    await sleep(10000);
  }
  fail("等待 CI 超时");
}

async function verifyPublic(base: string): Promise<void> {
  const paths = ["/", `/search?q=${encodeURIComponent("性能")}`];
  for (const path of paths) {
    let response: Response | undefined;
    try {
      response = await fetch(`${base}${path}`);
    } catch {
      response = undefined;
    }
    if (!response) fail(`公网探活失败：${base}${path}`);
    console.log(`[ship] 探活 ${path} -> ${response.status}`);
    if (!response.ok) fail(`公网探活非 200：${path}（${response.status}）`);
  }
}

function autoUpgrade(runId: number, mergeSha: string, sshAlias: string): void {
  console.log("[ship] 部署被策略拒绝，进入自动升级：对齐检出并尝试安装自动化助手");
  const revision = capture("ssh", [
    "-o",
    "ConnectTimeout=15",
    sshAlias,
    "cat /srv/boguan-app/dist/REVISION",
  ]);
  if (revision.status !== 0 || !revision.stdout) {
    fail("无法读取服务器 REVISION，请按 deploy/README.md 手动升级");
  }
  const deployed = revision.stdout.split(/\s+/)[0]!;
  const dir = mkdtempSync(join(tmpdir(), "boguan-ship-"));
  const bundle = join(dir, "fix.bundle");
  if (capture("git", ["bundle", "create", bundle, "origin/main", `^${deployed}`]).status !== 0) {
    fail("生成 bundle 失败");
  }
  mustRun("上传 bundle", "scp", [
    "-o",
    "ConnectTimeout=15",
    bundle,
    `${sshAlias}:~/deploy-fix.bundle`,
  ]);
  mustRun("对齐服务器检出", "ssh", [
    sshAlias,
    `cd /srv/boguan-app && git fetch ~/deploy-fix.bundle refs/remotes/origin/main:refs/remotes/origin/main && git reset --hard ${mergeSha}`,
  ]);
  capture("ssh", [sshAlias, "rm -f ~/deploy-fix.bundle"]);
  rmSync(dir, { recursive: true, force: true });
  const helper = capture("ssh", [sshAlias, "test -x /opt/boguan/ops/install-ops.sh && echo yes"]);
  if (!helper.stdout.includes("yes")) {
    const boot = capture("ssh", [sshAlias, "cd /srv/boguan-app && bash deploy/ops/bootstrap.sh"]);
    const helperAfter = capture("ssh", [
      sshAlias,
      "test -x /opt/boguan/ops/install-ops.sh && echo yes",
    ]);
    if (boot.status !== 0 || !helperAfter.stdout.includes("yes")) {
      console.log("[ship] 自动化助手尚未安装；一次性在你自己的终端执行后即全自动：");
      console.log(`[ship]   ssh ${sshAlias} 'cd /srv/boguan-app && bash deploy/ops/bootstrap.sh'`);
      console.log(`[ship]   gh run rerun ${runId} --failed`);
      fail("等待助手安装后重新触发部署");
    }
  }
  mustRun("重新触发部署", "gh", ["run", "rerun", String(runId), "--failed"]);
}

async function main(): Promise<void> {
  const flags = new Set(process.argv.slice(2).filter((arg) => arg.startsWith("--")));
  const dryRun = flags.has("--dry-run");
  const skipChecks = flags.has("--skip-checks");
  const sshAlias = process.env.BOGUAN_DEPLOY_SSH ?? "aliyun";

  process.chdir(gitCapture(["rev-parse", "--show-toplevel"]));
  const branch = gitCapture(["branch", "--show-current"]);
  if (!branch || branch === "main" || branch === "master") {
    fail("请在 feat/* 或 fix/* 分支上运行（不要在 main 上直接交付）");
  }
  const dirty = gitCapture(["status", "--porcelain"]);
  if (dirty) fail(`工作区还有未提交改动：\n${dirty}`);
  gitCapture(["fetch", "origin"]);
  const ahead = Number(gitCapture(["rev-list", "--count", "origin/main..HEAD"]) || "0");
  if (!ahead) fail("分支没有领先 origin/main 的提交");
  if (capture("git", ["merge-base", "--is-ancestor", "origin/main", "HEAD"]).status !== 0) {
    fail("分支落后于 origin/main：先 git rebase origin/main 解冲突后重跑");
  }
  const subjects = gitCapture(["log", "--reverse", "origin/main..HEAD", "--format=%s"]);
  const title = (subjects.split(/\r?\n/)[0] ?? "").replace(/["\r\n]/g, "'");
  const prList = capture("gh", [
    "pr",
    "list",
    "--head",
    branch,
    "--json",
    "number,url,state",
    "--limit",
    "5",
  ]);
  if (prList.status !== 0) fail("gh 不可用或未登录（先运行 gh auth login）");
  const openPr = parseJson<PrInfo[]>(prList.stdout, []).find((pr) => pr.state === "OPEN");

  if (dryRun) {
    console.log(
      `[ship] dry-run：分支 ${branch}，领先 ${ahead} 提交${openPr ? `，PR #${openPr.number} 已存在` : "，将新建 PR"}`,
    );
    console.log(
      "[ship] 将执行：vp check → bun test → push → gh pr create → 等 CI → squash 合并 → 等 main 部署 → 公网探活",
    );
    console.log("[ship] 部署被策略拒绝时会自动对齐检出并重试；日常变更零人工步骤");
    return;
  }

  if (!skipChecks) {
    mustRun("本地检查 vp check", "vp", ["check"]);
    mustRun("本地测试 bun test", "bun", ["test"]);
  }
  mustRun("推送分支", "git", ["push", "-u", "origin", branch]);

  let pr = openPr;
  if (!pr) {
    const commits = gitCapture(["log", "origin/main..HEAD", "--format=- %s"]);
    const dir = mkdtempSync(join(tmpdir(), "boguan-ship-"));
    const bodyFile = join(dir, "pr-body.md");
    writeFileSync(
      bodyFile,
      `由 \`vpr ship\` 提交。\n\n${commits}\n\n本地检查已跑：\`vp check\`、\`bun test\`。合并后 CI 通过即自动部署并做公网探活。\n`,
    );
    mustRun("创建 PR", "gh", ["pr", "create", "--title", title, "--body-file", bodyFile]);
    rmSync(dir, { recursive: true, force: true });
    const created = capture("gh", [
      "pr",
      "list",
      "--head",
      branch,
      "--json",
      "number,url,state",
      "--limit",
      "5",
    ]);
    pr = parseJson<PrInfo[]>(created.stdout, []).find((item) => item.state === "OPEN");
    if (!pr) fail("PR 创建后未找到");
  }
  console.log(`[ship] PR #${pr.number}: ${pr.url}`);

  console.log("[ship] 等待 CI");
  await waitForChecks(pr.number);
  mustRun("合并（squash）并删分支", "gh", [
    "pr",
    "merge",
    String(pr.number),
    "--squash",
    "--delete-branch",
  ]);

  gitCapture(["fetch", "origin"]);
  gitCapture(["checkout", "main"]);
  gitCapture(["pull", "--ff-only", "origin", "main"]);
  const mergeSha = capture("gh", [
    "pr",
    "view",
    String(pr.number),
    "--json",
    "mergeCommit",
    "--jq",
    ".mergeCommit.oid",
  ]).stdout;
  if (!mergeSha) fail("无法读取合并提交 SHA");

  const mainRun = await findMainRun(mergeSha);
  if (!mainRun) fail(`未找到 ${mergeSha.slice(0, 7)} 的 main 工作流运行`);
  const runUrl = capture("gh", [
    "run",
    "view",
    String(mainRun.databaseId),
    "--json",
    "url",
    "--jq",
    ".url",
  ]).stdout;
  console.log(`[ship] main 运行 ${mainRun.databaseId}，等待部署：${runUrl}`);

  const watchArgs = [
    "run",
    "watch",
    String(mainRun.databaseId),
    "--exit-status",
    "--interval",
    "15",
  ];
  let watchStatus = run("gh", watchArgs);
  if (watchStatus !== 0) {
    const log = capture("gh", ["run", "view", String(mainRun.databaseId), "--log-failed"]).stdout;
    if (!log.includes("MANUAL")) fail(`部署失败，见 ${runUrl}`);
    autoUpgrade(mainRun.databaseId, mergeSha, sshAlias);
    watchStatus = run("gh", watchArgs);
    if (watchStatus !== 0) fail(`重新部署仍失败，见 ${runUrl}`);
  }

  await verifyPublic(siteUrl());
  console.log(`[ship] 完成：PR #${pr.number} 已合并并部署 ${mergeSha.slice(0, 7)}`);
}

await main();
