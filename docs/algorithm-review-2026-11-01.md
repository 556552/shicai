# 算法完善与验证记录

本次覆盖 2026 年 11 月 1 日盘点的 14 类算法及其子算法。处理重点是实际输入下的正确性、边界行为、跨端一致性和历史兼容性。已有实现正确的算法保留原方案；表中的“保留”表示完成代码审查及所列验证，并不代表数学上的完备证明。

## 逐项结果

| 类别 | 子算法 | 处理结果 | 主要实现与验证入口 |
| --- | --- | --- | --- |
| 1 随机数与抽样 | FNV 风格种子哈希、Mulberry32、系统随机源 | 保留序列与随机源；未改变固定种子输出及降级规则。 | `shared/seededRandom.mjs`、`src/random.test.ts` |
| 1 随机数与抽样 | 累积权重与二分抽样、指数键与最大堆无放回抽样 | 保留采样实现；快照改为采样器实际使用的有界权重，修正大权重饱和后诊断概率失真。 | `src/random.ts`、`src/randomEngine.ts`、`server/random-engine.mjs`、`src/randomAlgorithmBoundaries.test.js` |
| 1 随机数与抽样 | Fisher–Yates 洗牌、部分洗牌 | 保留；固定种子、无重复姓名与抽样边界回归通过。 | `src/randomEngine.ts`、`shared/competition.mjs` |
| 2 抽取公平性 | 分组比例归一化、冷却、近期衰减、未命中加权、组合均衡 | 保留业务规则；快照不再把微小正权重舍入为零，合并重复项及保底倍增后的快照与实际抽样一致。 | `src/randomAlgorithmBoundaries.test.js`、`src/modules/randomFairnessPerformance.test.ts` |
| 2 抽取公平性 | 频率模拟、候选池指纹 | 模拟理论概率使用修正后的快照；保留 `weighted-v4` 和池指纹。240 组组合样本的新旧抽样结果一致。 | `src/modules/useRandomSimulation.ts`、`server/runtime/random-stats.test.mjs` |
| 3 排名与竞争 | Box–Muller 正态采样、相关能力因子、分数步进 | 保留；固定种子、分部独立随机流、分数上下限及步长回归通过。 | `shared/competition.mjs`、`server/runtime/competition-engine.test.mjs` |
| 3 排名与竞争 | 大榜抽样估计、Wilson 区间 | 保留；并列、规模边界、零分满分和区间回归通过。区间描述抽样误差，不代表虚拟人群等同真实人群。 | `server/runtime/competition-engine.test.mjs`、`server/runtime/competition-comparison.test.mjs` |
| 3 排名与竞争 | 指数保留、事件与截断噪声、多轮趋势统计 | 保留；分数变化原因之和、历史快照、同轮去重、缺失轮次/对手和统计量回归通过。 | `shared/competitionEvolution.mjs`、`shared/competitionTrend.mjs`、对应 `competition-*.test.mjs` |
| 4 搜索排序 | 关键词、拼音首字母、模糊子序列评分 | 保留既有词法检索规则。 | `server/domain/access.repository.mjs`、`server/runtime/hybrid-search.test.mjs` |
| 4 搜索排序 | 余弦精确扫描、文档最佳片段、最小堆 Top-K | 排除无有效方向的零向量及损坏向量，拒绝无效查询向量，避免异常项占据候选名额。 | `server/search/vector-store.mjs`、`server/search/algorithm-boundaries.test.mjs` |
| 4 搜索排序 | RRF 融合 | 单个来源内按去重后名次投票；零权重来源不引入候选，非法权重不污染分数。 | `server/search/hybrid-search.mjs`、`server/search/algorithm-boundaries.test.mjs` |
| 4 搜索排序 | E5 embedding、BGE/HTTP 重排 | 保留模型及配置接口；拒绝非有限重排分数，只在入选模型的候选中重排，再保留 RRF 尾部，避免负模型分与 RRF 分直接混排。 | `server/search/local-models.mjs`、`server/search/hybrid-search.mjs` |
| 4 搜索排序 | 标题段落切分、Token 估计、句末切分、重叠窗口 | 落实局部 Token 上限，保留源正文偏移及 CRLF，避免拆断代理对；收紧实际重叠以避免高密度文本退化。索引版本升级为 `search-document-v2`，复用后台分批重建。 | `server/search/chunking.mjs`、`server/search/indexer.mjs`、`server/search/chunking-index.test.mjs` |
| 4 搜索排序 | Recall@K、MRR、NDCG | 保留评测公式；评测与检索边界用例通过。 | `server/search/evaluation.mjs`、`server/search/algorithm-boundaries.test.mjs` |
| 5 知识图谱 | BFS 邻域、最短路径、父节点回溯 | 遍历时排除软删除素材及素材库；无效同点路径不再误报；返回边必须属于节点预算内。Neo4j 返回超预算邻域时复用有界 SQL 回退。 | `server/domain/relations.repository.mjs`、`server/domain/graph-algorithms.test.mjs` |
| 5 知识图谱 | 椭圆环形布局 | 保留现有布局及有效画布调用；不扩展为力导向或自动避碰布局。 | `src/modules/materialGraphLayout.ts` |
| 6 记忆与掌握度 | D/S/R 遗忘曲线、目标保持率反解、评分状态更新 | 保留 `personal-dsr-v1`，各档配置、保持率、计数和时间边界检查通过；不改历史复习记录。 | `server/runtime/memory-helpers.mjs`、`server/runtime/learning-algorithms.test.mjs` |
| 6 记忆与掌握度 | 时间衰减加权、提示依赖、信心偏差、学习方法规则 | 保留掌握度公式；缺失评分不再当作零分，恢复已有的缺失值复习间隔兜底。 | `server/domain/learning.repository.mjs`、`src/modules/learningMethods.ts` |
| 7 反馈与训练 | Brier、Wilson、有效样本量、分箱校准 | 保留统计公式，边界回归通过；不宣称存在贝叶斯后验更新或学习型强化策略。 | `src/modules/feedbackMeasurement.ts`、`src/modules/feedbackScientificCore.test.ts` |
| 7 反馈与训练 | Welch 均值差区间 | 单组少于两个样本时不再给出伪零宽区间；小样本及非整数自由度采用保守临界值。 | `src/modules/feedbackTrainingIntelligence.ts`、`src/modules/feedbackAlgorithmBoundaries.test.ts` |
| 7 反馈与训练 | 样本量规划、偏置硬币分配、稳定哈希试验分组 | 保留既有方案，训练统计与分配回归通过。 | `src/modules/feedbackTraining.ts`、`src/modules/feedbackTrainingIntelligence.ts` |
| 7 反馈与训练 | 效用评分、候选选择、shadow 策略概率 | 候选先按收益排序再按动作去重；提醒对象与最终候选一致；shadow 实际不干预，账本概率改为 none=1、其他=0。 | `src/modules/feedbackDecisionPolicy.ts`、`src/modules/feedbackAlgorithmBoundaries.test.ts` |
| 7 反馈与训练 | 规则教练、证据过滤与加权选择 | 保留现有规则与证据门槛，不新增外部模型调用。 | `src/modules/feedbackAICoach.ts`、`src/modules/feedbackEvidence.test.ts` |
| 8 素材序列 | BigInt 等差、字母编号、罗马数字贪心、中文数字、进制、自定义列表 | 保留；大整数、跨零、精确端点、批量容量及索引访问回归通过。 | `src/modules/materialSeries.ts`、`src/modules/materialSeries.test.ts` |
| 8 素材序列 | 日期步进 | 保留 UTC 闰日、月末锚点、按年步进及支持年份边界。 | `src/modules/materialSeries.test.ts` |
| 8 素材序列 | 素材分组排序、编号、章节识别与随机 | 保留排序与随机规则；章节、目录与导入共用围栏状态机，短围栏、异类围栏、带尾随文字的围栏不再提前结束代码块。 | `src/headingLineGuards.ts`、`src/modules/materialSectionRandom.ts`、对应测试 |
| 9 文档与阅读 | 标题/编号边界评分、短段合并、长段切分 | 修复围栏误切及智能分隔计数；长度上限包含边界标点，切分不再拆断 UTF-16 代理对。保留短段合并策略及原有性能差分。 | `src/documentImport.ts`、`src/documentImport.test.ts`、`src/documentImportPerformance.test.ts` |
| 9 文档与阅读 | 中英文词频、中文双字组合、句子评分、复习问题模板 | 增加中英文句界识别和句子去重；保留简短完整英文指令；摘要预算计入分隔符；标签清理保留比较式和泛型文本。仍是本地抽取式摘要。 | `server/runtime/reading-insights.mjs`、`server/runtime/reading-insights.test.mjs` |
| 9 文档与阅读 | 代码符号识别、长代码分块、清单哈希差异 | 修正含 emoji 时掩码偏移失真、长行代理对切断和多块源行号；保留稳定符号身份与清单差异算法。 | `server/runtime/code-repository-parser.mjs`、对应测试 |
| 10 图片处理 | 等比例缩小、WebP 压缩、GIF 跳过、摘要 | 保留原尺寸/质量边界和标准摘要；压缩收益不足时继续保留源文件。 | `src/importWorker.ts`、`src/importWorker.test.ts` |
| 10 图片处理 | 灰度阈值、非空比例、内容包围框、裁边 | Worker 单张/批量与主线程回退共用像素分析；透明像素按白纸合成，不再把隐藏 RGB 当正文；padding 限于选区。 | `src/importImageAnalysis.ts`、`src/importImageAlgorithm.test.ts` |
| 10 图片处理 | 坐标归一、跨页缩放与失败回退 | 修复边缘点击、缩小后裁剪越界及 fallback 忽略 trim；Worker 无采样上下文时触发已有降级。 | `src/modules/documentImportCropGeometry.ts`、`src/modules/documentImportImageProcessing.ts` |
| 11 日历四柱 | 公历 400 年周期、时区偏移、DST 候选、跳变二分 | 修复负纪元小数秒取整，避免 1970 年前秒级时间产生一秒假偏移；保留 DST 算法。 | `src/calendar/timezoneFacts.ts`、`src/calendar/algorithmBoundaries.test.ts` |
| 11 日历四柱 | NOAA 均时差、经度修正、真太阳时二分反解 | 保留近似公式和反解；往返、经度及边界回归通过。 | `src/calendar/solarTime.ts`、`src/calendar/solarTime.test.ts` |
| 11 日历四柱 | 干支周期、节气年/月界、换日、时辰 | 保留排盘规则与黄金样本；新增秒级和分钟级观测一致性回归。 | `src/calendar/pillars.ts`、`src/calendar/goldenFixtures.test.ts` |
| 11 日历四柱 | 区间合并、边界分段、中点求值、相同四柱归并 | 保留候选求解器；未知时刻、跨边界与 DST 区间用例通过。 | `src/calendar/solver.ts`、`src/calendar/solver.test.ts` |
| 11 日历四柱 | 农历转换与节气事实 | 保留 lunar-javascript 和版本化事实表；astronomy-engine 仍仅用于离线参考校验，不改数据范围。 | `src/calendar/lunar.ts`、`src/calendar/facts.ts` |
| 12 背景与颜色 | sRGB/P3/OKLab、伽马、二分色域压缩 | 保留标准公式；参考色、色域往返、中性灰及固定明度/色相回归通过。 | `src/modules/backgroundPerceptualColor.ts`、对应测试 |
| 12 背景与颜色 | 分区取色、均值/方差、盒式模糊、下采样和平滑插值 | 保留原算法，有界采样及透明脏 RGB 回归通过。 | `src/modules/backgroundArtworkField.ts`、`src/modules/backgroundScene.ts`、对应测试 |
| 12 背景与颜色 | 亮度/色度/色相差分流场 | 纳入 alpha 覆盖贡献；全透明图回退中性流场；旧 Canvas 不支持色域选项时回退普通采样。不透明图片保留原公式。 | `src/modules/backgroundFlow.ts`、`src/modules/backgroundFlow.test.ts` |
| 12 背景与颜色 | fBm、柔化、色调映射 | 保留着色器公式及视觉参数。 | `src/modules/backgroundShaders.ts`、`src/modules/backgroundEngine.test.ts` |
| 12 背景与颜色 | 面积保持剪切、旋转、镜像延拓、rank-1 相位采样 | 保留；面积、逆映射、长时相位、积分对照与比例连续性回归通过。 | `src/modules/backgroundMotion.ts`、对应测试 |
| 12 背景与颜色 | 透明合成、相对亮度、黑白文字对比度 | 保留主题与透明色处理，边界回归通过。 | `src/modules/highlightContrast.ts`、对应测试 |
| 12 背景与颜色 | 粉红噪声与 Biquad 滤波 | 代码审查后保留。环境音模块尚未接入业务，不额外接入 UI。 | `src/modules/ambientAudio.ts` |
| 13 加密校验 | PBKDF2-SHA256、AES-GCM、SHA-256 | 保留既有加密格式和参数；新增盐/nonce 独立性及盐、nonce、密文篡改检测，保留 Web/Apple 互通固定样本。 | `src/modules/feedbackArchiveCrypto.ts`、对应测试、`server/runtime/access-security.test.mjs` |
| 13 加密校验 | HMAC 签名与令牌时间验证 | 签名通过后仍校验时间字段为有限数值且顺序有效，拒绝 NaN/缺失时间；兼容有限小数 TTL。 | `server/runtime/access.mjs`、`server/runtime/access-security.test.mjs` |
| 14 去重与调度 | 剪贴板候选索引、完整正文/媒体复核、原件合并 | 保留；500 组差分覆盖编辑状态、图片字节、顺序与容量。摘要只筛候选，不能代替实际内容比较。 | `src/modules/clipboardRecordMerge.ts`、`src/modules/clipboardRecordMergeDifferential.test.ts` |
| 14 去重与调度 | Webhook/导入指数退避、重试上限、Worker 租约 | 保留策略及幂等语义；定向运行恢复/重试测试，并更新四处已落后于代码拆分的源码契约断言。 | `server/runtime/webhook-delivery.test.mjs`、`server/runtime/import-queue.recovery.test.mjs`、`src/importQueueStateMachine.test.ts` |
| 14 去重与调度 | 固定时间窗口限流 | 修复满容量时淘汰活跃计数导致重置，以及非有限配置；按最早到期回收。该辅助模块当前只有测试调用，未擅自接入生产 HTTP。 | `server/runtime/local-automation-rate-limit.mjs`、对应测试 |

