# 数据源实测记录

每接入一个源都在这里留一行结论。**没跑通 `vpr crawl --dry-run` 的源不要进 `@boguan/catalog` 的 `SOURCES`**：
`enabled = true` 意味着每天都会被请求，猜错一次就是每天骚扰人家一次。

抓取规则见 [`ARCHITECTURE.md`](ARCHITECTURE.md) §5；合规底线见 `AGENTS.md` 硬性规则 2。

---

## 已验证

| 公司     | 源                                                                                                                | 形态                                                  | robots                                                                       | 时间来源                                                               | 正文来源                                                                                                                                          | 标签                                                        | 每次请求                        |
| :------- | :---------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------- | :------------------------------ |
| 美团     | `https://tech.meituan.com/rss.xml`（`meituan-rss`）                                                               | RSS 2.0                                               | `/robots.txt` 返回 SPA 兜底 HTML → 视为无规则（`allow-all (html-fallback)`） | **item 里没有 pubDate**，从 URL 路径 `/YYYY/MM/DD/` 取                 | `content:encoded` 带全文，**不进详情页**（`detail: 'none'`）                                                                                      | 无 → 关键词规则                                             | 1                               |
| 得物     | `https://tech.dewu.com/`（`dewu`，`?page=N`）                                                                     | Nuxt SSR                                              | 无 `robots.txt`（404）→ `allow-all`                                          | 列表/详情都带 `2026-07-13 17:07:05`（无时区）→ 按 `Asia/Shanghai` 解释 | 详情页 `#articleCont`（markdown 渲染）                                                                                                            | 8 个中文分类 → `TAG_ALIASES` 映射到已有标签                 | 1 页 + 每篇 1 次详情            |
| 字节跳动 | `https://api.juejin.cn/content_api/v1/article/query_list?user_id=1838039172387262`（`juejin`，cursor 按 10 步进） | 公开 JSON API（POST，掘金团队账号），`detail: "none"` | `api` 域无 robots（404）→ `allow-all`（本机与 ECS 实测一致）                 | 列表里的 `ctime`（字符串时间戳；页面展示日期跟随它）                   | **v1 无正文**：`juejin.cn` 网页对数据中心 IP 整体 444、对住宅 IP 有 argus 频率风控，api 详情接口要登录态 → 摘要用列表的 `brief_content`（100 字） | 源站中文标签按名称归并到规则标签，其余进 `TAG_ALIASES`      | 1 次列表                        |
| 有赞     | `https://tech.youzan.com/sitemap-posts.xml`（`youzan`）                                                           | Ghost sitemap + HTML 详情                             | 解析成功：`Disallow: /ghost/`、有 sitemap                                    | 详情页 `28 Oct 2022`（英文、无时区）→ 按 `Asia/Shanghai` 解释          | 详情页 `.post-content`（约 6 千字/篇）                                                                                                            | `<article class="post tag-…">` 里的 slug + 侧栏导航的中文名 | 1（sitemap）+ 新文章各 1 次详情 |

### 列表入口为什么从翻页换成 sitemap（有赞）

`https://tech.youzan.com/` 的 HTML 列表能用，但翻页到 2022 年之前要 70+ 次请求，还得靠「越界页 404」判断到底。
`sitemap-posts.xml` 一次请求返回 **351 个文章 URL**（2026-10-31 实测，87 KB，带 `lastmod`），
回填与增量共用同一条路：增量时清单里的已知 URL 一次请求都不发，稳态仍是 1 次/天。

代价是列表层拿不到标题与时间——都由详情页补（`Detail.title`），列表只负责「发现新条目」。
管道对「列表只给 URL」的条目有一条快路径：库里已有正文就直接算未变，不发任何请求（`pipeline.ts`）。

> 美团做不到这一点：`/robots.txt`、`/sitemap.xml`、`/archives/`、`/page/2/` 全部 302 到 `/404.html`，
> 只有 RSS 这一个入口。**美团的历史文章拿不到**，库里只有最新 10 篇，这是已知上限。

### 实测数据（2026-10-31，本机）

```text
有赞首页 5 条/页，第 2 页 5 条，越界页码返回 404（这是「翻到底」的正常信号）
美团 feed 固定 10 条，最后一条之后没有翻页概念
掘金列表接口每页钳到 10 条，cursor 越界返回 data: null + has_more: false

batch #1  backfill --max-pages=1   meituan 10 插入（1 请求） + youzan 5 插入（6 请求，5.3s）
batch #2  incremental              meituan 10 未变（1 请求） + youzan 补 5 条（7 请求：2 页列表 + 5 详情）
batch #3/4 incremental            meituan 10 未变（1 请求） + youzan 10 未变（2 请求，1.2s）
batch #7  backfill --max-pages=0   youzan 349 条（339 新增 / 10 未变 / 2 失败），342 请求，343s
batch #13 backfill --max-pages=0   dewu   197 条（197 新增 / 0 失败），218 请求，219s
batch #30 backfill --max-pages=0   juejin 453 条（322 新增 / 131 未变 / 0 失败 / 2 跨源判重），47 请求，47s
batch #31/32 backfill --max-pages=0   juejin 453 未变（47 请求），幂等成立
```

