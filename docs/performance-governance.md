# 性能治理

> 性能是本项目的核心指标。这份文档记录**已经踩过的坑**、**当前的预算余量**，以及**改动性能相关代码时的验证方法**。
> 接手的人（包括 AI 助手）在动展示链路、素材写入、样式聚合、导入解析之前请先读这里。

---

## 一、先看余量：现在几乎没有腾挪空间

跑 `npm run build` 后用 `node scripts/check-performance-budget.mjs` 可得实测值。截至最近一次测量：

| 指标 | 实测 / 预算 | 占用 |
|------|------------|------|
| 业务首屏 JS | 1,155,220 / 1,160,000 | **99.6%（剩 4,780 字节）** |
| 业务首屏 JS gzip | 362,611 / 365,000 | **99.3%（剩 2,389 字节）** |
| 业务首屏 CSS gzip | 42,644 / 49,000 | 87.0% |
| 业务首屏总 gzip | 405,255 / 412,000 | 98.4% |
| 产物总大小（含 PDF 运行时） | 17,987,436 / 18,150,000 | **99.1%（剩 162,564 字节）** |
| 登录壳请求数 | 4 / 4 | 100% |
| 业务首屏请求数 | 20 / 20 | 100% |

2026-10-10 发布预检实测：新增文件保存与预览功能后的产物总大小为 18,184,835 字节。
经维护者确认，仅将含 PDF 运行时的总产物预算由 18,150,000 调整为 18,250,000 字节（增加约 0.55%）。
目标 linux/amd64 发布镜像进一步实测：业务首屏 JS 为 1,205,737 字节，总大小为 1,483,694 字节，
总 gzip 为 421,695 字节，较维护机原生构建略大。按此次预算调整授权，将对应上限分别改为
1,210,000、1,490,000、424,000 字节，各增加不到 1%；登录壳、首屏 CSS、JS gzip、请求数、
单产物及其他预算不变。上表保留历史测量，后续以目标发布镜像构建报告为准。

2026-10-11 剪贴板功能发布预检：维护机原生构建的首屏请求由 20 增至 24。将已在首屏使用的
剪贴板图片、文本规范化、来源工件和字段导入工具并入现有 app-shared，未改业务实现或加载大型懒模块。
同机 A/B 实测请求恢复到 20，首屏 JS 从 1,215,251 降到 1,214,324 字节，JS gzip 从 384,078
降到 382,517 字节，总产物从 18,290,470 降到 18,289,034 字节。
沿用维护者确认的预算校准方式，为新增功能及已观察到的目标架构差异保留小幅余量：首屏 JS 上限
1,230,000、JS gzip 390,000、首屏总大小 1,510,000、总 gzip 434,000、总产物 18,400,000 字节，
分别比前值增加约 1.65%、2.63%、1.34%、2.36%、0.82%。登录壳、CSS、请求数、单文件及其他门禁不变。

2026-10-14 配色与图标功能发布预检：提交 24600b9 的维护机原生构建首屏 JS 为 1,223,328 字节、
总大小 1,501,760 字节；带生产构建参数的 linux/amd64 镜像分别为 1,233,731 和 1,512,163 字节，
超出原预算 3,731 和 2,163 字节。经维护者明确确认，仅将这两项上限校准为 1,235,000 和
1,515,000 字节，分别增加约 0.41% 和 0.33%；gzip、请求数、总产物和其他门禁保持不变。
未采用的 A/B 方案：esbuild 压缩使维护机首屏 JS 增至 1,236,678 字节、gzip 增至 396,461 字节；
按静态依赖区分图标分组没有减少首屏体积。没有为通过预检保留这些构建改动或移除功能。

