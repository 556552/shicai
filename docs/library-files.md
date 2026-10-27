# 素材库原文件保存与预览

素材库同时包含原有的「素材」和独立的「文件」。文件按 `group_id` 关联素材库，`library_files` 与 `library_file_resources` 保存原件、相对目录、内容哈希及预览状态；原有 `material_items` 的四种类型不变。保存文件不会自动增加随机候选、复习卡片或生成历史。需要文本或图文素材时，再显式执行解析导入。

## 使用入口

打开素材库内容，在原有「按行添加」「复杂素材」旁选择「文件保存」。可直接上传或拖入任意文件；Markdown 有本地依赖时，选择整个目录并指定主文档，或上传包含主文档及资源的 ZIP。点击文件名称进入查看器，左侧完整文档目录和原目录资源均可展开、定位和查看。Markdown 目录使用共享 AST，包含引用块、列表中的标题；同路径不同角色的资源按资源 ID 区分。目录选择和拖放遍历保存完整目录清单及空目录，通过独立 JSON 命令提交，避免将中文大清单放入 HTTP header。仅支持 `webkitdirectory` 的旧浏览器无法取得空目录，应使用 ZIP 包保留空目录。正文中的包内 Markdown 链接在查看器内打开。

要保留本地软件的具体排版，在查看器选择「添加 PDF / HTML 查看快照」，并使用「添加资源目录」补齐 HTML 依赖。文件列表支持名称/路径搜索、移动、回收与恢复；上传文件本身不会改变原有素材抽取结果。

## 原件与预览

上传接受任意文件类型；在线预览按类型提供能力，不认识的格式仍可保存和下载。原文件字节不会为了预览而改写。Markdown 的正文、图片链接、附件路径保持在原件中；资源包中的依赖另存为资源条目，保留中文路径和完整目录。外链归档扫描包内各 Markdown、HTML 和 CSS，按最终唯一资源集合计算预算；缓存 CSS 重试会继续发现字体等缺失依赖。归档产生独立快照与链接映射，失败的信息由预览状态呈现，原件保存不依赖外部网站持续在线。

PDF 按页读取与渲染，文字可选择，并显示全部原生书签层级；没有书签的 PDF 保留按页浏览，不虚构章节。Office 文件通过独立转换任务产生 PDF，DOCX 也可提供阅读快照。DOCX 的源标题 1–9 级全部保留；转换 PDF 没有书签时，选择源标题可跳到阅读副本。转换过程有并发、队列及超时上限，失败可重试且不删除原件。查看器与样式按需加载，列表只传元数据与分页信息，不把原件或全部页面图片塞进列表 JSON。大文件上传、下载和 ZIP 备份使用二进制流；通用 JSON、旧图片上传的限制不会因此放宽。

文件及依赖读取须校验所属文件、素材库和访问身份。素材库软删除后，原件和预览不再可读；恢复素材库后关联文件恢复可用。HTML 快照使用隔离预览，HTML/CSS 使用语法解析器处理合法属性及路径引用。相对 CSS、图片、字体和媒体使用所属文件的短期读取会话；数据库迁移 76 保存令牌哈希、文件归属与到期时间，客户端在到期前通过认证详情请求延长同一会话，保持 URL 稳定以保留滚动和播放位置。后台标签恢复时，认证请求可续期同一过期令牌；单独 GET 不延长授权。会话不进入备份，完整文件恢复及永久删除会撤销旧会话。旧签名票据使用 `LIBRARY_FILE_PREVIEW_SECRET` 或数据目录中的持久密钥；跨实例需配置相同密钥或共享该目录，常规登录仍按部署会话策略配置。要和本地 Word / Markdown 完全保持同一排版，可附加本地软件导出的 PDF 或 HTML 及配套资源快照；自动转换受字体和排版引擎影响，不能承诺与所有本地软件逐像素相同。文件预览地址不提供无权限的公开共享。

## 复制、合并与回收

复制素材库会复制文件条目和完整依赖清单，两个库共享不可变的物理原件；删除其中一个条目不会删除另一个条目的文件。复制使用源文件和资源的当前读行锁，与资源替换对齐，避免旧一致性快照在回收后生成缺件的副本。合并素材库会移动有效文件的归属及其依赖。文件及素材库软删除保留物理内容，回收保护期间不释放它们。