得物：20 页 × 10 条 = 197 篇，2022-12 → 2026-07；分类只有 8 个
（技术思考 52 / AI&数据 42 / Java 35 / 运维&稳定生产 27 / 大前端 22 / 测试 10 / Golang 7 / 音视频 2）。
映射到已有标签后跨公司可聚合：`frontend` 现在 86 篇 = 有赞 64 + 得物 22。

掘金（字节跳动技术团队）：453 篇，2018 → 2025（2022 年 206 篇是高峰），`ctime` 全部解析成功、0 条缺时间。
标签零人工映射：中文标签按名称命中了有赞/规则标签（后端 94 / 前端 71 / 人工智能 45 / 架构 42…），
ASCII 标签（Android 28 / iOS 28 / Go 19…）正常建 slug；无未映射告警。
掘金 v1 无正文（见踩坑的 argus 与 444 条目），检索对这批帖子只覆盖标题与摘要。

得物：20 页 × 10 条 = 197 篇，2022-12 → 2026-07；分类只有 8 个
（技术思考 52 / AI&数据 42 / Java 35 / 运维&稳定生产 27 / 大前端 22 / 测试 10 / Golang 7 / 音视频 2）。
映射到已有标签后跨公司可聚合：`frontend` 现在 86 篇 = 有赞 64 + 得物 22。

回填后：359 篇 / 418 标签 / 2015–2022 + 2026 共 9 个年份；库 3.2 MB，正文 gzip 2.7 MB。

- **幂等成立**：batch #3 与 #4 的 `inserted` / `updated` 都是 0。
- **请求预算**：稳定态下两家合计 2–3 次请求/天（美团 1 次 feed；有赞 1 次 sitemap + 新文章各 1 次详情）。
- **体量**：20 篇 → SQLite 612 KB（含 FTS），正文 gzip 212 KB，约 10 KB/篇。
- 两家都不是「304 友好」的源：美团认 `If-Modified-Since` 但返回 200；有赞对相同 ETag 也返回 200。
  真正省请求的是**元数据没变就不进详情页**（有赞稳定态只发 2 次请求）。

### 踩过的坑

