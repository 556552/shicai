# 运维和接口契约

维护范围遵循 [维护范围](maintenance-scope.md)：继续维护 Web 和共享后端，非 Web 已有实现保留并停止后续维护。下文桌面能力说明仅作为历史参考，不产生日常跨端开发或发布义务。

## 本地质量检查

```bash
npm run lint
npm run check:structure
npm run check:mysql-sql
npm run test
npx tsc -b --pretty false
npm run check:backend-parity
```

以下桌面检查命令仅保留为历史参考，不属于当前 Web 日常验证流程：

```bash
cd src-tauri && cargo check
```

浏览器服务冒烟测试：

```bash
npm run test:e2e
```

如果本机未安装 Playwright 浏览器，先执行：

```bash
npx playwright install chromium
```

## HTTP 接口契约

浏览器服务统一使用 `/api/{command}`：

- `POST /api/verify_access`：手机访问密码换取访问 token。
- `POST /api/load_app_data`：读取应用数据。
- `POST /api/load_app_resources`：按版本批量读取历史、素材、记忆、语录、设置或标签资源；局部协议异常时客户端回退完整应用数据。
- `POST /api/{command}`：执行素材、历史、预设、记忆和语录操作。
- `GET /api/download_backup_zip`：下载完整备份 ZIP。
- `POST /api/restore_backup_zip`：恢复完整备份 ZIP。
- `GET /api/health`：健康检查，返回服务、数据库和磁盘状态。
- `GET /api/ops_status`：登录后查看详细运维状态，包括最近备份时间和日志路径。

除公开接口外，浏览器请求需要携带 `x-access-token`。浏览器请求会携带或返回 `x-request-id`，错误提示中的请求 ID 可用于匹配 `server-data/logs/access.log` 和 `server-data/logs/error.log`。桌面端业务同样访问 Node HTTP 服务，但只绑定 `127.0.0.1`，并使用每次启动随机生成的密钥完成 HMAC 健康握手和短期 token 认证；该密钥不会暴露到公开事件。

收藏脚本会在当前网页上下文中运行，因此页面理论上可观察脚本携带的凭据。系统只向脚本签发默认 24 小时、仅允许 `bookmark_save` 的独立 token，不得把普通访问 token 粘贴到收藏脚本；重新签发会立即撤销此前的收藏脚本 token，敏感部署还可调低 `BOOKMARK_TOKEN_TTL_MS`。跨源 Origin 反射仅对携带该有效作用域 token 的 `bookmark_save` 生效，其余接口仍执行正常来源校验。

### 请求数据库耗时定位

`DB_METRICS_SAMPLE_RATE` 控制服务端 HTTP 请求的数据库采样，默认 `0.1`（10%），`0` 关闭、`1` 全量，修改后重启应用生效。采样复用当前 `requestId`，在 `access.log` 的 `database` 字段记录摘要；产品行为统计开启时，其性能报表同时展示标准命令 API 的有效采样数、按命令的数据库热点和采样中最慢的请求；批量、上传和下载等专用接口的完整请求摘要保留在访问日志中，避免把同一请求的多次内部命令重复计入报表。关闭产品行为统计不会关闭运维访问日志中的数据库采样，需要时单独设置采样率为 `0`。

- `acquireCount` / `acquireMs`：连接获取次数与累计毫秒，包含连接池排队和连接建立；`acquireErrorCount` / `acquireTimeoutCount` 记录获取失败与其中的超时次数。
- `queryCount` / `queryMs`：`query`、`execute` 和事务控制调用次数与累计毫秒，失败调用也计入；`queryErrorCount` / `queryTimeoutCount` 记录调用失败与其中的超时次数。
- 数据库摘要不保存 SQL 正文、参数或查询结果。耗时是各操作的累计时间，并发调用时可能超过请求总耗时，不能据此直接计算数据库占比或将两者相减作为应用耗时。
- HTTP 响应完成或连接断开后停止累计；无请求作用域的后台任务不计入。未采样请求和旧日志缺少摘要时不按零耗时处理，样本较少时先观察，不直接推断全量请求表现。

定位时先在性能报表按命令查看连接获取和 SQL 耗时，再用慢请求的 `requestId` 对照 `access.log`、`error.log`。连接获取高时核查并发和连接预算；SQL 次数高时检查重复查询和批量调用；SQL 总耗时高时结合 MySQL 查询分析定位具体索引或执行计划。临时排查可提高采样率，完成后恢复原值。

### 超大素材库的随机候选窗口语义

为避免对整库做随机排序，生成时的候选集有数量上限：`max(5000, min(200000, 数量 × 8))`，开启公平性补偿时倍数为 20（唯一服务端实现在 `server/domain/random.repository.mjs`）。素材总量不超过上限时，全库参与随机；超过上限时，按随机（固定种子时为确定性）偏移取一段**按 id 连续**的候选窗口，末尾不足会环绕到开头补齐。窗口内部的加权抽取、去重和种子复现都是精确的，但**同一轮生成中窗口以外的素材必然不会被选中**，因此这不是全库均匀子采样：对超大素材库的“单轮公平性”只在窗口内成立，跨多轮生成时窗口位置随机移动，长期覆盖趋于均匀。固定种子会同时固定窗口偏移与窗口内抽取序列，保证历史规则可复现。如需单轮全库参与，可将素材库规模控制在候选上限内，或拆分素材库后使用多库按比例混合。

## 后端职责与契约检查

Node 是唯一业务实现源，负责数据访问、迁移、业务规则、后台导入、自动化和 HTTP API。Rust 只实现必须依赖桌面操作系统的能力；当前 Rust 原生能力白名单为：

- `import_text_file` / `export_text_file`：原生文件选择与保存。
- `local_service_status` / `restart_local_service`：Node sidecar 生命周期和安全握手。
- 窗口、菜单、单实例、持久日志、触觉反馈和系统通知。

新增业务命令只写入 `server/domain/*.repository.mjs`，不得在 Rust 中再写一份。新增、改名或删除命令后执行：

```bash
npm run check:backend-parity
```

脚本会校验 `server/lan-server.mjs` 的 domain commands 注册表、前端静态命令名以及 Rust 原生边界，同时保证：

- Node command domain 必须全部合并进最终 `commands`，命令名不能重复。
- 前端生产代码的 `callBackend` 只能集中在 `src/modules/backendHooks.ts`，且必须使用静态字符串命令名；单元测试可直接验证传输恢复契约。
- 前端业务命令必须由 Node 注册；文件命令必须在 Rust 原生白名单内。
- Rust 不得依赖数据库驱动、注册 Node 同名业务命令或启动第二个导入队列。
- 固定 API endpoint、可重试命令、随机引擎版本和展示配置版本必须保持前后端一致。
- Rust 与 Node 必须同时保留动态端口握手、父进程监控、优雅退出和有上限的异常重启契约。

`npm run build`、`scripts/validate-ops.sh` 和 CI 的 Structure Governance workflow 都会运行 `npm run check:backend-parity`。后续拆分 Node domain 文件、改动 Rust 原生命令或调整前端 `callBackend` 编排时，必须先让该检查通过。

## 结构治理检查

热点文件使用结构预算防止继续膨胀。新增页面、弹层、后端命令或跨端逻辑时，先执行：

```bash
npm run check:structure
```

脚本会检查 `src/App.tsx`、`server/lan-server.mjs`、`src-tauri/src/lib.rs`、`src/modules/appSupport.ts` 和 `src/DocumentImportDialog.tsx` 的行数预算，并限制 `App.tsx` 内 `useState`、`useEffect` 和直接 `callBackend` 数量。触发失败时，应优先把新增代码放到现有 `src/modules`、`src/ui`、领域 hook 或后端 domain repository；只有在同一变更已经抽离足够代码时，才调整预算。

## Web 性能容量配置

默认容量可按公共部署规模调整，超限明确报错或淘汰可重建缓存，不静默截断导出和业务数据。

