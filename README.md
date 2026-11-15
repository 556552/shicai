# 蓍蔡（shī cài）

一个以 Web 端为当前维护重点的素材管理与随机生成工具（React + Node），保留已实现的桌面与原生客户端。保存任意字符串素材，例如 `1`、`1.2`、`1.3.1`、`第一`、`第三点一`、`first`、`second`，再按指定数量随机生成结果。

首次启动零配置：数据默认保存在内置 SQLite 文件中，无需安装或连接任何数据库。需要多设备共享或云部署时，可在系统设置中切换到 MySQL 服务模式（见「数据存储」）。

## 维护范围

自 2026-11-01 起，仅维护 Web 端（桌面与移动浏览器、PWA）及支撑 Web 的服务端、共享业务与数据层。其他端已实现的功能和代码保留；不再主动新增、修复、适配、专项测试、打包或发布，除非维护者明确重新授权。

`src/ui/Native*` 和 `src/styles/apple-*` 是 Web 的组件与样式，继续维护。Apple 原生客户端、Tauri / Rust 桌面壳及平台辅助程序属于保留实现。历史平台文档和命令仅说明已有能力，不构成继续维护的要求。详细边界见 [维护范围约束](docs/maintenance-scope.md)。

## 运行架构

Node 是桌面、浏览器、局域网和云端共用的唯一业务实现源，负责数据库、迁移、业务规则、后台任务和 HTTP API。Rust 只负责桌面系统能力：窗口与菜单、单实例、文件对话框、原生通知、持久日志，以及内置 Node 服务的安全握手和异常恢复。新增业务功能不需要在 Rust 中再实现一遍。

桌面端的 Node 服务只监听 `127.0.0.1`，端口由操作系统原子分配；Rust 使用每次启动随机生成的密钥验证服务身份。服务异常退出时会限流重启，桌面主进程退出后 Node 也会主动结束。

## 已实现功能

- 内置 SQLite 零配置存储；可选 MySQL 连接配置、测试、初始化
- 素材库分组新增、重命名、删除
- 批量保存素材，一行一条
- 自动忽略空行和首尾空格
- 自动去重开关
- 素材搜索、编辑、删除、启用/停用
- 当前素材库一键清空
- 随机生成指定数量结果
- 支持允许重复 / 不允许重复
- 支持逐行、逗号、空格、制表符、表格输出
- 支持复制结果
- 支持 TXT / CSV 文本导入
- 统一文档导入中心支持 TXT / Markdown / CSV / TSV / JSON / XLSX / DOCX / EPUB / HTML / URL / PDF / 图片和浏览器书签；目录任务可在文件稳定后自动解析、分配素材库、入队、归档并输出失败记录
- 支持 TXT / CSV / TSV / JSON / Excel `.xlsx` 导入预览、重复冲突处理和确认后直接入库
- 支持 TXT 导出
- 生成历史保存、复制、导出、删除、清空
- 历史搜索、按来源/日期/收藏筛选、批量导出、复用历史规则
- 历史收藏跨设备同步，生成历史保存完整规则快照
- 局域网手机浏览器访问，适合个人 iPhone 测试使用
- 手机访问密码保护
- HTTPS 安全上下文下支持 PWA 安装、IndexedDB 数据快照和离线编辑队列；网络恢复后按 revision 检查冲突并自动同步
- 生成规则预设保存、应用、删除
- 智能集合保存动态筛选规则，可按加入/使用时间、权重、标签、OCR、收藏、复习、来源等条件直接生成，不复制素材
- 固定随机种子、排除上次结果、多素材库按比例混合、历史规则完整复现
- 模拟排行榜：录入总分或分部成绩，按独立人群分布生成含姓名、性别、年龄和职业的虚拟对手，支持完整小榜、大榜估算、分部差距、历史与报告导出
- 连续模拟竞争：同一批对手按轮次产生可复现的进退和事件，感叹号展示实际影响原因，支持固定对手修正成绩、轮次历史和多设备进度提示
- 多轮竞争趋势：查看总分/分部成绩和总分排名曲线、累计净变化及波动统计，按固定对手追踪历史；同轮修正去重，大榜估算与样本名次分开展示
- 图片/图文素材上传、压缩、预览、缺失提示和处理进度
- 记忆复习、浏览器通知、难记项专项列表、复习时间轴
- 长文阅读进度与上次位置、高亮/批注/书签、标注转素材或记忆卡、摘要与复习问题、阅读状态智能集合、系统 TTS 与后台媒体控制
- 语录库、固定语录、每日一句、标签筛选、导入导出、权重统计
- 完整数据备份 / 恢复，保留标签、历史收藏和规则快照
- 服务端请求 ID、访问日志、错误日志、日志轮转、数据库/磁盘/备份状态检查和可选 webhook 告警
- 基于 SSE 的统一资源版本与局部失效通知，支持断线重放和低频一致性兜底

