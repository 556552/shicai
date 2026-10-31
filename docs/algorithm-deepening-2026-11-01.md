# 算法第二轮深化记录

本轮承接 [第一轮 14 类算法记录](algorithm-review-2026-11-01.md)，重点检查真实调用路径之间的一致性、历史数据恢复、配置变化及极端输入。基线为 `58b522e9`，交付前合并远程审计提交 `540428c8` 和 Web 组件提交 `00a4481b`。按当前维护范围，本轮只修改 Web/PWA、Node 服务及共享协议；原工作区未提交改动保持原状。

## 14 类算法复核

| 类别 | 本轮处理 | 实现与回归入口 |
| --- | --- | --- |
| 1 随机数与抽样 | 保留种子哈希、Mulberry32、系统随机源、二分权重抽样、指数键/堆抽样及 Fisher–Yates；随机序列、池指纹、`weighted-v4` 均不变。 | `src/random.ts`、`src/randomEngine.ts`、`server/random-engine.mjs` 及既有回归 |
| 2 公平性与模拟 | 保留冷却、衰减、保底、均衡公式。公平模拟读取所有候选的窄统计，不再用前 1000 条展示数据；协议按 50000 ID 分请求、数据库按 1000 ID 分查询，支持取消，不截断更大的池。理论概率取实际抽中项权重，修复 10000 项历史快照以外的零概率误报。 | `src/modules/useRandomSimulation.ts`、`randomStatsBackend.ts`、`server/runtime/random-stats.test.mjs` |
| 3 排名与竞争 | 保留正态/相关因子、整数计分、同分排名、Wilson、演化及趋势公式。备份恢复使用整数毫分累计和还原，避免 `0.1+0.2`、`0.2-(-0.1)` 的浮点尾差误拒合法报告；继续拒绝真正越界及非法精度。 | `server/runtime/competition-backup.mjs`、`competition-evolution-backup.mjs`、两类 competition repository 测试 |
| 4 搜索排序与索引 | 同分 Top-K 保持稳定次序。分块版本包含实际归一化配置，模型键包含完整模型名、文档前缀、端点或本地精度/来源等；空闲轮询识别配置变化。RRF、余弦、重排、Token/重叠算法及 Recall/MRR/NDCG 公式保留。 | `server/search/{vector-store,config,chunking,indexer}.mjs`、`algorithm-boundaries.test.mjs`、`chunking-index.test.mjs` |
| 5 知识图谱 | 分组入口复用 Neo4j 节点预算检查；无起点分组图最终按不同端点计数，避免把边数当节点数。BFS、最短路径、活跃端点过滤与现有椭圆布局保留。 | `server/domain/relations.repository.mjs`、`server/runtime/relation-helpers.mjs`、`graph-algorithms.test.mjs` |
| 6 记忆与掌握度 | 复核保留 `personal-dsr-v1`、遗忘曲线、目标保持率反解、评分状态更新、时间衰减和提示依赖；不改历史复习数据。 | `server/runtime/learning-algorithms.test.mjs` 及 memory/learning 回归 |
| 7 反馈与训练 | 淡出提醒只统计在观察窗口内完成的验证；提前点击“有效”仍待验证，不能误算成功并停止提醒。Brier、Wilson、有效样本量、校准、Welch、分配与效用公式保留。 | `src/modules/feedbackDecisionPolicy.ts`、`feedbackAlgorithmBoundaries.test.ts` 及科学统计回归 |
| 8 素材序列与章节 | 复核保留 BigInt、字母/罗马/中文/进制编号、列表、UTC 日期与月末锚点、批次容量及章节随机；不改既有标识。 | `materialSeries.test.ts`、`materialSectionRandom.test.ts` |
| 9 文档、阅读与代码解析 | 自动识别标题与实际拆分共用围栏语义；代码内标题不再改变正文拆分模式。重复声明获得不同 ID，首个及唯一声明旧键保留，变更不再被 Map 覆盖。行首索引与排序范围扫描替代反复全文件/历史候选扫描。解析版本进入快照键，旧缓存不再遮蔽修复，旧归档保留。阅读抽取式摘要公式保留。 | `src/documentImport.ts`、`server/runtime/code-repository-{parser,worker}.mjs` 及对应测试 |
| 10 图片处理 | 固定高度切片覆盖不足 24 像素的尾部；单张、批量及主线程回退共用裁图绘制，JPEG 合成白纸背景，PNG/WebP 保留 alpha。既有像素阈值、裁边和等比缩放规则保留。 | `src/importImageCanvas.ts`、`src/modules/documentImportCropGeometry.ts`、`importImageOutput.test.ts`、`documentImportSlices.test.ts` |
| 11 日历四柱 | 未知时刻按真实时区跳变反投影整天，覆盖午夜 DST 缺口、23/25 小时日和 47 小时重复日；完整跳过的日期及明确观测的不存在时刻仍拒绝。邻近两天查询捕捉短期历史偏移。公历、太阳时、四柱和节气公式保留；真太阳时另作 1260 组往返检查无异常。 | `src/calendar/{time,timezoneFacts,solver}.ts`、`historicalTime.test.ts` |
| 12 背景与颜色 | 复核颜色空间、色域压缩、分区取色、模糊/插值、流场、噪声、面积保持运动及对比度，保留原公式与效果。未接入的环境音模块保持原状。 | 背景/对比度既有 14 个测试文件；`src/calendar/solarTime.ts` |
| 13 加密校验 | 保留 PBKDF2、AES-GCM、摘要及签名方案，运行归档、篡改检测、访问令牌回归；不修改加密格式或历史兼容样本。 | `feedbackArchiveCrypto.test.ts`、`server/runtime/access-security.test.mjs` |
| 14 去重与调度 | 复核保留正文/媒体完整去重、500 组差分、指数退避、租约与恢复规则；新增统计分批读取沿用取消机制。限流辅助模块不新增生产接入。 | `clipboardRecordMergeDifferential.test.ts`、automation/webhook/import/worker 定向回归 |