2026-10-18 背景引擎发布预检：结果视图超过物理行数门禁 8 行，将原有三项布局判断原样移入
`resultGridLayout.ts`，不调整结构预算。新增离线队列、加载器与延迟组件被拆成首屏小请求，
将这些已必需模块及保存结果工具并入现有 app-shared，保留实际写入、序列编辑器与背景引擎的懒加载。
维护机同机 A/B：首屏请求 23→20，JS 1,223,951→1,223,041 字节、gzip 387,563→386,297 字节，
总产物 18,405,999→18,404,563 字节、assets 15,051,311→15,049,875 字节。
新版动态背景分包实测约 46.6KB；经维护者明确确认，仅将背景分包上限由 40KB 调整为 50KB、
总产物由 18,400,000 调整为 18,500,000 字节、assets 由 15,000,000 调整为 15,100,000 字节。
首屏 JS、gzip、CSS、请求数及其余预算保持不变；不为通过门禁拆空包、移除功能或跳过目标架构构建。

2026-10-24 模拟排行榜发布预检：首屏刷新钩子被拆为新增共享分包。将已在首屏使用的
`useServerChangeRefresh` 并入现有 app-shared，未改业务逻辑或排行榜的按需加载边界。
维护机同机 A/B：首屏请求 21→20，JS 1,228,072→1,227,750 字节、gzip 387,970→387,651 字节；
总产物 18,487,972→18,487,631 字节、assets 15,133,284→15,132,943 字节。
assets 仍超过原有 15,100,000 字节上限；经维护者明确确认，仅将 assets 上限校准为
15,200,000 字节（增加约 0.66%），其他预算不变。继续执行维护机与目标架构的完整生产编译门禁。

**这意味着：任何进入首屏的新增模块都可能直接撞破预算。** 业务首屏 JS 与 gzip 都只剩几 KB，
登录壳和业务首屏请求数已经顶格；新增样式也会继续挤占只剩约 7KB 的首屏总 gzip 余量。
加东西之前先想清楚它是否必须在首屏，而不是等构建失败再回头拆。

`apple-action-counter.css` 与 `apple-feedback-base.css` 已按打印样式的路子移出首屏，
由各自 styleLoader 懒加载，契约测试锁着，不要加回 `apple-system.css`。

打印样式由 `src/modules/printStyleLoader.ts` 作为独立 chunk 懒加载。这里有个容易踩的细节——
浏览器原生 ⌘P 不会等你的动态 import，所以它由展示区域在**空闲时预热**，
应用自己的打印入口再 `await` 一次加载，两条路径都不会出现无样式打印。

---

## 二、两道门禁的分工

| 门禁 | 查什么 | 何时跑 |
|------|--------|--------|
| `npm run check:performance` | 构建产物的**结果指标**：体积、gzip、请求数、文件数 | `vite build` 之后 |
| `npm run check:perf-guardrails` | 源码里的**具体写法**（原因指标），每条对应一次真实事故 | 构建之前，`tsc` 之前 |

两者都在 `npm run build` 链路里。结果指标只能告诉你「超了」，护栏告诉你「超在哪种写法上」。

护栏当前的六条规则是 `blocking-sync`、`non-composited`、`opaque-backdrop`、
`children-dependency`、`first-screen-style` 与 `access-gate-modules`；每条的实测依据都写在
`scripts/check-performance-guardrails.mjs` 的注释里。
确实需要例外时用 `perf-allow <规则名>: <理由>` 标注——**目的不是绕过门禁，而是把静默的性能决定变成有据可查的决定**。

---

## 三、已经踩过的坑（按类型）

### 后端：循环里发 SQL

`batch_replace_items` 曾对每条素材做 3 次数据库往返（UPDATE + 来源工件 + 标签同步）。
**实测 500 条素材 = 3001 次 SQL 往返**；改为按 200 条一批的 CASE 批量写入后降到 **13 次**。

SQLite 内存库单次往返近乎零成本，所以本地耗时只从 39ms 降到 28ms——**但云端 MySQL 每次往返 0.5–2ms，
3001 次就是 1.5–6 秒**。在 SQLite 上测不出问题不等于没问题。

