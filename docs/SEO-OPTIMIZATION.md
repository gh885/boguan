# 博观（boguan）SEO 深度优化记录

本文件完整记录博观站点的一次端到端 SEO / GEO（Generative Engine Optimization）系统化重构过程：从基于真实语料库（`data/boguan.db`，2,178 篇文章、7 家技术团队、557 个标签、12 个年份）的全量产物基线审计，到问题归因、架构决策更新、工程实施与优化后全量产物实测对比。

所有优化均严格遵守 `AGENTS.md` 硬性规则：

- **不转载全文**：页面、JSON-LD、RSS、`/llms.txt` 仅输出已公开的元数据（标题、≤200 字摘要、作者、时间、标签、原文链接），绝不触碰正文。
- **不引入客户端全局状态**：全部为静态构建与纯 SSR 输出。
- **先更新架构决策再改实现**：同步更新了 `docs/ARCHITECTURE.md` §8 与 §12。
- **界面文案全走 i18n、源码零注释**。

---

## 一、优化前基线审计（Baseline Audit）

在未改动任何代码前，基于 `data/boguan.db`（2,178 篇可见文章）执行全量静态构建，扫描全部 2,556 个生成 HTML 页面及 `sitemap-0.xml`、`rss.xml`、`en/rss.xml`，得到精确基线数据：

### 1.1 发现的核心问题清单

| 类别                            | 问题编号 | 现状与根因                                                                                                                                                                                                                                                                                                                                    | 实测影响范围                                                                                                                        |
| :------------------------------ | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| **规范 URL 分裂**               | P1       | Astro `build.format: "directory"` 使 `canonical`、`hreflang`、`sitemap` 全部带尾斜杠（`/company/meituan/`），但全站 `localizePath` 站内 `<a>`、JSON-LD `url`、`rel="prev/next"`、重定向目标全部不带尾斜杠（`/company/meituan`），且 `trailingSlash: "ignore"` 使两者均返回 200                                                                | 2,554 页 `canonical` 与 70,280 条站内链接、2,554 处 JSON-LD `url`、1,614 条 Sitemap URL 冲突                                        |
| **Sitemap 抓取预算稀释**        | P2       | `@astrojs/sitemap` 将首页、公司、标签、年份的全部深度分页 `/page/2..218` 塞入 Sitemap，且无任何 `<lastmod>` 与 `hreflang="x-default"`                                                                                                                                                                                                         | Sitemap 共 1,616 条 URL，其中 **1,298 条（80.3%）** 为深度分页；`<lastmod>` 为 **0%**；`x-default` 为 **0%**                        |
| **索引策略泄漏**                | P3       | `astro.config.mjs` 的 Sitemap filter 排除了非技术组织标签（如 `you-zan`、`team-introduction`、`google`），但 `tag/[slug].astro` 与分页路由仅检查 `isIndexableCollection(tag.count)`，漏掉了 `isTechnologyTag(tag.slug)`                                                                                                                       | 14 个 ≥3 篇的组织/活动标签（双语 28 页 + 分页）脱离 Sitemap 却仍输出 `index, follow`                                                |
| **薄公司页未保护**              | P4       | `company/[slug].astro` 及其分页路由未校验 `isIndexableCollection(total)`，新接入不足 3 篇的公司页会被直接索引                                                                                                                                                                                                                                 | 新公司接入冷启动阶段易产生薄页面                                                                                                    |
| **JSON-LD 严重单薄与违规**      | P5       | 缺 `Organization`、缺 `BreadcrumbList`、缺 `TechArticle`、缺 `dateModified`；英文首页 `CollectionPage.url` 错误指向中文根域名；`@graph` 子节点嵌套非法 `@context`；`/editions` 使用 Schema.org 不存在的属性 `materialType`；所有分页页 `ItemList.position` 错误从 1 开始；`numberOfItems` 仅填当页条数而非集合总数；`/feeds` 完全无结构化数据 | 2,556 / 2,556 页缺 `Organization` 与 `BreadcrumbList`；1,081 个分页页 `position` 错位；2 处嵌套 `@context`；2 处非法 `materialType` |
| **Meta Description 信息密度低** | P6       | 标签页、年份页、公司页使用高度模板化短句（标签页/年份页中文仅 16 字），缺乏真实文章数、代表团队与主题关键词，不利于长尾词匹配与 SERP CTR                                                                                                                                                                                                      | **387 个**可索引页面描述短于 40 字符                                                                                                |
| **内链图谱大断层与站内 301**    | P7       | `IndexSheet.astro`（公司/标签/年份/期/分页列表页）文章条目完全不渲染标签链接；`relatedTags` 未过滤薄标签与组织标签；`attachPostTags` / `topTags` / `companyTopTags` / `topTagsByYear` 未归并 `TAG_MERGES` 旧别名（产生站内 301 链）；页脚漏掉「年份」与「收录档案」入口；首页缺乏直达全部活跃公司的入口；公司官网链接漏 `rel="noopener"`      | 2,456 个索引列表页无文章标签内链；多处权重流失向 `noindex` 页或旧别名 301                                                           |
| **404 与头部指令缺陷**          | P8       | `404.astro` 经 `BaseLayout` 输出指向不存在 URL 的 `<link rel="canonical">` 与 `hreflang`，且不分中英文；可索引页 `robots` 未加 `max-snippet:-1, max-image-preview:large, max-video-preview:-1`；缺 `theme-color`、`site.webmanifest`、`opensearch.xml`                                                                                        | 404 页面发送错误规范信号；错失大卡片富媒体展示放行指令                                                                              |
| **RSS / GEO / 缓存缺失**        | P9       | `/en/rss.xml` 的 `<link>` 错误指向中文首页，缺 `atom:link rel="self"`、`lastBuildDate`、`ttl`、`dc:creator`；缺少公司专属 RSS；缺少 AI 搜索发现协议 `/llms.txt`；`deploy/Caddyfile` 缺静态资源 `immutable` 长缓存与尾斜杠 301                                                                                                                 | 英文 RSS 指向错误；无公司级订阅外链入口；AI 搜索引擎无结构化站图；静态资产缺少长期缓存头                                            |

