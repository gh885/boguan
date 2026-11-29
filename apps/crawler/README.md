# @boguan/crawler

## 责任

抓取进程：传输（限速、robots、条件请求、重试、编码）、源适配器、归一、入库编排与收尾去重。入口是 `src/cli.ts`，由仓库根的 `crawl` 脚本触发。

编排基于 Effect：数据库、抓取器、正文存储与日志是四个 `Context.Service`（`src/core/context.ts`），由 `src/pipeline/crawl.ts` 组装 Layer 注入；错误走类型化通道（`src/core/errors.ts`：DiscoveryError / DetailError / FetchError / DatabaseError / NoSourcesError）。

| 文件                         | 职责                                                                                 |
| :--------------------------- | :----------------------------------------------------------------------------------- |
| `src/cli.ts`                 | 参数解析与模式分派                                                                   |
| `src/pipeline/crawl.ts`      | 批次编排：运行计划、`crawl_jobs` 记录、逐源分派、汇总与收尾去重                      |
| `src/pipeline/source-run.ts` | 单源运行：翻页发现（水位早停）、逐条计划与执行、`crawl_runs` / 来源状态落库          |
| `src/pipeline/plan.ts`       | 纯函数决策：canonical URL、运行内去重、列表级归一、是否进详情页、是否只动元数据      |
| `src/content/normalize.ts`   | 归一与判定：返回 Accepted / Rejected(原因)，不再返回裸 null                          |
| `src/persist/commit.ts`      | 提交用例：幂等写入（posts + 正文文件 + FTS + 标签），唯一允许写库的阶段              |
| `src/persist/tags.ts`        | 标签解析（alias / 自动落库 / 未映射收集）与回写                                      |
| `src/net/fetch.ts`           | 唯一的发请求入口：按 origin 排队、robots、重试、编码；`fetchPageText` 为 Effect 封装 |
| `src/net/robots.ts`          | robots.txt 抓取与缓存                                                                |
| `src/adapters/`              | 每个源一个文件，声明 `capabilities`，`fetchList` / `fetchDetail` 返回 Effect         |
| `src/net/sitemap.ts`         | sitemap 作为列表入口时的解析                                                         |

## 命令

`vpr crawl` 由根脚本触发，参数直接透给 `src/cli.ts`：

| 参数          | 默认             | 作用                                          |
| :------------ | :--------------- | :-------------------------------------------- |
| `--mode`      | `incremental`    | `incremental` 按水位增量；`backfill` 回填历史 |
| `--max-pages` | 增量 5 / 回填 20 | 最多翻多少列表页；`0` = 翻到底                |
| `--page`      | `1`              | 从第几页开始                                  |
| `--source`    | 全部启用的源     | 只跑一个源（slug）                            |
| `--dry-run`   | 关               | 只抓一页并打印解析结果，不写库                |
| `--force`     | 关               | 忽略 blocked 标记跑一次                       |

`sitemap` 当列表入口的源在增量模式下不受 `--max-pages` 约束：切片之间不发请求，必须走完全部切片才能发现后段的新文章，那里它只约束回填。

## 技术栈

Bun、Effect（v4）、`fetch`、Cheerio、`rss-parser`、`robots-parser`、Drizzle；@boguan/database、@boguan/domain、@boguan/search、@boguan/catalog、@boguan/body-store。

## 约束

- 发请求只能经 `src/net/fetch.ts` 的 `PoliteFetcher`；适配器不得直接 `fetch`。
- 候选 URL 与重定向终点都必须与来源同站（注册域名级，`@boguan/domain` 的 `sameSite`）；跨站重定向不读正文、按失败处理，站外候选跳过并在源日志汇总。
- 同一 origin 并发 ≤ 1、间隔 ≥ 1s；遵守 robots 与 `Crawl-delay`；不携带登录态。
- 新增源 = 一个适配器文件 + `@boguan/catalog` 的一条 `SOURCES` 记录，管道代码不动。
- 解析失败必须抛错并进 `crawl_failures`，不静默写入空数据；拒绝入库要有原因（verdict / tagged error）。
- 失败分类随行落库：`crawl_failures.category` ∈ robots / scope / http / network / parse / title / config。
- 每源一行的 `crawl_runs.dispositions` 汇总非零计数：`{"skipped":{"off-site":n,"duplicate-in-run":n,"invalid-url":n},"rejected":{"no-title":n},"failures":{"detail.network":n}}`；批次日志与 `SourceReport` 带跳过 / 拒绝总数。
- 正文只交给 `@boguan/body-store`，不写进数据库，也不进日志。
- 写库只发生在 `persist/commit.ts` 与运行记录落库；适配器、传输层与归一不接触数据库。
