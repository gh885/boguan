# 运维验收记录

更新：2026-11-28（Asia/Shanghai）。只保留当前验收状态与待办；过程细节、时间线与逐次测试记录随提交历史留在 Git 历史里。操作步骤见 [部署与运维](README.md)，阿里云资源与费用状态见 [阿里云配置与权益检查](CLOUD-REVIEW.md)。

## 已验收

- **可观测性补强**（2026-11-30）：新增 `deploy/OBSERVABILITY.md` 与分层判据；watchdog 增加证书剩余天数、
  7 天无新增入库、发布窗口外 5xx；publish 切链前保留上一版 `_astro`，旧缓存页面不再 404。
  期间修复两个真 bug：prune 把保护集合算成 release 内部 `dist`，导致每次发布后只剩当前版本（现 `releases/` 保持 3 个）；
  5xx 窗口只取 `dist/REVISION` mtime 导致当天多次发布误报，改为 `restart_web` 每次写入 `.ops/publish-times`。
  启用后的首次误报真实触发了云监控告警（12:52），确认告警链路可用后随修复消除。
- **部署账号权限收敛**（2026-11-30）：移除历史遗留的 `xun ALL=(ALL) NOPASSWD:ALL`，免密 sudo 只保留
  `/etc/sudoers.d/boguan-xun` 白名单。移除后 `healthcheck.sh`、`publish.sh`（含 `restart_web`）与探活实测通过，
  `sudo -n id` 按预期要求密码；`bootstrap.sh` 自此需要管理员密码。
- **公开仓库卫生审计**（2026-11-30）：全历史扫描未发现凭证、私钥或令牌；当前文档已移除报警联系人组 ID、
  规则 ID、私有 bucket 名与实例角色名，外部攻击方 IP 改为一般描述。CI 增加仓库卫生检查，拦截新提交中的
  凭证、公网 IP 与 ECS 实例 ID。早期提交仍含已脱敏的服务器 IP 与部署用户名；域名 DNS 本身可解析到该 IP，
  因此缓解手段放在仅公钥登录、禁用 root、fail2ban 与最小权限，而不做历史重写。
- **数据与账号权限收敛**（2026-11-30）：`data/` 改为 2750 + setgid + 默认 ACL，库文件 0640、
  组 `boguan-web` 只读；新建文件实测继承为 0640/boguan-web，写事务正常，Web 搜索 200。
  同一轮把 `xun` 移出 `docker` 组（本机无 docker 守护进程与 CLI）。步骤已内置到 `bootstrap.sh`，
  系统依赖补 `acl`，重建后可复现。Caddy 增加 `Permissions-Policy` 并已 reload 生效。
- **仓库侧安全配置**（2026-11-30）：secret scanning 与 push protection 启用；Private vulnerability
  reporting 开启并新增 `docs/SECURITY.md`；Actions 默认权限为 `contents: read`，所有 action 固定到
  完整 SHA 并启用 `sha_pinning_required`；`main` 规则集为 squash-only、必需 check「检查与构建」、
  禁 force push 与删除，无绕过主体。

- **自动部署**：常规改动（`f75e10f` 页面修复、`2870609` 文档）经 GitHub Actions 自动上线并通过
  `deploy verified` 验证；验证时服务器源码与 `dist/REVISION` 均等于当时的 main HEAD（`45e391e`），
  此后运行版本以服务器 `dist/REVISION` 为准。依赖变更按设计走人工升级：`45e391e` 在 Actions
  部署前按 README 流程手动发布，部署 job 命中「已运行」分支，CI 全绿。
- **云监控告警链路**：事件接收、入库、规则触发均验证。规则 `<规则 ID>`
  （WARN，绑定现有「报警」联系人组）。2026-11-28 晚真实故障产生 4 条告警，接收人收到并处理，
  端到端送达已确认；此前「只验证了 API 200」的状态解除。
- **告警噪音治理**（2026-11-28）：部署策略拒绝改为 SSH 会话内预检（`28bec03`），人工升级类变更
  不再让发布单元失败并触发服务器告警；当晚后续三次部署（`2c2e482`、`f75e10f`、`2870609`）均无多余告警。
- **人工升级拒绝路径**（2026-11-29 00:03）：main 推送含运维脚本变更（`76e6edd3`）后，Actions 部署
  job 在 SSH 会话内被拒绝（「依赖、迁移或运维配置变化，需要人工升级；运行版本未改变」），CI 失败、
  发布单元未启动、服务器告警 journal 为空——「策略拒绝不再触发服务器告警」经真实拒绝复核成立。
