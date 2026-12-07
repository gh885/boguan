# ADR 0005：部署配置随发布自动应用

状态：接受（2026-12-07）

此前 `deploy/` 任何变更都要人工跑 `bootstrap.sh` 才能生效，发布经常卡在手工对齐与密码确认上。所有者决定去掉全部人工步骤：经 PR 与 CI 合并到 `main` 的部署配置随自动部署直接应用到服务器。

应用由 root 拥有的固定助手 `install-ops.sh` 执行（`boguan-ops` 对它只有一条精确免密规则），在发布切换前完成：同步 `deploy/ops/` 的 `*.sh`/`*.py`/`requirements.txt` 到 `/opt/boguan/ops`；`bootstrap.sh` 本身有变化时先运行它；同步 `deploy/systemd/` 单元并在变化时 `daemon-reload`；`Caddyfile` 先校验后替换并在变化时 reload；`ops.env.example` 仅在目标缺失时安装。助手自身的更新与 `bootstrap.sh` 的更新都走同一条路径，运行中的副本靠原子替换不受影响。

代价是显式的：合并即执行的信任边界收窄到“PR 审查 + CI”。为此，策略拒绝只保留给不可逆或不可分类的变更——破坏性迁移、与迁移不配套的 schema、`migrate.ts`/`connection.ts`、依赖清单删除、文件重命名/复制与未知路径；这些被拒绝时生产版本不变，由重新提交分类或修正后发布，不需要人工到服务器执行任何步骤。首次切换到本机制需人工跑一次 `bootstrap.sh` 安装助手与 sudoers 条目，这是 root 边界决定的唯一一次性步骤，之后 `deploy/` 配置变更不再需要人工参与。