## 数据存储

默认使用内置 SQLite，数据文件位于 `server-data/random-token-studio.sqlite3`，可随完整备份一起导出。日常个人使用不需要任何数据库配置。

### 高级 · MySQL 服务模式

需要多设备共享或云部署时，可在系统设置中切换到 MySQL，默认连接参数：

```text
host: 127.0.0.1
port: 3306
user: root
password:
database: random_token_studio
```

无论哪种驱动，应用都会自动创建这些表：

```text
material_groups
material_items
material_assets
generation_history
generation_history_assets
generation_presets
memory_plans
memory_reviews
memory_review_logs
quote_groups
quote_items
app_settings
schema_migrations
```

## Web 本地运行

需要 Node.js 22.12 或更高版本（仓库根目录的 `.nvmrc` 可用于切换版本）。

```bash
npm install
npm run dev
```

打开终端显示的 Vite 地址（默认 `http://localhost:5173/`）。开发命令会先启动本地 API，再启动前端热更新；无需预先构建 `dist`。按 `Ctrl+C` 会一起停止本次启动的服务。首次运行请记录终端显示的配对码，已有密码仍然有效。

API 默认监听 `127.0.0.1:4174`，可通过 `MOBILE_PORT` 修改；已有 API 会自动复用。需要连接独立后端时，设置 `RTS_DEV_API_TARGET`（也支持 `.env.local`），开发命令将只启动前端。Vite 参数可继续透传，例如 `npm run dev -- --host 0.0.0.0 --port 5173`。启用密码验证时，非交互启动需显式设置 `MOBILE_ACCESS_PASSWORD`。

本机开发需要免密时，在 `.env.local` 写入 `ALLOW_OPEN_ACCESS=1`，并将 `server-data/access.json` 的 `required` 改为 `false`，然后停止并重新运行 `npm run dev`。两份本地配置均不提交到 Git；进程环境变量优先于 `.env.local`，显式设置的 `MOBILE_ACCESS_PASSWORD` 仍优先启用密码验证。

## 手机浏览器运行

电脑和手机连接同一个 Wi-Fi，然后在电脑上运行：

```bash
npm run mobile
```

终端会显示可访问地址，例如：

```text
http://192.168.x.x:4174
```

在 iPhone Safari 打开这个地址即可使用。此模式默认使用 `server-data/random-token-studio.sqlite3`；切换 MySQL 后，连接配置统一保存在 `server-data/database-config.json`。

局域网 IP 的普通 HTTP 模式用于直接访问，不具备浏览器要求的 PWA 安全上下文。需要安装到主屏幕并使用离线缓存时，请通过配置真实域名的 Caddy HTTPS 入口访问；页面只会在 HTTPS 或 localhost 下注册 Service Worker。

首次以交互终端启动手机服务时，会显示一次手机配对码；`server-data/access.json` 只保存不可逆摘要，不保存明文。手机打开地址后输入配对码即可。忘记或需要轮换时，先停止服务，运行 `npm run mobile:reset-access` 记录新码，再重新启动。非交互启动不会生成不可见凭据，必须显式设置 `MOBILE_ACCESS_PASSWORD`。