| 配置 | 默认 | 用途 |
|---|---|---|
| `ACCESS_FAILURE_SOURCE_LIMIT` | 10000 | 有效登录失败来源上限；容量满时新来源返回429，不淘汰已有锁定状态 |
| `BACKUP_MAX_CONCURRENT` | 1 | 备份入场上限；不在连接池里无界排队 |
| `MAX_BACKUP_ARTIFACT_SNAPSHOT_BYTES` | 64 MiB | ZIP历史来源工件快照上限，释放业务连接后再归档；超限可调预算或分批导出 |
| `HTTP_JSON_CHUNK_CHARACTERS` | 32768 | JSON响应分块字符预算，大响应在块之间让出事件循环 |
| `HTTP_JSON_MAX_INFLIGHT_REQUESTS` | 16 | 从接收正文到响应完成的请求数上限 |
| `HTTP_JSON_MAX_INFLIGHT_BYTES` | `MAX_JSON_BODY_BYTES × 4` | 在途正文共享字节预算；不是解析后对象RSS上限，需为对象与Worker传输留内存余量 |
| `HTTP_JSON_PARSE_WORKER_BYTES` | 1 MiB | 达到该大小后由有界Worker解析；小正文保留直接解析 |
| `HTTP_JSON_PARSE_MAX_PENDING` / `HTTP_JSON_PARSE_TIMEOUT_MS` | 4 / 30000 | JSON解析在途数和单任务时间上限；过载返回503 |
| `MEMORY_REVIEW_EXPORT_MAX_ITEMS` / `MEMORY_REVIEW_EXPORT_MAX_BYTES` | 50000 / 24 MiB | 复习 CSV 导出条数、输入快照估算及最终 UTF-8 文件预算；范围为 1–1000000 / 1024–1073741824，超限明确失败，不返回截断文件 |
| `MATERIAL_COLLECTION_MAX_ITEMS` / `MATERIAL_COLLECTION_MAX_BYTES` | 50000 / 64 MiB | 完整素材集合的条数与累计读取预算 |
| `RANDOM_CANDIDATE_MAX_BYTES` | 64 MiB | 正式随机候选累计字节预算，不截断候选或改变种子算法 |
| `MATERIAL_COLLECTION_PAGE_BYTES` | 4 MiB | 分页读取目标字节预算；单条大素材仍受集合预算约束 |
| `CUSTOM_FIELD_INDEX_BATCH_BYTES` | 4 MiB | 自定义字段索引每批读取预算 |
| `VITE_HISTORY_EXPORT_CONCURRENCY` / `VITE_HISTORY_EXPORT_MAX_BYTES` | 4 / 24 MiB | 历史导出并发和整份UTF-8结果预算，取消后停止派发 |
| `VITE_MATERIAL_PREVIEW_RICH_MAX_CHARS` / `VITE_MATERIAL_PREVIEW_MAX_MATH_EXPRESSIONS` | 2400 / 24 | 素材列表富文本预览的字符数/公式数预算；超限使用现有纯文本预览，保留预览文字，保存正文及详情不变 |
| `VITE_OFFLINE_SNAPSHOT_MAX_BYTES` / `VITE_OFFLINE_SNAPSHOT_TOTAL_BYTES` | 5 MiB / 64 MiB | 离线API快照单份/总载荷预算，页面与Service Worker一致；不删除业务离线队列 |

`VITE_` 选项在构建 Web 时生效，其余为服务启动配置。Compose与Docker构建参数已接通上述选项。离线快照预算计量序列化载荷与元数据，不等同于浏览器数据库的实际磁盘空间。

备份保留一致性快照和文件GC保护。MySQL每个在途备份使用一条独立GC锁连接，应计入服务端连接预留；业务连接只在采集数据库快照时借用。SQLite沿用进程内GC保护。ZIP历史来源从旧版边读边压缩改为有界暂存后归档，因此历史修订特别多的库可能需要显式增加工件快照预算；不要关闭完整性校验或静默跳过修订。

## 运行环境变量