工具已就位：`server/utils/sql-batch.mjs` 的 `updateColumnById` / `updateSortOrderById`；
来源工件用 `insertMaterialSourceArtifacts`（一次聚合查询取回全部 revision 再批量插入）；
标签用 `syncItemTagsBatch`。**写循环之前先找有没有现成的批量版本。**

后续同一路径又在版本快照上出现逐条 INSERT：500 条替换共 529 次 SQL。复用 `writeDataVersions`
并保留每 100 条一次的有界过期清理后，降为 **34 次 SQL（5 次版本 INSERT + 5 次清理）**，
往返减少 **93.6%**；500 条 before/after 已逐项比对一致。批写不能只合并 INSERT，还要保持原有治理节奏。

备份恢复也需要批量工件与字段映射。2026-09-12 基于 `3fa7c18` 的 500 条纯文本恢复由 **2,551 次 SQL 降到 567 次（减少 77.8%）**；
保留单条素材 INSERT 取得可靠 ID，附件查询、工件修订与自定义字段更新按批执行。SQLite 内存库仅从 91.46ms 降到 88.84ms，
不据此推算云端耗时。500 样本的工件差分及 MySQL 8.0.29 回归验证了修订顺序、ZIP 校验、跨素材引用和历史 `updated_at` 保持。

备份装配的源数据预算必须与实际导出集合一起扩展。阅读批注曾漏算，使 3,000 条 × 10,000 字符笔记绕过默认 24MiB 限制；
补齐批注、阅读状态、关系、媒体元数据、记忆记录、工作流和配置集合后，在装配前拒绝超限请求。同机隔离测量的 RSS 增量由
269,156,352 字节降到 16,859,136 字节；这是拒绝同一超限输入的保护收益，不是合法备份的普遍内存比例。
`backup-performance.test.mjs` 同时检查导出读取表的预算覆盖，避免新增集合时再次遗漏。

### 后端：SQLite 单测不能证明生产 SQL

`load_feedback_state` 曾写 `SELECT COALESCE(MAX(id), 0) AS cursor`。SQLite 内存单测通过，
生产 MySQL 8 把 `CURSOR` 当保留字，进应用直接 500。以后生产 SQL 只按 MySQL 8 写；
`npm run check:mysql-sql` 会拦未加反引号的保留字别名。桌面 SQLite 兼容层只维护既有路径，
新云端功能不要再加一份 SQLite 专用方言。

### 后端：一次读全表

`apply_auto_tag_rules` 曾无 LIMIT 地把 `material_items` 与 `quote_items` 全部读进内存。
**实测 8000 条素材（每条约 8KB 正文）时单次查询返回 8000 行，约 64MB 行数据常驻**。
改为 `WHERE id > ? ORDER BY id ASC LIMIT 500` 的游标分批后，峰值只保留单批 500 行。

同一处还有个更隐蔽的问题：匹配函数内部对每条规则重算一次 `text.toLowerCase()`，
成本是「内容条数 × 规则条数」倍。归一提到循环外后 **5000 条 × 10 规则从 40ms 降到 17ms**。

### 后端：在数据库租约内等待模型或网络

搜索索引曾在唯一写连接租约内等待 Embedding 推理。注入 400ms 模型延迟时，普通保存被连带阻塞 **404ms**。
现分为「短写租约更新投影 → 短读租约取批次 → 租约外推理 → 短写事务落向量」四段，普通保存降到
**0.3ms**；`index_uid` 与内容哈希会丢弃恢复或源数据变化后的旧推理结果。
**数据库连接回调内不要等待模型、下载或远程 API。**

导入预览图片读取也踩过同一类问题：`get_import_item_asset` 曾持有读连接完成磁盘读取与 Base64 编码。
注入 80ms 文件 I/O 时，普通写请求要等 **80.36ms**；改为只在短读租约内解析文件定位信息、释放连接后再读盘，
普通写等待降为 **0ms**，而读取接口总耗时仍约 80.9ms。数据库回调里同样不要做文件系统 I/O。

