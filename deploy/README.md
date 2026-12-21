# 部署与运维

单台阿里云 ECS（Ubuntu 24.04，2C2G，华北2）+ systemd + Caddy。域名 `boguan.org.cn`。
静态页与唯一的 SSR 搜索由 Node 服务；不引入容器、任务队列或多实例。

```text
公网 80/443 -> Caddy（自动 HTTPS、访问日志轮转）-> 127.0.0.1:4321
                                                   Node（boguan-web 账号）
                                                   /srv/boguan 只读视图
每日 timer -> crawler -> 校验 -> release -> 切换 -> 重启 -> HTTP 验证
```

## 平台操作与服务器连接

### 阿里云控制台

入口：<https://home.console.aliyun.com/>。用户提出本项目的阿里云平台操作需求时，AI 助手可以在请求范围内通过浏览器查看资源、调整配置并执行运维操作；已明确授权的步骤无需重复确认。购买、付费开通、删除资源等操作仍需有对应的明确授权。

优先使用 ego-browser，先读取其 skill 并运行 `ego-browser skill`，按当前版本指引连接浏览器，复用用户已有登录态；同一任务复用 task space，不把历史 space ID 当成固定入口。登录失效、验证码或 MFA 时交给用户完成，不导出 Cookie 或索取长期凭证。常用入口为 ECS 实例、云监控、ARMS 用户体验监控、日志服务 SLS；能进入控制台不代表这些产品已全部开通或完成接入。

### 日常 SSH 登录

本机已配置 SSH 别名，直接连接：

```bash
ssh aliyun
```

配置位于本机 `~/.ssh/config`（其他工作站需自行配置），对应信息：

| 项目         | 值                                                    |
| :----------- | :---------------------------------------------------- |
| Host 别名    | `aliyun`                                              |
| HostName     | `<ECS 公网 IP>`（只存于本机 config，不写入仓库）      |
| User         | `<部署用户名>`                                        |
| Port         | `22`（默认）                                          |
| IdentityFile | `~/.ssh/aliyun-ecs-key`（本机私钥路径，不是仓库文件） |
| 登录后主目录 | `/home/<部署用户名>`                                  |
| 项目目录     | `/srv/boguan-app`（不在人的主目录下，见 ADR 0004）    |

不使用别名时的等效命令：

```bash
ssh -i ~/.ssh/aliyun-ecs-key -p 22 <部署用户名>@<ECS 公网 IP>
```

GitHub Actions 使用下文的专用受限部署密钥，只允许 `deploy <完整 SHA>`，不能用作日常交互式 SSH。日常管理使用上面的本机密钥。私钥内容、密码、Cookie、临时令牌和完整私有环境配置不得写入仓库或日志。

## 目录与权限

| 路径                                     | 用途                                                                                           |
| :--------------------------------------- | :--------------------------------------------------------------------------------------------- |
| `/srv/boguan-app`                        | 仓库、依赖、数据库与正文；不走人的主目录（见 ADR 0004）                                        |
| `releases/<时间戳>-<随机值>/`            | 独立构建产物及 `REVISION`，保留三个版本                                                        |
| `dist`                                   | 指向当前 release 的**相对**软链（绝对路径进不了 systemd 的 bind 沙箱）                         |
| `.ops`                                   | 发布锁、通知节流、抓取与异地备份状态；`boguan-ops` 0700                                        |
| `/var/backups/boguan`                    | SQLite 压缩快照及 SHA256，保留 14 份；`boguan-ops` 0700，文件 0600                             |
| `/opt/boguan/ops`                        | 从当前仓库安装的运维脚本；root 拥有、`boguan-ops` 只读                                         |
| `/opt/boguan/ops-python`                 | 云监控官方 Python SDK 的独立虚拟环境                                                           |
| `/etc/boguan/ops.env`                    | 私有配置，root:boguan-ops 0640，不进 Git                                                       |
| `/etc/boguan/ossutilconfig`              | OSS 实例角色配置，无长期密钥，root:boguan-ops 0640                                             |
| `/etc/fail2ban/jail.d/boguan-sshd.local` | SSH 防护规则，显式对齐 `ssh.service`                                                           |
| `/srv/boguan`                            | systemd 给 Web 的只读 bind 视图，不是第二份代码                                                |
| `data/`                                  | 数据库与正文；目录 2750，`boguan-crawler` 可写、`boguan-web` 只读，默认 ACL 让新 WAL 保持 0640 |
| `data/bodies/`                           | 正文文件；`boguan-crawler:boguan-ops` 0750，Web 不可达                                         |