- `MOBILE_PORT`：浏览器服务端口，默认 `4174`。
- `MOBILE_HOST`：浏览器服务监听地址，默认 `0.0.0.0`；仅本机使用可设置为 `127.0.0.1`。
- `SHICAI_SIDECAR_STARTUP_TIMEOUT_MS`：桌面 Node 服务启动超时，默认 20000 毫秒。
- `SHICAI_SIDECAR_MAX_RESTARTS`：桌面 Node 服务在崩溃窗口内允许的自动重启次数，默认 4。
- `SHICAI_SIDECAR_RESTART_WINDOW_MS`：桌面 Node 服务崩溃计数窗口，默认 60000 毫秒。
- `APP_CURRENT_VERSION`：桌面端由 Rust 根据应用清单自动注入，服务端可显式设置；运维版本状态优先使用此值。
- `MOBILE_ACCESS_PASSWORD`：固定手机访问密码；不要使用示例占位值，服务启动时会拒绝已知占位密码。
- `ACCESS_CONTROL_ALLOW_ORIGIN`：HTTP CORS 来源，默认 `same-origin`；可设置为具体来源、逗号分隔来源，或明确设置为 `*` 放开全部来源。
- `ACCESS_ALLOWED_IPS`：可选访问 IP 白名单，逗号分隔；配置后非白名单 IP 会被拒绝。
- `TRUST_PROXY_HEADERS`：是否信任 `X-Forwarded-*` 请求头，服务直启默认关闭；官方 Compose 中 app 不对外暴露且只接受 Caddy 转发，因此默认开启。仅在可信反向代理会覆盖这些头时设置为 `1`。
- `ACCESS_COOKIE_SECURE`：访问 cookie 的 `Secure` 策略，默认 `auto`；HTTPS 或可信代理上报 `x-forwarded-proto=https` 时自动启用，也可设置为 `1` 强制启用。
- `ACCESS_MAX_FAILURES` / `ACCESS_FAILURE_WINDOW_MS`：访问密码错误限流，默认 10 分钟内最多 8 次。
- `ACCESS_FAILURE_SOURCE_LIMIT`：登录失败来源记录上限，默认 10000，范围 1–100000；满时新来源返回 429，保留未到期锁定，记录过期后自动恢复容量。
- `ACCESS_PASSWORD_MAX_CONCURRENT` / `ACCESS_PASSWORD_MAX_INFLIGHT_PER_IP`：PBKDF2 校验的全局与单 IP 并发上限，默认分别为 4 和 1，避免并发登录耗尽服务线程池。
- `ACCESS_TOKEN_TTL_MS`：浏览器访问 token 和 cookie 有效期，默认 7 天。
- `BOOKMARK_TOKEN_TTL_MS`：收藏脚本专用 token 有效期，默认 24 小时且不能超过普通访问 token；该 token 只允许执行 `bookmark_save`。
- `APP_UID` / `APP_GID`：Compose 内 app 与数据库初始化进程的 UID/GID，默认 `1000:1000`；宿主机 `server-data` 必须归其所有。
- `HSTS_HEADER`：Caddy 的 HSTS 值，默认只约束当前域名。只有确认全部子域永久支持 HTTPS 后才追加 `includeSubDomains`。
- `DB_POOL_CONNECTION_LIMIT`：浏览器服务的 MySQL 连接池上限，默认 30，可根据 MySQL 总连接预算和应用实例数调整。
- `DB_METRICS_SAMPLE_RATE`：HTTP 请求数据库耗时采样率，默认 `0.1`，范围 `0`–`1`；`0` 关闭、`1` 全量，见「请求数据库耗时定位」。
- `COMPETITION_WORKER_TIMEOUT_MS` / `COMPETITION_WORKER_MAX_PENDING`：模拟排行榜工作线程的单任务执行超时与总在途上限，默认 30 秒 / 4 项（含正在执行的任务）。排队任务不提前计时，超时重建线程后继续后续任务，不回退到服务主线程。修改后重启服务生效。
- `DOCUMENT_WORKER_TIMEOUT_MS` / `DOCUMENT_WORKER_MAX_PENDING`：文件目录、外链依赖发现和搜索分块后台队列，默认 120 秒 / 4 项；失败保留原文件并返回可重试错误，不回退到主线程解析。
- `LIBRARY_FILE_READING_TIMEOUT_MS` / `LIBRARY_FILE_READING_MAX_PENDING`：交互式文件阅读的独立后台队列，默认 30 秒 / 4 项；与索引准备分离，HTTP 断连会取消所属任务。
- `SEARCH_MODEL_MAX_PENDING`：本地模型每类队列及远程模型总在途上限，默认 8 项。搜索取消或重排超时会终止所属本地推理线程/远程 HTTP 请求；本地模型初始化和推理也遵守 `SEARCH_MODEL_REQUEST_TIMEOUT_MS`；共享初始化不随单次短查询取消，预热后才派发可取消推理。
- `SEARCH_INDEX_RECONCILE_MS`：索引没有待处理变更时的兜底对账间隔，默认 5 分钟；正常本地/共享变更事件立即唤醒，手动直接写库的变化最迟在下次对账发现。
- `MUTATION_REQUEST_TTL_DAYS`：离线写入幂等请求记录保留天数，默认 30 天。
- `MAX_APP_QUOTE_ITEMS`：单次应用数据响应最多携带的语录数量，默认 500；可按部署容量在 100–10000 范围内调整。
- `DOCUMENT_IMPORT_MAX_FILE_BYTES` / `DOCUMENT_IMPORT_MAX_TOTAL_BYTES` / `DOCUMENT_IMPORT_MAX_PREVIEW_ITEMS` / `DOCUMENT_IMPORT_MAX_PREVIEW_IMAGE_BYTES` / `DOCUMENT_IMPORT_MAX_DIRECT_SAVE_IMAGE_BYTES`：可选的文档导入运行时上限，全部默认不限制；仅在受控部署确有配额需求时设置，修改后重启服务即生效，无需重新构建前端。
- `DOCUMENT_IMPORT_RANGE_CHUNK_BYTES`：PDF 按需分段读取块大小，默认 1 MiB，有效范围 64 KiB–16 MiB；可按部署环境主动调整。
- `RTS_IMPORT_QUEUE_BATCH_LIMIT` / `RTS_IMPORT_QUEUE_BATCH_MAX_BYTES`：后台导入单批条数与正文、元数据、源工件、暂存文件及缩略图的总驻留字节上限，默认 80 条 / 48 MiB。批次累计达到上限时提交当前批次；单个条目自身超限时明确失败，避免绕过内存预算。
- 图片暂存支持每批最多 8 张、32 MiB 的二进制上传；配额充足时整批检查一次，容量不足时逐项检查以保留已成功的结果。启用素材库配额时检查与写入在同一服务进程内排队；多个服务进程或外部文件写入不受该队列约束，不能将其视为跨进程硬配额。 图片字节先在数据库连接外暂存，短事务中发布；不支持硬链接的文件系统退回原有复制方式。重复替换保留旧文件以保护并发读取，完成后的过期清理会回收；提交结果未知或非硬链接中断的文件可能保守保留。已存在的同名暂存文件沿用大小检查，无法识别同长度内容损坏；带哈希的旧路径在预写后被外部覆盖时，提交的是已通过哈希校验的快照。
- 后台保存逐张在数据库租约外校验和预写图片，再用短事务发布；异常中断的预写文件由暂存清理任务依据会话状态、提交记录和引用回收。旧素材若缺少可校验哈希，提交时仍需读取文件元数据；记录缺失或会话被删除时为避免误删会保留文件供人工核查。回收单批最多处理 32 个文件，删除操作期间仍会持有连接。
- `IMPORT_ASSET_RESPONSE_MAX_BYTES`：导入暂存图片单次响应的字节预算（含 base64），默认 32 MiB、范围 1 KiB–128 MiB；超限明确报错。预览客户端使用 `get_import_item_asset` 的 `offset` / `limit` 分页及 `variant: thumbnail`，原图按需读取。
- `RTS_IMPORT_CLEANUP_BATCH_SIZE`：批量清理历史导入任务时每个短事务锁定的任务数，默认 200、最大 1000；每批提交后再清理对应暂存文件，避免一次锁住全部历史任务。
- `RTS_IMPORT_QUEUE_HEARTBEAT_MS` / `RTS_IMPORT_QUEUE_MAX_RETRIES` / `RTS_IMPORT_QUEUE_RETRY_BASE_MS` / `RTS_IMPORT_QUEUE_RETRY_MAX_MS`：导入任务心跳与瞬时故障指数退避参数，默认 10 秒、5 次、5 秒、10 分钟；心跳超时或执行进程中断时会计入同一重试预算，达到上限后明确转为失败，避免无限重新排队。
- `RTS_CHANGE_EVENTS_ENABLED`：是否启用 `/api/events` SSE 资源变更通知，默认开启。
- `RTS_CHANGE_EVENTS_HEARTBEAT_MS` / `RTS_CHANGE_EVENTS_REPLAY_LIMIT` / `RTS_CHANGE_EVENTS_MAX_CLIENTS`：SSE 心跳、内存重放事件数和单进程连接上限，默认 20 秒、200 条、200 个连接。
- `RTS_CHANGE_EVENTS_MAX_FRAME_BYTES` / `RTS_CHANGE_EVENTS_MAX_REPLAY_BYTES`：单帧和内存历史总字节预算，默认 8192 / 1048576，范围分别为 1024–61440 / 1024–67108864（历史预算至少容纳一帧）。超大范围或补丁改为同资源完整刷新；过大的重放窗口用版本快照补偿，不截断业务 ID。小事件和短窗口仍保留局部刷新与重放。
- `RTS_CHANGE_EVENTS_SHARED_ENABLED` / `RTS_CHANGE_EVENTS_SHARED_POLL_MS` / `RTS_CHANGE_EVENTS_SHARED_IDLE_MAX_POLL_MS` / `RTS_CHANGE_EVENTS_SHARED_RETENTION_DAYS`：多实例共享变更表开关、活跃/空闲轮询和保留期，服务部署默认开启、750 毫秒 / 5 秒 / 7 天；本实例写入会恢复活跃轮询，短暂数据库写入失败会保留队首并自动重试，积压达到上限时合并失效范围以保持内存有界。
- `VITE_CHANGE_EVENTS_ENABLED` / `VITE_CHANGE_EVENTS_FALLBACK_POLL_MS`：构建期前端 SSE 开关和全局一致性兜底刷新间隔，默认开启、5 分钟。修改后需重新构建前端。
- `VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES` / `VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS`：远程动态背景的构建期单图流式读取预算与总请求时限，默认 16 MiB / 15 秒；超限或超时会取消读取并降级背景。修改后需重新构建前端。
- `RTS_MAINTENANCE_DRAIN_TIMEOUT_MS`：数据恢复等待在途请求结束的上限，默认 2 分钟；超时会取消本次独占操作并恢复共享请求，避免服务长期停在维护状态。
- `VITE_TIMER_READ_TIMEOUT_MS` / `VITE_TIMER_ACTION_TIMEOUT_MS`：计时器读取与写操作的构建期端到端超时，默认 18 秒 / 15 秒，有效范围分别为 2–25 秒 / 5–60 秒。读取超时须盖过数据库连接池等待（默认 15 秒），避免冷启动时浏览器先于拿连接放弃；单次请求失败后由界面退避重试，并可由 SSE、联网和窗口聚焦事件恢复。
- `RTS_AUTOMATION_POLL_MS` / `RTS_AUTOMATION_IDLE_MAX_POLL_MS` / `RTS_AUTOMATION_STALE_MS`：持久化自动化调度器的活跃轮询、空闲最大轮询和执行租约超时，默认 5 秒 / 60 秒 / 15 分钟；执行中的长任务会持续续租，避免超过 15 分钟后被另一实例重复认领，相关资源变化会立即唤醒。
- `WEB_PUSH_VAPID_PUBLIC_KEY` / `WEB_PUSH_VAPID_PRIVATE_KEY` / `WEB_PUSH_VAPID_SUBJECT`：Web Push 的 VAPID 身份。单实例留空时会在 `server-data/web-push.json` 自动生成稳定密钥；多实例部署必须为所有实例配置同一对密钥。
- `RTS_AUTOMATION_RETRY_BASE_MS` / `RTS_AUTOMATION_RETRY_MAX_MS` / `RTS_AUTOMATION_RUN_HISTORY_DAYS`：自动化失败指数退避和运行流水保留策略，默认 1 分钟起、最长 1 小时、流水保留 90 天；单任务最大重试次数在自动化中心配置。
- `AUTOMATION_BACKUP_DIR`：自动化中心生成的完整 ZIP 备份目录，默认 `server-data/automation-backups`，保留份数由任务配置控制。
- `AUTOMATION_IMPORT_ALLOWED_ROOTS`：目录自动导入允许读取的根目录，多个目录用逗号分隔，默认只允许 `server-data/automation-inbox`；任务配置的目录必须位于其中。
- `RTS_AUTOMATION_IMPORT_MAX_FILES` / `RTS_AUTOMATION_IMPORT_MAX_FILE_BYTES`：单轮目录自动导入的文件数和单文件字节上限，默认 50 个 / 10 MiB。目录任务可配置稳定等待、成功归档目录、失败目录以及按文件名、路径或内容匹配的 JSON 素材库分配规则。
- `MAX_ZIP_RESTORE_ENTRIES` / `MAX_ZIP_ENTRY_BYTES` / `MAX_ZIP_MANIFEST_BYTES`：ZIP 恢复的文件数量、单文件和 manifest 大小限制。
- `OPEN_WEBHOOK_TIMEOUT_MS` / `OPEN_WEBHOOK_ALLOWED_HOSTS`：开放能力 webhook 的发送超时和可选主机允许列表。
- `WEB_DOCUMENT_MAX_BYTES` / `WEB_DOCUMENT_FETCH_TIMEOUT_MS` / `WEB_DOCUMENT_MAX_REDIRECTS` / `WEB_DOCUMENT_ALLOWED_PORTS`：URL 文档导入的响应大小、超时、重定向次数和端口允许列表，默认 4 MiB、15 秒、5 次、80/443；服务端会拒绝本机、内网和保留地址。
- `SOURCE_SNAPSHOT_DIR`：PPT、代码仓库和网页等来源的不可变快照根目录，默认 `server-data/source-snapshots`；Docker 完整备份会随 `server-data` 一并保存。
- `SOURCE_CONVERSION_CONCURRENCY` / `SOURCE_CONVERSION_TIMEOUT_MS`：独立来源转换 Worker 的并发数和单任务总超时，默认 2 个 / 2 分钟。代码仓库还会在请求内限制文件数、正文大小、快照包大小和 Git 操作时间。
- `CODE_REPOSITORY_ALLOWED_ROOTS`：允许导入的服务器本地 Git 仓库根目录，多个目录用逗号分隔，默认关闭本地路径导入。Docker 使用本地仓库时需同时将目录只读挂载进 app 容器。
- `CODE_REPOSITORY_ALLOWED_HOSTS`：远程 Git 仓库域名允许列表，多个域名用逗号分隔；留空允许任意公网域名。远程地址仅支持无内嵌凭据的 HTTP/HTTPS，且会拒绝本机、内网、保留地址及非 80/443 端口；私有仓库可通过受控的服务器本地镜像导入。
- `RTS_WEBHOOK_DELIVERY_POLL_MS` / `RTS_WEBHOOK_DELIVERY_IDLE_MAX_POLL_MS` / `RTS_WEBHOOK_DELIVERY_BATCH_LIMIT`：Webhook 持久化队列活跃轮询、空闲最大轮询与单轮投递上限，默认 1 秒 / 30 秒 / 20 条；新写入会立即唤醒。
- `RTS_WEBHOOK_DELIVERY_MAX_ATTEMPTS` / `RTS_WEBHOOK_DELIVERY_RETRY_BASE_MS` / `RTS_WEBHOOK_DELIVERY_RETRY_MAX_MS`：Webhook 最大投递次数和指数退避范围，默认 8 次、5 秒起、最长 1 小时。
- `RTS_WEBHOOK_DELIVERY_STALE_MS` / `RTS_WEBHOOK_DELIVERY_RETENTION_DAYS`：Webhook 执行租约超时与成功日志保留天数，默认 2 分钟 / 90 天；死信不会被成功日志清理任务删除。
- `RTS_GRAPH_ENGINE`：素材图查询引擎，默认 `sql`，保持 SQLite/MySQL 开箱即用；设置为 `neo4j` 且提供完整连接信息后启用外部图投影。
- `NEO4J_URI` / `NEO4J_USER` / `NEO4J_PASSWORD` / `NEO4J_DATABASE`：可选 Neo4j 连接信息。Neo4j 不是事实源，停机或清空后可由 SQL 关系表重建。
- `RTS_GRAPH_SPACE`：Neo4j 内的应用数据命名空间；共享 Neo4j 集群时各部署必须使用不同值。
- `RTS_GRAPH_PROJECTION_POLL_MS` / `RTS_GRAPH_PROJECTION_BATCH_SIZE` / `RTS_GRAPH_QUERY_MAX_NODES`：图投影轮询间隔、单批事件数和单次局部图最大节点数，默认 3 秒、200、160。
- `SEARCH_HYBRID_ENABLED` / `SEARCH_INDEX_POLL_MS` / `SEARCH_INDEX_IDLE_MAX_POLL_MS` / `SEARCH_INDEX_BATCH_SIZE`：混合检索总开关、活跃轮询、空闲最大轮询和单批文档数，默认开启、2 秒、30 秒、8 条。SQL 业务表是事实源，分块和向量可随时重建。
- `SEARCH_EMBEDDING_PROVIDER` / `SEARCH_EMBEDDING_MODEL` / `SEARCH_EMBEDDING_DIMENSIONS`：Embedding 提供商、模型和维度；默认使用本地 `Xenova/multilingual-e5-small` 384 维模型，也可设置为 `openai-compatible` 并配置 `SEARCH_EMBEDDING_ENDPOINT` / `SEARCH_EMBEDDING_API_KEY`。
- `SEARCH_RERANK_PROVIDER` / `SEARCH_RERANK_MODEL`：重排提供商和 Cross-Encoder 模型；默认本地 `Xenova/bge-reranker-base`，也支持 `http-json` 端点。模型不可用或超时时自动退回 RRF 融合结果。
- `SEARCH_MODEL_CACHE_DIR` / `SEARCH_ALLOW_MODEL_DOWNLOAD` / `SEARCH_MODEL_DTYPE`：模型缓存、是否允许首次下载和本地推理精度，默认 `server-data/search-models`、允许下载、`q8`。隔离环境应预置模型后关闭下载。
- `SEARCH_CHUNK_TOKENS` / `SEARCH_CHUNK_OVERLAP_TOKENS` / `SEARCH_CHUNK_MAX_TOKENS`：结构化分块目标、重叠和硬上限，默认 480、80、720 tokens。
- `SEARCH_LEXICAL_CANDIDATES` / `SEARCH_VECTOR_CANDIDATES` / `SEARCH_RERANK_CANDIDATES` / `SEARCH_MAX_EXACT_VECTORS`：全文、向量、模型重排候选数和内置精确向量索引上限；超过上限时响应会标记降级，可改接外部向量库适配器。
- 搜索侧栏可切换自动、全文、语义和混合模式，查看模型向量数量、索引进度、降级原因、耗时与命中证据，并可触发后台重建；重建只清理可再生投影，不修改素材、语录或历史事实数据。JSON、ZIP 和托管备份恢复完成后也会自动清空旧投影并后台重建，避免相同 ID/revision 指向恢复前内容。
- 生产相关性回归可运行 `npm run evaluate:search -- <查询集.json>`。查询集每项包含 `query`、`kind` 和 `relevantTargetIds`；通过 `SEARCH_EVAL_ENDPOINT` / `SEARCH_EVAL_ACCESS_TOKEN` 连接部署实例，并可用 `SEARCH_EVAL_MIN_RECALL`、`SEARCH_EVAL_MIN_MRR`、`SEARCH_EVAL_MIN_NDCG` 设置失败门禁。