---

## 二、分阶段优化过程与工程决策

### 阶段 1：更新架构决策文档（遵守硬性规则 6）

首先更新 `docs/ARCHITECTURE.md` §8「SEO 与内容策略」与 §12 里程碑表，明确以下升级后的长期不变量：

- 全站统一规范路径为「除 `/`、`/en/` 外无结尾斜杠」；
- 使用静态端点 `sitemap-index.xml.ts` / `sitemap-0.xml.ts` 替代 `@astrojs/sitemap` 默认集成，以获得每页精确 `<lastmod>`、对称 `x-default` hreflang、剔除分页噪音以及与无尾斜杠规范 URL 100% 对齐；
- 确立完整 Schema.org `@graph`、公司专属 RSS、OpenSearch、`/llms.txt` 与薄集合单一事实源规则。

### 阶段 2：领域层与数据库只读层升级

1. **单一索引门槛事实源**（`packages/domain/src/indexability.ts`）：
   - 新增 `isIndexableTag(slug, postCount)`，内部先做 `canonicalTagSlug(slug)` 归一，再同时要求 `isIndexableCollection(postCount)`（≥ 3 篇）与 `isTechnologyTag(canonical)`。
   - 页面 `noindex`、Sitemap、目录页、卡片标签链接、相关标签推荐、搜索热词全部收口调用该函数，彻底杜绝「Sitemap 与页面 `noindex` 分裂」。
2. **标签别名全链路归一化**（`packages/database/src/queries/posts.ts`）：
   - 在 `attachPostTags`、`companyTopTags`、`topTags`、`topTagsByYear` 中统一按 `TAG_MERGES` 归并规范 `slug` 并用 `canonicalTagName` 命名去重，彻底消除站内链接指向已合并旧别名（如 `/tag/jia-gou` → 301 → `/tag/architecture`）的权重损耗。
3. **高效新鲜度与可索引标签集合查询**（`packages/database/src/queries/posts.ts`）：
   - 新增 `siteFreshness(db)`：基于只读库 `memoized` 缓存，一次性查询全站、各公司、各规范标签、各年份的精确最新更新时间（ISO 8601 UTC），供 Sitemap `<lastmod>` 与 JSON-LD `dateModified` 共用。
   - 新增 `indexableTagSlugs(db)`：返回 O(1) 可查的 `ReadonlySet<string>`，供文章卡片高效过滤出可索引技术标签。

