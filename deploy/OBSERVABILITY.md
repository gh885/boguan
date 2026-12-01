# 可观测性

运维巡检的分层卡与判读口径。基线值是 2026-11-30（Asia/Shanghai）的实测快照，用于比对趋势，不作为阈值承诺。
操作步骤与系统约束见 [部署与运维](README.md)，验收状态见 [验收记录](ACCEPTANCE.md)。

## 巡检节奏

| 频率   | 内容                                          | 命令                                      |
| :----- | :-------------------------------------------- | :---------------------------------------- |
| 每日   | 分层卡前十行，比对基线                        | 见下表「探针」列                          |
| 每周   | 备份完整性抽检、证书剩余天数、5xx 发布窗口    | `restore-check.sh`、`watchdog.py`         |
| 发布后 | 版本一致、探活、5xx 是否只落在窗口内          | `dist/REVISION`、`journalctl -u boguan-*` |
| 异常时 | 先定层，再定因；不要从 systemctl 直接跳到重启 | 「判读规则」                              |

## 分层卡

| 层      | 探针                                                                                                                          | 判据                                                         | 基线（2026-11-30）                                               |
| :------ | :---------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- | :--------------------------------------------------------------- |
| L0 主机 | `uptime`、`free -m`、`df -h /`、`df -i /`                                                                                     | load < 核数；磁盘 < 80%；inode < 80%                         | load 0.03；内存 570/1612 MiB；磁盘 34%；inode 8%                 |
| L0 时钟 | `timedatectl`                                                                                                                 | `synchronized: yes`                                          | 已同步，NTP active                                               |
| L1 证书 | `openssl s_client -connect boguan.org.cn:443 -servername boguan.org.cn`                                                       | 剩余 > 14 天                                                 | 到期 2027-02-24                                                  |
| L1 延迟 | `curl -w 'dns=%{time_namelookup} conn=%{time_connect} tls=%{time_appconnect} ttfb=%{time_starttransfer} total=%{time_total}'` | 各段无膨胀；TTFB < 200 ms                                    | home TTFB 48 ms；search 71 ms；本地 search 15 ms                 |
| L2 进程 | `systemctl show boguan-web -p NRestarts -p MemoryCurrent -p MemoryPeak`                                                       | 重启 0；峰值 < MemoryMax                                     | 重启 0；120 MiB，峰值 128 MiB / 512 MiB                          |
| L3 应用 | Caddy 日志按状态码与分位统计                                                                                                  | 窗口外 5xx ≈ 0；p99 < 200 ms                                 | 24 h 3855 req；p50 5.8 ms、p95 27.4 ms、p99 51.4 ms、max 1049 ms |
| L3 流量 | 日志按 UA 分类                                                                                                                | 非人类流量有记录即可                                         | bot 851、curl 345（约 31%）                                      |
| L4 数据 | `sqlite3 data/boguan.db 'pragma quick_check'`、`posts`/`posts_fts` 计数                                                       | ok；FTS 行数 = posts                                         | ok；2257 / 2257；`mysql` 命中 103                                |
| L4 空间 | `pragma page_count`、`pragma freelist_count`、WAL 大小                                                                        | 空页 < 30%；WAL 不持续增长                                   | 2217 页，空 420；WAL 4.2 MiB                                     |
| L5 调度 | `systemctl list-timers 'boguan-*' --all`、`systemctl show -p Result`                                                          | 全部 success、next 正常                                      | 5 个 timer 全 success                                            |
| L6 自愈 | `journalctl -u boguan-health --since today`                                                                                   | 有 `probe ... home=200 list=200 search=200`；无 `STILL DOWN` | 近 30 h 全 200                                                   |
| L6 探针 | `stat -c %y .ops/probe-success`、`journalctl -u boguan-watchdog`                                                              | 心跳 < 20 分钟；无「探活…没有成功记录」                      | 心跳随探针每 5 分钟刷新                                          |
| L6 防护 | `fail2ban-client status sshd`                                                                                                 | jail 有 `Found` 记录                                         | 11-29/11-30 有 Found                                             |
| L7 版本 | `cat dist/REVISION` 与 `git rev-parse HEAD`                                                                                   | 相等                                                         | `aceb13a` = `aceb13a`                                            |

## 判读规则

**先对齐口径，再看红绿。** 同一现象在不同口径下结论相反。

1. **假红：unit 名与激活方式。** `systemctl is-active sshd` 在 Ubuntu 24.04 返回 `inactive`，实际 SSH 是 `ssh.service` + `ssh.socket`。判据固定为 `ssh.service` / `ssh.socket`。
2. **假红：单机多项目。** `systemctl --failed` 会列出 `jobtrail-vnc` 等其它项目。博观只看 `boguan-*`，其余各项目自己负责。
3. **假红：历史残留。** transient 单元执行失败会留在 `failed` 列表直到重启。确认无用后 `systemctl reset-failed <unit>`，不要靠「列表里有红」判断当前故障。
4. **假红：分页/列表口径。** 可见性口径是 `is_visible = 1 and duplicate_of_id is null`，不是 `hidden_reason is null`。2026 年 139 篇 = 7 页，`/year/2026/page/8/` 的 404 是正确行为。
5. **假绿：管道存活 ≠ 内容产出。** 批次 `ok`、0 新增、8 个源都跑过，看板仍全绿。抓取健康必须同时看「最近 36 h 有成功批次」与「最近 7 天有新增入库」（`watchdog.py` 已纳入）。
6. **假绿：告警通道。** 平台返回 200 只代表事件被接收，不代表接收人收到；验收以接收人确认为准。
7. **假绿：探针停了仍全绿。** timer 的 `success` 只说明「上次跑完没报错」，不说明探针在工作。探针成功时写 `.ops/probe-success`，`watchdog` 超过 20 分钟没见到心跳即报「探活…没有成功记录」。2026-11-30 18:29–20:24 两个单元因 `BOGUAN_APP` 指向旧路径而失效，就是这一类。
8. **假红：访问日志权限。** 5xx 判据要求 `boguan-ops` 在 `caddy` 组。缺组成员时 `watchdog` 每小时都报「访问日志不可读」；由 `bootstrap.sh` 负责加入，改组成员必须在服务器上重跑一次才生效。
9. **假红：`fail2ban` 的 `Total failed: 0`。** 计数器随 jail 重启归零，而 `bootstrap.sh` 每次都重启 fail2ban。先看 `systemctl show fail2ban -p ExecMainStartTimestamp`，再看 `/var/log/fail2ban.log` 里是否有 `Found`；2026-12-01 的重启让 0 被误读成「没人攻击」。
10. **假绿：ops.env 漂移后探针仍报正常。** `lib.sh` 发现 `BOGUAN_APP` 不是应用目录时改用 `/srv/boguan-app` 并记一行 `不是应用目录，改用`。看到这行说明配置与单元已经分叉，探针在替配置兜底，不是健康。