## 账号与权限

四个账号按三条判据切分：接触不可信输入、持有密钥、能否提权。判据与迁移记录见 [ADR 0004](../docs/adr/0004-privilege-separation.md)。

| 账号             |   登录    | 不可信输入 | 密钥 | 提权       | 职责                               |
| :--------------- | :-------: | :--------: | :--: | :--------- | :--------------------------------- |
| `boguan-web`     |    无     |     是     |  否  | 否         | 公网渲染与搜索，只读数据库         |
| `boguan-crawler` |    无     |     是     |  否  | 否         | 抓取、校验、写数据库与正文         |
| `boguan-ops`     | 强制命令  |     否     |  是  | 受限白名单 | 备份、异地、健康、告警、发布编排   |
| `<部署用户名>`   | 密码/密钥 |     否     |  否  | 密码       | 人工登录与交互式运维，不跑定时任务 |

免密只覆盖同时满足「可回滚」与「不会锁死管理员入口」的动作，其余保持人工执行：

| 级  | 动作                                                                                                                                         | 授权                                                     |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| A   | `systemctl restart/stop/start/reset-failed boguan-web`、`boguan-deploy@*.service`、`restart caddy`、`restart fail2ban`、`fail2ban-client -t` | `boguan-ops` 免密                                        |
| B   | 改项目单元、跑 `/opt/boguan/ops` 下固定脚本                                                                                                  | 人工，且 `/etc` 进 etckeeper、系统盘有每日快照之后才放宽 |
| C   | `sshd_config`、`ufw` 规则、`sudoers`、`authorized_keys`、安全组、账号增删、`apt purge`、删除数据与备份                                       | 仅人工，永不委托                                         |

`sshd_config`、包过滤与安全组错了会把人挡在门外，恢复只能走控制台 VNC；这类动作没有「回滚」只有「人工修复」，所以不进白名单。免密规则只能来自 `/etc/sudoers.d/boguan-ops`，不得存在 `ALL=(ALL) NOPASSWD:ALL` 一类通用规则；发现即移出并记录。

部署产物运行在 `$APP/releases/<版本>/` 下，每版包含独立的 `src/`（含安装好的 `node_modules/`）、`dist/` 与 `node_modules` 软链。`bunfig.toml` 使用 `hoisted` linker，确保原生模块 `@node-rs/jieba` 能在 release 内解析。构建输出目录必须传绝对路径：`bun run --cwd apps/web build` 的工作目录是 `apps/web`，相对的 `BOGUAN_OUT_DIR` 会落到 `apps/web/releases`。

Web 从 `dist` 运行；抓取、`seed`、`check` 等每日任务从当前 `dist` 指向的 release 的 `src/` 执行，与产物使用同一份不可变依赖。人工一次性命令也应从该 `src/` 执行，避免使用仓库根可能过期的共享 `node_modules`。

Web 使用无登录账号 `boguan-web`，`ProtectHome=true`，直接以 `/srv/boguan-app` 为工作目录（应用不再位于任何人的主目录下，无需 bind 视图）。
正文、`.git`、`.ops`、备份、运维配置不可访问，服务不具有 sudo 权限。SQLite 连接自身也只读。

`bootstrap.sh` 需要安装文件、写 sudoers 与重载单元，由管理员在交互会话中用密码执行，不由自动部署或每日任务触发。
Web 内存硬上限 512 MiB、V8 old space 256 MiB，避免搜索失控耗尽全机；需要随实际数据量观察调整。

## 内容发现改进的发布验收

这一版本不改 schema 或依赖。首次发布前在已有备份及发布锁保护下，以 crawler 身份执行 `bun apps/ops/src/commands/curate.ts --dry-run`，核对同文对与标签归并数量，再执行不带 `--dry-run` 的同一命令；操作只标记重复、迁移标签关联，不删除文章或正文。重复执行应报告零变更。先清理后构建，保证旧标签跳转、目录数量与页面一致；官网与平台的原始记录均保留。代码回滚不会恢复旧标签关联和重复标记，需要数据回退时使用发布前的 SQLite 备份。