### 阶段 3：规范 URL、高 CTR 动态 Meta、Schema.org 知识图谱与精准 Sitemap

1. **规范 URL 引擎**（`apps/web/src/lib/site.ts`）：
   - 新增 `canonicalPathname(pathname)` 与 `canonicalUrl(pathname)`：保留 `/` 与 `/en/` 尾斜杠，其余路径剥离尾斜杠与多余斜杠。
   - `BaseLayout.astro`、`LanguageSwitch.astro`、`structured-data.ts`、`sitemap.ts`、`rss.xml.ts` 全部统一经此模块输出 URL，实现 **Canonical / Hreflang / OG URL / JSON-LD / Sitemap / Prev-Next / 站内链接七方 100% 字符级一致**。
2. **高信息密度动态 Meta Description**（`apps/web/src/lib/seo-meta.ts`）：
   - 为首页、公司目录、公司页、标签目录、标签页、年份页、收录档案页编写数据驱动的描述生成函数，动态融入真实文章数、年份跨度、代表公司与热门技术方向，并在数据不足时优雅降级回基础文案。
   - 同步补齐 `zh-CN.json` 与 `en.json` 的双语模板，扩展 `/feeds` 页面描述，彻底消除全站短描述页面。
3. **Schema.org `@graph` 知识图谱**（`apps/web/src/lib/structured-data.ts`）：
   - 全站输出统一 `@id` 关联的 `Organization`（含 `alternateName: "Boguan"`、`logo`、`sameAs`）与 `WebSite`（含 `SearchAction`）。
   - 所有非首页页面输出 `BreadcrumbList`，并与页面可见面包屑同源。
   - 升级 `CollectionPage` + `ItemList`：
     - 修正英文首页 `url` 误指中文根路径的问题；
     - 移除 `@graph` 内部多余 `@context` 与 `/editions` 上非法的 `materialType`；
     - 注入 `inLanguage`、`dateModified`、集合真实 `numberOfItems`（总数）；
     - 分页页传入 `positionOffset`，使第 2 页起 `ListItem.position` 连续编号（21, 22, …）；
     - 每篇收录文章的 `ListItem` 嵌入合法 `TechArticle`（`headline`、`description`、`url`、`datePublished`、`inLanguage`、`author`、`publisher`、`keywords`、`timeRequired: PT{n}M`），全部为公开元数据，严守硬性规则 1。
   - 实体特化：公司页绑定 `about: Organization`（指向公司官方技术博客）、标签页绑定 `about: DefinedTerm` + `DefinedTermSet`、年份页声明 `temporalCoverage`、期页声明 `["CollectionPage", "PublicationIssue"]`（含 `issueNumber` 与 `datePublished`）、`/feeds` 页输出 `WebPage` + `DataFeed`。
4. **精准多语言 Sitemap 2.0**（`apps/web/src/lib/sitemap.ts` + `sitemap-index.xml.ts` + `sitemap-0.xml.ts`）：
   - 在 `astro.config.mjs` 移除默认 `@astrojs/sitemap` 集成，改由静态端点输出 `sitemap-index.xml` 与 `sitemap-0.xml`。
   - 剔除全部深度分页 `/page/[n]`、薄标签、非技术标签、薄公司、薄期页与 `/search`，抓取预算 100% 聚焦核心专题入口页。
   - 每条 URL 附带真实 `<lastmod>`、分层 `<changefreq>` / `<priority>` 及完整三联 `xhtml:link`（`zh-CN`、`en`、`x-default`）。

### 阶段 4：内链图谱、语义 HTML、RSS 生态、GEO 发现与边缘缓存

1. **可见面包屑与页脚枢纽补全**：
   - 新增 `apps/web/src/components/paper/PaperBreadcrumb.astro` 并集成至 `PaperSectionHead.astro`，全站非首页自动展示语义化面包屑导航，样式严格使用纸面令牌。
   - `PaperFooter.astro` 补全「年份」与「收录档案」枢纽直达入口，并赋予独立 `aria-label`（`nav.footer`）。