```json
{
  "k": 10,
  "mode": "hybrid",
  "cases": [{ "query": "车辆维修", "kind": "material", "relevantTargetIds": [12, 18] }]
}
```
- `OPS_ALERT_WEBHOOK_URL`：可选运维告警 webhook。配置后健康检查发现数据库、磁盘或备份异常会发送 JSON。
- `OPS_ALERT_MIN_INTERVAL_MS`：相同告警的最小发送间隔，默认 1 小时。
- `OPS_ALERT_TIMEOUT_MS`：运维告警请求超时，默认 5 秒，范围 500-60000 毫秒。
- `BACKUP_INTERVAL_DAYS`：定时备份周期，默认 14 天；安装 cron 和应用容器应使用同一 `.env` 配置。
- `OPS_BACKUP_GRACE_HOURS`：备份过期告警的调度宽限，默认 24 小时。
- `OPS_BACKUP_MAX_AGE_HOURS`：可显式覆盖最近备份的过期阈值；留空时按 `BACKUP_INTERVAL_DAYS × 24 + OPS_BACKUP_GRACE_HOURS` 计算，默认 360 小时。
- `OPS_DISK_MIN_FREE_BYTES` / `OPS_DISK_MAX_USED_PERCENT`：磁盘告警的最小剩余空间和最大使用率，默认分别为 1GB、90%；告警会显示在运维状态中，但不会让存活检查摘除仍可服务的应用。
- `OPS_MEMORY_MIN_FREE_BYTES` / `OPS_MEMORY_MAX_USED_PERCENT`：内存告警的最小剩余空间和最大使用率，默认分别为 256MB、90%；同样只告警，不让公开 `/api/health` 的 `ok` 变 false。
- `BACKUP_DIR`：运维面板读取服务器完整备份和恢复演练记录的目录，默认项目根目录下 `backups`；云服务器脚本默认使用 `/opt/random-token-studio/backups`。
- `RECYCLE_BIN_RETENTION_DAYS`：完整备份成功后清理超过多少天的回收站内容，默认跟随 `RETENTION_DAYS`；设置为 `disabled` 可关闭清理。`0` 会清空全部回收站，必须同时设置 `RECYCLE_BIN_PURGE_ALL=1`。
- `MYSQL_INNODB_BUFFER_POOL_SIZE` / `MYSQL_MAX_CONNECTIONS`：MySQL 缓冲池和最大连接数，Compose 默认 256M / 80。发布时 host-guard 会先用 `MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB`（默认 384MiB）给性能统计、连接、临时表和日志缓冲留空间，再按 `MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB`（默认 128MiB）向下对齐，避免 MySQL 向上取整或非缓冲池开销挤满容器。小规格主机默认按 DB/App/Caddy=53%/37%/10% 分配容器上限，可通过同名份额变量覆盖。
- `HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT`：容器达到自身内存上限的告警阈值，默认 90%；只告警，不重启仍健康的容器。
- `MYSQL_PERFORMANCE_SCHEMA_DIGESTS_SIZE` / `MYSQL_PERFORMANCE_SCHEMA_ERROR_SIZE` / `MYSQL_PERFORMANCE_SCHEMA_HISTORY_LONG_SIZE` / `MYSQL_PERFORMANCE_SCHEMA_MAX_DIGEST_LENGTH` / `MYSQL_PERFORMANCE_SCHEMA_MAX_SQL_TEXT_LENGTH`：Performance Schema 的有界内存参数，默认分别为 1024、0、1024、256、512；默认关闭错误摘要但保留 MySQL 错误日志，长历史与语句文本仍可按部署需要放大。
- `BACKUP_QUIESCE_SERVICE` / `BACKUP_APP_STOP_TIMEOUT_SECONDS`：完整备份建立一致时间点时停止的 Compose 写服务及等待秒数，默认 `app` / 135 秒；等待时间应大于 `RTS_MAINTENANCE_DRAIN_TIMEOUT_MS`。脚本只会恢复备份前确实在运行的服务。
- `BACKUP_ARCHIVE_MAX_ENTRIES` / `BACKUP_ARCHIVE_MAX_ENTRY_BYTES` / `BACKUP_ARCHIVE_MAX_EXPANDED_BYTES`：服务器完整备份校验、预检查与演练共用的成员数、单项和恢复后总字节预算，默认 200000 项 / 8 GiB / 32 GiB；调整后须重新安装定时任务，旧 cron 才会继承新值。
- `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_PASSWORD_FILE` / `DB_NAME`：应用容器默认 MySQL 连接配置；Docker 默认使用仅有当前业务库权限的 `random_token_studio_app`。`DB_PASSWORD` 留空时初始化容器会生成独立密码文件，业务容器不会获得 root 凭据。
- `NODE_IMAGE` / `MYSQL_IMAGE` / `CADDY_IMAGE`：可选 Docker 镜像覆盖项，默认使用官方镜像；私有镜像源或加速源建议通过这些变量配置。MySQL 默认基线为 8.0，CI 默认与之对齐；测试其他已验证版本可设置 GitHub 仓库变量 `MYSQL_TEST_IMAGE`，此变量不会升级生产数据库。
- `RESTORE_DRILL_MYSQL_IMAGE`：恢复演练的隔离 MySQL 镜像；未设置时依次使用 `MYSQL_IMAGE` 和 `mysql:8.0`。定时演练应使用已验证的 MySQL 8 镜像。
- `SITE_ADDRESS`：Caddy 服务入口，默认 `:80` 时提供 HTTP/IP 访问；设置为已验证的真实域名时，Caddy 自动申请证书并将 HTTP 重定向到 HTTPS。该变量由 Compose 注入 Caddy，不会传入 app。
Caddyfile 必须受版本控制。不要在服务器上留下仅本机存在的域名 TLS 配置，否则下次标准发布会覆盖它。

