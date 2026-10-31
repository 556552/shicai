# CLAUDE.md — 协作规范

> 本项目的 Claude 协作规范。写代码、验证、提交前请先阅读并遵守。

## 维护范围（2026-11-01 起）

- 后续仅维护 Web 端：桌面浏览器、移动浏览器、PWA，以及支撑它们的 Node 服务、共享业务协议与 MySQL 数据层。
- Apple 原生客户端（macOS / iOS / watchOS）、Tauri / Rust 桌面壳及其他非 Web 端停止后续维护。已实现的功能、代码和当前已落地的改动保留，不因此删除或回滚。
- 不再为非 Web 端新增功能、扩展性能优化、同步界面或接口适配、安排平台专项测试、打包或发布。只有维护者明确要求重新开启某端维护时，才恢复该端工作。
- 共享代码以 Web 需求为改动依据；不得以“多端一致”为由自动扩大到其他客户端。Web 中名称含 Apple / Native 的组件和样式仍属于 Web 维护范围。
- 既有非 Web 文档、脚本与发布清单作为历史能力保留，其中的持续维护要求以本节和 `docs/maintenance-scope.md` 为准。

## 实现原则

- 按可复用性、可扩展性的方向设计和扩展代码。
- 实现功能时，优先采用代码更少、逻辑更直观、后期维护更简单的方式。
- 本程序是公共产品，不是单一客户项目专用：
  - 采用通用性的实现方式，做成可配置项；
  - 不要写死、不要硬编码，可能影响其他项目使用。

## 代码改动纪律

- 不要在代码文件末尾增加换行。
- 不要轻易改动别人的代码。
- 不要顺手整理、格式化与本次改动无关的代码。
- 写的代码要加上合适的注释，风格与整体项目保持一致。

## 性能纪律

性能是本项目的核心指标。动展示链路、素材写入、样式聚合、导入解析之前，**先读 `docs/performance-governance.md`**——
那里记着已经踩过的坑、每个坑的实测数据，以及五项经测量后主动放弃的改动（避免重复评估）。

首屏预算以 `performance-budget.json` 为准，剩余容量以本次构建的 `dist/bundle-report.json` 中实测与 `budget` 对照为准，不沿用历史余量。加任何进首屏的东西前先确认它必须在首屏。

`npm run check:perf-guardrails` 会用当前六条规则拦下已知的错误写法，它在 `npm run build` 链路里。规则与实测依据写在
`scripts/check-performance-guardrails.mjs` 的注释里。确需例外时用 `perf-allow <规则名>: <理由>` 标注，
理由要写清楚——目的是把静默的性能决定变成有据可查的决定，不是把门禁绕过去。

几条最常踩的：

- 循环里不要发 SQL。批量工具已就位：`server/utils/sql-batch.mjs`、`insertMaterialSourceArtifacts`、
  `syncItemTagsBatch`。写循环前先找现成的批量版本。
- 遍历全表要用主键游标分批，不要一次 `SELECT` 到内存。
- 昂贵计算不要挂在每一次按键上。防抖间隔统一放 `src/modules/appRuntimeConstants.ts`。
  持续性操作（如落盘）用节流而非防抖，否则连点时会被无限推迟。
- `getBoundingClientRect` / `offsetHeight` / `getComputedStyle` 都是强制同步布局，
  不要放进循环或排序比较器，先批量读完再统一处理。
- effect 依赖里不要放 `children` 或长字符串，用短的 `contentKey`。
- `@keyframes` 只插值 `transform` 与 `opacity`，其余属性会掉回 Paint。
- 不透明背景上不要叠 `backdrop-filter`，模糊不可见但仍付全屏合成成本。
- 组件级样式由组件自己 `import`，不要加进 `apple-system.css`（那是首屏聚合入口）。

## 生产 SQL

- 云端与生产只采用 MySQL 8。新查询按 MySQL 写，不要为了迁就 SQLite 单测使用对方能过、MySQL 会炸的写法。
- SQLite 内存库单测不能当生产 SQL 依据。`AS cursor` 曾因此漏到生产。改完跑 `npm run check:mysql-sql`。
- 保留既有 SQLite 兼容实现，不扩新方言，也不另行开展桌面端专项维护。

## 编译验证

- 写完代码后做编译验证，但不要弄得太复杂，不要浪费时间。
- 不要运行耗时的完整构建，用最小代价验证改动即可。

### 性能改动的验证要求

性能改动最容易出的问题不是改错，而是改了却说不清有没有用，或顺手改坏了行为却没人发现。因此：

- 报收益要有**改造前后的 A/B 实测**，不要只写理论值；并说明测量环境
  （SQLite 内存库会掩盖往返延迟，本地数字不等于生产收益）。
- 纯性能改动要有**差分测试**证明行为等价：把改造前的实现原样保留作参照，对大量样本逐项比对。
  参考 `src/displayEngineTextMetrics.test.ts`。
- 新写的测试要**拿到改造前的代码上跑一遍**，确认它会失败。测试通过不等于测试有效。
- 工作区常有他人未提交的改动，用 `git worktree add --detach /tmp/verify HEAD` 检出纯净 HEAD
  叠加自己的文件再验证，才能区分「不是我造成的失败」。
- 行为无法直接断言时（仓库暂无 jsdom），写源码契约测试兜底，
  参考 `src/displayPerformanceContract.test.ts`。这是权宜之计，不是首选。
- **改之前先确认问题真的存在**：静态读代码容易高估。要确认它真的在热路径上、
  真的没有被内层 `useMemo` / `memo` 保护。测不出收益的改动不要做，尤其是那种漏一项依赖
  就会导致「界面不更新」的大范围 memo 化。

## Git 提交规范

- 每次写完代码即提交并推送到远程仓库。
- 直接提交到 main 分支即可，不用创建分支。
- git commit 要详细说明：实现内容、MR 说明都写在 git log 里。

## 生产部署

日常改动仍用最小代价验证。但每次生产发布前必须先跑完整生产编译（`npm run deploy:preflight` / `npm run build`），再执行 `npm run deploy:cloud`。门禁失败就停，不要先打镜像。发布脚本固定强制执行完整构建，不提供环境变量跳过或替换入口。详情见 `DEPLOYMENT.md`。
