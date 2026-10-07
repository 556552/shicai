# 素材库原文件保存与预览

素材库同时包含原有的「素材」和独立的「文件」。文件按 `group_id` 关联素材库，`library_files` 与 `library_file_resources` 保存原件、相对目录、内容哈希及预览状态；原有 `material_items` 的四种类型不变。保存文件不会自动增加随机候选、复习卡片或生成历史。需要文本或图文素材时，再显式执行解析导入。

## 使用入口

打开素材库内容，在原有「按行添加」「复杂素材」旁选择「文件保存」。可直接上传或拖入任意文件；Markdown 有本地依赖时，选择整个目录并指定主文档，或上传包含主文档及资源的 ZIP。点击文件名称进入查看器，左侧完整文档目录和原目录资源均可展开、定位和查看。

要保留本地软件的具体排版，在查看器选择「添加 PDF / HTML 查看快照」，并使用「添加资源目录」补齐 HTML 依赖。文件列表支持搜索、移动、回收与恢复；上传文件本身不会改变原有素材抽取结果。

## 原件与预览

上传接受任意文件类型；在线预览按类型提供能力，不认识的格式仍可保存和下载。原文件字节不会为了预览而改写。Markdown 的正文、图片链接、附件路径保持在原件中；资源包中的依赖另存为资源条目，保留中文路径和完整目录。外链归档产生独立快照与链接映射，失败的信息由预览状态呈现，原件保存不依赖外部网站持续在线。

PDF 按页读取与渲染，文字可选择，并显示全部原生书签层级；没有书签的 PDF 保留按页浏览，不虚构章节。Office 文件通过独立转换任务产生 PDF，DOCX 也可提供阅读快照。DOCX 的源标题 1–9 级全部保留；转换 PDF 没有书签时，选择源标题可跳到阅读副本。转换过程有并发、队列及超时上限，失败可重试且不删除原件。查看器与样式按需加载，列表只传元数据与分页信息，不把原件或全部页面图片塞进列表 JSON。大文件上传、下载和 ZIP 备份使用二进制流；通用 JSON、旧图片上传的限制不会因此放宽。

文件及依赖读取须校验所属文件、素材库和访问身份。素材库软删除后，原件和预览不再可读；恢复素材库后关联文件恢复可用。HTML 快照使用隔离预览，相对 CSS、图片、字体和媒体继续使用所属文件的短期读取票据。要和本地 Word / Markdown 完全保持同一排版，可附加本地软件导出的 PDF 或 HTML 及配套资源快照；自动转换受字体和排版引擎影响，不能承诺与所有本地软件逐像素相同。文件预览地址不提供无权限的公开共享。

## 复制、合并与回收

复制素材库会复制文件条目和完整依赖清单，两个库共享不可变的物理原件；删除其中一个条目不会删除另一个条目的文件。复制使用源文件和资源的当前读行锁，与资源替换对齐，避免旧一致性快照在回收后生成缺件的副本。合并素材库会移动有效文件的归属及其依赖。文件及素材库软删除保留物理内容，回收保护期间不释放它们。

资源和预览替换后的旧路径采用提交后回收。被备份租约暂时挡住或遇到清理错误的候选会原子写入 `APP_DATA_DIR/tmp/library-file-gc` 的小批私有 JSON；后台借新数据库连接有界重试，进程重启后继续，成功重查引用后删除标记。完整备份释放租约时也会处理少量积压候选。队列只保存路径，原件不进入内存；标记异常会隔离保留并记录日志，标记写入失败时保留原件而不是冒险删除。

永久清理由回收保留策略控制：先采集候选路径、提交数据库删除，再从 `library_files.file_path`、`library_files.preview_path` 和 `library_file_resources.file_path` 检查所有剩余引用，最终没有引用才可删除。生产备份脚本在服务静止期间执行该步骤；新 `cloud-safe-delete-library-files.sh` 只允许删除 `uploads/library-files` 内的普通文件，拒绝符号链接、目录穿越与越界真实路径。旧图片清理入口仍只负责 `uploads/materials`。

## 备份与恢复

完整 ZIP 备份版本为 14，JSON 备份版本为 12；两者使用版本为 1 的 `libraryFiles` 清单。文件清单包含库归属、原件、依赖、目录、哈希、预览和软删除状态。ZIP 中任意二进制使用独立 `library-files/<sha256>.bin` 路径，按内容去重，不经过图片解码器。