## 备份和恢复

完整备份脚本：

```bash
bash scripts/cloud-full-backup.sh
```

默认备份目录是 `/opt/random-token-studio/backups`。定时任务每天 `03:30` 只检查一次周期，距离最近成功备份满 `BACKUP_INTERVAL_DAYS`（默认 14 天）时才生成完整备份；跨月也保持准确的 14 天间隔。完整备份会先停止 Compose `app` 写服务，在同一静止窗口内导出 MySQL 并打包 `server-data`，随后立即恢复原运行态；失败退出也会尝试恢复，因此备份期间会有一个明确的短维护窗口。数据库与媒体抓取完成后，归档只写入备份目录下的隐藏 staging，校验成功才先发布 `.sha256`、最后以同文件系统 rename 暴露最终归档，归档与校验文件固定为 `0600`，失败的半包不会匹配备份发现规则。脚本默认保留 14 天内最近 14 份，并在包内写入 `manifest.txt`。新备份完成本地校验和可选异地上传后，才会清理旧备份与超过 `RECYCLE_BIN_RETENTION_DAYS` 的回收站内容。应用内 JSON/ZIP 备份会保留素材标签、语录标签、历史收藏和历史规则快照。服务器完整备份包包含：

媒体文件清理先用 realpath 和逐级 no-follow 筛选，只接受 `server-data/uploads/materials` 真实路径内的普通文件；目录边界、任一父路径或文件本身是符号链接，以及真实路径越界时都会跳过。最终 unlink 会在仅挂载 `server-data`、无网络、只读根文件系统并降权到该目录 UID/GID 的临时容器内再次校验后执行；并发替换窗口因此被限制在 `server-data` 挂载边界内，而不是依赖一次 realpath 宣称完全消除竞态。跳过文件不影响数据库回收站清理结果。

宿主机备份脚本会原子替换 `server-data` 内的状态文件，并继承该目录的 UID/GID、使用 `0600` 权限，确保非 root 应用容器仍可持续读写状态。

- `random_token_studio.sql.gz`
- `server-data.tgz`

备份校验：

```bash
bash scripts/cloud-verify-backup.sh /opt/random-token-studio/backups/random_token_studio_full-YYYYmmdd-HHMMSS.tar.gz
```

校验会在解包前检查外层成员白名单和内层 `server-data/` 根目录；绝对路径、`..`、重复成员、符号链接、硬链接及设备等特殊文件都会被拒绝。TAR 与 SQL gzip 均按流读取，并在写出任何恢复成员前执行 `BACKUP_ARCHIVE_MAX_ENTRIES`、`BACKUP_ARCHIVE_MAX_ENTRY_BYTES` 和 `BACKUP_ARCHIVE_MAX_EXPANDED_BYTES` 预算；预检查按实际展开量而不是压缩包倍数估算恢复空间。

恢复前预检查会校验备份包、检查磁盘空间，并写入恢复演练记录：

```bash
bash scripts/cloud-restore-precheck.sh /opt/random-token-studio/backups/random_token_studio_full-YYYYmmdd-HHMMSS.tar.gz
```

恢复演练会启动一个全新的临时 MySQL 容器并做基础表计数校验。容器使用 `--network none`，不发布端口、不挂载宿主目录或生产 volume；因此旧 SQL 即使包含 `USE`、全限定库名或 `DROP DATABASE`，root 权限也只作用于隔离实例。成功、导入失败和校验失败时默认都会删除容器；仅排障时可显式设置 `KEEP_RESTORE_DRILL_DB=1` 暂时保留。脚本仍会从显式 `DB_NAME` 或生产 `.env` 读取真实业务库名，并拒绝与 `RESTORE_DRILL_DB` 或 MySQL 系统库重名：

```bash
bash scripts/cloud-restore-drill.sh /opt/random-token-studio/backups/random_token_studio_full-YYYYmmdd-HHMMSS.tar.gz
```

安装服务器定时备份：

```bash
BACKUP_CRON_SCHEDULE="30 3 * * *" BACKUP_INTERVAL_DAYS=14 bash scripts/cloud-install-backup-cron.sh
```

安装脚本会同时安装每周恢复演练，默认 `RESTORE_DRILL_CRON_SCHEDULE="47 4 * * 0"`；如需关闭可设置 `RESTORE_DRILL_CRON_SCHEDULE=disabled`。
定时备份会把 `RECYCLE_BIN_RETENTION_DAYS`、停写窗口和三项归档预算一并写入 cron；例如 `RECYCLE_BIN_RETENTION_DAYS=30` 表示完整备份成功后只清理 30 天前进入回收站的内容。

如需异地备份，配置 `BACKUP_REMOTE_DEST`，例如：

```bash
BACKUP_REMOTE_DEST="backup@example.com:/data/random-token-studio" bash scripts/cloud-full-backup.sh
```

需要独立 SSH 密钥时设置 `BACKUP_RSYNC_RSH='ssh -i /绝对路径/backup_key -o IdentitiesOnly=yes'`。脚本上传后会按内容再次比较远端归档和校验文件，并在成功或失败后写入 `server-data/remote-backup-status.json`，运维面板据此显示异地备份状态和滞后时间。

## 自动化部署

云服务器发布使用固定脚本：

```bash
npm run deploy:cloud
```

常用环境变量：