资源和预览替换后的旧路径采用提交后回收。被备份租约暂时挡住或遇到清理错误的候选会原子写入 `APP_DATA_DIR/tmp/library-file-gc` 的小批私有 JSON；后台借新数据库连接有界重试，进程重启后继续，成功重查引用后删除标记。另有带年龄保护的有界扫描，发现上传落盘后入库前中断等未登记孤儿，并清理过龄上传/转换暂存文件；扫描拒绝符号链接，并在删除前重新取得备份保护和核对全部引用。完整备份释放租约时也会处理少量积压候选。队列只保存路径，原件不进入内存；标记异常会隔离保留并记录日志，标记写入失败时保留原件而不是冒险删除。

永久清理由回收保留策略控制：先采集候选路径、提交数据库删除，再从 `library_files.file_path`、`library_files.preview_path` 和 `library_file_resources.file_path` 检查所有剩余引用，最终没有引用才可删除。生产备份脚本先完成有效备份和传输校验，随后再次短暂停止 Compose 内全部 app 实例执行清理，再恢复服务。跨主机共享数据库时，维护策略必须停掉所有写入实例；新 `cloud-safe-delete-library-files.sh` 只允许删除 `uploads/library-files` 内的普通文件，拒绝符号链接、目录穿越与越界真实路径。旧图片清理入口仍只负责 `uploads/materials`。

## 备份与恢复

完整 ZIP 备份版本为 14，JSON 备份版本为 12；两者使用版本为 1 的 `libraryFiles` 清单。文件清单包含库归属、原件、依赖、目录、哈希、预览和软删除状态。ZIP 中任意二进制使用独立 `library-files/<sha256>.bin` 路径，按内容去重，不经过图片解码器。

ZIP 导出先校验文件大小和 SHA-256，再以有界流读取写入 ZIP。ZIP 文件恢复同时验证目录、条目大小、CRC 与 SHA-256；所有原件和依赖完成校验、暂存后才开始替换数据库事务。恢复过程重建库和文件外键，不使用备份中的旧数据库 ID 直接关联。事务失败清除本次新写文件；事务成功后只清理没有任何剩余引用的旧路径。完整备份在快照开始前取得独立物理文件租约，保持到全部二进制读取完成；最终 GC 非阻塞尝试同一租约，备份期间保留退休路径并加入持久重试队列，上传与转换仍可继续。损坏的文件清单不能先清空现有文件。预览二进制必须对应本文件的合法资源；恢复同时校验单原件、资源数、目录数、展开预算、逻辑配额及磁盘余量，超限在替换事务前拒绝。已有文件的完整目录与资源读取不按后来降低的写入限额截断。

旧版备份没有 `libraryFiles` 时保留目标库已有文件，包括回收中的文件及其所属库；恢复将按库名重新关联，没有匹配的库则保留一个对应库。保留文件与备份库使用独立映射空间，不按旧 ID 碰撞重新关联；同名但回收状态不同的库分别保留。选择不包含原件的备份时，`includesFiles: false` 也使用同样的保留策略，避免只有元数据的备份覆盖并丢失原件。完整文件备份包括软删除条目，使回收保护范围内的文件也可以还原。

服务器完整备份仍同时打包 SQL 与整个 `server-data`，新表和 `uploads/library-files` 已在同一归档范围。JSON 备份只适合小文件，较大集合应使用 ZIP。

## 配置边界

部署通过环境变量配置，路径统一置于 `APP_DATA_DIR`。文件名或客户项目名称不用于固定业务规则。