### 后端：同步压缩阻塞事件循环

备份 ZIP 曾用 `deflateRawSync`。**实测压缩期间事件循环 tick 数为 0**——整个进程停摆，
连健康检查与 SSE 心跳都无法响应。已由护栏规则 `blocking-sync` 拦住。

### 前端：逐键触发昂贵计算

三处都是同一类错误——把重计算直接挂在输入的每一次按键上：

- **正文内查找**：`findTextRanges` 要遍历全部文本节点、拼出整篇正文、再逐个 `indexOf`（上限 40 万字符）。
  40 万字符量级下单次约 30–100ms。已加 200ms 防抖。
- **智能分隔预览**：`smartInsertSeparators` 对整篇文档重新分段，长文调参每键一次。已加 250ms 防抖。
- **导入预览搜索**：1 万条预览连续输入 6 个字符会扫描标题、正文和来源 6 次，73.25ms；
  复用 `BufferedSearchField` 的 180ms 缓冲后只扫描 1 次，降到 12.09ms，清空/回车/失焦仍立即提交。
- **点击计数落盘**：`localStorage.setItem` 是同步写，而点击计数器的主用途就是连点。已改 200ms 节流。

防抖间隔统一放在 `src/modules/appRuntimeConstants.ts`，不要散落硬编码。

**加防抖时注意三件事**（都是实际踩到的）：
1. 输入框仍绑原始值保持跟手，只让重计算认防抖后的值
2. 显示态（如命中计数）要以防抖后的值为准，否则窗口内会闪一下错误状态
3. 立即生效的操作（回车、点「应用」）要能把待执行的计算**冲刷落地**，否则会出现「按了没反应」
   或「用旧参数的结果配新参数的配置」

节流与防抖的取舍：**持续操作要用节流**。落盘用防抖会在连点时被无限推迟、一直不写；
节流保证持续期间仍周期性落盘，崩溃丢失窗口恒定。

### 前端：一次遍历能算完的东西扫了多轮

`analyzeText` 曾对同一段文本做 4 次 `match(/g)` 加 1 次 `split(/\s+/)`，每次都为**每一个命中字符**
分配字符串并组成数组，只为读 `.length`。200KB 中文正文一次产生十万级临时字符串。
合并为单趟 `charCode` 遍历后 **93,600 字符 × 40 轮从 55.4ms 降到 30.8ms**。

同类：判空不要用 `lines.join('\n').trim()`（会把整块内容多物化一遍），用 `lines.some(line => line.trim())` 短路。

### 前端：虚拟列表之前仍要限制输入集合

虚拟列表只减少 DOM，不会自动减少上游数组映射、展示 Worker 消息与缓存。正文分段随机曾把最多 1 万条结果
一次性交给 `TextResultPreview`，首屏准备 86.97ms；复用 40 条分页后为 **0.99ms（约 87.4 倍）**。
同时展示 Worker 在 done、cancel、error 后清空重放批次，1 万条 / 125 批次的终态引用由约 **13.77MiB 降为 0**。

### 前端：树结构不要在每个节点重复扫描全树

素材分类曾分别为路径、后代关系、兄弟序号和移动候选反复扫描全部分类；2,000 项普通树的关键计算合计
**288.59ms**。现统一复用分类索引：父子邻接表一次构建、路径按祖先缓存、正常树用 DFS 区间 O(1) 判断后代，
异常循环则安全回退；同一场景降为 **3.95ms**。生成范围的逆序深链从 **30.10ms 降到 1.06ms**。

整理模式也不能为每一行预建完整父分类下拉框。旧实现会生成 **4,001,818 个 option / 144.59ms**；
现在每行只保留轻量管理入口，只有当前移动项创建候选，最多 **2,001 个 option / 0.28ms**。
树数据达到产品上限时，应优先构建一次可复用索引，并把重型交互节点延迟到真正打开时。