## 5xx 基线

当前唯一的 5xx 来源是发布重启瞬间：`dist` 软链切换后 Web 重新监听前，Caddy 的上游连接被拒，表现为 `/` 与 `/search` 各一条、耗时 1–3 ms、成对出现。

2026-11-29 23:38、23:40 与 2026-11-30 04:36 的三次发布共 6 条，24 h 占比 0.16%。

判读：与任一 Web 重启时刻（`restart_web` 写入 `.ops/publish-times`，或 `systemctl show boguan-web -p ExecMainStartTimestamp`，回退到 `dist/REVISION` 的 mtime）相差 20 分钟以内的 5xx 记为发布噪声；窗口外 24 h 累计 ≥ 5 条必须排查。`watchdog.py` 按此规则分组，不再要求人工复算。

**告警只对上升沿触发。** 24 h 累计是状态量，按小时重复推送只会把人训练成忽略告警。当前规则：

- 最近 1 小时新增窗口外 5xx ≥ 5 条 → 立即告警（新故障）
- 24 h 累计首次 ≥ 5 条 → 告警一次；之后持续存在不再重复，写入 `.ops/5xx-alerted`
- 累计回落 < 5 条 → 自动清除标记，下次越线再报

同一单元 6 小时内只向云监控发送一次事件（`notify.py` 节流），但去抖由上述状态机承担，节流只是兜底。

以 systemd 的启动时刻作为锚点，人工 `systemctl restart` 与 `bootstrap.sh` 的重启也能自动归入窗口，不必依赖调用方记得写 `publish-times`。2026-11-30 21:41 的 bootstrap 重启曾因此被算作窗口外 5xx。

`publish-times` 保留 24 小时内的重启时刻（上限 200 条），按时间窗而非条数裁剪：按条数裁剪会在重启密集的故障期丢掉最早的锚点，把同一次事故的 5xx 误分成两段。

### 2026-11-30 18:29–18:50 真实中断（第一起窗口外 5xx）

单元 `ExecStart` 仍指向迁移前的 `/srv/boguan/dist/server/entry.mjs`，重启后 `MODULE_NOT_FOUND` 退出，`Restart=on-failure` 重试 5 次后触发 `StartLimitBurst`，不再重启。同期 `boguan-health` 与 `boguan-watchdog` 因 `BOGUAN_APP` 同样指向旧路径而失效，**观测与被观测对象被同一个配置变量同时打开**，故障靠人工发现并在 18:50:23 用临时脚本恢复。

期间共 21 条窗口外 5xx（18:28–18:47）。教训：迁移路径时，单元 `ExecStart`、探针 `BOGUAN_APP`、备份与数据路径不要共享同一个变量；探针必须能在主服务完全不启动时仍然工作。

## 观测面与权限

| 数据源       | 位置                                                        | 读取方式                                                                       |
| :----------- | :---------------------------------------------------------- | :----------------------------------------------------------------------------- |
| 访问日志     | `/var/log/caddy/boguan-access.json`（5 MiB × 5，保留 7 天） | `bootstrap.sh` 把人工账号与 `boguan-ops` 加入 `caddy` 组；目录 0750、文件 0644 |
| 系统 journal | journald（整机配额）                                        | `xun` 属于 `adm` 与 `systemd-journal`                                          |
| 内核与 OOM   | `journalctl -k`                                             | 同上；`dmesg` 受 `kernel.dmesg_restrict` 限制，不作为探针                      |
| 服务单元日志 | `journalctl -u boguan-*`                                    | 单元以 `xun` 运行，无需额外权限                                                |
| SSH 防护     | `/var/log/fail2ban.log`                                     | `sudo` 读取；规则文件为 `deploy/fail2ban/boguan-sshd.local`                    |

访问日志含 IP 与查询参数，只用于故障排查，不对公网开放，也不写入告警内容。

## 已知盲区

- 单机无跨实例指标汇聚，只有本机 journal 与访问日志；主机丢失即失去历史。
- 云监控只上报任务失败事件，不上报延迟与流量趋势。
- GitHub Actions 外部探测有调度延迟，不能当作分钟级 SLA。
- RTO 未承诺：整机恢复需在新实例演练并计时后再定。
- 部署账号的通用免密 sudo 已移除，但尚无自动回归检查；`bootstrap` 阶段仍需人工确认 `/etc/sudoers.d` 只有项目白名单。