## 最终验证结果

- 前端定向回归：56 个文件，515 项通过（合并远程最新代码及依赖后复验）。
- 后端定向回归：47 个文件，共 194 项；190 项普通用例通过，4 项可选集成用例另在独立 MySQL 8.0.29 临时实例全部通过，无遗留跳过项。
- MySQL 集成覆盖关系编辑并发、图谱投影租约、搜索分块事务回滚，以及本次修复的图谱软删除过滤、同点路径和节点预算。图谱新用例在旧实现产生算法断言失败，在修复后通过。
- 应用端与工具端 TypeScript 无产物预编译、43 个相关源码/测试文件 ESLint、MySQL SQL 方言、性能约束、结构治理及后端契约检查全部通过；新增 MySQL 图谱用例也单独通过 ESLint。
- 新增缺陷回归在旧实现与修复后分别验证；抽样另以 240 组固定种子组合核对输出，内容去重以 500 组差分验证。已有正确实现不作无依据的重写。

## 兼容性与验证边界

- 随机引擎版本、抽样序列、候选池指纹和历史结果快照保持不变。新生成的权重诊断变得准确，既有历史数据不被重写。
- 搜索分块属于可重建投影。v2 通过既有后台分批索引更新，不迁移或删除素材原文。
- 复习调度、模拟竞争计分和背景核心视觉公式保持现有方案。统计区间的修正会改变新计算的小样本区间及反馈决策。
- 归档格式和跨端派生参数保持兼容，未改变 Apple 客户端代码。知识库里的 CNN、Q-learning 等教学介绍不属于本次可执行算法。
- 验证采用隔离检出、旧实现失败/新实现通过的回归、固定种子差分、TypeScript 无产物预编译、源码门禁及定向测试；不执行完整应用构建或生产部署。
- 模型、Neo4j 和 Canvas/GPU 的部分测试采用注入或模拟。未下载模型权重、未连接生产数据库，测试结果不作为真实模型效果、生产容量或所有设备像素表现的证明。