| 配置 | 默认值 | 用途 |
|---|---:|---|
| `LIBRARY_FILE_MAX_BYTES` | 256 MiB | 单次原文件上限 |
| `LIBRARY_FILE_QUOTA_BYTES` | 0 | 文件域存储配额，0 表示不额外限额 |
| `LIBRARY_FILE_DISK_WATERMARK_BYTES` | 512 MiB | 磁盘安全余量 |
| `LIBRARY_FILE_BUNDLE_MAX_BYTES` | 512 MiB | 资源包展开上限 |
| `LIBRARY_FILE_MAX_RESOURCES` | 5000 | 单文件依赖数上限 |
| `LIBRARY_FILE_TEXT_MAX_BYTES` | 8 MiB | 服务端及客户端统一文本阅读预算，超限仍可下载原件 |
| `LIBRARY_FILE_TEXT_ENCODING` | `utf-8` | 无 BOM 文本的解码编码；UTF-8/UTF-16 BOM 自动识别 |
| `LIBRARY_FILE_ZIP_ENCODING` | `gbk` | 无 UTF-8 标记、无有效 Unicode Path extra 的 ZIP 旧编码回退 |
| `LIBRARY_FILE_MAX_DIRECTORIES` | 5000 | 单文件完整目录清单上限 |
| `LIBRARY_FILE_READ_SESSION_TTL_MS` | 900000 | 可续期的短期读取会话期限 |
| `LIBRARY_FILE_READ_SESSION_LIMIT` | 10000 | 读取会话全局数量上限 |
| `LIBRARY_FILE_READ_SESSIONS_PER_FILE` | 64 | 每文件读取会话数量上限 |
| `LIBRARY_FILE_PREVIEW_SECRET` | 留空 | 旧签名票据共享密钥；留空使用数据目录中的私有持久密钥 |
| `LIBRARY_FILE_PREVIEW_CONCURRENCY` | 1 | 后台转换并发 |
| `LIBRARY_FILE_PREVIEW_QUEUE_LIMIT` | 100 | 预览任务队列上限 |
| `LIBRARY_FILE_PREVIEW_POLL_MS` | 5000 | 待处理及过期任务租约重拾间隔 |
| `LIBRARY_FILE_CONVERSION_TIMEOUT_MS` | 120000 | 单次转换期限 |
| `LIBRARY_FILE_OFFICE_EXECUTABLE` | `soffice` | Office 转换可执行程序 |
| `LIBRARY_FILE_ARCHIVE_EXTERNAL` | 1 | 是否归档 Markdown 外链资源 |
| `LIBRARY_FILE_EXTERNAL_MAX_BYTES` | 10 MiB | 单个外链资源上限 |
| `LIBRARY_FILE_EXTERNAL_TIMEOUT_MS` | 15000 | 外链下载期限 |
| `LIBRARY_FILE_EXTERNAL_ARCHIVE_TIMEOUT_MS` | 30000 | 单次预览外链归档总期限；超时保留已完成资源并允许重试 |
| `LIBRARY_FILE_EXTERNAL_CONCURRENCY` | 4 | 单次预览并行下载外链数（1–8） |
| `LIBRARY_FILE_GC_BATCH_SIZE` | 200 | 单个延迟回收标记的最大路径数，最多 1000 |
| `LIBRARY_FILE_GC_BATCHES_PER_RUN` | 10 | 每次最多处理的回收批数，最多 100 |
| `LIBRARY_FILE_GC_RETRY_MS` | 5000 | 延迟回收重试间隔 |
| `LIBRARY_FILE_GC_SCAN_BATCH_SIZE` | 200 | 单轮孤儿扫描目录/对象数量上限 |
| `LIBRARY_FILE_GC_SCAN_INTERVAL_MS` | 60000 | 孤儿扫描间隔 |
| `LIBRARY_FILE_GC_ORPHAN_GRACE_MS` | 86400000 | 孤儿最小年龄，且不得短于转换期限加安全余量 |

上传限额与备份限额分别治理：`LIBRARY_FILE_BACKUP_MAX_BYTES` 默认 1 GiB，独立控制 ZIP 内的文件原件及依赖；`MAX_BACKUP_ASSET_BYTES` 默认 128 MiB，继续只控制原有媒体。未显式配置时，`MAX_ZIP_ENTRY_BYTES` 取两者较大值，`MAX_ZIP_RESTORE_BYTES` 取文件预算、媒体预算与 `MAX_JSON_BODY_BYTES` 之和。Web 和 Apple 从服务端能力接口获取实际恢复预算，大 ZIP 直接从 File/文件 URL 流式上传；JSON 保持原有较小预算，Tauri 保持其原有有界恢复入口。显式预算优先，超限返回明确错误，不静默遗漏原件。较大的产品部署仍须按总量配置备份预算、磁盘水位和保留策略。

