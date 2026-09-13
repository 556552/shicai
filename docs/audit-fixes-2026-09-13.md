# 性能与健壮性审计及修复（2026-09-13）

## 范围与方法

基于 `26cf56e975bb789482be9b443ad6460464267b09`，按 `AGENTS.md`、`CLAUDE.md` 和 `docs/performance-governance.md` 检查浏览器、共享解析、Node 服务、MySQL/桌面 SQLite、Rust 桌面壳与 Apple 原生客户端。采用源码追踪、故障注入、旧实现对照、单元回归、真实 MySQL 8 与浏览器流程验证，并交叉复审修改。

本报告记录实际确认与处理的问题，不宣称有限环境中的检查可以证明整个产品不存在任何缺陷。未部署生产、未访问生产数据，也没有运行规范禁止的完整构建。工作区另有并行 UI/CSS/端到端测试改动，本轮没有整理、覆盖或纳入提交；集成验证在临时本地克隆中，仅叠加本轮明确归属的文件。

## 已修复问题

| 范围 | 问题与影响 | 修复与回归证据 |
| --- | --- | --- |
| `shared/safeRegex.mjs` | 浅层表达式检查漏掉嵌套分组、重叠重复、可空路径、重复分支及非 Unicode 执行语义，可长时间阻塞 UI/Node | 保守语法分析、消费集合重叠检查、重复路径起点约束、有界缓存；补充八进制与代理项语义回归 |
| `src/displayWorkerClient.ts` | 完成/错误回调重入创建的新任务，被旧任务清理与取消删除 | 终态先移除旧映射再回调，取消核对任务身份；验证同输入的新任务继续完成 |
| `src/modules/importImageWorkerPool.ts` | Worker 构造失败时排队载荷与定时器滞留，消息解码错误缺乏恢复 | 失败立即排空拒绝、清理监听器，并处理 `messageerror` |
| `src/pdfRenderWorkerClient.ts` | 超时 PDF Worker 在已注册文档仍存在时无法通过空闲回收退出，旧实例迟到错误会影响替代实例 | 超时主动终止并清理请求与源登记，处理消息解码错误，回调核对 Worker 身份；后续可重新建立 Worker |
| `src/modules/useFeedbackSystem.ts` | `localStorage` 属性访问抛错会使反馈初始化失败；存储写失败可把服务端成功清空误报成失败 | 使用已有安全存储入口，并在内存去重提示；覆盖属性 getter 抛错及写失败 |
| `public/sw.js` | 缓存写入阻塞网络结果、配额失败影响成功响应，按条数淘汰后又重复计算字节造成过度淘汰 | 网络响应与可选缓存副作用分离，捕获后台拒绝、缓存不可用回退网络；修正淘汰计数 |
| `server/runtime/random-worker-client.mjs` | 旧 Worker 延迟退出会拒绝替代 Worker 的新请求；正常退出留下未完成请求 | 请求绑定所属 Worker；任何退出只结算自身请求；包含旧线程迟到事件回归 |
| `server/runtime/http.mjs` | 大 JSON gzip 遇到客户端断开仍保留背压缓冲与压缩资源 | 响应关闭即销毁 compressor，并移除关闭监听器；真实流断开回归 |
| `server/db/sqlite.mjs` | 长租约期间超时队列不断积累；关闭连接池仍可能把连接交给排队者 | 超时直接移除 waiter，关闭拒绝待处理队列，只等待已发出的租约 |
| `server/runtime/backup-zip*.mjs` | 文件路径按未充分验证的目录长度申请 Buffer；注释中的 EOCD 标记、目录边界及分卷信息处理不完整 | 先验证有界尾部与目录预算，再分配目录；内存/文件路径共享规则，保留合法目录数字签名；导出和导入使用同一预算 |
| `server/runtime/code-repository-worker.mjs` | 仓库归档或后续处理失败留下 `.snapshot-*` 半成品，累积占用磁盘；超限触发的 Git 退出可覆盖原始错误 | 等待写流/子进程结束再清理，保留超限原因；finally 清理本次临时目录，已发布快照不在清理范围；超限归档与既有快照保留回归 |
| `server/runtime/import-queue.mjs` | SELECT 后控制位/租约变化，旧执行者仍领取、暂停或取消任务；删除任务可被领取 | UPDATE 重验状态、控制位和 owner，领取排除软删除；SQLite 与 MySQL 真实数据库注入竞态 |
| `server/domain/relations.repository.mjs` | 并发同版本更新可能覆盖；关系改端点后旧端点衍生字段滞后 | 事务内锁定版本记录，更新和删除均保护版本检查；刷新新旧端点；MySQL 并发验证仅一方成功 |
| `server/search/model-providers.mjs` | 模型返回重复/缺失索引、错误维度、非有限向量或重排分数可污染结果与索引 | 完整校验数量、索引、维度、Float32 转换、非零向量和分数；保留合法零分与乱序重排，遵守提供方响应预算 |
| `server/search/indexer.mjs` | 每个文档分块单独 INSERT，长文档产生大量数据库往返 | 按既有 200 行批次和可配置聚合字节预算批写，超预算单行独立写入；保留单文档事务，第二批失败时旧文档、分块与向量整体回滚 |
| `server/graph/graph-projector.mjs` | 图投影批次可能超过租期；失去 owner 后仍可覆盖状态与重试记录 | 事件和重建分批前续租，完成及失败回写核对 owner，失去租约停止旧执行者 |
| Apple `BackendClient.swift` | 永久 HTTP 错误无效重试，排队资源取消必须等待在途请求，换端点后的旧排队请求可能发到新服务 | 仅暂时错误重试；可取消排队与名额转交；请求绑定配置修订，过期请求取消 |
| Apple `DesktopServiceController.swift` | 多窗口在异步握手期间重复启动/终止共享服务；旧日志 READY 污染新启动，轮询重读整份日志；稳定运行缺少周期轮转 | 串行协调启动与重启；从本次启动偏移增量读取并限制读取/行长度与端口；进程生命周期内后台定期轮转，追加句柄支持独立截断 |
| Rust `file_io.rs` / `file_commands.rs` | 并发导出共用临时文件，失败或跟随已有链接覆盖无关文件；metadata 后文件增长可绕过读取上限 | 独占创建每次导出的临时文件，完成后原子重命名；读取阶段额外限制最大字节数；并发、链接、增长回归 |