| 现象                                                           | 原因与处理                                                                                                                                                                      |
| :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Cannot convert argument to a ByteString`                      | UA 里写了中文。HTTP header 必须 ASCII，UA 改成 `boguan/0.1 (+…; aggregator; honors robots.txt)`                                                                                 |
| 有赞详情页正文解析出 0 字                                      | `node-html-parser` 在这页丢掉了 `<main>` 之后的整段文档。换 cheerio，并且**解析不到正文就抛错**                                                                                 |
| 得物的越界页返回 200 + 空列表                                  | 不是 404，直接 `items.length === 0 → break` 会让选择器失效被静默吞掉。约定：**第 1 页空就抛错，后面的空页当作到底**（`dewu.ts`）                                                |
| 有赞回填 351 篇要 342 次请求还是 700 次                        | 拿 canonical URL（去掉结尾斜杠）去抓详情页会 301 回来，等于每篇多一次请求。抓取用列表给的原始 URL，canonical 只做身份（`pipeline.ts`）                                          |
| sitemap 里混着活动页、招聘页                                   | `技术活动 \| …（已结束）`、`团队介绍` 这类页面也在 sitemap 里，正文只有几十字。当前按失败跳过（2 条），是否整类排除见 ARCHITECTURE §13                                          |
| 有赞标签出现 `bigdata` / `da-shu-ju` / `big-data` 三个         | 源站标签云里英语与拼音写法并存。按中文名归并（`da-shu-ju`→大数据），英语写法进 `TAG_ALIASES` 人工补                                                                             |
| 美团时间全是「前一天 16:00Z」                                  | 正常：URL 里只有日期、没有时刻，按 `Asia/Shanghai` 当 00:00 解释 → UTC 前一天 16:00                                                                                             |
| 增量模式第一天就往前翻了几页历史                               | 阈值「连续 10 条」大于每页条数（5），永远达不到。改成「**整页都早于水位**就停」，与页大小无关                                                                                   |
| 掘金列表 API 的 `ctime` 是字符串（`"1753063760"`）             | 不是数字。适配器两种形态都收（`number \| string`）再转 ISO                                                                                                                      |
| 掘金 `ctime` ≠ `rtime`（差几分钟到几天）                       | `ctime` 是草稿创建、`rtime` 是发布，但**页面展示日期跟随 `ctime`**（拿一篇相差 4 天的文章对过）。发布时间用 `ctime`，`mtime` 是编辑时间绝不能用                                 |
| 掘金用户主页 `/user/<id>/posts` 抓不到列表                     | 空壳 + JS VM 挑战脚本（`_$jsvmprt`），不执行 JS 拿不到。列表只能走 `api.juejin.cn` 的公开 JSON 接口（`api` 域无 robots → 默认允许、无需登录态）                                 |
| 掘金 `api` 域的文章详情接口报「参数错误」                      | `content_api/v1/article/detail` 要登录态 Cookie，公开调用拿不到。正文改走 `juejin.cn/post/<id>` 的 SSR 页（robots 允许 `/post/`，正文容器 `.markdown-body`）                    |
| 持续 1 请求/秒抓几分钟后，`juejin.cn` 全部返回 2.4 KB 挑战页   | 字节系 argus 风控按频率触发（IP 级）；静默 8 分钟未恢复，正文抓取中途放弃。`api.juejin.cn` 同期 1s 间隔全程未触发                                                               |
| ECS 上 `juejin.cn` 网页全部 HTTP 444（`X-TT-System-Error: 3`） | 数据中心 IP 被字节系一刀切（浏览器 UA 也 444，robots.txt 却正常返回）。api 域不受影响。**这是掘金 v1 不抓正文的直接原因**——生产爬虫在 ECS，带详情能力只会每天白烧几百次失败请求 |
| 掘金列表接口请求 `limit: 20` 只返回 10 条                      | 服务端把每页钳到 10，`cursor` 也按 10 步进。适配器直接按 10/页翻页                                                                                                              |

---

## 探过但不做的站（2026-10-31，本机）

判断标准只有一条：**能不能在不执行 JS 的前提下拿到列表**。硬性规则 2 不允许对抗，也就不引无头浏览器。

| 站点                                                                                                              | 结论                                                                                                           |
| :---------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| `tech.58.com`、`tech.cainiao.com`                                                                                 | 200 但正文是 SPA 空壳（2–6 KB，0 个链接）                                                                      |
| `tech.mi.com`、`tech.vivo.com`                                                                                    | 同为 SPA；小米的 `sitemap.xml` 里是路由（`/home`、`/techlist`），不是文章                                      |
| `isux.tencent.com`                                                                                                | Nuxt 客户端渲染，列表要执行 JS；`/feed`、`/wp-json` 都返回 404 页（2026-11-29 复测仍是 3.9 KB 空壳）           |
| `jdtech.jd.com`                                                                                                   | 首页就是「您所访问的页面不存在」                                                                               |
| `tech.ctrip.com`、`tech.ele.me`、`tech.xiaohongshu.com`、`tech.bilibili.com`、`tech.kuaishou.com`、`blogs.360.cn` | **域名已死**：2026-11-29 本机与阿里云 ECS 都解析失败，AliDNS 公共解析 NXDOMAIN。当初「TLS 老套件」的猜测不成立 |
| `tech.didichuxing.com`                                                                                            | 303 → didistatic 的 404 兜底页，站点已下线                                                                     |
| `alloyteam.com`、`75team.com`                                                                                     | 本机 TLS/连接失败（2026-10-31），未再复测                                                                      |

> 结论：中文技术团队**自建且静态可抓**的博客已经很稀少——大部分迁到公众号/掘金，或改成 SPA，或直接下线。
> 再往上加源，只能走平台账号（掘金团队号）——2026-11-29 已决定引入并落地第一个（字节跳动），决策记录见 ARCHITECTURE §13。

## 待验证候选

已清空（2026-11-29）：携程等域名已死（见上表）、ISUX 是 SPA、掘金已接入、知乎/公众号需要登录态或反爬对抗（不做）。

---

## 接入一个新源的清单

1. `curl` 一下 `/robots.txt`，确认目标路径没被 `Disallow`；
2. 写适配器（`apps/crawler/src/adapters/*.ts`），声明 `capabilities`；
3. `vpr crawl --dry-run --source=<slug>`：看标题、时间（含源串）、摘要字数、标签、详情页正文长度；
4. 在 `@boguan/catalog` 的 `SOURCES` 加一条，`vpr db:seed`；
5. `vpr crawl --mode=backfill --max-pages=1`：确认入库 → 再跑一次确认幂等（`inserted/updated` 为 0）；
6. `vpr db:check` 全绿后，再考虑 `--max-pages=0` 全量回填；
7. 把结论补进上面的表。