### 前端：懒加载占位必须锁住实体尺寸

TimerWidget 的样式随组件懒加载时，`Suspense` 占位曾使用不同宽度，极慢网络下实体加载会推动顶栏。
现由首屏 shell 样式统一占位和实体的响应式槽位（桌面 236px、≤1080 为 170px、≤1023 为 44px）。
Chromium 1440×900、状态接口延迟 2.5 秒的归因实测中，Timer 宽度由 **95→170px** 改为 **236→236px**，
该组件造成的 CLS 从 **0.00016055 降为 0**；1440、1280、1081、1024 四档均无重叠和横向溢出。
这里记录的是 Timer 自身位移，不把慢网下其他启动内容的布局变化混入结论。

### 前端：effect 依赖不稳定导致副作用重建

`DisplayBodyClamp` 曾把 `children` 放进依赖，而它每次父渲染都是新引用，于是每渲染一次就
`disconnect/observe` 一遍 `ResizeObserver` 并读一次 `offsetHeight`（强制同步布局）。
结果列表里每张卡片都包了一层，可见卡片数把开销成倍放大。已由护栏规则 `children-dependency` 拦住。

需要「内容变了重新测量」时，让调用方传一个**短的** `contentKey`（如 `${display.id}:${渲染模式}`），
不要传正文本身——长字符串每次渲染都要比较。

### 前端：比较器里读布局

素材详情目录的排序比较器里直接调 `getBoundingClientRect()`，使布局读取变成 O(n log n) 次——
条目上限时是上千次强制同步布局。改为先一次性读完全部位置再排序（Schwartzian transform），
布局读取降到 n 次。

**规律：任何 `getBoundingClientRect` / `offsetHeight` / `getComputedStyle` 都是强制同步布局，
不要放进循环或比较器，先批量读完再统一处理。**

### 样式：动画非合成属性

`fullscreen-background-flow` 曾逐帧插值 `filter: blur(40→46px)`，作用面积接近全屏且 13 秒 infinite 循环。
只有 `transform` 与 `opacity` 由合成线程处理，其余属性会掉回 Paint 甚至 Layout。
改为只插值 `transform/opacity`、模糊固定在基础样式后，观感基本无差异而逐帧重绘消失。
已由护栏规则 `non-composited` 拦住。

### 样式：不透明背景上叠 backdrop-filter

`.zen-focus-mode`、`.system-settings-drawer`、`.access-card` 都曾在完全不透明的 surface 之上叠
`blur(26~32px)`。模糊背后内容在视觉上不产生任何效果，但浏览器仍要建一层 backdrop 合成层并采样
模糊背后整屏。删除后观感零变化。需要模糊质感时应改用半透明 surface。
已由护栏规则 `opaque-backdrop` 拦住。

### 样式：懒加载组件的样式进了首屏

`apple-system.css` 被 `App.tsx` 静态引入，凡是写进这里的 `@import` 都进业务首屏 CSS。
组件按需加载、样式却先到了，等于白占首屏预算。
组件级样式应由组件自己 `import`（`apple-markdown.css`、`apple-reading-workspace.css` 就是这么做的），
构建后成为独立 chunk。已由护栏规则 `first-screen-style` 的白名单拦住。

### 全局：barrel 文件

`src/modules/index.ts` 曾用 `export *` 聚合 40+ 个模块，其中包含本应懒加载的重模块。
只要有人写 `import { X } from './modules'`，整个模块图就会被绑进引用方所在的 chunk。
该文件已删除，并由 `check:structure` 的 barrel 检查守住。**业务代码一律从具体子路径导入。**

---

## 四、验证方法：这是这轮工作里最重要的部分