ZIP 兼容检查依据 [PKWARE APPNOTE 4.3.12–4.3.13](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT)。独立复审发现初版修复的写入/读取预算不一致及合法数字签名兼容问题，均在本次提交前补测修正。

## 可复现的前后对照

以下是本机受控样例，不是生产吞吐或跨设备性能承诺；SQL 次数和资源上界比单次耗时更稳定。

| 样例 | 修改前 | 修改后 |
| --- | --- | --- |
| 500 个检索分块 | 503 条业务 SQL，其中 500 条分块 INSERT | 6 条业务 SQL，其中 3 条批量 INSERT；不计 BEGIN/COMMIT |
| 长租约期间连续 5,000 次 SQLite 获取超时 | 最终保留 4,999 个失效 waiter | 0 个失效 waiter |
| SW 缓存写入注入 80ms 延迟 | 网络结果约 82.47ms 后返回 | 约 0.25ms 返回相同响应，后台缓存仍完成 |
| 20MiB 伪造 ZIP 目录 | 按外部长度申请约 20MiB Buffer 并接受异常目录 | 目录申请前受独立预算和精确边界校验拒绝 |
| `^((a+))+$`、`^(?:(?:a\|aa))+$` 等恶意正则 | 40,001 字符失败输入在隔离进程超过 1 秒限时 | 执行前拒绝高风险模式 |
| Apple HTTP 400 | 3 次请求，约 1.107 秒 | 1 次请求，约 0.0032 秒 |
| Apple 排队取消，注入 0.8 秒在途下载 | 取消约等待 0.765 秒 | 约 0.000041 秒返回取消 |
| 本次启动前残留 READY 12345，新进程 READY 43210 | 错误连接旧端口 | 连接本次 43210 |
| 两个窗口同时启动本地服务 | 首窗口启动超时 | 两窗口成功复用 |
| Rust 8 路同时导出到同一目标 | 7 次失败 | 全部成功，最终文件为某次完整内容 |

检索批写的 MySQL 单次耗时在不同轮次出现 762.58→201.95ms 和 242.36→218.45ms；不据此宣称固定倍数提升。回滚用例、44 组内容/分块差分样例及 SQL 数量共同验证改动。

## 配置与兼容性

- `MAX_ZIP_DIRECTORY_BYTES`：默认 16MiB，最小 64KiB。导出与恢复均执行，避免生成当前配置无法读取的归档；恢复历史超大目录时需评估后调整。原有总大小、条目数和解压上限仍保留。
- `SEARCH_INDEX_WRITE_BATCH_MAX_BYTES`：默认 4MiB，范围 64KiB–16MiB。控制分块 SQL 批次的转义字节聚合预算，与既有行数上限共同生效。单行超预算时独立写入，保留原有大备注/自定义字段兼容；这不是单行或 SQL 包的硬上限，不能替代 MySQL `max_allowed_packet` 运维配置。
- 自定义正则现在只允许更保守的子集：可变重复的每条路径须有起点约束，危险嵌套/重叠、无法证明安全的字符集合组合与旧式转义会被拒绝。普通关键字保留。已有自定义模式可能需要简化，不能简单在所有表达式前加 `^` 后假定语义不变。
- 未引入依赖、数据迁移、新生产 SQL 方言或公共命令变更。图投影失败仍可按既有重试路径恢复；缓存失败不会使已经成功的网络操作变成失败。