- `CLOUD_HOST`：服务器 IP 或域名，必须显式设置。
- `CLOUD_USER`：SSH 用户，必须显式设置。
- `CLOUD_SSH_KEY`：SSH key 路径，必须显式设置。
- `CLOUD_KNOWN_HOSTS_FILE`：已通过受信渠道核验的 SSH 主机指纹文件，默认 `~/.ssh/known_hosts`。
- `CLOUD_STRICT_HOST_KEY_CHECKING`：仅支持 `yes`（默认）或首次接入时使用的 `accept-new`，禁止跳过主机指纹校验。
- `REMOTE_ROOT`：服务器项目根目录，默认 `/opt/random-token-studio`。
- `BACKUP_BEFORE_DEPLOY=1`：默认启用发布前完整备份；仅在已有等价、已验证恢复点时显式设为 `0`。
- `AUTO_ROLLBACK=1`：默认在发布健康检查失败后恢复上一代码和镜像回滚点。
- `ADMIN_UPGRADE_NOT_BEFORE=<ISO 时间>`：在管理员维护窗口到达前阻止部署。
- `CLEANUP_DOCKER_IMAGES=0`：跳过发布成功后的 Docker 镜像清理。
- `ROLLBACK_IMAGE_KEEP`：发布成功后保留的代码回滚目录及其 `app_app:sha-*` 镜像数量，默认 `2`。
- `DEPLOY_BUILD_MODE`：默认 `local`，必须在本机构建发布镜像并上传到服务器。
- `LOCAL_IMAGE_PLATFORM`：默认 `linux/amd64`，确保 Apple Silicon 等本机也构建服务器可运行镜像。
- `REMOTE_DOCKER_BUILD=1`：仅和 `DEPLOY_BUILD_MODE=remote` 同时设置时允许服务器兜底构建；日常发布不要使用。
- `DOCKER_BUILDKIT`：远端兜底构建开关，默认 `0`，避免缺少 buildx 时 Compose v2 的 BuildKit 构建异常变慢。
- `NPM_REGISTRY`：Docker 构建时传给 `npm ci` 的 registry，可在网络较慢时设置为内网或镜像源。
- 部署预检固定执行仓库版本化的 `npm run build`，不接受环境变量跳过或替换；门禁失败必须先修复再发布。

部署流程固定为：本机先跑完整生产编译、上传干净源码到 staging、优先复制生产 `.env`、在本机按 `linux/amd64` 构建带 release SHA 和完整生产 `VITE_*` 的镜像、上传镜像并在服务器 `docker load`、保存代码回滚点、切换正式目录、重启 `app` 并健康检查、校验并重启 Caddy，最后清理项目停止容器、dangling images、无用构建缓存、本次 staging 及过期 staging，并只保留最近的代码回滚目录及其 SHA 镜像。完整备份默认只由定时任务生成；新备份校验成功后按 `RETENTION_DAYS` 和 `BACKUP_KEEP_COUNT` 清理旧备份。脚本会优先使用 `docker compose` v2，缺失时才回退到 `docker-compose` v1。若切换后失败，脚本会把正式目录回滚到本次发布前的代码快照。

### 镜像构建与清理方案

当前默认方案是在本机构建发布镜像并上传到服务器。服务器只负责 `docker load`、备份、切换目录和重启服务，避免小规格实例在 `npm run build` 和 Docker 构建阶段出现 CPU、内存峰值。部署脚本已在成功发布后执行安全清理：

```bash
docker image prune -f
```

并按 `ROLLBACK_IMAGE_KEEP` 保留最近的 `app.prev-*` 目录及其 `.release.env` 引用的 `app_app:sha-*` 镜像，删除更旧的回滚目录、SHA 镜像、本次 staging 和超过 `DEPLOY_STAGING_RETENTION_MINUTES`（默认 1440 分钟）的 staging 残留。近期的其他 staging 可能属于并发发布，清理流程不会触碰。清理还会把所有运行中容器使用的镜像加入保护集合，不会删除数据库 volume。

若发布频率继续提高，可以改为 CI 构建镜像、服务器只拉取镜像。推荐流程是：CI 拉取 main、运行测试、构建并推送 `registry/app:<git-sha>`，服务器部署脚本只更新 `.env` 中的镜像 tag 后执行 `docker compose pull app && docker compose up -d app caddy`。这个方案能进一步减少本机依赖和上传时间，但需要维护镜像仓库、镜像 tag 回滚策略和 registry 登录凭据。

## 数据库迁移

数据库现在使用 `schema_migrations` 表记录版本。当前版本：