## 性能证据

在 Apple M4 / macOS arm64、Node 22.20.0 上，以包含 4000 个函数的 512670 字符 TypeScript 文件测量；预热后交替运行新旧实现各 5 次，中位耗时从 **3718.48 ms 降至 31.14 ms**。301 组 TypeScript/Python/C++、分文件/分符号样本逐项比较，除另测的重复声明修正外，新旧输出一致。新增操作计数回归限制数行扫描工作量，避免只依赖易波动的时间阈值。本地数据不代表任意仓库或生产机器的固定收益。

## 兼容性与验证边界

- 搜索旧派生键会通过现有有界后台队列重建一次，重建期间可能使用词法降级；源记录及 source revision 不变。密钥轮换、仅查询前缀改变不触发文档重嵌入，端点和凭据不以原文进入键或状态输出。
- 代码仓库对同一提交重新请求时会生成带新解析版本的派生快照，已有结果和 Git 归档不覆盖、不删除；新版本快照再次请求可命中缓存。
- 新公平统计方法需要本轮 Node 服务支持；收到旧服务的展示数组时明确提示更新，不静默计算错误概率。既有不带 itemIds 的统计请求保持原返回结构。
- IANA 时区事实仍使用既有 Intl 数据和跳变定位；支持期历史跳变及已安装时区数据核验不能证明未来所有厂商时区数据。未更换天文公式或模型。
- Chromium 实际编码验证 JPEG 透明角落从黑色变为白色，PNG/WebP 角落 alpha 仍为零；该结果不等同于所有设备与编码器的像素证明。
- 本轮不运行完整应用构建、生产部署或真实模型权重下载；模型和 Neo4j 部分验证使用注入。最终验证结果在下节记录。

## 最终验证结果

- 合并远程审计修复并完成全部源代码修改后，前端 **62 个文件、554 项通过**；后端 **50 个文件、222 项通过，0 失败、0 跳过**。
- 后端包含 **4 项真实 MySQL 8.0.29 集成测试**：图谱活跃端点/预算、关系并发版本、图投影租约，以及配置版本参与的搜索分块写入/事务回滚。使用独立临时数据库，不访问生产数据。
- 问题回归核实了修复前失败、修复后通过，包含生成报告→恢复→继续推进、模拟与服务端完整公平统计、配置改变→后台索引更新、旧代码快照→新版解析等实际链路。
- 应用端和工具端 TypeScript 无产物预编译通过；42 个变更源码/测试文件的 ESLint 通过。命令契约、MySQL SQL 方言、性能约束、结构治理和后端入口门禁全部通过。分批请求已通过注入回调复用统一 backendHooks 入口，没有修改或放宽门禁。
- Import Worker 浏览器轻量打包通过（约 13.0 KB）；真实 Chromium 编码结果、301 组代码解析差分及性能测量见上文。未执行完整生产构建或部署。