Web 与 Tauri 共享 Node 命令及文件读取协议；Tauri 下载通过已安装的 shell 插件交给系统浏览器流式保存，原生边界只接受 HTTP(S)、无用户凭据、属于文件路由且同时含单个非空短期 ticket 与 download=1 的地址，文件内容不拉入 JavaScript 内存；Apple 原生素材页增加「文件保存」，复用同一文件协议，支持原件上传、回收恢复、移动及补充资源。PDF 使用 PDFKit 及完整书签目录，其他原件使用系统 Quick Look；Markdown/文本采用服务端结构化正文与 SwiftUI 原生块级查看，支持标题、表格、列表、引用、代码、图文及受控附件；Word 没有 PDF 书签时使用完整源标题 1–9 级，点击切换并定位阅读副本。公式原生阅读保留完整公式源码；需要与本地软件一致的具体版式时使用 PDF 快照。原生 HTML 查看下载经过服务端清洗的 HTML 与所有配套依赖，保持原相对层级及空目录，放入私有临时目录交给系统查看，关闭后清理。原件下载仍保留原始字节。新增命令必须进入生成的命令表和 Apple 合同。PWA 现有离线 JSON 快照不是任意文件缓存；大文件离线必须由独立缓存策略管理，不能放进原有文本编辑队列。

## 最小验证

只运行相关模块的语法检查、前端预编译和有意义的回归，不反复进行完整构建：

```sh
node --check server/runtime/library-file-backup.mjs
node --check server/runtime/backup-zip.mjs
node --test server/runtime/library-file-backup.test.mjs server/runtime/library-file-lifecycle.test.mjs server/runtime/library-file-gc.test.mjs
npm run check:mysql-sql
npx tsc --noEmit -p tsconfig.app.json
```

`library-file-lifecycle.test.mjs` 默认用内存 SQLite 验证往返和引用关系；设置 `MYSQL_TEST_PORT`（可选 `MYSQL_TEST_PASSWORD`）时，它会创建并销毁专属 MySQL 测试数据库，验证生产方言。不得把该端口指向业务数据库。关键回归涵盖任意二进制与中文 Markdown 依赖、库复制/合并、当前读锁与共享引用清理、旧版备份保护、非法清单不破坏现有数据，以及跨进程备份占锁后的持久候选自动排空。`library-file-gc.test.mjs` 还验证没有再次上传时，忙租约释放后的有界定时重试能自动完成回收。

## 文件查看界面与样式预算

文件面板和查看器使用已有 Native 控件、完整层级目录、Markdown 渐进渲染与 PDF.js，均按需加载。独立的 `apple-library-files.css` 包含 331 条声明，负责上传队列、资源目录、单页 PDF 文字层与窄屏查看布局；样式门禁单独约束该功能域，原设计系统 19,061 条声明、118,000 gzip 字节与 40 个固定色预算保持不变。颜色、间距、字号、字重、圆角和行距沿用现有令牌。唯一字号例外限定为 PDF.js 文字层的精确页面坐标公式，确保复制选择的文字位置与画布一致。

实际 Vite/Playwright 检查覆盖原文件上传字节、Markdown H1–H6 全层级及引用/列表标题、特殊字符路径、PDF 书签刷新/翻页/可选文字、HTML 隔离与媒体续期、完整目录和多文档跳转、分页状态、真实解析入口及恢复预算；无需完整构建。Apple 局部 Swift 测试覆盖目录清单、表格锚点、HTML 配套资源和分块备份取消；各平台系统 Quick Look、真实 iOS/iPadOS UI 和生产转换字体仍需目标环境验收。

`library-file-http.test.mjs` 仅在显式设置 `MYSQL_TEST_PORT` 时启动专属 MySQL 服务测试环境（同样支持 `MYSQL_TEST_PASSWORD`），默认跳过。它验证真实 HTTP 鉴权、Origin、流式上传、并发请求幂等、MD 原始字节与目录、资源票据、Range/HEAD、中文 ZIP 与空目录、HTML 沙箱、Office 失败与 DOCX 阅读回退，以及回收恢复后原有素材生成保持一致。

本轮修复对照与验收边界见 [2026-10-07 修复说明](library-file-repair-20261007.md)。

完整前端点击检查、真实 MySQL 验收与后续阅读器修复见 [2026-10-10 点击验收记录](library-file-click-test-20261010.md)。
