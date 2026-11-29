# ADR 0003：源码零注释

状态：接受

源码不写注释；决策写入 `docs/adr/`，ADR 从简。理由写在提交说明、ADR 与包 README 里，代码只表达行为。

范围：

- `.ts` / `.astro` / `.css` / `.mjs` 一律不含行注释、块注释与 HTML 注释。
- 编译指令不是注释，保留：`/// <reference types="..." />`、`// @ts-check`、`// @ts-expect-error`、`//!`。
- 已提交的 SQL 迁移只增不改，其中的 `--` 说明随迁移冻结，不再清理。
- `deploy/` 下的 shell 与 CI YAML 例外：那些注释是运维手册的一部分，跑之前得看懂它在做什么。

守这条规则的是 lint 规则 `boguan/no-comments`（`lint/no-comments.js`，经 `vp check` 执行）：oxlint 解析出的注释一律报错，`oxlint-disable` 指令放行，不靠自觉。oxlint 解析不到的部分——astro 模板里的 HTML 注释与 CSS 注释——没有自动守门，靠 review。