也可以用环境变量指定固定密码：

```bash
MOBILE_ACCESS_PASSWORD=你的密码 npm run mobile
```

Docker 或云部署前建议复制 `.env.example` 为 `.env`，至少设置 `MYSQL_ROOT_PASSWORD` 和 `MOBILE_ACCESS_PASSWORD`。短生命周期初始化容器会为新旧数据卷补建仅拥有当前业务库权限的 `random_token_studio_app`；`DB_PASSWORD` 留空时自动生成独立密码并以 `0600` 保存，应用容器不会获得 root 凭据。镜像源、容量限制等环境差异通过 `.env` 配置，不需要改源码。

使用 Caddy 的 HTTPS 域名时，同时设置 `SITE_ADDRESS=example.com` 和 `PUBLIC_ORIGIN=https://example.com`。Compose 内置代理默认信任 Caddy 写入的转发头；裸机直接启动 Node 服务时保持 `TRUST_PROXY_HEADERS` 关闭，只有位于可信反向代理后才显式开启。

`npm run deploy:cloud` 只发布干净 Git 提交快照，为源码提交和 Docker 镜像生成唯一发布 ID，并在健康检查中核对提交 SHA。生产标准部署由维护机本地构建 `linux/amd64` 镜像，服务器只加载和切换；正常部署设置 `BACKUP_BEFORE_DEPLOY=0`，完整备份由 14 天定时任务负责。每次切换仍会保留代码回滚点；需要人工回滚最近版本时使用 `npm run rollback:cloud`。完整命令和接手要求见根目录 [生产部署接手手册](DEPLOYMENT.md)。

如果已经执行过 `npm run build`，也可以只启动手机服务：

```bash
npm run mobile:server
```

## 已保留的桌面运行与构建命令

以下仅记录停止维护前的能力，不属于当前 Web 任务的运行或验收步骤。

```bash
npm run tauri dev
npm run tauri build
cd src-tauri && cargo check
```

构建后的 macOS 应用位置：

```text
src-tauri/target/release/bundle/macos/蓍蔡.app
```

## 常用检查

```bash
npm run lint
npm run check:structure
npm test
npm run build
npm run test:e2e
npm run test:pwa
npm run validate:ops
npm run deploy:cloud
```

`npm run test:pwa` 使用独立配置允许 Service Worker，验收生产壳安装、离线新页面启动和 Worker 更新接管；不自动构建，先准备与源码一致的生产 `dist`。可用 `E2E_DIST_DIR` 指向另一检出目录的 `dist`（仍校验构建身份）。

测试还包含使用当前 Worker 的两版最小 HTML/JS/CSS 壳：验证持久浏览器完全退出后的离线重启、升级缺少依赖时保留旧版离线壳，以及完整新版接管后的离线启动。只运行这两项可用 `node scripts/run-playwright.mjs E2E_PWA_WORKER_ONLY=1 -- --config=playwright.pwa.config.ts`，不依赖 `dist`。最小壳不能替代完整产品的跨版本发布验收；浏览器安装 UI 和真机仍需人工验收。

`MYSQL_TEST_PORT=测试端口 node scripts/run-mysql-tests.mjs` 会运行所有显式声明 MySQL 测试开关的后端文件；测试连接应指向独立 MySQL 实例，夹具会创建并删除临时数据库。未提供端口时命令直接失败，避免把跳过误当通过。主 CI 已接入此入口。

更多说明：

- [生产部署接手手册](DEPLOYMENT.md)
- [用户使用说明](docs/user-guide.md)
- [智能视图与动态集合](docs/smart-views.md)
- [模拟竞争与排行榜](docs/competition.md)
- [服务器运维说明](docs/server-ops.md)
- [手动云端部署手册](docs/manual-deployment.md)
- [运维和接口契约](docs/operations.md)
- [实时变更通知设计与接入](docs/realtime-change-notifications.md)
