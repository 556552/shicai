# 架构决策梳理（2026-07）：双后端去留 · 信息架构减法

> 2026-07-30 更新：决策 A 已采用 A1 并完成代码落地；决策 B 仍保持独立评估。
> 证据基于 2026-07-26 代码现状（HEAD ≈ 9916fd4），引用处均可在源码中复核。

## 决策 A：约 2 万行 Rust MySQL 命令面的去留

### 已执行结论（A1）

- 已删除 Rust MySQL 数据命令、迁移副本和数据库依赖，Node 成为唯一业务实现源。
- Rust 原生命令收敛为文件导入导出与 sidecar 状态/重启；窗口、菜单、单实例、日志、通知等能力通过插件或独立桌面模块提供。
- sidecar 改为端口 0 原子分配并使用版本化 ready 握手；加入启动超时、父进程监控、优雅退出、指数退避和崩溃窗口熔断。
- `check:backend-parity` 已改为 Node 业务覆盖率与 Rust 原生能力白名单门禁，不再要求双实现。
- Rust 行数从约 2 万行收敛到桌面壳规模；后续 OCR、账户、同步等业务只在 Node 或独立服务实现。

### 已解决的历史问题与当前证据

- `src/backend.ts` 中 `NATIVE_TAURI_COMMANDS` 仅含 `export_text_file` / `import_text_file` 两条；`desktopService.ts` 只调用 `local_service_status` / `restart_local_service`。Rust handler 也严格只注册这 4 条原生命令。
- 云端 / Docker / LAN / 浏览器形态全部由 Node server 提供（`docker-compose.yml` 只部署 Node）；Apple 客户端走 HTTP 契约。
- 退役前，`check:backend-parity` 与 `generate-command-types` 曾强制 Rust / Node 两套实现保持命令面一致，形成“每个功能写两遍、修两遍”的维护成本；现已改为 Node 覆盖率与 Rust 白名单门禁。
- Rust 已移除 MySQL 驱动、业务迁移和后台队列，避免数据库攻击面、行为漂移与重复测试义务。

### 决策时评估过的选项（归档）

**A1（建议）：退役 Rust 直连 MySQL 命令面，Rust 只保留桌面壳。**
保留：窗口 / 菜单 / 文件对话框（export/import_text_file）/ sidecar 守护与互认。删除：lib.rs 与各 `*_commands.rs` 的数据命令、mysql 依赖。Node 成为唯一行为源。

- 工作量（估）：删码约 1.8–2 万行；`generate-command-types` 改为仅以 `shared/commandSchemas.mjs` 为单源产出前端类型；`check:backend-parity` 退役或降级为 schema↔Node 覆盖率校验；tauri capability 面进一步收窄；README / 治理文档同步。
- 建议节奏（三步独立可回退）：① 改造类型生成与门禁（不删码，先让 Rust 不再是契约参与方）→ ② 删除数据命令与 mysql 依赖 → ③ 清理构建与文档。
- 风险：未来若要"无 Node 运行时"的纯原生形态需重建；回退手段 = git revert（删码提交保持纯删除、不夹改动）。

**A2：反向合并——淘汰 Node，前端 invoke Rust。**
与产品现状冲突（浏览器 / LAN / Docker / Apple 客户端都依赖 HTTP 服务），基本可排除。

**A3：维持双轨。**
仅当短期内确要发布「Rust 直连 MySQL 桌面版」才合理；须接受双实现税与双端同错风险，并在 README 写明目标状态与时间点。

**A1-lite（若对删码犹豫）：先冻结。**
门禁禁止新增 Rust 数据命令、存量不再同步演进（parity 白名单封顶），观察一个版本周期后再执行 A1。冻结期间新功能只写 Node 一遍。

## 决策 B：信息架构减法的执行路径（设计评审第 1 条细化）

目标 IA（评审已定）：核心三件 生成 / 素材库 / 历史；导入降级为素材库工具栏动词（进度 pill + NativeSheet）；背景库并入设置「个性化」；历法 / 记忆 / 语录收进「更多」折叠分组或独立成 App。

### 建议拆成四个独立可回退的小步

1. **背景库 → 设置页签**：`systemSettingsDialog.tsx` 已有「基础 / 高级」分段结构，加「个性化」页签承载 `backgroundsWorkspacePage.tsx` 内容；`workspaceRegistry.ts` 移除 `backgrounds` 注册。存量设置迁移有先例：`normalizeWorkspaceModuleOrder(['backgrounds', ...])` 契约已在测试中锁定旧值降级行为，照此处理。
2. **导入 → 动词**：registry 移除 `imports`；`importsWorkspacePage.tsx` 内容并入 sheet，`importTaskPanel.tsx` 复用；副产品：移动端底部 tab 自动满足 ≤5 红线。
3. **历法 / 记忆 / 语录 → 「更多」分组**（或独立 App，产品判断）。若历法保留独立页面，`apple-bazi.css` 的整页模块色浸染（20+ 处，本次色彩审计刻意未动）随本步一并裁决。
4. **每步同步收紧** `check-structure-governance.mjs` 与移动端导航契约、更新 e2e 基线。

### 关键约束

- 评审明确要求：全局导航行为必须**真机运行下迭代**。每步在本机跑 `npm run test:e2e` 与视觉验收后再合入，不要一次性推四步。
- 用户已有 `workspaceModuleOrder` 设置的存量迁移必须与 registry 变更同提交（否则旧配置指向已删模块）。
- 与决策 A 完全独立，可并行推进。

## 附：本次色彩审计（评审第 4 条）处理清单

已收敛（图标之外回退 accent / 语义状态色）：侧栏导航选中态整行染色（identity/shell 两处）→ 全局 accent；素材库卡片 active 光环、selected 边框/底色/勾选指示 → accent；记忆页面板边框与 eyebrow 的绿色浸染 → 移除（回落基础样式）；记忆引导步骤圆点 → accent；历史收藏行 → `--semantic-status-warning`（收藏是语义状态）。

保留（属图标底色范畴）：`.workspace-identity-icon` / 侧栏与顶栏的模块图标底色。

**刻意未动**：`apple-bazi.css`（整页 20+ 处 bazi 色相，视觉面大，须真机审阅，随决策 B 第 3 步处理）。以上改动均过 tsc / 门禁，但**视觉最终验收需本机 `npm run test:visual` 与人工过目**。
