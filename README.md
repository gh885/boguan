# 博观 · boguan

[![CI](https://github.com/gh885/boguan/actions/workflows/ci.yml/badge.svg)](https://github.com/gh885/boguan/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> 博观而约取。

中文技术团队工程博客索引。把分散在各家互联网公司技术团队博客里的文章，汇聚到一处，按公司、技术标签、年份浏览与检索；阅读时跳转原文。

```
https://boguan.org.cn
```

---

## 这是什么

- 一个**索引站**，不是一个**转载站**。本站只保存标题、作者、发布时间、摘要、标签和原文链接，**不对外提供原文全文**。
- 目标读者：想系统追踪国内一线互联网公司（字节、阿里、美团、腾讯、快手、小红书……）工程实践的开发者。
- 非商业项目。它的目标是跑通一条完整的轻量全栈链路：**数据采集 → 规范化入库 → 站点渲染 → 搜索 → 部署运维**。

## 不是什么

- 不做全文转载，不镜像原文，不绕过任何站点的访问限制
- 不做社区、评论、点赞、用户账号
- 不追求商业化与流量增长

---

## 功能规划

| 功能                               | 状态      |
| :--------------------------------- | :-------- |
| 首页文章流（按发布时间倒序）       | ✅ 已就绪 |
| 按公司浏览                         | ✅ 已就绪 |
| 按技术标签浏览                     | ✅ 已就绪 |
| 按年份归档                         | ✅ 已就绪 |
| 标题 + 正文全文搜索                | ✅ 已就绪 |
| 阅读时长 / 含代码标记              | ✅ 已就绪 |
| 点击跳转原文                       | ✅ 已就绪 |
| 定时增量抓取                       | ✅ 已就绪 |
| SEO：sitemap / JSON-LD / canonical | ✅ 已就绪 |
| 双语界面（zh-CN 默认 / en）        | ✅ 已就绪 |
| 亮/暗模式（跟随系统 + 手动切换）   | ✅ 已就绪 |

> 当前进度：列表、公司、标签、年份与搜索页已按参考站版式落地；数据模型、抓取管道
> （美团 RSS + 有赞 HTML）、中文检索与阅读元数据已跑通并有测试。搜索是唯一的 SSR
> 页面，其余列表页在构建时生成。

---

## 技术栈

| 层              | 选型                              | 状态          |
| :-------------- | :-------------------------------- | :------------ |
| 框架            | Astro 7（静态优先，按需 SSR）     | ✅ 已就绪     |
| 语言            | TypeScript（strict）              | ✅ 已就绪     |
| 运行时 / 包管理 | Bun 1.4                           | ✅ 已就绪     |
| 工具链          | Vite+（`vp` / `vpr`）             | ✅ 已就绪     |
| 数据库          | SQLite                            | ✅ 已就绪     |
| ORM             | Drizzle                           | ✅ 已就绪     |
| 全文检索        | SQLite FTS5 + 中文分词（jieba）   | ✅ 查询可用   |
| 多语言          | `x18n` 文案校验（zh-CN + en）     | ✅ 已就绪     |
| 样式            | 原生 CSS + 设计令牌，亮/暗主题    | ✅ 已就绪     |
| 抓取管道        | 独立 TS 进程（不跑在 Web 进程里） | ✅ 两家源跑通 |
| 部署            | 单台 ECS + systemd + Caddy        | ✅ 已上线     |

为什么是 Astro：这是一个以**只读内容**为主、SEO 权重很高的站点，Astro 默认输出零 JS 的静态 HTML，是这类产品的最优解。交互（筛选、搜索）通过 URL 参数驱动，不需要客户端状态。

架构与关键决策见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

---

## 项目结构

```text
boguan/
├── apps/
│   ├── crawler/            # 抓取管道：fetch/robots → adapters → normalize → pipeline
│   ├── ops/                # init / seed / check / curate / metrics / fixture
│   └── web/                # Astro 站点：pages / components / layouts / lib / styles / public
├── packages/
│   ├── body-store/         # crawler 私有正文文件
│   ├── catalog/            # 采集配置
│   ├── database/           # schema、迁移（drizzle/）与按能力分入口的查询
│   ├── domain/             # 纯业务规则
│   └── search/             # 分词与 FTS 查询表达式
├── data/                   # 本地 SQLite 与正文文件（不进仓库）
├── docs/                   # 架构与决策文档
├── lint/                   # 自定义 lint 规则：源码零注释
├── drizzle.config.ts       # 迁移生成配置
├── vite.config.ts          # Vite+ 配置：fmt / lint
└── package.json            # 只做编排，不含运行时依赖
```

各包的技术栈、公开接口与依赖约束见包内 README；仓库根不承载业务代码。

---

## 本地开发

需要 **Bun 1.4+**（`package.json` 的 `devEngines` 已声明）与 **Node 22.23+**。

```bash
vp install         # 安装依赖
vpr dev            # 启动开发服务器 http://localhost:4321
vpr build          # 构建生产产物到 ./dist/
vpr preview        # 本地预览构建产物
```

质量检查（Vite+ 工具链）：

```bash
vp check           # 格式化 + 校验 + 类型检查
vpr test           # 运行测试（bun test）
```

脚本与数据库都在 Bun 上，入口一律 `bun <file>`（`vpx` 走 Node，本项目不用）；`vpr <script>` 只是根 `package.json` 的触发器。

抓取管道（独立进程，与 Web 无关）：

```bash
vpr db:init                          # 建库 / 应用迁移
vpr db:seed                          # 写入公司、渠道、规则标签
vpr crawl --dry-run                  # 只抓一页、只打印，接入新源时先跑这个
vpr crawl                            # 增量（默认最多翻 5 页）
vpr crawl --mode=backfill --max-pages=20   # 首次接入：回填最近 20 页
vpr crawl --source=youzan-tech       # 只跑一个源
vpr db:fixture                       # 造构建用的最小数据集 data/fixture.db
vpr db:curate                        # 清洗存量数据：标题站点后缀、非文章页（--dry-run）
vpr db:check                         # 对账 FTS / 正文文件 / 被挡住的源（--fix / --prune）
vpr db:metrics                       # 从 crawler 私有正文回填阅读时长 / 含代码
# 每日定时任务：vpr crawl && vpr db:check --fix --prune && vpr build
```

抓取守着 `robots.txt`、同域串行、≥1s 间隔、不带登录态；每个源的实测结论与坑记在
[`docs/SOURCES.md`](docs/SOURCES.md)。

构建需要数据库。CI 不跑抓取，用固定数据集构建：

```bash
vpr db:fixture && BOGUAN_DB=data/fixture.db vpr build
```

生产构建会同时产出静态列表页与 SSR 搜索入口（`@astrojs/node`）；搜索页必须走 Node 运行时，
其余页面仍然是纯静态 HTML。

站点产出 `sitemap.xml`（带 hreflang）与 `/rss.xml`、`/en/rss.xml`（只放标题 + 摘要 + 原文链接）。页脚 RSS 入口连接双语 `/feeds` 使用说明；搜索支持公司、主题、年份、含代码组合筛选，以及相关度/最新排序。公司页可查看收录渠道及最近成功同步日期；`/editions` 是按首次收录日期组织的收录档案，包含历史补录，不表示原文当天发布。

`vpr db:curate --dry-run` 可预演跨渠道同文与标签归并，正式清理保留原始记录、人工标签和旧标签入口。匿名产品事件的范围及日志汇总方法见 `deploy/README.md` 的内容发现发布验收。

AI 助手或需要后台运行开发服务器时：

```bash
vpr dev --background   # 后台启动
vpr dev status         # 查看状态
vpr dev logs           # 查看日志
vpr dev stop           # 停止
```

---

## 数据来源与合规

这一节是硬约束，改动抓取相关代码前请先读。

1. **只聚合元数据。** 入库字段限于：标题、作者、发布时间、摘要（≤200 字）、封面、标签、原文 URL、canonical URL。正文可以为检索建索引，但不得在页面上完整展示。
2. **尊重 robots.txt**，遵守站点条款，不做登录态抓取，不绕过付费墙或反爬机制。
3. **限速。** 同一域名并发 ≤ 1，请求间隔 ≥ 1 秒；支持条件请求（ETag / If-Modified-Since）。
4. **标注来源。** 每个条目都明确展示所属公司与原文链接，跳转时使用 `rel="noopener"`。
5. **可下线。** 任何公司或作者提出移除请求，应当能够按来源一键删除。

---

## 路线图

| 阶段 | 目标            | 产出                                                             |
| :--- | :-------------- | :--------------------------------------------------------------- |
| 0    | 验证数据源      | 至少 3 家可稳定抓取；已验证 3 家、556 篇（见 `docs/SOURCES.md`） |
| 1    | 数据模型 + 管道 | ✅ 表结构、适配器、去重、批次日志，幂等已验证                    |
| 2    | 只读站点        | 首页 / 公司 / 标签 / 年份 / 期页 / 合订本，SSR 或 SSG 输出       |
| 3    | 搜索            | ✅ 查询层 + 排序 + 索引；搜索页 UI 待做（noindex）               |
| 4    | SEO 补齐        | head 元信息、JSON-LD、sitemap、canonical、OG                     |
| 5    | 上线            | ✅ systemd + Caddy + 定时抓取与备份（见 `deploy/`）              |

---

## 部署

已上线：<https://boguan.org.cn>（晋ICP备2026019879号-1）。

- 单台阿里云 ECS（Ubuntu 24.04 / 2C2G / 华北2）+ systemd + Caddy，不引入 Docker
- 静态页构建到独立 `releases/`，`dist` 软链原子切换；重启后校验首页与搜索，失败自动回滚
- Web 使用独立账号与只读文件系统，屏蔽正文、备份和管理员目录
- 每日 04:30 增量抓取发布、03:30 校验备份；每 5 分钟探活，每小时资源与任务新鲜度巡检
- 告警与 OSS 异地回读验证已提供接入方式，真实送达、异地副本和恢复演练需按运维文档验收
- 完整步骤、回滚方法与注意事项见 [`deploy/README.md`](deploy/README.md)

---

## 相关文档

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — 系统形状、数据模型、搜索与 SEO 策略
- [`AGENTS.md`](AGENTS.md) — 工程约定（含给 AI 助手的规则）
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — 贡献流程与新增数据源指南

## 许可证

[MIT](LICENSE)