- **运维脚本人工升级**（2026-11-29 00:11）：服务器检出 `16011ec`（ECS 到 GitHub 拉取实测仍不稳定，
  改经 Git bundle 传输，与 Actions 部署同通道），备份先行，bootstrap 安装新告警单元并清理
  notify.sh 残留，publish 重建产物；源码与 `dist/REVISION` 均为 `16011ec`。解释器切换与抑制路径用
  预置标记验证（未发真实告警），`check.ts --strict` 在真实库冒烟通过（批次 #29 ok）。
- **部署管道加固上线**（2026-11-29 02:54）：#43/#44 合并后人工升级到 `b49d454`，bootstrap 安装
  `deploy-policy.py` / `migrate-safe.sh` 与含 stop/start boguan-web 的 sudoers 白名单；publish 首次以
  release 内依赖布局发布（副本 frozen 安装、原生模块加载验证、共享工作区依赖不被改写），探活全 200，
  源码与 `dist/REVISION` 均为 `b49d454`。main 推送的部署预检按新策略给出 MANUAL 分类并拒绝发布
  （CI 变红、零服务器告警）；策略分类器在服务器自检可用。
- **首个自然日调度**（2026-11-28）：备份 03:30、异地备份 03:45（上传、回读、SHA256、SQLite 与
  FTS 检查、恢复验证）、抓取发布 04:34 均成功。
- **OSS 异地副本**：私有 bucket（北京、私有、OSS 托管 AES256、生命周期 30 天、
  无版本控制）；ECS 实例角色仅授予备份前缀读写与 `cms:PutCustomEvent`，无删除权限；
  清理由 bucket 生命周期承担。
- **外部探测**：GitHub Actions 每小时 4 次探测公网首页与搜索，已合并至默认分支，运行记录连续成功。
- **Web 沙箱**：独立账号 `boguan-web`、`ProtectHome` 只读 bind、数据库只读连接实测生效；
  `IPAddressDeny` 阻断实例元数据访问经宿主机隔离测试验证；`AF_NETLINK` 放行后启动日志中
  EAFNOSUPPORT 为 0 条。
- **应用恢复演练**（2026-11-26）：从压缩快照恢复数据库并旁路构建验证，562 条记录、FTS mysql 命中
  85 条，全程约 2 分 5 秒。演练复用了现有宿主机与包缓存，**不构成整机恢复验收，不作为 RTO 依据**。
- **账号与权限分层**（2026-11-30）：运行面拆为 `boguan-web`（公网渲染、只读库）、`boguan-crawler`
  （抓取写库、不持密钥）、`boguan-ops`（备份异地告警发布、持密钥与受限免密）与人工账号四个身份；
  应用根迁到 `/srv/boguan-app`，运维脚本由 root 拥有、运维账号只读，免密白名单随单元改名重绑到
  `boguan-ops`。生产实测：`boguan-crawl` → `boguan-release` 真跑一轮并 `published and verified`，
  `dist/REVISION` 与 main 一致；反向断言通过（抓取账号读不到 `ops.env`、Web 碰不到正文、抓取账号不能写应用目录）。
- **数据库共读组**（2026-11-30）：`boguan-data = { boguan-web, boguan-ops, 人工账号 }`，`data/` 与
  `boguan.db*` 归 `boguan-crawler:boguan-data` 2750/0640，新建 WAL 由默认 ACL 继承；正文目录仍为
  `boguan-crawler:boguan-ops` 0750。人工账号恢复只读查库，正文仍不可读。
- **私有配置版本化**（2026-11-30）：`/etc` 纳入 etckeeper（`VCS=git`），apt 与 `etckeeper.timer` 自动提交；
  `boguan/ops.env` 与 `ssh/ssh_host_*` 列入 `/etc/.git/info/exclude` 且不在索引内。
- **部署密钥改登运维账号**（2026-11-30）：GitHub secret `BOGUAN_DEPLOY_USER` 改为 `boguan-ops`，
  服务器侧 `authorized_keys` 以 `restrict` + 强制命令为边界，人工账号不再持有部署条目。
- **云盘自动快照**（2026-11-30 决定）：不启用。回滚依赖 etckeeper 的 `/etc` 版本化、每日 SQLite 备份
  与 OSS 异地副本；整盘级回退仍无覆盖，该缺口记录在此，不与「整机恢复」验收重复。

## 待完成

| 项目            | 说明                                                                                                                 |
| :-------------- | :------------------------------------------------------------------------------------------------------------------- |
| 整机恢复        | 需要独立实例、私有配置与已验证的异地副本完成一次全流程并计时，之后才能承诺 RTO                                       |
| GitHub 失败通知 | 外部探测工作流尚未真实失败，失败通知的接收方式未演练确认                                                             |
| 续费与到期      | ECS 手动续费（2027-09-25）、域名自动续费关闭（2027-10-31）、代金券 2027-08-31 到期；续费提醒的实际送达需在控制台确认 |

真实联系方式和凭证不记录在仓库。