发布后检查公司页主题链接保留公司、搜索排序/筛选/切换语言保留条件、旧 `/tag/react-js` 跳转规范标签、双语 `/feeds` 和 RSS 正常，以及收录档案说明。静态公司页的成功同步时间以最近一次构建为准，超过三天会标示可能延迟。

产品指标复用 Web 的 journald 日志，仅计固定枚举事件，不记录搜索词、原文 URL、IP 或用户标识；不新增数据库或计费服务。生产 HTTPS 且浏览器未启用 DNT 时上报，同源接口限制载荷为 256 字节。`view` 记录发现页面，`search` 记录有关键词的结果数量分桶，`outbound` 记录文章原文链接点击；没有阅读完成率或独立用户归因。

```bash
journalctl -u boguan-web --since '7 days ago' -o cat --no-pager > /tmp/boguan-product.log
bun apps/ops/src/commands/product-metrics.ts /tmp/boguan-product.log
```

汇总输出各入口展示/原文点击次数与搜索零结果比例。分桶仅有零、一至十、更多；不采集搜索词，不能据此定位某个具体查询的问题。事件次数受重复点击、机器人、浏览器拦截与丢包影响，不将点击/展示比称为独立用户转化率。日志保留沿用服务器 journald 策略。

## 服务端异常、Trace 与结构化日志

Web SSR 与 crawler 使用 Sentry 上报未处理异常、采样 Trace 与关键结构化日志；浏览器端 JS 错误与 Web Vitals 仍由阿里云 RUM 负责，不接 Sentry 浏览器 SDK。`boguan-web.service` 与 `boguan-crawl.service` 通过 `EnvironmentFile=-/etc/boguan/sentry.env` 读取 `SENTRY_DSN` 与可选的 `SENTRY_TRACES_SAMPLE_RATE`；文件由 `bootstrap.sh`/`install-ops.sh` 首次创建为 `root:boguan-ops 0640` 的空模板，填入项目 DSN 后重启 `boguan-web` 才会生效（crawler 下次定时任务生效）。未配置 DSN 时不初始化 SDK；采样率未配置时 Web 默认 0.1、crawler 默认 1（每日仅一批，默认保留整批 Trace）。

```bash
sudoedit /etc/boguan/sentry.env
# SENTRY_DSN=https://<key>@o<org>.ingest.us.sentry.io/<project>
# SENTRY_TRACES_SAMPLE_RATE=0.1
sudo systemctl restart boguan-web
journalctl -u boguan-web -n 20 --no-pager
```

Sentry 事件在 `environment=production` 下按 `service=boguan-web` / `service=boguan-crawler` 区分；Web SSR 每个请求一个 `http.server` span，crawler 每批次一个 `crawl` 根 span 并带抓取请求的 `http.client` span。日志只发显式结构化事件（抓取批次与单源结果、Web 5xx），不转发全量 journald/console 日志。

隐私约束与 `docs/ARCHITECTURE.md` 的决策一致：关闭默认 PII、Cookie、请求头、请求体、URL query、栈帧变量、Replay、Profiling、局部变量与面包屑；通过 `beforeSend`/`beforeSendSpan`/`beforeSendLog` 移除用户、标题/正文/摘要/搜索词等敏感字段，并剥离 URL 查询参数与片段。`release` 取 `dist/REVISION`。不在仓库写入 DSN，也不把正文或搜索词带入事件。

## 安装与更新

系统依赖：Node 24、Bun 1.4、Caddy、sqlite3、Python 3、util-linux、acl。原生依赖必须在 Linux 上安装。
`esbuild` 的安装脚本通过仓库的 `trustedDependencies` 显式允许，不在服务器临时改清单。

首次安装：先将经 CI 校验的代码检出到 `/srv/boguan-app`，使用锁文件安装依赖、应用数据库迁移、
准备数据并完成首构建。之后依赖清单与兼容迁移随发布自动应用，不需要在服务器人工安装依赖。

