# 长期架构与质量闭环

## 后端职责边界

Node 是唯一业务实现源，桌面、浏览器、LAN、云端和 Apple 客户端共享同一套命令语义。Rust 桌面壳只负责操作系统集成和 Node sidecar 生命周期，不访问数据库、不执行迁移、不运行第二套后台队列。

sidecar 使用操作系统分配的回环端口和版本化握手，Rust 不向前端事件暴露启动密钥；异常退出采用有上限的指数退避，Node 同时监控桌面父进程并处理 `SIGTERM` 优雅退出。服务重启后前端会丢弃旧端口和 token，重新验证 HMAC 身份并认证；熔断状态下现有“重试”入口会调用 Rust 人工恢复命令，不要求用户退出应用。`check:backend-parity` 会阻止 Rust 重新注册业务命令或加入数据库驱动，结构预算也把 `lib.rs` 固定在启动壳规模。

需要新增 Rust 能力时，至少应满足“依赖 OS 权限/原生 API、显著减少 WebView 大文件复制、或需要管理本机进程/硬件加速”之一，并通过窄接口把结果交回 Node。普通 CRUD、OCR 任务编排、账户、同步、数据库迁移和业务规则继续由 Node 负责。

## 模块注册表

`src/modules/workspaceRegistry.ts` 是工作区模块的唯一注册入口。导航、命令面板、权限过滤、模块名称/图标及懒加载都从注册表派生。新增模块时只注册一次，不再分别修改多套静态映射。重量较高且相对低频的历史、记忆、导入和背景工作区已从 `App.tsx` 拆出；导入、随机生成、语录、历史、记忆、备份、素材录入、素材条目与素材库流程也已进入独立领域模块，结构治理把 `App.tsx` 的物理行数预算收紧到 6200，后续拆分只能向下演进。

权限采用能力字符串。`*` 表示完整本地能力；服务部署可向工作区传入能力集合，未授权模块不会进入导航或命令入口。预加载只在聚焦、悬停或真正打开模块时发生。记忆、背景工作区与系统设置形成独立按需分包；构建检查会验证分包存在，并阻止对应面板代码重新进入首屏脚本。

## 数据库模式

- 本地直接运行 `npm run mobile:server` 默认使用 SQLite，数据文件为 `server-data/random-token-studio.sqlite3`；可用 `SQLITE_PATH` 覆盖。
- Docker Compose 明确使用 MySQL，保持多实例、远程服务和既有备份运维能力。
- 裸机 MySQL 部署设置 `DB_DRIVER=mysql`，并继续使用 `DB_HOST`、`DB_PORT`、`DB_USER`、`DB_PASSWORD(_FILE)`、`DB_NAME`。
- 旧 `server-data/mysql-config.json` 会按 MySQL 配置迁移读取，新配置统一写入 `database-config.json`。

运行 `npm run check:sqlite` 会在系统临时目录执行完整 schema 迁移、写入和查询，不污染产品数据。

## 质量闭环

- Playwright 同时注册 Chromium 与 WebKit；阶段 4 用例在两种引擎上运行核心页面和 axe 严重/致命规则。
- 四个核心页面拥有确定性、页面级 Chromium 视觉基线；旧视觉套件仍固定 Chromium，避免不同渲染引擎争用同一基线。
- `performance-budget.json` 管理首屏 JS、CSS、gzip、总量和请求数预算，`npm run check:performance` 在构建产物上强制执行。
- macOS 发布流水线只接受当前提交 SHA，要求 Developer ID 签名与 Apple 公证凭据，构建后执行 `codesign`、Gatekeeper 和 stapler 验证。
- 每个桌面发布生成包含 Git SHA、文件大小和 SHA-256 的 `release-manifest.json`；云端镜像使用 `sha-<完整提交 SHA>` 标签及 OCI revision 标签，不再以时间戳产生可变镜像身份。

日常轻量验证使用 `npm run check:sqlite`、`npm run check:release`、`npm run check:structure` 和 `npx tsc -b --noEmit`。完整 WebKit/视觉/性能验证由阶段 4 CI 在构建后执行。