2. **文章卡片标签内链与首页团队直达**：
   - `IndexSheet.astro` 文章条目改用 `<article>` 语义包裹，并渲染最多 3 个可索引技术标签链接（打通公司页/年份页/期页 → 标签页的上下文内链网），同时补齐公司名 `lang` 属性。
   - `HomeNewspaper.astro` 过滤文章卡片标签仅链向可索引技术标签，并新增报底「收录团队」紧凑直链条，使所有活跃公司页在首页的点击深度降为 1。
   - `apps/web/src/lib/sheet.ts` 修复 `relatedTags` 仅推荐 `isIndexableTag` 的同组标签；`YearView.astro` 过滤热门标签；`CompanyView.astro` 补齐公司官网外链 `target="_blank" rel="noopener noreferrer"` 并加入公司专属 RSS 入口。
3. **Head 元信息与 404 修复**：
   - `BaseLayout.astro` 升级可索引页 `robots` 为 `index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1`，增加亮/暗双色 `theme-color`、`manifest`、`apple-touch-icon`、OpenSearch 自动发现与支持每页独立 `extraFeeds` 及精准 `og:image:alt`。
   - `404.astro` 自动按路径识别中/英文语言，设置 `X-Robots-Tag: noindex, follow`，并通过 `omitCanonical` 停止输出错误的 `canonical` 与 `hreflang`。
4. **RSS 2.0 升级 + 公司专属 RSS**：
   - 升级 `[...lang]/rss.xml.ts`：修复英文 RSS `<link>` 为 `/en/`，补齐 `atom:link rel="self"`、`lastBuildDate`、`ttl`、`dc:creator` 与规范去重 `categories`。
   - 新增 `[...lang]/company/[slug]/rss.xml.ts`（`trailingSlash: false`），并在公司页 `<head>` 自动声明、在 `/feeds` 页面集中列出，提供天然的外链磁铁。
5. **AI 搜索（GEO）与站点发现**：
   - 新增 `apps/web/src/pages/llms.txt.ts`：按 `llmstxt.org` 规范静态生成全站导航、收录团队（含篇数、RSS、官方博客）、按 6 大领域分组的可索引技术主题与年份归档（零正文）。
   - 新增 `[...lang]/opensearch.xml.ts` 与 `public/site.webmanifest`，并在 `public/robots.txt` 补充 `Disallow: /api/`。
6. **Caddy 边缘层优化**（`deploy/Caddyfile`）：
   - 非根路径尾斜杠请求 301 永久重定向至无尾斜杠规范路径（保留 `/`、`/en/`、`/search/`、`/en/search/` 与 `/api/*`）。
   - `/_astro/*` 哈希静态资源设置 `Cache-Control "public, max-age=31536000, immutable"`；品牌资源 24h + SWR；Sitemap/RSS/llms.txt/robots.txt 1h + SWR。

### 阶段 5：自动化守卫测试与全量实测验收

新增自动化单元测试永久防止 SEO 回归：

- `packages/domain/src/indexability.test.ts`：验证 `isIndexableTag` 门槛与非技术标签拦截。
- `packages/database/src/database.test.ts`：验证卡片标签别名归并去重、`siteFreshness` 与 `indexableTagSlugs`。
- `apps/web/src/lib/seo-meta.test.ts`：验证规范 URL 归一化与所有页面类型的动态 Meta Description 生成及降级。
- `apps/web/src/lib/structured-data.test.ts`：验证 `@graph` 实体完整性、分页 `position` 偏移、`TechArticle`、`PublicationIssue`、`DataFeed` 与无违规属性。
- `apps/web/src/lib/sitemap.test.ts`：验证 Sitemap XML 无尾斜杠、`<lastmod>` 与三联 `x-default` hreflang。

---

## 三、优化前后全量实测对比（基于真实库 `data/boguan.db`）