ZIP 导出先校验文件大小和 SHA-256，再以有界流读取写入 ZIP。ZIP 文件恢复同时验证目录、条目大小、CRC 与 SHA-256；所有原件和依赖完成校验、暂存后才开始替换数据库事务。恢复过程重建库和文件外键，不使用备份中的旧数据库 ID 直接关联。事务失败清除本次新写文件；事务成功后只清理没有任何剩余引用的旧路径。完整备份在快照开始前取得独立物理文件租约，保持到全部二进制读取完成；最终 GC 非阻塞尝试同一租约，备份期间保留退休路径并加入持久重试队列，上传与转换仍可继续。损坏的文件清单不能先清空现有文件。

旧版备份没有 `libraryFiles` 时保留目标库已有文件，包括回收中的文件及其所属库；恢复将按库名重新关联，没有匹配的库则保留一个对应库。选择不包含原件的备份时，`includesFiles: false` 也使用同样的保留策略，避免只有元数据的备份覆盖并丢失原件。完整文件备份包括软删除条目，使回收保护范围内的文件也可以还原。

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
| `LIBRARY_FILE_TEXT_MAX_BYTES` | 8 MiB | 文本阅读处理上限 |
| `LIBRARY_FILE_PREVIEW_CONCURRENCY` | 1 | 后台转换并发 |
| `LIBRARY_FILE_PREVIEW_QUEUE_LIMIT` | 100 | 预览任务队列上限 |
| `LIBRARY_FILE_PREVIEW_POLL_MS` | 5000 | 待处理及过期任务租约重拾间隔 |
| `LIBRARY_FILE_CONVERSION_TIMEOUT_MS` | 120000 | 单次转换期限 |
| `LIBRARY_FILE_OFFICE_EXECUTABLE` | `soffice` | Office 转换可执行程序 |
| `LIBRARY_FILE_ARCHIVE_EXTERNAL` | 1 | 是否归档 Markdown 外链资源 |
| `LIBRARY_FILE_EXTERNAL_MAX_BYTES` | 10 MiB | 单个外链资源上限 |
| `LIBRARY_FILE_EXTERNAL_TIMEOUT_MS` | 15000 | 外链下载期限 |
| `LIBRARY_FILE_GC_BATCH_SIZE` | 200 | 单个延迟回收标记的最大路径数，最多 1000 |
| `LIBRARY_FILE_GC_BATCHES_PER_RUN` | 10 | 每次最多处理的回收批数，最多 100 |
| `LIBRARY_FILE_GC_RETRY_MS` | 5000 | 延迟回收重试间隔 |

上传限额与备份限额分别治理：`MAX_BACKUP_ASSET_BYTES` 默认 128 MiB，控制所有备份原件和媒体的合计大小；`MAX_ZIP_ENTRY_BYTES` 默认随该值，`MAX_ZIP_RESTORE_BYTES` 默认至少 160 MiB。部署需要保存和备份更大的文件时，须一起调整这三项，并确认磁盘水位和资源包预算。不提高预算的超限备份会返回明确错误，不静默遗漏原件。

Web 与 Tauri 共享 Node 命令及文件读取协议；Tauri 下载通过已安装的 shell 插件交给系统浏览器流式保存，原生边界只接受 HTTP(S)、无用户凭据、属于文件路由且同时含单个非空短期 ticket 与 download=1 的地址，文件内容不拉入 JavaScript 内存；Apple 原生素材页增加「文件保存」，复用同一文件协议，支持原件上传、回收恢复、移动及补充资源。PDF 使用 PDFKit 及完整书签目录，其他原件使用系统 Quick Look；Markdown 提供基础原文阅读及完整标题定位，本地排版一致的原生阅读优先附加 PDF 快照。新增命令必须进入生成的命令表和 Apple 合同。PWA 现有离线 JSON 快照不是任意文件缓存；大文件离线必须由独立缓存策略管理，不能放进原有文本编辑队列。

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

实际 Vite/Playwright 检查覆盖原文件上传字节、Markdown H1–H6 全层级与资源路径、PDF 完整书签/翻页/可选文字、HTML 快照隔离、回收恢复移动和手机完整目录；无需完整构建。

`library-file-http.test.mjs` 仅在显式设置 `MYSQL_TEST_PORT` 时启动专属 MySQL 服务测试环境（同样支持 `MYSQL_TEST_PASSWORD`），默认跳过。它验证真实 HTTP 鉴权、Origin、流式上传、并发请求幂等、MD 原始字节与目录、资源票据、Range/HEAD、中文 ZIP 与空目录、HTML 沙箱、Office 失败与 DOCX 阅读回退，以及回收恢复后原有素材生成保持一致。