性能改动最容易出的问题不是改错，而是**改了却说不清有没有用**，或者**顺手改坏了行为却没人发现**。
以下几条是实际用下来有效的做法。

### 1. 做前后 A/B 实测，不要只报理论值

「N+1 会慢」是常识，但 3001 → 13 次往返是可测的。写个临时脚本包一层 `conn.execute` 计数、
或用 `performance.now()` 掐表，跑改造前后各一遍。测完删掉脚本。

注意测量环境的偏差：SQLite 内存库掩盖了往返延迟，在它上面 3001 次往返只慢 40%，
而云端 MySQL 上是 1.5–6 秒。**要在结论里说明测量环境，不要把本地数字当成生产收益。**

### 2. 纯性能改动要有差分测试证明行为等价

把**改造前的实现原样保留**作为参照，对大量样本逐项比对新旧结果。
`src/displayEngineTextMetrics.test.ts` 是范例：单趟 `charCode` 扫描 vs 原来的 4 个正则，
用 36 组定向样本（不间断空格、全角空格、行/段分隔符、零宽不换行空格、EN QUAD 区间、CJK 边界上下沿）
加 400 个固定种子随机样本比对。这类改写最容易在空白字符集与连续段边界上出现静默偏差。

### 3. 新增的测试要拿到改造前的代码上跑一遍

**测试通过不等于测试有效。** 新写的用例必须在改造前失败、改造后通过，否则它可能只是空跑。
用 `git stash push <file>` 临时还原实现、跑一遍、再 `git stash pop`。

这条在本轮救过两次：一次是差点把一个既有缺陷当成正确行为写进断言；
一次是发现自己的 CSS 断言被注释里的属性名误伤。

### 4. 在纯净 worktree 里验证，把别人的在建改动排除掉

工作区里常有其他人/其他会话的未提交改动，它们的失败会淹没你自己的问题。
用 `git worktree add --detach /tmp/verify HEAD` 检出纯净 HEAD、软链 `node_modules`、
只叠加自己改的文件再跑测试。这样才能确定「这 9 个失败与我无关」。

### 5. 行为不可测时，用源码契约测试兜底

仓库目前没有 jsdom / testing-library（现有 `.test.tsx` 用的是 `renderToStaticMarkup`），
防抖、Observer 重建这类行为无法直接断言。此时沿用既有范式写源码契约测试：
`src/displayPerformanceContract.test.ts`、`src/documentImportDialogContract.test.ts`、
`src/visualSystemContract.test.ts`。锁住「不能退回去」的关键结构。

这是权宜之计而非首选。若日后引入了渲染测试基础设施，应把这些契约升级为真实行为断言。

CSS 断言有两个坑：`?raw` 导入 CSS 在本仓库 vitest 配置下会拿到**空串**（要用 `readFileSync`）；
断言前要先剥掉注释，否则会被说明文字里的属性名误伤。

### 6. 不是所有审计建议都该做——测完再决定

本轮有五项经测量后主动放弃，理由都记在这里，避免后人重复评估：

- **给 `material_items` 加 `(group_id, deleted_at, content_hash)` 复合索引**：
  实测读快 1.62x 但写慢 17%，该表已有 7 个索引，导入场景读写各半，基本零和。
- **随机候选集改两阶段拉取**（现在最多 5 万条入内存）：
  候选路径已有 64MB 有界 LRU 缓存与显式上限报错；两阶段要改产品核心的随机算法，
  而该算法有**种子可复现性**，改变喂给采样器的数据有破坏复现的风险。
- **App.tsx 全面 memo 化**（曾被评为最高优先级）：核实后发现行内昂贵计算
  （`materialListFormattedPreview`）已在 `useMemo([item, fieldSchema])` 里，
  `MarkdownDisplay` 的 memo 也因 source/config 稳定而保住，6 个 presenter 只是拼对象。
  实际浪费仅限窗口内约 15 行的 React 协调，而**项目没有 jsdom 无法实测重渲染成本**。
  用 30 项依赖数组换一个测不出来的收益，漏一项就是「界面不更新」的静默 bug。