- `1 baseline_schema`：现有建表、补字段、默认数据和历史兼容逻辑。
- `2 backup_metadata_fields`：确保素材标签、语录标签、历史收藏和历史规则快照字段在已上线数据库中存在。
- `3 formal_tag_index`：创建 `tags` / `item_tags` 正式标签索引，并从已有素材、语录标签回填。
- `4 material_group_display_config`：为素材库补充展示配置字段。
- `5 complex_material_request_keys`：为复杂素材保存补充请求幂等字段和索引。
- `6 display_observations`：记录展示质量反馈和诊断观察。
- `7 import_task_schema`：创建导入任务、导入明细和导入审计表。
- `8 import_staging_assets`：为导入暂存图片和素材来源字段补充结构。
- `9 import_queue_controls`：为导入队列增加优先级、锁和心跳控制。
- `10 data_governance`：增加回收站软删除字段、操作日志、数据版本和媒体巡检报告。
- `11 scale_performance_indexes`：为分页列表和历史筛选补充索引。
- `12 random_item_stats`：记录素材随机命中次数、未中轮数和最近命中历史，用于公平策略。
- `13 thumbnail_cache_assets`：为素材、历史媒体和导入暂存图片补充缩略图缓存字段。
- `14 background_asset_library`：创建图片背景库表、缩略图字段和筛选排序索引。
- `15 material_source_meta_columns`：确保素材和素材图片保留导入来源元数据字段。
- `16 long_material_text_content`：把素材正文升级为 `LONGTEXT`，并为导入明细保留完整正文，列表预览仍单独限长。
- `17 quote_click_stats`：为语录增加点击次数和最后点击时间统计字段。
- `18 active_group_name_indexes`：让素材库和语录库名称只在未删除状态下保持唯一，避免回收站记录永久占用名称。
- `19 material_library_management`：为素材库归档、素材备注、收藏和置顶补充字段与索引。
- `20 tag_management`：为标签补充颜色、分组和自动打标签规则表。
- `21 memory_review_management`：为记忆复习计划补充卡片备注字段。
- `22 config_template_center`：创建配置模板表，用于统一保存随机、展示和导入模板。
- `23 search_fulltext_indexes`：为全局搜索补充素材、语录、历史、导入任务和标签相关索引。
- `24 analytics_reporting_indexes`：为统计报表按日期窗口、点击排行和随机命中排行补充组合索引。
- `25 background_asset_soft_delete`：补齐已升级背景库的软删除字段和索引，保证备份与回收站查询可用。
- `26 mutation_request_idempotency`：记录浏览器离线写入请求号和内容摘要，安全识别响应丢失后的重复提交。
- `27 material_library_categories`：为素材库增加可选大类、稳定排序字段和批量归类索引；删除大类只解除归类关系，不删除素材库或素材。
- `28 generation_source_scope`：为规则预设增加可迁移的生成范围快照，支持单素材库、整个大类与自定义组合在升级后继续恢复。
- `29 repair_duplicate_memory_reviews`：使用 MySQL 8 与 SQLite 通用的窗口排序规则收敛历史重复待复习节点，并修复曾被 SQLite 兼容层跳过的数据。
- `30 material_rich_content_display`：将旧素材库的显示配置升级到富文本版本；保留素材原文不变，并把旧的 3 万字符默认值迁移到 50 万字符。
- `31 material_category_hierarchy`：素材库大类升级为任意层级分类树；保留原分类为根节点，并允许不同父分类下使用同名子分类。
- `32 restore_sqlite_inline_indexes`：为 SQLite 形态补回曾被建表翻译剥除的全部内联 KEY 索引（约 50 个，实测关键查询 137 倍差距），并删除三个只有写放大没有查询收益的伪全文 B-tree 索引；MySQL 端索引已随建表存在，本迁移幂等登记版本。
- `33 persistent_automation_scheduler`：持久化自动化任务、运行状态和最近执行记录，使桌面与服务器共用同一套可恢复调度语义。
- `34 memory_push_subscriptions`：保存设备级 Web Push 订阅与提醒游标，用于服务端发送记忆复习提醒，不随业务备份跨设备复制。
- `35 memory_push_subscription_time_zone`：为每个 Web Push 订阅保存设备时区，避免多设备跨时区使用时互相覆盖提醒时间。
- `36 reliable_webhook_delivery`：持久化 Webhook 交付日志、事件类型与重试队列。
- `37 offline_entity_revisions`：为实体版本控制增加离线修订版本与冲突恢复字段。
- `38 smart_views`：保存跨模块智能视图与筛选规则配置。
- `39 material_custom_fields`：支持素材自定义字段架构与版本元数据。
- `40 full_object_version_metadata`：为全局版本历史扩充完整的对象版本与变更审计元数据。
- `41 atomic_memory_cards`：原子化记忆卡片与复习评估数据结构。
- `42 material_reading_workspace`：素材阅读工作区进度、标注与衍生学习项持久化。
- `43 learning_workspace`：学习工作区会话、复习卡片与导图数据表。
- `44 adaptive_learning_review_schedule`：自适应学习复习计划与间隔重复算法参数。
- `45 feedback_persistence`：持久化用户反馈与满意度评价。
- `46 material_relation_graph`：创建可配置的素材关系类型、双向关系索引、Neo4j 事务投影队列与投影状态，并把旧关系型自定义字段回填为通用关系边。
- `47 governance_retention_indexes`：补齐操作日志与数据版本的保留清理索引。
- `48 sqlite_full_text_search`：为 SQLite 素材、语录与历史记录建立 FTS5 外部内容索引及同步触发器。
- `49 feedback_training_intelligence`：扩展反馈训练教练、系统提醒、安静时段与敏感模式的跨设备偏好。
- `50 material_custom_field_query_index`：为素材自定义字段查询维护规范化索引，并支持既有数据安全回填。
- `51 feedback_watch_device_sessions`：持久化设备级 Apple Watch 会话、撤销状态与不含训练正文的同步健康摘要。
- `52 feedback_archive_atomic_import`：按传输 ID 暂存反馈归档分块，在最终分块到达后以同一事务完成恢复，避免大型归档产生半导入状态。
- `53 feedback_notification_delivery_ledger`：保存不含训练正文的反馈提醒送达、失败和退避状态，用订阅哈希与闭环键保证跨任务重试幂等。
- `54 cursor_pagination_indexes`：为素材、历史、引用与背景的稳定游标排序补齐组合索引，避免深页偏移扫描和重复排序。
- `55 feedback_adaptive_policy`：增加最小必要干预、熟练淡出与可审计研究留出设置，保持旧部署默认兼容。
- `56 feedback_research_governance`：增加自适应决策研究设计与实验性介入明确同意字段；默认关闭实验性介入。
- `57 shared_resource_change_events`：持久化轻量资源变更游标，使 LAN 与云端多实例能够同步精确失效事件，并按保留期自动清理。
- `58 lossless_material_source_artifacts`：新增不可变素材原始工件修订与导入暂存字段，保存正文 UTF-16 码元、剪贴板 MIME 片段及附件完整性清单。
- `59 backfill_material_source_artifacts`：为升级前已有素材建立不可变正文与附件基线，确保旧库也进入同一无损备份、校验和恢复链路。
- `60 workflow_launcher_instances`：新增工作流实例和首启入口偏好，场景安装在单一事务中创建素材库、示例素材、展示配置与可恢复配置快照。
- `61 hot_path_performance_indexes`：为记忆待复习排序和媒体文件引用检查补充 MySQL/SQLite 共用索引。
- `62 hybrid_model_search`：新增可重建检索文档、结构化分块、模型向量和索引状态投影；MySQL 全文索引改用内置 ngram parser，统一支持中文全文、模型向量、RRF 融合和 Cross-Encoder 重排。
- `63 random_stats_group_rounds`：用素材库轮次和条目最后命中轮次派生未命中次数，避免每次随机生成更新全部候选素材。
- `64 material_page_full_text_search`：新增由素材写入触发器维护的搜索投影；SQLite 使用 trigram FTS5，MySQL 使用 ngram FULLTEXT，普通搜索不再扫描全库或先写库同步索引。
- `65 named_timer_sessions`：保存具名计时器配置、运行会话和到时状态，支持桌面与浏览器共享恢复。
- `66 scoped_action_counters`：保存按作用域隔离的动作计数、展示设置和幂等增量请求。
- `67 explicit_timer_modes`：为倒计时、目标正向计时和无限计时保存明确模式，并按原有语义迁移历史记录。
- `68 timer_completion_and_feedback`：保存倒计时自动完成策略，以及声音、系统通知和振动提醒偏好。
- `69 local_automation_agents`：创建本机自动化的配方、设备、配对、计划、执行、任务与事件表；配对码、代理令牌和任务租约只落库 SHA-256 摘要，明文仅在签发时返回一次。
- `70 background_effect_bindings`：为背景图片增加点击特效的拍号与分镜绑定字段及取拍索引；绑定跟随资产，图片进回收站即自然失效。旧库缺 `background_assets` 时跳过，由建表路径带上这两列。
- `71 material_relation_learning_backfill`：为关系类型增加可配置的学习角色，并用主键游标把旧关系型自定义字段安全回填为通用边，兼容 MySQL。
- `72 feedback_prompt_after_generation_opt_in`：把已有安装的抽签后价值问卷改为选择加入，默认关闭；用户仍可在反馈中心打开。
- `73 repair_material_relation_learning_backfill`：在不改写已发布 v71 的前提下，对已有数据库重新执行有界、幂等的关系学习角色与关系边回填，并传播真实连接或权限错误。
- `74 category_sibling_unique_and_graph_lease`：MySQL 用 `parent_key` 生成列约束同级分类重名，并给图投影 outbox 增加 `owner_token` / `claim_revision`；已有同级重名时跳过唯一约束以免迁移失败。
- `75 original_library_files_and_preview_resources`：独立原文件表、完整相对路径资源表与可过期的预览处理租约；原文件按字节保存，素材随机候选与既有图片资产语义不变。
- `76 renewable_library_file_read_sessions`：数据库保存可续期的短期文件读取会话，资源地址保持稳定，HTML、音视频阅读不因票据续期重载；旧会话不进入备份，文件删除/恢复会清除旧授权。
- `77 shared_clipboard_state_and_batch_receipts`：保存共享工作区的剪贴板记录、草稿、选中会话与锁定素材库偏好；版本号和数据集 UUID 防止其他设备覆盖草稿，素材批量回执保证失败重试返回相同逐条结果。
- `78 persistent_clipboard_collector_devices_and_receipts`：新增持久设备凭据、限时配对、采集事件账本和上传回执；令牌仅授权当前工作区的采集端点，原始字节校验、批次事务与过期队列隔离防止漏收和历史复活。已发布 v77 原样保留，完整恢复轮换工作区并撤销旧设备。
- `79 immutable_simulated_competition_runs`：新增不可变模拟竞争快照、总分与排名摘要和唯一请求回执；完整备份保留有界对手样本与模型版本，恢复前校验结构与输入哈希。删除时清除成绩和对手资料，仅保留阻止旧请求复活的回执。
- `80 continuous_competition_cohorts`：新增固定对手群体、最新轮次指针和演化配置；下一轮与本轮修正通过版本条件更新仲裁，报告和事件原子保存，备份按请求标识重建跨轮引用。
- `81 indexed_competition_trend_projections`：按主键分批重建模拟竞争的小摘要与人物位置索引，支持截至指定报告的轮次去重、分页和固定对手历史读取；原快照不变，新增和删除同步更新索引，完整恢复按来源顺序和新 ID 重建派生关联。
- `82 named_action_counters`：为动作计数器追加独立名称，保留备注与计数作用域；旧客户端不传名称时保留既有值，跨窗口事件与完整备份同步此字段。
- `83 material_group_descriptions`：为素材库追加可选说明；新建、编辑、复制、对象版本与完整备份保留说明，缺省字段不覆盖既有内容，旧备份按空说明兼容。
- `84 history_sequence_projection`：为生成历史追加轻量命中序列；升级按主键和 4 MiB 预算分批从既有快照提取（单条超限独立处理），正文不回传应用。新历史、阅读标注与备份恢复在同事务内维护该列，报表按时间/主键每批 200 条读取，保留原最近 20,000 条历史上限。
- `84 history_sequence_projection`：为历史记录维护命中 ID 序列投影；升级时按主键和字节预算回填，保存及备份恢复时与正文同步写入，统计不再读取完整正文快照。
- `85 custom_field_full_text_and_schema_revision`：为自定义字段索引追加完整筛选值和字段定义哈希，保留原短列的排序与前缀索引。升级后旧索引按既有条数及字节预算重建；写入前锁定并复核字段定义，防止并发修改后旧索引重新生效。两项追加列均允许部分 DDL 完成后安全重试，不改写已发布迁移。
- `86 personal_knowledge_collections`：为 AI／应试个人扩展保存独立集合和 UUID 修订号；服务端同步采用乐观锁，支持完整备份，恢复时更新修订号以隔离旧编辑。`PERSONAL_KNOWLEDGE_MAX_BYTES` 可下调单集合字节预算（默认 24 MiB，同时受 HTTP 正文预算约束）。

