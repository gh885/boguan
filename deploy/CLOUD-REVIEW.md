# 阿里云资源、费用与到期事项

更新：2026-11-28。价格、额度与登录态以控制台实时页面为准；平台操作入口与浏览器操作约定见 [部署与运维](README.md)。

## 现行配置

- **ECS**：北京 H，2 vCPU / 2 GiB，40 GiB ESSD Entry，Ubuntu 24.04；包年包月、手动续费，
  2027-09-25 到期。带宽峰值 1 Mbps、按使用流量计费；已升级 CDT（仅 ECS，中国内地 20 GB/月免费额度，
  负载均衡与 IPv6 网关未升级）。
- **访问与账号**：SSH 仅公钥认证，禁用密码与 root 登录。控制台操作使用主账号浏览器登录态；
  暂无 RAM 用户与 MFA 规划，新增用户或权限调整前先做身份规划。
- **安全组**：放行 22、80、443、8080、8443、9443 及 ICMP；后三个端口当前无监听，是主机上其他项目
  的历史痕迹，删除前先确认用途。
- **云监控**：实例级 CPU/内存/磁盘告警与 `BoguanTaskFailed` 自定义事件规则，联系人组统一为
  「报警」；免费配额（短信 1000 条/月）远高于实际用量。
- **云安全中心**：使用免费版，按量付费服务已于 2026-11-27 关闭并验证；不卸载客户端（免费版仍提供
  异常登录检测等基础能力）。通知设置中「安全告警」取消「可疑」级推送（保留「紧急」）：Actions 部署
  登录触发的非常用地登录告警不再短信/邮件推送，检测与控制台记录保留，待处理列表建议偶尔清点；
  不按 IP 加白（runner 来源 IP 每次不同，加白无效）。关联的 AI 聚合安全事件（如 130.131.93.6
  的爆破尝试）保持未处理，作为攻击面信号。
- **RUM 用户体验监控**：应用 `boguan-web`（云监控 2.0 → 华东1 默认工作空间），采集实现位于
  `src/lib/rum.ts` 与 `BaseLayout.astro`，仅生产 HTTPS、非 DNT 用户加载；开启页面性能、Web Vitals、
  JS 错误、静态资源，批次内清理 URL 查询/片段、标题与请求快照。限额 4 OCU/天，达到后自动停止、
  次日恢复；超限 0.15 元/OCU，扣除 80 OCU/月免费额度后最坏约 6.6 元/月（按 31 天满额估算）。
  依赖的 SLS 仅使用免费托管明细库，付费扩展存储关闭。费用参考：每月 16000 计费会话以内 0 元；
  会话数不是 PV/UV，免费额度按账号共享。
- **备份**：ECS 文件备份基础版（账号长期免费 100 GiB 额度，当前 40 GiB 已用）+ SQLite 快照与
  OSS 异地副本；不另购云盘快照。OSS bucket 与实例角色权限见 [验收记录](ACCEPTANCE.md)。
- **DNS 与边缘**：免费版 DNS，根域与 www 两条 A 记录指向 ECS；ESA 不接管生产域名。
- **成本预警**：云安全中心（按量）与 OSS 的日累计账单 ≥1 元短信提醒，每日一次；这是提醒，
  不是消费限额或自动停服。

## 暂不采购

操作审计长期投递（近 90 天免费查询已够用）；SLS 集中日志（新客 50 GB 试用仅 1 个月，非长期免费，
服务器日志仍走 journal 与 Caddy 本地轮转）；云拨测（站点监控，按量计费未开通，可用性覆盖由
本地探活 + GitHub Actions 外部探测承担）；ESA 基础版（9.9 元/月，流量增长后先确认测试域名与
套餐能力再评估）；DNS 个人版；更大 ECS；RDS / Redis / 负载均衡 / 独立 WAF。数据库是 SQLite，
RDS 不能直接替代。

## 到期与续费

| 日期       | 事项                                                        |
| :--------- | :---------------------------------------------------------- |
| 2027-08-31 | 学生专属代金券（原面值 300 元）到期，抵扣受商品排除名单限制 |
| 2027-09-25 | ECS 包年包月到期，手动续费                                  |
| 2027-10-31 | 域名到期，自动续费关闭                                      |

云安全中心试用资源包（病毒防护、漏洞修复等）已于 2026-11-29/30 到期：到期后核对按量服务开关
保持关闭、账单无新增计费。

## 控制台入口

[控制台首页](https://home.console.aliyun.com/) ·
[消费预警](https://billing-cost.console.aliyun.com/expense-manage/cost-warning/alarm-threshold) ·
[我的试用](https://billing-cost.console.aliyun.com/home/myfreetier) ·
[报警规则](https://cms.console.aliyun.com/alert/rule) ·
[操作审计](https://actiontrail.console.aliyun.com/) ·
[RUM 看板](https://cmsnext.console.aliyun.com/next/region/cn-hangzhou/workspace/default-cms-1236451801020363-cn-hangzhou/app/rum/rum-overview)

## 官方依据

- [文件备份基础版权益](https://help.aliyun.com/zh/ecs/user-guide/file-backup-essential-edition-benefit-description)
- [CDT 升级说明](https://help.aliyun.com/zh/cdt/user-guide/upgrade-to-cdt-billing)、[使用限制](https://help.aliyun.com/zh/cdt/product-overview/limits)
- [RUM 计费说明](https://help.aliyun.com/zh/arms/user-experience-monitoring/product-overview/billing-description/)、[用量统计与每日限额](https://help.aliyun.com/zh/arms/user-experience-monitoring/product-overview/billing-and-usage-query/)
- [云安全中心免费版功能](https://help.aliyun.com/zh/security-center/introduction-to-security-center-basic)、[按量计费](https://help.aliyun.com/zh/security-center/pay-as-you-go)
- [ESA 免费套餐](https://help.aliyun.com/zh/edge-security-acceleration/esa/product-overview/free-plan)、[套餐比较](https://help.aliyun.com/zh/edge-security-acceleration/esa/product-overview/package-function-comparison/)