- **`smartInsertSeparators` 主循环的 O(n²) 隐患**：核对后不成立——主循环已把连续空行折叠为一个
  并跳到下一条有效行，因此两个反向扫描都是 O(1)。
- **`createMaterialQueryIndex` 每次重算**：已正确 memo 在 `currentItems` 上。
  它真正的重算触发源是「写操作返回全量 AppData 导致 `data.items` 换新引用」，属于后端那条线。

**教训：静态读代码容易高估问题。改之前先确认它真的在热路径上、真的没有被内层 memo 保护。**

---

## 五、当前口径（已做 / 仍受约束）

数字以 `shared/commandMetadata.mjs` 与生成物为准，不要再用「79 / 237 / 33」。

**已做：**

- 写命令走 invalidation 白名单（`save_app_settings` 已包 `{message, data}`）。**不能**把
  `create` / `add` / `copy` / `merge` / `move_items_to_new_group` 机械塞进白名单：
  创建类要留全量 `data` 给新实体 ID，目标切换类由 `src/commandContracts.test.ts` 锁死。
- `update_import_items` / `cleanup_import_sessions` 改为批量 UPDATE；
  `loadMaterialSnapshots` 按主键分批；`merge_groups` 自定义字段按游标读。
- KaTeX 一律走 `MarkdownKatex`（短公式主线程、长公式 Worker），不再挂 `rehypeKatex`。
- HTML / 粘贴：大文档在 turndown 前后 `yieldToMainThread`；`recoverMissingHtmlMath`
  只比对已抽出的公式 Set，不再对正文做 `includes`。
- 导入预览窗口、阅读进度滚动用 rAF 合帧；`dialogA11y` 先批量读 `zIndex` 再排序。
- 语录管理器 / 记忆到期 / 难记项 / 即将到期列表复用 `VirtualFixedList`。
- `sync_memory_cards` 改为批量 INSERT/UPDATE；`resolve_memory_card_snapshot` 复制附件一次写入。
- `resolve_memory_card_snapshot` / `rollback_import_session` 进 invalidation（调用方只吃 message / detail）。
- Apple：`IsolatedSlider` / `isolatedSearchable` / `IsolatedTextField` 挡住逐帧、逐字符写入；
  `WorkspaceSnapshot`、素材/历史/语录分页与记忆时间轴 `.map` 在 `Task.detached` 完成。

**仍受约束、不要再评估一遍：**

1. **HTML / EPUB / 粘贴仍依赖 turndown + DOM**，不能整段进 Worker。
   Worker 没有真实 DOM；上 linkedom / jsdom 会有解析差异并可能丢内容。
   DOCX 已独立进 `documentDocxWorker`。能做的是让渡主线程，不是换解析器。

2. **首屏 CSS 继续拆分**：计数器 / 反馈底板 / 打印 / 自定义字段 / 机制库已移出。
   再拆就要从 `apple-dialogs.css` / `apple-panels.css` 里按路由切；当前业务首屏 JS gzip 只剩约 2.6KB，
   总 gzip 也只剩约 7KB。

3. **Apple 端 `WorkspaceStore` 仍是 `ObservableObject`**（部署目标 macOS 13 / iOS 16，
   不能上 `@Observable`）。系统要求升到 macOS 14 / iOS 17 后再迁属性级失效。

4. **`content-visibility: auto`** 现用于 virtualized `.material-row`、`.history-row`、
   `.complex-draft-row`、`.result-document-item`、`.quote-item-row`、`.memory-review-row`。
   `backdrop-filter` 按声明行约 90–100（含 `-webkit-` 成对），按生效选择器块约 45。
   `transition` 插值 background / border-color 的 hover 规则护栏故意不扫：一次性、单元素、
   影响低于 `@keyframes` 长循环。