## 验证记录

环境：Node 22.20.0、独立 MySQL 8.0.29 容器，浏览器使用官方 Playwright 1.61.1 Linux 容器连接本机 Vite。macOS 沙箱阻止本机浏览器进程使用 MachPortRendezvous，因此改用容器完成真实浏览器运行。

- `npm test`：前端 166 个文件、1,079 项测试通过；后端最终复验计数在收尾更新。默认未连接 MySQL 的条件用例由独立 MySQL 轮次执行。
- `npx tsc -b --noEmit` 通过；版本、命令契约、敏感文件、结构、性能护栏、MySQL 方言、后端 parity、品牌、UI 与视觉验收静态门禁均通过。
- 本轮 JS/TS 文件定向 ESLint 无错误；`frontendRecovery.test.ts` 保留原有 6 项 `require-await` 警告，没有顺手改写无关测试。
- Rust `cargo check --offline --lib` 及 `file_io::tests` 3/3 通过；旧文件算法在相同三项回归均失败。实际 Swift 编译及网络、日志、多窗口行为 harness 通过，新增 8 项 XCTest 的文件语法解析通过。
- 正则最终 53 项测试全部通过；在原始 HEAD 独立副本运行同组测试为 32 失败、21 通过。模块独立 esbuild minify/gzip 估算从 496/291 字节增至 2,816/1,450 字节，无新增依赖；该估算不等于完整生产 Worker/分包体积验收。
- 浏览器最终复验结果在收尾更新。显示模式用例验证 Chromium 与桌面 WebKit，反馈归档、跨标签清空、机制库与首次提示验证桌面和手机布局。初次扩展运行中，显示用例在手机查找桌面专用检查器而超时；后续按实际布局划分范围，不把该用例算作手机显示验收。曾有一次桌面 WebKit 停留在开发模块加载态超过 15 秒，保留其失败记录并复验。

常用复验入口：

```sh
npm test
npx tsc -b --noEmit
npm run check:mysql-sql
npm run check:perf-guardrails
npm run check:structure
npm run check:backend-parity
npm run check:commands
npm run check:ui-system
npm run check:secrets
MYSQL_TEST_PORT=52806 node --test server/runtime/import-queue-ownership.test.mjs server/runtime/audit-mysql-consistency.test.mjs server/domain/relations.repository.test.mjs server/graph/graph-projector.test.mjs server/search/indexer-performance.test.mjs
```

MySQL 端口是本次临时测试实例，复验时替换为自己的隔离 MySQL 8 端口；相关测试自行创建唯一测试库并清理，不能指向生产库。Rust 定向验证在 `src-tauri` 下运行 `cargo check --offline --lib` 和 `cargo test --offline --lib file_io::tests`。

## 未改动范围与验收边界

- 后端深入检查连接生命周期、搜索索引/推理/向量快照、图投影和素材关系；对 history、versions、reading 主要命令，以及 materials、imports、memory、learning、timers 的事务/锁/分页/SQL 调用点做了定向检查。后者不能等同全部文件逐行审计；没有形成复现证据的路径未作推测性优化。
- 原生 `WorkspaceStore` 分页/上下文保护、Watch 持久队列/退避/确认机制，以及 Rust sidecar 的已有启动超时、重启窗口和凭据保护均做了静态复核，本轮未确认需修改的问题；这不是设备验收结论。
- 没有完整生产构建，因此不声称最终分包体积、CSS 产物预算或发布门禁已通过。任何部署仍须按 `DEPLOYMENT.md` 执行完整 `deploy:preflight`，本轮没有部署授权或部署动作。
- 本机缺少完整 Xcode，CommandLineTools 的 PackageDescription 不支持仓库所用 `swiftLanguageModes`；新增 XCTest 文件只做语法检查，真实 Swift 源码直接编译并运行网络、日志与多窗口进程 harness，不能替代完整 XCTest、iOS/iPadOS/Watch 真机与 UI 性能验收。
- 图投影 SQL 和租约竞态使用真实 MySQL 8 验证，Neo4j 查询使用替身；未做真实 Neo4j 服务故障/跨服务一致性压测。
- 浏览器流程使用 Vite 开发服务与 API fixture，Service Worker 的故障路径另用受控测试验证，不是完整离线安装、真实设备或生产长时间压力测试。
- 正则分析是保守拒绝策略，不是 JavaScript 正则复杂度的形式化证明；缓存字节预算沿用响应大小信息，缺失或压缩长度不能代表精确磁盘占用。长时间生产内存、磁盘和高并发曲线仍应使用真实数据持续观测。