- `87 optional_material_module_libraries`：为素材库追加可选父库与内容形式，旧库保持普通素材库；模块只允许一层，同父库内名称唯一，父库归档继承屏蔽模块，级联删除保留本轮标记以精确恢复。目录和生成仅使用有效父子关系，完整备份按稳定标识重建层级；SQLite 兼容迁移无损重建旧的表级全局名称约束。操作说明见[模块式素材库与逐层随机](material-module-libraries.md)。
- `88 complete_generation_preset_rule_snapshot`：规则预设增加完整随机规则快照，统一保存种子、权重、筛选、配额及排除条件；旧预设保留原有基础规则。备份恢复同步映射快照中的素材库、素材与分类引用。
- `89 transactional_reliable_random_sessions`：新增严格抽奖会话与完整历史账本；以会话行锁原子扣减名额、保存随机快照，提供可配置必中及只读重演。备份恢复校验并合并历史，不回退已确认轮次；配置与边界见 [严格抽奖说明](reliable-random.md)。
- `90 repair_category_sibling_unique`：为旧数据中同目录重名的分类追加序号并补齐同级唯一索引，保持分类 ID 和父子关系。
- `91 material_group_category_name_scope`：素材库名称按所在分类与父库共同约束，允许不同分类下的顶层库同名，同一父库内仍保持名称唯一。MySQL 使用虚拟生成列兼容分类外键的 `SET NULL`，先建立新唯一索引再移除旧索引；可安全重试，保留现有库、素材及其 ID。
- `92 transactional_material_catalog_totals`：MySQL 新建 `material_catalog_totals`，按素材库汇总未删除素材的条数、启用数与正文字节数。先安装插入、更新和删除触发器，再分批重算存量；中断后可重试。升级前校验完整备份和触发器权限。Compose 的短时 `db-init` 在业务进程启动前执行迁移，核对触发器与明细并修复缺失或不一致的汇总。自管 MySQL 需要先使用有建触发器权限的迁移账号完成这一步，避免给业务账号全局权限。恢复演练会拒绝汇总不一致或缺少触发器的 92 版备份。
- `93 repair_material_fulltext_writes` 调整素材汇总和搜索投影触发器，避免 MySQL 8.4 在重复键更新时漏写全文索引。首次升级按表原子替换素材及搜索投影的 ngram 索引，恢复存量检索。请在暂停写入的维护窗口执行，按数据量预留临时磁盘和建索引时间，Compose 可单独配置 `DB_INIT_QUERY_TIMEOUT_MS`（默认 600000 毫秒），直接运行初始化进程时使用 `DB_QUERY_TIMEOUT_MS`。中断后重试会跳过已替换的索引。
- 已登记 93 的库在建池时只核对汇总、搜索及随机统计结构。若报告结构缺损，请暂停写入、核实备份，在生产配置所在目录使用同一 Compose 项目运行 `docker compose run --rm --no-deps db-init`，完成后复核素材数量与搜索结果再恢复业务。初始化使用管理账号核对触发器定义账号、索引字段和 ngram 分词器，并按批核对投影正文和随机统计。已有命中记录保留，缺失的统计从恢复时所在库的当前轮次开始计数，无法推算缺失期间的历史轮次。恢复演练对 93 版本同时核对七个触发器、定义账号、汇总、全文索引和投影正文。
- 回退至 91 或 92 请使用新版发布或回滚脚本。脚本在迁移锁内核对目标与现有版本清单，仅撤销目标之后已知的 92、93 登记。保留汇总表、索引、触发器与业务数据。更早或不兼容的目标需要人工恢复预检。

剪贴板入口适用于 Windows、macOS 与 iPhone 浏览器，要求 HTTPS（localhost 除外）。点击右上角铃铛读取当前内容，受限浏览器可在窗口内主动粘贴；历史仅包含本软件收录的记录，Web 无法枚举操作系统历史或保证跨应用后台监听。前台自动检查默认关闭，仅在支持 `clipboardchange` 且读取权限已授权时启用。

当前访问门禁对应单数据库共享工作区，记录、草稿和库偏好沿用该隔离边界；不同设备连接同一工作区即可同步。IndexedDB 暂存网络失败的草稿，冲突时保留本机与服务端版本，不静默覆盖。`CLIPBOARD_MAX_RECORDS`、`CLIPBOARD_RETENTION_DAYS`、`CLIPBOARD_MAX_BYTES`、`CLIPBOARD_MAX_RECORD_BYTES` 设置服务端上限，窗口内可设置更小的保留范围；待保存、失败及选中记录受保护，超过容量会提示清理。完整数据库恢复会轮换剪贴板 UUID 并清空旧待保存队列和批次回执，防止旧设备自动写入恢复后的数据集。

后续新增表或字段时，不要直接把一次性升级逻辑散落在业务命令里，也不得改写已经发布的迁移；应只在 `server/runtime/schema.mjs` 追加新版本及稳定指纹，并保持迁移可重复执行或在失败后可安全重试。Node 会校验已有记录的版本、名称、指纹和实现哈希，未知或被改写的迁移会明确中止；`npm run check:backend-parity` 会同时校验迁移实现与文档登记。

## 可选 Neo4j 图引擎

日常桌面和中小规模部署不需要安装 Neo4j。关系写入、入链/出链、局部图和最短路径都有 SQL 实现；Neo4j 只在关系规模很大、需要更深图遍历时作为查询加速层。

启用前在 `.env` 设置强密码；Compose 不提供默认密码，未配置时新图数据库将拒绝启动。已有 `neo4j-data` 卷的认证信息不随此环境变量改变，如曾使用旧默认值，须登录 Neo4j 修改密码并同步 `.env`：

```bash
RTS_GRAPH_ENGINE=neo4j
NEO4J_PASSWORD=<strong-password>
```

然后启动图 profile 和应用：

```bash
docker compose --profile graph up -d neo4j app
```

应用会通过事务内 outbox 在关系保存后异步更新 Neo4j。Neo4j 不可达时，界面自动回退 SQL，关系写入不会失败；恢复连接后失败事件按指数退避继续处理。首次启用、SQL 备份恢复或投影异常时，可在素材详情的“关系 → 关系类型与图引擎”中查看状态并点击“重建投影”。

备份仍以 MySQL/SQLite 和应用 ZIP 为准，不需要备份 Neo4j 才能恢复业务数据。如需缩短超大图灾后重建时间，可另行备份 `neo4j-data` volume，但不得用它替代 SQL 备份。

## 素材关联建议与图谱维护

在素材详情的“关系 → 关联建议”中查看根据标题、正文关键词和标签匹配的资料及理由，可限定候选素材库。选择候选后，确认关系类型、方向和备注，再点击“确认建立关系”；读取建议、查看资料或跳过候选均不会创建关系。保存复用已有关系事务、重复关系检查、操作日志与图谱更新，无需配置外部模型或 Neo4j。

图谱工作台中的“图谱维护”可按素材库分页检查孤立资料；孤立判定会考虑连接到其他素材库的有效关系。检查缺少前置关系时，先选择启用的非对称关系类型以及前置资料所在方向。此结果表示“没有建立所选关系”，属于人工待检查项：正常的起始资料也可能出现在结果中，不代表正文一定缺失。可打开资料查看内容与关联建议，再决定是否补充关系。

推荐通过已有全文和标签索引召回，并以有界近期资料补充候选；不下载模型，不把全部正文载入内存。`RELATION_SUGGESTION_CANDIDATE_LIMIT` 控制每路候选上限（默认 240，范围 40–1000），`RELATION_SUGGESTION_TEXT_LIMIT` 控制每条正文参与分析的字符数（默认 6000，范围 500–20000）。达到候选上限时界面会提示缩小素材库范围；没有建议不等于全库没有相关资料，长正文未参与分析的部分也可能包含关联线索。Docker Compose 已透传这两个配置，修改后重启应用生效。

两个查询命令 `load_material_relation_suggestions`、`load_material_relation_health` 允许只读访问；确认建关系仍遵循原有写入权限。新增功能复用已有数据和索引，没有新增数据库迁移，备份与恢复仍沿用现有素材、标签及关系协议。

## 部署后验证

```bash
docker compose ps
curl -fsS http://<服务器公网IP>/api/health
```

公开健康检查只返回 `ok`、服务名和检查时间。登录后可以在应用 MySQL 页查看“服务器运维”状态，包括数据库、磁盘、备份和告警详情；若用户看到错误提示中的请求 ID，可用该 ID 到服务器日志中定位。