```bash
cd /srv/boguan-app
bun install --frozen-lockfile
# 空数据库：执行 db:init、db:seed，再导入备份或进行首次合规抓取。
# 现有数据库的迁移前先备份，评估旧版本兼容性。
BOGUAN_OUT_DIR="$OUT" bun run --cwd apps/web build
bash deploy/ops/bootstrap.sh

sudo install -d -m 750 -o caddy -g caddy /var/log/caddy
sudo caddy validate --config deploy/Caddyfile
sudo install -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

`bootstrap.sh` 幂等安装脚本、systemd 单元、项目专用 sudo 白名单与账号；保留数据、私有配置，
将首次实体 `dist` 迁入 releases，并启动基础定时器。它不修改其它项目和管理员的 sudo 规则。

代码更新经 PR 与 CI 后，普通应用、数据库查询与 `deploy/` 配置（运维脚本、systemd 单元、Caddyfile，见 ADR 0005）由 Actions 按完整 SHA 自动发布；部署助手 `install-ops.sh` 在切换前把配置应用到 `/opt/boguan/ops`、systemd 与 Caddy。
部署侧策略在发布锁内重新检查差异；过期、分叉、依赖清单删除、迁移与数据库启动机制变更、未通过安全分类的迁移及未知高风险路径不得越过策略。

CI 依赖固定到已核验的完整 Action commit SHA，Dependabot 按周/月提出升级 PR。部署 Action 使用只读 `GITHUB_TOKEN`、受限 SSH 密钥与严格 known_hosts 校验；部署并发不取消在途发布。需要改变 CI/CD 本身或部署入口时同样走 PR 审查与 CI，合并后随发布生效（见 ADR 0005）。

### 自动兼容迁移

只有新建、登记在 Drizzle journal、且 SQL 仅为 nullable 或常量默认值 `ADD COLUMN` 的迁移允许自动执行。修改/删除/重命名历史迁移、其它 SQL、schema 无对应已登记迁移、迁移机制变化或混合特权变更都会被拒绝。自动迁移仅是兼容性候选，不承诺数据库降级：部署前保存经 SQLite 检查、gzip 与 SHA256 校验的预迁移快照；先在隔离副本执行迁移两次并校验，再执行线上迁移。

迁移后由尚在运行的旧 release 完成本地首页与搜索探测，之后新应用构建、切换并通过本地/公网探活。旧应用探测失败时，脚本保留迁移备份，恢复数据库和旧 release，再验证旧服务；任何恢复步骤失败都会明确报 CRITICAL 并保留快照供人工处理。应用失败回滚不等同于迁移回滚。

依赖清单和 workspace 包依赖可随普通发布自动升级：发布脚本从目标 SHA 的 Git archive 创建独立 release 源码副本，在该副本执行 frozen-lockfile 安装，并验证 `better-sqlite3` 与 `@node-rs/jieba` 可在 Linux 原生加载；构建产物、源码和 node_modules 都留在同一版本目录，旧版本依赖不被改写，失败时切回旧 release。只有 release 安装、原生加载、构建和探活全通过才完成切换。不得从共享工作区安装或提前替换当前依赖。
自动升级依赖后，Web 从 release 内 `dist` 运行，抓取、`seed`、`check.ts` 等每日任务从当前 `dist` 指向的 release `src/` 运行，二者共享同一份不可变依赖；新增依赖不再需要在服务器人工执行 `bun install`。部署涉及迁移时，迁移预检与执行也先在目标 SHA 的独立源码副本安装依赖，再用该副本运行 `init.ts`，避免目标代码依赖缺失；预检临时副本在任务结束或失败时删除。

破坏性迁移、未通过安全分类的 SQL、迁移执行机制与数据库启动机制变更仍被策略拒绝（生产版本不变，修正后重新发布）。不得通过提升部署账号通用 sudo 权限来绕过分类。

首次启用新版部署策略时，先在服务器从经审查提交检出代码、执行 `bash deploy/ops/bootstrap.sh` 安装新的 `deploy-policy.py` / `migrate-safe.sh`，确认服务与计时器正常，再设置 `BOGUAN_DEPLOY_ENABLED=true`。切换到 ADR 0005 的全自动应用同样只需一次 bootstrap（安装部署助手与其 sudoers 条目），之后 `deploy/` 配置变更随部署自动应用、无人工步骤；策略拒绝会令 Actions 部署 job 失败、生产版本保持不变，先看 Actions 输出中的具体 `MANUAL` 路径修正后重新发布。暂停自动发布可设 `BOGUAN_DEPLOY_ENABLED=false`；重新启用前确认没有部署单元在运行且 `dist/REVISION` 与服务器检出 SHA 一致。

`publish.sh`、抓取、探活与自动部署使用同一把发布锁。抓取与发布争锁时等待最多 10 分钟，探活与发布仍立即失败——5 分钟一轮的探针不该把每日抓取挤掉。外部部署调用不得与在线迁移并行；数据库备份保留在 `/var/backups/boguan`，包含敏感的运行数据库，权限为 0600，按恢复策略保管。

### GitHub Actions 自动部署

`CI` 工作流的部署 job 依赖完整检查，只有 `main` push 且仓库变量 `BOGUAN_DEPLOY_ENABLED=true` 才执行。
PR 只检查。main 的运行和生产部署均不取消进行中的发布，避免中断回滚。
日常交付可用一键脚本 `vpr ship`（本地检查、开 PR、等 CI、合并、等部署与公网探活，见 CONTRIBUTING）。

仓库需配置 secrets `BOGUAN_DEPLOY_HOST`、`BOGUAN_DEPLOY_USER`、`BOGUAN_DEPLOY_PORT`、
`BOGUAN_DEPLOY_KEY`、`BOGUAN_DEPLOY_KNOWN_HOSTS`——敏感值（含主机地址与部署用户名）一律走 secret，
日志自动打码，不以明文 variables 形式公开。专用 Ed25519 私钥只进入 GitHub secret；
known_hosts 由已有可信 SSH 通道取得，工作流严格校验主机密钥，不使用 `StrictHostKeyChecking=no`。
服务器 authorized_keys 对此公钥设置 `restrict,command="/bin/bash /opt/boguan/ops/deploy-ref.sh --ssh"`，
只接受 `deploy <完整 SHA>`，不允许任意 SSH 命令、转发或交互式 shell。

Actions 检出完整历史，确认 main 仍指向该 SHA，生成 Git bundle 并通过 SSH 标准输入传送。
`deploy-ref.sh` 限时接收至私有目录（最多 50 MiB），用 Git 校验 bundle 完整性和 SHA，
再将固定 SHA 交给 `boguan-deploy@<SHA>.service`，服务独立于 SSH 会话，服务器不联网拉取 GitHub。
它最多等待发布锁 5 分钟，拒绝脏工作区和非当前版本后继；在检出前备份，
然后复用 `publish.sh` 的构建、切换、HTTP 验证和失败回滚。失败恢复源码，并通过 `OnFailure` 通知云监控。
GitHub 不使用 fixture 产物部署，服务器按真实数据库构建，避免 CI 的四条样例数据覆盖线上页面。

常规页面、组件、业务逻辑与文档改动、依赖清单与锁文件、以及满足上文条件的兼容迁移可自动上线。
迁移执行与启动机制、未知路径等拒绝项由 `deploy-policy.py`
分类为需人工审批：CI 的「部署变更策略」job 给出 `MANUAL` 分类与 Step Summary，部署 job 的预检
在同一分类上失败并令 CI 变红，服务器在发布锁内用同一策略文件兜底复核，不启动发布单元、不触发服务器告警。
升级期间可设 `BOGUAN_DEPLOY_ENABLED=false` 暂停新的部署 job。
SSH 连接故障时应先检查服务日志和 `dist/REVISION`，因为服务器上的发布仍可能继续执行。
ECS 到 GitHub 的 Git 拉取已实测不稳定，因此部署不依赖该链路；提交历史随 bundle 一同传输。
自动化仍需 GitHub runner 能通过 SSH 连接 ECS，连接失败时工作流明确失败。

## 调度与失败处理

时间以服务器 `Asia/Shanghai` 为准。

| 调度                        | 单元              | 行为                                                                                                             |
| :-------------------------- | :---------------- | :--------------------------------------------------------------------------------------------------------------- |
| 每 5 分钟                   | `boguan-health`   | 本地 + 公网首页和搜索；本地故障重启 Web，边缘故障重启 Caddy；全部恢复才成功                                      |
| 每天 03:30                  | `boguan-backup`   | SQLite 在线快照、完整性/外键/FTS 校验、gzip + SHA256                                                             |
| 每天 03:45                  | `boguan-offsite`  | 最新快照上传 OSS，再下载、校验并恢复验证                                                                         |
| 每天 04:30，最多抖动 5 分钟 | `boguan-crawl`    | 抓取、对账清理、完整性检查；成功后由 `OnSuccess=` 触发 `boguan-release`，抓取失败仍发布既有数据并计入最终状态    |
| 紧随上一条                  | `boguan-release`  | 构建独立 release、原子切换、HTTP 校验；本次任务唯一一次告警出口                                                  |
| 每小时                      | `boguan-watchdog` | 磁盘低于 2 GiB/使用超过 85%、备份/抓取超过 36 小时、源被阻止、证书剩余不足 14 天、7 天无新增入库、发布窗口外 5xx |
| 每小时第 7/22/37/52 分钟    | GitHub Actions    | ECS 之外请求 HTTPS 首页和搜索，失败记录为工作流失败                                                              |

源站失败允许发布已有数据，但每日任务最终非零退出；数据库异常或构建失败不切换。
切换后本地与公网首页、搜索任一未通过，自动恢复上一软链、重启并再次验证；本次发布仍记失败。
超时用 SIGTERM 触发同样的回滚；主机断电、SIGKILL 无法保证执行回滚。

## 告警接通与验收

项目服务有 `OnFailure=boguan-alert@%n.service`。配置缺失时告警任务明确失败，不伪装已发送。
当前采用云监控自定义事件，沿用阿里云现有的“报警”联系人组。服务器设置：

```ini
BOGUAN_CMS_GROUP_ID=<报警联系人组 ID>
BOGUAN_CMS_REGION=cn-beijing
BOGUAN_RAM_ROLE=<实例角色名>
```

在 `/opt/boguan/ops-python` 创建 Python 虚拟环境，并安装锁定的直接依赖：

```bash
sudo python3 -m venv /opt/boguan/ops-python
sudo /opt/boguan/ops-python/bin/pip install -r /opt/boguan/ops/requirements.txt
```

Ubuntu 缺少 venv 时先安装 `python3-venv`。`bootstrap.sh` 只安装脚本和依赖清单，不隐式联网安装 SDK。
`notify.py` 启动时自行切换到该虚拟环境的解释器；SDK 缺失或上报失败时通知任务明确失败，不伪装已发送。
通知脚本显式使用实例角色、强制 IMDSv2，不使用长期 AK，也不回退默认凭证链。Web 单元通过
`IPAddressDeny=100.100.100.200/32` 禁止访问实例元数据；宿主机隔离测试已验证拦截生效。

云监控需先收到一次 `BoguanTaskFailed` 事件，再通过 `PutCustomEventRule` 创建规则：应用分组与配置一致、
事件名 `BoguanTaskFailed`、Period `60`、Threshold `1`、Level `WARN`、ContactGroups 为现有联系人组。
规则返回的真实 ID 以 `DescribeMetricRuleList(GroupId=...)` 为准（`EventFlow_...`），不等于传入的 RuleId。
检查规则启用、事件维度、联系人组和生效时间；API 接收事件、事件入库、规则触发及人收到通知分别验收。

告警只实现云监控自定义事件一种通道（`BOGUAN_ALERT_FORMAT` 与 webhook 选项已移除，历史实现可从
Git 历史找回）。只发送主机、单元名与退出状态，不携带日志、数据库内容或凭证。
只有平台确认接收才记录时间，按单元抑制重复一小时；这不等同于接收人已收到。

```bash
# 配置后发送一次真实测试通知；必须由接收人确认收到。
sudo systemctl start boguan-alert@boguan-health.service.service
sudo journalctl -u boguan-alert@boguan-health.service.service -n 20 --no-pager
```

更改 EnvironmentFile 不需要 daemon-reload，下一次服务启动会读取。
GitHub Actions 外部探测需要工作流合并到默认分支，并在仓库 Watch 的自定义设置启用 Actions 通知、
在 GitHub 通知设置选择接收方式；手动运行 `外部可用性检查` 验证。GitHub 调度可能延迟，
公共仓库长期无活动也可能暂停调度，不能当作严格的 15 分钟 SLA。云监控联系人和规则需控制台验收。

## 异地备份

1. 当前 bucket（私有，名称见服务器 `/etc/boguan/ops.env`）为北京地域、私有标准存储、本地冗余、阻止公共访问、
   OSS 托管 AES256 加密；`boguan-backups/` 最后修改 30 天后删除，生命周期规则已启用。
   未开启版本控制；即使不给删除权限，角色仍能覆盖同名备份。同地域副本不提供跨地域灾难保护。
2. ECS 绑定实例角色，只允许备份前缀读写和 `cms:PutCustomEvent`；不用主账号 AK。
3. 安装官方 ossutil v2（当前实测 2.4.1），复制无长期密钥的实例角色配置，再设置 bucket：

```bash
sudo install -m 640 -o root -g <部署用户组> deploy/ossutilconfig.example /etc/boguan/ossutilconfig
# /etc/boguan/ops.env：BOGUAN_OSS_BUCKET=<私有 bucket>
```

实例角色 provider 的配置值为 `Ali-EcsRamRole`；北京内网 endpoint 只适用于同地域 ECS。
新实例恢复时先绑定并授权角色，再下载快照。角色信任 ECS，不授予角色管理或策略管理权限。

4. 手动执行并验证，再开启 timer：

```bash
sudo systemctl start boguan-backup
sudo systemctl start boguan-offsite
sudo journalctl -u boguan-offsite -n 30 --no-pager
sudo systemctl enable --now boguan-offsite.timer
```

按脚本实际操作授予 `oss:PutObject`、`oss:PutObjectAcl`、`oss:GetObject` 到
`acs:oss:*:*:<bucket>/boguan-backups/*` 即可；清理由 bucket 生命周期承担，不授予删除权限。
异地脚本没有配置、没有凭证、没有近期快照、上传或下载校验失败都会非零退出。
只在成功回读后写 `.ops/offsite-success`；配置 bucket 后 watchdog 检查其是否超过 36 小时。

## 恢复与回滚

日备份的目标恢复点 RPO ≤24 小时，以最近一次验证成功的副本为准；故障时直接检查备份时间。
单机重建的 RTO 暂未承诺，需完整演练并计时后确定。数据库备份包含 FTS，可直接恢复搜索；
正文是派生数据，恢复后 crawler 会发现缺文件并合规补抓。历史源消失时正文可能无法重抓。

下载异地 `.db.gz` 与同名 `.sha256` 到临时目录，用下面的工具验证；绝不直接覆盖线上库：

```bash
bash /opt/boguan/ops/restore-check.sh /tmp/boguan-<时间戳>.db.gz /tmp/boguan-restore-<时间戳>
```

整机恢复顺序：安装系统与运行时 → 检出确定版本 → 从安全渠道恢复私有配置 → 临时目录恢复验证 →
把校验过的数据库部署到新实例的 `data/boguan.db` → 安装依赖、构建、bootstrap →
检查本地/公网搜索 → 恢复定时器与外部探测。只有明确停掉 Web 和所有写库任务后才能替换旧实例的库；
替换时不能遗留旧库的 `-wal`/`-shm` 文件。恢复前后保留原库，避免不可逆覆盖。

产物手动回滚（先确认没有发布任务运行）：

```bash
cd /srv/boguan-app
exec 9>.ops/deploy.lock
flock -n 9 || exit 1
ls -1dt releases/*/
# 新布局的产物在 releases/<版本>/dist；回滚目标目录内必须含 server/entry.mjs。
ln -sfn releases/<上一版>/dist dist.new
mv -Tf dist.new dist
sudo systemctl reset-failed boguan-web
sudo systemctl restart boguan-web
# 单独校验，避免探活因持锁跳过。
bash -c 'source /opt/boguan/ops/lib.sh; wait_ready'
```

产物回滚切换 `dist` 后，Web 与每日任务一起跟随该 release 的源码与依赖；数据库不回滚。破坏性迁移、大版本依赖升级需要独立备份及兼容性方案。
保留旧的静态资源仅在原目录，当前版本切换后旧页面的资源请求可能短暂 404；此方案不是零停机发布。

## 日志与验证

Caddy 访问日志最多 5 个轮转文件、每个约 5 MiB、保留不超过 7 天；可能含 IP 与查询参数，仅供故障排查，
不对公网开放。服务输出进持久化 journal；journald 配额是整机设置，本仓库不全局覆盖其它项目的策略。

```bash
systemctl --failed
systemctl list-timers 'boguan-*' --all
journalctl -u boguan-crawl -u boguan-release -u boguan-health -u boguan-backup --since today
journalctl -u boguan-watchdog -u 'boguan-alert@*' --since today
journalctl -k --since today | grep -i oom
sudo fail2ban-client status sshd
shellcheck -x -P deploy/ops deploy/ops/*.sh
python3 deploy/ops/test_ops.py
```

## 系统配置的版本化

`/etc` 由 etckeeper 纳入 Git（`VCS="git"`）：apt 操作与 `etckeeper.timer` 运行时自动提交，改过的 `sshd_config`、`ufw` 规则、systemd 单元都能 diff 与回滚。`boguan/ops.env` 与 `ssh/ssh_host_*` 写进 `/etc/.git/info/exclude`，私有凭证不进版本库。

```bash
git -C /etc log --oneline -5
git -C /etc diff HEAD -- ufw/user.rules
sudo etckeeper commit "描述这次改动"
```

回滚单个文件：`git -C /etc checkout <提交> -- <路径>`。字面意义上的整盘回退仍依赖云盘快照，本仓库不代替它。

服务器端对齐版本不要用 `git fetch origin`：ECS 到 GitHub 的拉取实测不稳定，失败后本地 `origin/main` 会停在过期提交，随后的 `git reset --hard origin/main` 会把检出倒退到旧版本。对齐用 Git bundle——以已知提交为前置只传差异，几 KB 到几十 KB：

```bash
git bundle create fix.bundle <当前已部署SHA>..origin/main
scp fix.bundle <服务器>:~/
ssh <服务器> 'cd /srv/boguan-app && git fetch ~/fix.bundle refs/remotes/origin/main:refs/remotes/origin/main && git reset --hard <目标SHA>'
```

自动部署的 `deploy-ref.sh --ssh` 走的就是这条 bundle 路径，人工对齐沿用它即可。

分层判据、假红/假绿口径与 5xx 发布窗口基线见 [可观测性](OBSERVABILITY.md)。

测试在临时目录模拟 HTTP、重启、构建和回滚，不对线上故障注入。CI 同时执行 ShellCheck、运维回归、
原有类型/文案/单元测试、fixture 构建，任一失败则 required check 失败。

## 运维验收清单

验收状态与待办明细见 [验收记录](ACCEPTANCE.md)；阿里云资源、费用与到期事项见 [阿里云配置与权益检查](CLOUD-REVIEW.md)。

- [x] 自动部署：常规改动经 Actions 上线并通过验证；人工升级类变更在 SSH 会话内拒绝且不触发服务器告警（2026-11-29 真实拒绝复核）。
- [x] 策略脚本白名单更新（lint/、.gitignore）经人工审查后由服务器 bootstrap.sh 安装，预检恢复放行（2026-11-29）。
- [x] 服务器地址与部署用户名脱敏、部署凭据改走 secrets 并删除历史运行日志，自动发布经 secrets 链路恢复验证（2026-11-29）。
- [x] 云监控告警端到端送达：2026-11-28 真实故障告警由接收人确认并处理。
- [x] OSS 上传、下载、SHA256 与恢复验证成功，异地 timer 首个自然日执行成功。
- [x] 首个自然日的备份、异地同步、抓取发布均成功（2026-11-28）。
- [ ] GitHub Actions 失败通知的接收方式确认：外部探测尚未真实失败，该通道未演练。
- [ ] 在新实例完成一次整机恢复并记录耗时，再承诺 RTO。
- [ ] 域名到期、ECS 续费、云监控告警联系人与规则在控制台确认。

备案号由 `src/lib/site.ts` 维护；canonical、RSS、sitemap 跟随 `astro.config.mjs` 的域名配置。