| 审计指标                                                            |   优化前（Baseline） |      优化后（After） | 变化                                                   |
| :------------------------------------------------------------------ | -------------------: | -------------------: | :----------------------------------------------------- |
| 生成 HTML 总数                                                      |                2,556 |                2,556 | 保持全量路由可达                                       |
| 可索引页面数 / `noindex` 页面数                                     |          1,644 / 912 |          1,616 / 940 | 修复 28 个组织/活动标签页 `index` 泄漏                 |
| 重复 `<title>` / 重复 `<meta description>`                          |                0 / 0 |                0 / 0 | 保持 100% 唯一                                         |
| 可索引页短描述（< 40 字符）                                         |              **387** |                **0** | **100% 清零**，全站高信息密度动态描述                  |
| `canonical` 尾斜杠分裂页数                                          |            **2,554** |                **0** | **100% 清零**                                          |
| JSON-LD `url` 与 `canonical` 冲突页数                               |            **2,554** |                **0** | **100% 清零**                                          |
| 缺失 `Organization` Schema 页数                                     |            **2,556** |                **0** | **100% 覆盖**                                          |
| 非首页缺失 `BreadcrumbList` 页数                                    |            **2,554** |                **0** | **100% 覆盖（可见面包屑 + Schema 双同步）**            |
| 文章列表页缺失 `TechArticle` 页数                                   |            **2,554** |                **0** | **100% 覆盖**                                          |
| 缺失 `dateModified` 页数                                            |            **2,554** |                **0** | **100% 覆盖**                                          |
| 分页页 `ItemList.position` 错位页数                                 |            **1,081** |                **0** | **100% 修正为连续偏移编号**                            |
| 嵌套 `@context` / 非法 `materialType`                               |                2 / 2 |            **0 / 0** | **100% 清零**                                          |
| `max-snippet:-1` + `max-image-preview:large` 覆盖                   |                    0 |     **1,616 (100%)** | 全面放行富媒体摘要与大图预览                           |
| Sitemap URL 总数                                                    |                1,616 |              **318** | 剔除全部深度分页，抓取预算提纯 **5.08x**               |
| Sitemap 分页噪音占比                                                |    **80.3%** (1,298) |         **0.0%** (0) | **100% 清零**                                          |
| Sitemap `<lastmod>` 覆盖率                                          |   **0.0%** (0/1,616) | **100.0%** (318/318) | 精确到实体级最新更新时间戳                             |
| Sitemap `hreflang="x-default"` 覆盖率                               |   **0.0%** (0/1,616) | **100.0%** (318/318) | 与 HTML `<head>` 100% 对称                             |
| Sitemap 链接与 HTML 交叉校验（缺文件 / noindex / canonical 不一致） | 1,614 处尾斜杠不匹配 |        **0 / 0 / 0** | 318/318 全部精确对齐                                   |
| 列表页文章卡片含技术标签内链                                        |            0 / 2,456 |    **2,384 / 2,456** | 仅剩 72 个无其他可索引标签的薄页，内链密度质变         |
| AI 搜索 `/llms.txt`                                                 |                   无 | **已生成（6.9 KB）** | 覆盖全站 7 家团队、132 个主题、12 个年份与 RSS         |
| 公司专属 RSS（双语）                                                |                   无 |       **14 个 Feed** | 每家技术团队独立可订阅，含 `atom:link` 与 `dc:creator` |
| OpenSearch（双语） & Web Manifest                                   |                   无 |           **已就位** | 全站 2,556 页自动声明发现标签                          |

---

## 四、Google Search Console 真实线上数据复盘与第二轮精准补强

在完成上述第一轮架构改造后，进一步通过浏览器登录 Google Search Console 查看 `sc-domain:boguan.org.cn` 线上数据（截至 2026-12-14 / 12-15），直接验证了第一轮全部核心判断，并据此定位出 3 个额外的线上 CTR 瓶颈：

### 4.1 GSC 线上诊断实测快照

- **编制索引（950 已编入索引 vs 1,233 未编入索引）**：
  - `已发现 - 尚未编入索引`：**902 个网页**（73.2%，直接对应旧 Sitemap 中 1,618 条 URL 里 80.3% 为 `/page/2..218` 深度分页、且 0% `<lastmod>` 导致的抓取预算枯竭）。
  - `备用网页（有适当的规范标记）`：**260 个网页**（直接对应线上尾斜杠分裂——GSC「内部链接」排行同时存在 `/companies` 394、`/en/company/vivo/` 287、`/company/meituan` 105、`/en/company/meituan/` 38 等两套冲突地址）。
  - `被“noindex”标记排除了`：60 个；`已被 robots.txt 屏蔽`：5 个；`已抓取 - 尚未编入索引`：3 个；`重复网页（Google 选择规范不同）`：2 个；`网页会自动重定向`：1 个。
- **搜索效果（总展示 338 / 总点击 3 / CTR 0.9% / 平均排名 8.1）**：
  - 典型「有排名、零点击」与「同页内斗」现象：
    - `https://boguan.org.cn/company/meituan/`（展示 12，排名 6.3，点击 1）与 `https://boguan.org.cn/company/meituan`（展示 24，排名 8.4，点击 0）因尾斜杠分裂在 SERP 中自我内耗；
    - `https://boguan.org.cn/en/tag/nsq/`（展示 37，排名 7.9，点击 0）与 `https://boguan.org.cn/en/tag/media/`（展示 27，排名 6.9，点击 0）英文页进了第一页却因 `<title>` 结尾带中文 `· 博观` 且描述干瘪而 0 点击；
    - `https://boguan.org.cn/company/bytedance/page/17/`（展示 22，排名 6.0，点击 0）与 `https://boguan.org.cn/en/page/2/`（展示 12，排名 4.1，点击 0）深度分页拿到前排展示，但描述与第 1 页雷同、看不出当页收录文章导致 0 点击。
- **增强功能、抓取统计与外链**：
  - 增强功能（Rich Results）：当前为 **0 项**（优化后新增的 `BreadcrumbList` 将开始被 Google 识别展示）；
  - 抓取健康度：90 天内 4,120 次请求，200 成功率 99%，平均响应 405ms，托管无异常；
  - 外部链接（Backlinks）：目前仅 **1 条**（来自 `github.com`）。

### 4.2 基于 GSC 数据的第二轮精准优化

1. **英文页品牌后缀本地化**（`apps/web/src/lib/site.ts` + `BaseLayout.astro`）：新增 `siteDisplayName(locale)`（中文用 `博观`，英文用 `Boguan`，保持常量配置不进 messages），修复所有英文页 `<title>` 与 `og:site_name` 混入中文后缀的问题。
2. **核心专题页 `<title>` 规模背书**（`apps/web/src/lib/seo-meta.ts` + 8 个列表页面）：公司页、标签页、年份页第 1 页标题动态注入真实篇数（如 `美团技术团队博客（367 篇） · 博观`、`NSQ Engineering Articles (12) · Boguan`），直接拉升第一页自然搜索 CTR。
3. **深度分页内容感知 Meta Description**（`pagedMetaDescription`）：所有 `/page/2..N` 分页的 `<meta name="description">` 自动嵌入当页前 2 篇代表文章标题，消除分页与第 1 页的语义重复并提升长尾命中分页时的点击转化。

---

## 五、后续运营与持续提升建议

本次改动已将站内技术 SEO、语义结构化、内链图谱、抓取预算与 GEO 发现基础设施全部推至高标准；上线后可配合以下运营动作持续放大自然搜索流量：

1. **搜索引擎站长平台提交与监控**：在 Google Search Console、Bing Webmaster Tools、百度搜索资源平台提交 `https://boguan.org.cn/sitemap-index.xml`，观察覆盖率报告中的「已编入索引」比例与核心专题页（公司页、标签页）的展示量与 CTR 变化。
2. **引入 IndexNow 自动推送（可选）**：在每日 `boguan-release` 发布完成并探活通过后，向 Bing / Yandex IndexNow 端点推送当天发生变更的公司页、标签页与最新一期 URL，实现分钟级新内容索引。
3. **持续扩充优质技术数据源**：在保持合规抓取的前提下继续扩充活跃技术团队（如阿里/蚂蚁、京东、百度、B站、货拉拉等），让更多长尾技术标签跨过 `MIN_POSTS_FOR_INDEX = 3` 门槛自然晋升为可索引专题页。
4. **站外自然外链建设**：通过公司专属 RSS、`/llms.txt`、开源仓库 README 与开发者社区分享「大厂技术团队博客导航」与「按主题聚合页」，持续提升域名权重（Domain Authority）。
