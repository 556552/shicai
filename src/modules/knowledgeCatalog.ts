export type KnowledgeLevel = 'foundation' | 'intermediate' | 'advanced'

export type KnowledgeReference = {
  id: string
  label: string
  publisher: string
  url: string
}

export type KnowledgeTopic = {
  concepts: readonly string[]
  id: string
  level: KnowledgeLevel
  minutes: number
  pitfall: string
  practice: string
  prerequisites: readonly string[]
  referenceIds: readonly string[]
  searchTerms: readonly string[]
  summary: string
  title: string
  trackId: string
}

export type KnowledgeTrack = {
  description: string
  id: string
  index: number
  title: string
  topicIds: readonly string[]
}

type TopicSeed = readonly [
  id: string,
  title: string,
  summary: string,
  concepts: readonly [string, string, string],
  practice: string,
  pitfall: string,
  prerequisites?: readonly string[],
  searchTerms?: readonly string[],
  referenceIds?: readonly string[],
  level?: KnowledgeLevel,
]

type TrackSeed = {
  description: string
  id: string
  references: readonly string[]
  title: string
  topics: readonly TopicSeed[]
}

export const AI_KNOWLEDGE_PACK = Object.freeze({
  id: 'ai-core',
  locale: 'zh-CN',
  name: 'AI 核心知识体系',
  schemaVersion: 2,
  updatedAt: '2026-08-23',
  version: '2026.08.2',
})

export const KNOWLEDGE_REFERENCES: readonly KnowledgeReference[] = Object.freeze([
  { id: 'd2l', label: 'Dive into Deep Learning', publisher: 'D2L.ai', url: 'https://d2l.ai/' },
  { id: 'cs229', label: 'CS229 Machine Learning Notes', publisher: 'Stanford University', url: 'https://cs229.stanford.edu/main_notes.pdf' },
  { id: 'attention', label: 'Attention Is All You Need', publisher: 'Google Research', url: 'https://arxiv.org/abs/1706.03762' },
  { id: 'bert', label: 'BERT: Pre-training of Deep Bidirectional Transformers', publisher: 'Google Research', url: 'https://arxiv.org/abs/1810.04805' },
  { id: 'gpt3', label: 'Language Models are Few-Shot Learners', publisher: 'OpenAI', url: 'https://arxiv.org/abs/2005.14165' },
  { id: 'scaling', label: 'Scaling Laws for Neural Language Models', publisher: 'OpenAI', url: 'https://arxiv.org/abs/2001.08361' },
  { id: 'rag-paper', label: 'Retrieval-Augmented Generation', publisher: 'Meta AI Research', url: 'https://arxiv.org/abs/2005.11401' },
  { id: 'hnsw', label: 'Efficient and Robust Approximate Nearest Neighbor Search Using HNSW', publisher: 'IEEE', url: 'https://arxiv.org/abs/1603.09320' },
  { id: 'lora', label: 'LoRA: Low-Rank Adaptation of Large Language Models', publisher: 'Microsoft Research', url: 'https://arxiv.org/abs/2106.09685' },
  { id: 'instructgpt', label: 'Training Language Models to Follow Instructions with Human Feedback', publisher: 'OpenAI', url: 'https://arxiv.org/abs/2203.02155' },
  { id: 'react', label: 'ReAct: Synergizing Reasoning and Acting in Language Models', publisher: 'Princeton / Google Research', url: 'https://arxiv.org/abs/2210.03629' },
  { id: 'toolformer', label: 'Toolformer: Language Models Can Teach Themselves to Use Tools', publisher: 'Meta AI Research', url: 'https://arxiv.org/abs/2302.04761' },
  { id: 'function-calling', label: 'Function calling guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/function-calling' },
  { id: 'file-search', label: 'File search guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/tools-file-search' },
  { id: 'structured-output', label: 'Structured outputs guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/structured-outputs' },
  { id: 'nist', label: 'AI Risk Management Framework', publisher: 'NIST', url: 'https://www.nist.gov/itl/ai-risk-management-framework' },
  { id: 'safety', label: 'Concrete Problems in AI Safety', publisher: 'Google Brain / Stanford / Berkeley', url: 'https://arxiv.org/abs/1606.06565' },
  { id: 'distill', label: 'Distilling the Knowledge in a Neural Network', publisher: 'Google Research', url: 'https://arxiv.org/abs/1503.02531' },
  { id: 'aima', label: 'Artificial Intelligence: A Modern Approach', publisher: 'UC Berkeley', url: 'https://aima.cs.berkeley.edu/' },
  { id: 'rl-book', label: 'Reinforcement Learning: An Introduction', publisher: 'Richard Sutton / Andrew Barto', url: 'http://incompleteideas.net/book/the-book-2nd.html' },
  { id: 'dqn', label: 'Human-level control through deep reinforcement learning', publisher: 'Google DeepMind', url: 'https://www.nature.com/articles/nature14236' },
  { id: 'vae', label: 'Auto-Encoding Variational Bayes', publisher: 'University of Amsterdam', url: 'https://arxiv.org/abs/1312.6114' },
  { id: 'gan', label: 'Generative Adversarial Nets', publisher: 'University of Montreal', url: 'https://arxiv.org/abs/1406.2661' },
  { id: 'ddpm', label: 'Denoising Diffusion Probabilistic Models', publisher: 'UC Berkeley', url: 'https://arxiv.org/abs/2006.11239' },
  { id: 'openai-latest', label: 'Model guidance', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/latest-model' },
  { id: 'responses-api', label: 'Responses API guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/migrate-to-responses' },
  { id: 'programmatic-tools', label: 'Programmatic Tool Calling', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/tools-programmatic-tool-calling' },
  { id: 'compaction', label: 'Compaction guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/compaction' },
  { id: 'prompt-caching', label: 'Prompt caching guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/prompt-caching' },
  { id: 'background-mode', label: 'Background mode guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/background' },
  { id: 'mcp-2026', label: 'Model Context Protocol 2026-07-28 Specification', publisher: 'Model Context Protocol', url: 'https://modelcontextprotocol.io/specification/2026-07-28' },
  { id: 'a2a-1', label: 'Agent2Agent Protocol Specification 1.0', publisher: 'Linux Foundation A2A Project', url: 'https://a2a-protocol.org/latest/specification' },
  { id: 'osworld-2', label: 'OSWorld 2.0', publisher: 'OSWorld Research', url: 'https://arxiv.org/abs/2606.29537' },
  { id: 'gpt-oss', label: 'gpt-oss Model Card', publisher: 'OpenAI', url: 'https://openai.com/index/gpt-oss-model-card/' },
  { id: 'apple-foundation-models', label: 'Foundation Models framework', publisher: 'Apple Developer', url: 'https://developer.apple.com/documentation/FoundationModels' },
  { id: 'gemma-mobile', label: 'Deploy Gemma on mobile devices', publisher: 'Google AI for Developers', url: 'https://ai.google.dev/gemma/docs/integrations/mobile' },
  { id: 'switch-transformer', label: 'Switch Transformers', publisher: 'Google Research', url: 'https://arxiv.org/abs/2101.03961' },
  { id: 'smoothquant', label: 'SmoothQuant', publisher: 'MIT / NVIDIA', url: 'https://arxiv.org/abs/2211.10438' },
  { id: 'agent-skills', label: 'Equipping agents for the real world with Agent Skills', publisher: 'Anthropic', url: 'https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills' },
  { id: 'building-agents', label: 'Building effective agents', publisher: 'Anthropic', url: 'https://www.anthropic.com/engineering/building-effective-agents' },
  { id: 'flashattention', label: 'FlashAttention: Fast and Memory-Efficient Exact Attention', publisher: 'Stanford University', url: 'https://arxiv.org/abs/2205.14135' },
  { id: 'vllm', label: 'Efficient Memory Management for Large Language Model Serving with PagedAttention', publisher: 'UC Berkeley', url: 'https://arxiv.org/abs/2309.06180' },
  { id: 'rope', label: 'RoFormer: Enhanced Transformer with Rotary Position Embedding', publisher: 'Zhuiyi Technology', url: 'https://arxiv.org/abs/2104.09864' },
  { id: 'speculative-decoding', label: 'Fast Inference from Transformers via Speculative Decoding', publisher: 'Google Research', url: 'https://arxiv.org/abs/2211.17192' },
  { id: 'gqa', label: 'GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints', publisher: 'Google Research', url: 'https://arxiv.org/abs/2305.13245' },
  { id: 'hyde', label: 'Precise Zero-Shot Dense Retrieval without Relevance Labels', publisher: 'Carnegie Mellon University', url: 'https://arxiv.org/abs/2212.10496' },
  { id: 'colbert', label: 'ColBERT: Efficient and Effective Passage Search via Contextualized Late Interaction over BERT', publisher: 'Stanford University', url: 'https://arxiv.org/abs/2004.12832' },
  { id: 'clip', label: 'Learning Transferable Visual Models From Natural Language Supervision', publisher: 'OpenAI', url: 'https://arxiv.org/abs/2103.00020' },
  { id: 'memgpt', label: 'MemGPT: Towards LLMs as Operating Systems', publisher: 'UC Berkeley', url: 'https://arxiv.org/abs/2310.08560' },
  { id: 'constitutional-ai', label: 'Constitutional AI: Harmlessness from AI Feedback', publisher: 'Anthropic', url: 'https://arxiv.org/abs/2212.08073' },
  { id: 'self-rag', label: 'Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection', publisher: 'University of Washington / Allen AI', url: 'https://arxiv.org/abs/2310.11511' },
  { id: 'swe-bench', label: 'SWE-bench: Can Language Models Resolve Real-World GitHub Issues?', publisher: 'Princeton University', url: 'https://arxiv.org/abs/2310.06770' },
  { id: 'tot', label: 'Tree of Thoughts: Deliberate Problem Solving with Large Language Models', publisher: 'Princeton / Google DeepMind', url: 'https://arxiv.org/abs/2305.10601' },
  { id: 'self-consistency', label: 'Self-Consistency Improves Chain of Thought Reasoning in Language Models', publisher: 'Google Research', url: 'https://arxiv.org/abs/2203.11171' },
  { id: 'matryoshka', label: 'Matryoshka Representation Learning', publisher: 'University of Washington / Google Research', url: 'https://arxiv.org/abs/2205.13147' },
  { id: 'yarn', label: 'YaRN: Efficient Context Window Extension of Large Language Models', publisher: 'Nous Research', url: 'https://arxiv.org/abs/2309.00071' },
  { id: 'code-interpreter', label: 'Code interpreter guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/tools-code-interpreter' },
  { id: 'web-search', label: 'Web search guide', publisher: 'OpenAI Developers', url: 'https://developers.openai.com/api/docs/guides/tools-web-search' },
])

const TRACK_SEEDS: readonly TrackSeed[] = [
  {
    id: 'foundations', title: 'AI 基础与问题定义', description: '建立人工智能、机器学习与数据驱动系统的共同语言。', references: ['d2l', 'cs229'], topics: [
      ['ai-landscape', 'AI、机器学习与深度学习', 'AI 是让机器表现出感知、推理、决策或生成能力的总称；机器学习从数据中学习规律，深度学习是其多层神经网络分支。', ['符号方法依赖显式规则，统计方法从样本估计规律', '判别模型学习输入到目标，生成模型学习数据分布或条件分布', '能力边界由数据、目标、模型、算力和运行环境共同决定'], '把一个熟悉的产品拆成规则系统、预测模型与生成模型三部分，并说明各自输入输出。', '把所有自动化都称作 AI，会掩盖可测试的业务目标与失败条件。', [], ['人工智能', 'machine learning', 'deep learning']],
      ['problem-framing', '问题定义与成功标准', '先把模糊愿望转成可观测输入、目标输出、约束、基线和失败成本，再决定是否需要 AI。', ['预测目标必须与业务结果建立可解释联系', '离线指标、在线指标和安全护栏承担不同职责', '可接受的延迟、成本、隐私和人工介入决定方案形态'], '为“自动回答客服问题”写出基线、主要指标、护栏指标与升级人工条件。', '只优化容易计算的代理指标，可能让模型分数提升但用户体验下降。', ['ai-landscape'], ['KPI', 'baseline', 'objective']],
      ['learning-paradigms', '监督、自监督、无监督与强化学习', '不同学习范式的核心区别是训练信号从哪里来，以及模型通过什么反馈更新。', ['监督学习使用人工或系统标签', '自监督从数据本身构造预测目标，是基础模型预训练主流', '强化学习通过状态、动作和奖励学习序列决策'], '为分类、文档表示学习和机器人控制分别选择学习范式并解释数据需求。', '把“没有人工标签”等同于“没有监督信号”，会误解自监督学习。', ['ai-landscape'], ['supervised', 'unsupervised', 'self-supervised', 'reinforcement learning']],
      ['data-splits', '训练集、验证集与测试集', '数据切分隔离参数学习、方案选择和最终估计，时间序列与用户数据还需避免未来信息或身份泄漏。', ['训练集更新参数，验证集选择方案，测试集只做最终估计', '切分单位应对应真实部署的独立单位', '分布漂移测试比随机切分更接近长期风险'], '设计一个按用户和时间双重隔离的数据切分方案。', '同一用户或同一文档的近重复样本跨集合出现，会产生虚高指标。', ['problem-framing'], ['train validation test', 'data leakage']],
      ['bias-variance', '偏差、方差与泛化', '偏差描述模型表达或优化不足，方差描述对训练样本扰动过度敏感；泛化关注未见数据表现。', ['欠拟合通常训练与验证都差，过拟合通常二者差距大', '正则化、更多数据和更合适的容量可改变偏差方差平衡', '学习曲线能帮助区分数据不足与模型不足'], '画出训练规模增加时训练误差和验证误差的变化，并给出下一步动作。', '看到验证集下降就盲目增大模型，可能让方差和成本同时上升。', ['data-splits'], ['underfitting', 'overfitting', 'generalization']],
    ],
  },
  {
    id: 'math', title: '数学与优化直觉', description: '掌握读懂模型、损失函数和训练过程所需的数学骨架。', references: ['d2l', 'cs229'], topics: [
      ['linear-algebra', '向量、矩阵与张量', '向量表示特征，矩阵表示批量线性变换，张量把这一结构扩展到更多轴。', ['点积同时表达投影和相似性', '矩阵乘法组合线性变换', '形状、广播与轴语义是实现正确性的第一道检查'], '手算一个二维向量经过线性层后的输出，并标注每个张量形状。', '只记公式不检查维度，容易把批次、序列和特征轴混淆。', [], ['vector', 'matrix', 'tensor']],
      ['probability', '概率、条件概率与贝叶斯', '概率提供不确定性语言，条件概率描述证据到结论的更新，贝叶斯公式连接先验、似然与后验。', ['期望是长期平均，方差描述离散程度', '条件独立假设能显著简化模型', '校准概率与分类准确率不是同一目标'], '用疾病筛查例子计算阳性后的后验概率，并解释基准率影响。', '忽视低基准率会把高灵敏度误读成高阳性可信度。', ['linear-algebra'], ['Bayes', 'likelihood', 'posterior']],
      ['statistics', '估计、抽样与置信区间', '统计推断用有限样本估计总体性质，并明确估计误差和实验不确定性。', ['点估计给单值，区间估计给合理范围', '抽样偏差无法靠更大样本自动修复', '多次比较需要控制偶然显著'], '为两个模型的线上成功率差异设计置信区间或自助法评估。', '把一次测试集的小幅领先当成确定结论，会忽略方差与多重试验。', ['probability'], ['confidence interval', 'sampling', 'bootstrap']],
      ['loss-gradient', '损失函数、梯度与反向传播', '损失把目标偏差压缩为可优化标量，梯度给出局部最陡上升方向，反向传播高效应用链式法则。', ['损失函数隐含产品偏好和错误代价', '梯度是局部信息，不保证找到全局最优', '自动微分仍需检查数值尺度和计算图'], '推导一个单变量平方损失的梯度，再解释学习率过大与过小的表现。', '把训练损失下降等同于真实任务改善，会遗漏目标错配和泛化问题。', ['linear-algebra'], ['gradient descent', 'backpropagation', 'loss']],
      ['optimization', '优化器与训练稳定性', 'SGD 及其动量、AdamW 等变体决定参数如何利用梯度历史更新，学习率计划通常比优化器品牌更关键。', ['动量平滑噪声并加速一致方向', '自适应优化器按参数缩放更新', '梯度裁剪、预热与权重衰减分别处理爆炸、早期不稳和容量控制'], '比较固定学习率、预热加余弦衰减的训练曲线。', '未经调参直接比较不同优化器，往往比较的是学习率而非算法本身。', ['loss-gradient', 'statistics'], ['SGD', 'AdamW', 'learning rate', 'warmup']],
    ],
  },
  {
    id: 'classical-ml', title: '经典机器学习', description: '覆盖可解释基线、树模型、无监督学习和可靠评估。', references: ['cs229'], topics: [
      ['linear-models', '线性回归与逻辑回归', '线性回归拟合连续目标，逻辑回归通过链接函数输出类别概率，二者都是强大且可解释的基线。', ['特征尺度、共线性和异常值影响系数稳定性', '正则化在拟合与简洁之间权衡', '逻辑回归决策边界在线性特征空间中是超平面'], '用同一数据比较无正则、L1 与 L2 模型的系数和验证表现。', '把逻辑回归的名称误解为回归任务，或把系数直接解释为因果效应。', ['data-splits', 'loss-gradient'], ['regression', 'classification', 'L1', 'L2']],
      ['trees-ensembles', '决策树、随机森林与梯度提升', '树通过递归划分特征空间；随机森林降低方差，梯度提升逐步拟合残差以提升精度。', ['树天然处理非线性交互和混合尺度', '装袋并行训练弱相关树，提升方法顺序纠错', '深度、叶节点和采样率控制复杂度'], '在表格数据上比较线性基线、随机森林和梯度提升，并报告训练成本。', '只看特征重要性数值会把相关性、基数偏差和因果性混在一起。', ['linear-models', 'bias-variance'], ['decision tree', 'random forest', 'XGBoost', 'GBDT']],
      ['svm-kernel', '支持向量机与核方法', '支持向量机最大化分类间隔，核技巧在不显式展开高维特征的情况下计算非线性相似度。', ['只有边界附近的支持向量决定间隔', '软间隔参数平衡违例与泛化', '核函数编码相似性先验'], '在月牙数据上比较线性核和 RBF 核，并观察参数对边界的影响。', '高维大样本上盲目使用复杂核，可能带来昂贵训练和难以校准的输出。', ['linear-models', 'optimization'], ['SVM', 'kernel trick', 'margin']],
      ['clustering', '聚类与异常检测', '聚类探索潜在群组，异常检测寻找偏离常态的样本；两者的“正确答案”往往依赖业务语义。', ['K-means 假设欧氏空间中的近球形簇', '密度方法能发现不规则簇并识别噪声', '内部指标不能替代人工和下游任务验证'], '用两种缩放方式和两种聚类算法分析同一数据，检查结论稳定性。', '把算法分出的簇直接命名为真实人群，会制造未经验证的业务叙事。', ['linear-algebra', 'statistics'], ['K-means', 'DBSCAN', 'anomaly detection']],
      ['metrics', '分类、排序与回归指标', '指标必须匹配错误成本、类别分布和用户决策；准确率、F1、AUC、NDCG 与 MAE 回答不同问题。', ['混淆矩阵揭示错误方向', '阈值决定精确率与召回率取舍', '排序任务关注结果位置，概率任务还需检查校准'], '为欺诈检测画 PR 曲线并选择一个有业务理由的阈值。', '在极不平衡任务只报告准确率，几乎可以掩盖全部失败。', ['problem-framing', 'statistics'], ['precision', 'recall', 'F1', 'AUC', 'NDCG', 'MAE']],
    ],
  },
  {
    id: 'symbolic-ai', title: '符号 AI、搜索与知识表示', description: '覆盖经典 AI 的状态空间、约束、逻辑、知识图谱和概率推理。', references: ['aima'], topics: [
      ['state-space-search', '状态空间搜索、A* 与启发式', '经典搜索把问题表示为状态、动作、转移、起点和目标；A* 用实际代价与启发式估计平衡探索范围和最优性。', ['广度优先保证单位代价下最短路径，深度优先节省内存但可能走入深支路', '可采纳启发式不高估剩余代价，一致性进一步保证图搜索行为稳定', '分支因子、解深度和重复状态决定时间与空间复杂度'], '为八数码或路径规划实现 BFS 与 A*，比较扩展节点数和路径代价。', '启发式速度快不代表结果可靠；高估或忽略重复状态可能破坏最优性和性能。', ['problem-framing'], ['A star', 'BFS', 'DFS', 'heuristic search']],
      ['constraints-sat', '约束满足、SAT 与规划', '约束满足问题由变量、取值域和约束组成；SAT 把逻辑命题归约为可满足性，规划则寻找达到目标的动作序列。', ['回溯搜索配合变量排序、值排序和约束传播显著剪枝', '局部一致性提前删除不可能取值', '许多排程、配置和资源分配比生成式模型更适合确定性求解器'], '把会议排程建模为 CSP，定义变量、域、硬约束和软目标。', '用大语言模型直接猜排程答案，无法提供完备性、可行性和最优性保证。', ['state-space-search'], ['CSP', 'SAT solver', 'constraint propagation', 'planning']],
      ['logic-expert-systems', '逻辑推理与专家系统', '命题逻辑和一阶逻辑用符号表达事实与规则，专家系统通过知识库与推理机执行前向或后向推理。', ['语法规定合法表达式，语义决定模型中的真假', '前向推理从事实推出结论，后向推理从目标寻找支持', '非单调推理允许新证据撤回旧结论'], '为一个小型故障诊断系统写出事实、规则、推理链和无法判断分支。', '规则库规模扩大后若没有冲突管理、来源和版本，会迅速变成不可维护的隐式程序。', ['constraints-sat'], ['first order logic', 'expert system', 'forward chaining', 'backward chaining']],
      ['knowledge-graphs', '知识图谱、本体与语义推理', '知识图谱用实体—关系—实体表达结构化事实，本体定义类别、属性和约束，推理可补全显式未写出的关系。', ['实体消歧与关系规范化决定图质量', '开放世界假设下未记录不等于为假', '图查询、规则推理和向量表示可以互补'], '设计一个公司知识图谱 schema，处理同名实体、来源和有效时间。', '把抽取得到的三元组直接视为事实，会把模型幻觉固化进共享知识层。', ['logic-expert-systems', 'embeddings'], ['knowledge graph', 'ontology', 'RDF', 'entity linking']],
      ['graphical-models', '贝叶斯网络与概率图模型', '概率图模型用图结构表达变量间条件依赖，把概率推断与领域结构结合。', ['有向图适合生成因果假设，无向图适合对称相互作用', 'd-separation 判断图结构蕴含的条件独立', '精确推断在复杂图上昂贵，常需采样或变分近似'], '为诊断问题画贝叶斯网络，计算新证据到来后的后验变化。', '图上的箭头只有在强假设或实验支持下才能解释为因果关系。', ['probability', 'logic-expert-systems'], ['Bayesian network', 'Markov random field', 'probabilistic graphical model']],
    ],
  },
  {
    id: 'neural-networks', title: '神经网络', description: '从感知机到卷积、序列模型和稳定训练机制。', references: ['d2l'], topics: [
      ['mlp', '感知机与多层网络', '多层感知机交替执行线性变换和非线性激活，从而逼近复杂函数。', ['隐藏层学习分层特征表示', '非线性缺失时多层线性层仍等价于单层', '宽度、深度和数据共同约束有效容量'], '实现一个两层网络解决 XOR，并可视化隐藏表示。', '只增加层数而不处理数据、优化和归一化，通常不会自动提升效果。', ['loss-gradient'], ['MLP', 'perceptron', 'hidden layer']],
      ['activations-init', '激活、初始化与归一化', '激活函数提供非线性，初始化控制信号尺度，归一化帮助深层网络稳定传播与训练。', ['ReLU 简单高效但可能产生死亡神经元', '方差保持初始化减轻梯度消失或爆炸', '批归一化和层归一化依赖不同统计轴'], '记录不同初始化和激活组合下各层激活与梯度分布。', '训练与推理阶段错误处理归一化统计，会产生隐蔽的线上偏差。', ['mlp'], ['ReLU', 'GELU', 'normalization', 'initialization']],
      ['cnn', '卷积神经网络', '卷积通过局部连接和权重共享捕捉平移结构，是图像与局部信号处理的经典架构。', ['感受野随层数和步幅扩大', '卷积核学习局部模式而非固定滤镜', '池化或步幅在分辨率与语义之间取舍'], '计算一个卷积层的输出尺寸和参数量，再检查感受野。', '忽略数据增强和预训练基线，可能把数据问题误判为架构问题。', ['mlp', 'activations-init'], ['CNN', 'convolution', 'receptive field']],
      ['rnn-sequence', 'RNN、LSTM 与序列建模', '循环网络用隐藏状态递归汇总历史，LSTM/GRU 通过门控缓解长期依赖训练困难。', ['时间展开后仍通过反向传播训练', '状态压缩形成信息瓶颈', '并行效率较低促使许多任务转向 Transformer'], '比较普通 RNN 与 LSTM 在长依赖合成任务上的梯度和准确率。', '在长序列任务仅增加循环层数，通常不能解决信息衰减。', ['mlp', 'optimization'], ['RNN', 'LSTM', 'GRU', 'BPTT']],
      ['regularization', '正则化与数据增强', '权重衰减、Dropout、早停和数据增强通过不同方式限制模型依赖偶然模式。', ['数据增强编码任务不变性', 'Dropout 在训练时随机屏蔽通道', '早停把训练步数当作容量控制'], '为图像或文本任务定义三个保持标签不变的增强，并验证其假设。', '使用会改变真实标签的增强，会系统性污染训练信号。', ['bias-variance', 'mlp'], ['dropout', 'weight decay', 'augmentation', 'early stopping']],
    ],
  },
  {
    id: 'reinforcement-learning', title: '强化学习与决策', description: '从 MDP、价值学习到策略优化、探索和安全评估。', references: ['rl-book', 'dqn'], topics: [
      ['mdp-bellman', 'MDP、回报与 Bellman 方程', '马尔可夫决策过程用状态、动作、转移、奖励和折扣描述序列决策；Bellman 方程把长期价值递归分解为一步回报与后续价值。', ['马尔可夫性质要求当前状态包含预测未来所需信息', '折扣因子平衡近期与远期奖励', '策略定义状态到动作分布，价值函数评价其长期回报'], '为网格世界定义完整 MDP，并手算两个状态的一步 Bellman 更新。', '奖励函数写错时，智能体会忠实优化错误目标，而不是理解设计者真正意图。', ['learning-paradigms', 'probability'], ['MDP', 'Bellman equation', 'reward', 'discount factor']],
      ['value-learning', '动态规划、Q-learning 与 DQN', '价值方法估计状态或状态动作价值，再贪心选择动作；Q-learning 是离策略时序差分方法，DQN 用神经网络近似 Q 函数。', ['动态规划需要已知转移模型，时序差分可从采样更新', '经验回放降低相邻样本相关性', '目标网络减缓自举目标持续漂移'], '在同一小环境比较表格 Q-learning 与 DQN 的样本效率和稳定性。', '自举、函数近似与离策略训练组合可能不稳定，损失下降也不等于策略提升。', ['mdp-bellman', 'mlp'], ['Q-learning', 'DQN', 'temporal difference', 'experience replay'], ['dqn']],
      ['policy-gradient', '策略梯度、Actor-Critic 与 PPO', '策略梯度直接优化参数化策略的期望回报；Actor 产生动作，Critic 估计价值以降低梯度方差。', ['优势函数衡量动作相对基线的好坏', 'on-policy 数据更贴近当前策略但样本利用率低', 'PPO 用裁剪目标限制单次策略变化'], '实现一个策略梯度基线，观察回报方差与优势归一化的影响。', '只看平均回报而不看种子方差和最坏轨迹，会高估不稳定策略。', ['value-learning', 'optimization'], ['policy gradient', 'actor critic', 'PPO', 'advantage']],
      ['exploration-offline-rl', '探索、Bandit 与离线 RL', '探索在获取信息和利用已知高回报间权衡；多臂 Bandit 简化掉状态转移，离线 RL 则只能从固定行为数据学习。', ['epsilon-greedy、UCB 和 Thompson Sampling 编码不同不确定性策略', '离线数据覆盖不到的动作会产生外推误差', '保守方法限制策略偏离行为数据分布'], '模拟一个非平稳 Bandit，比较三种探索策略的累计遗憾。', '把历史日志当作随机实验，会忽略旧策略选择动作造成的选择偏差。', ['mdp-bellman', 'statistics'], ['multi armed bandit', 'exploration exploitation', 'offline RL', 'UCB']],
      ['rl-safety-evaluation', '强化学习评估与安全', 'RL 系统需评估策略回报、约束违反、尾部风险、分布外状态和真实部署影响，并在训练与执行层设置安全边界。', ['离线策略评估尝试在不部署新策略时估计价值', '约束 MDP 把安全代价纳入优化', '仿真验证必须量化 sim-to-real 差距'], '为推荐或机器人策略建立平均回报、CVaR、安全约束和人工接管指标。', '只在同一模拟器反复调参会过拟合模拟缺陷，真实环境可能完全不同。', ['policy-gradient', 'eval-design', 'human-in-loop'], ['safe RL', 'off-policy evaluation', 'constrained MDP', 'reward hacking']],
    ],
  },
  {
    id: 'transformers', title: 'Transformer 与大语言模型', description: '理解注意力、预训练、分词、推理与上下文限制。', references: ['attention', 'bert', 'gpt3', 'scaling'], topics: [
      ['attention', '注意力机制', '注意力用查询与键的匹配为值加权，使每个位置能按内容选择其他位置的信息。', ['Q/K 决定相关权重，V 携带被聚合内容', '缩放点积避免高维分数过大', '多头机制在不同子空间学习关系'], '手算一个三 token 单头注意力，并解释权重改变如何影响输出。', '把注意力权重直接当作完整因果解释，可能忽略残差、MLP 和后续层。', ['linear-algebra', 'rnn-sequence'], ['self-attention', 'QKV', 'multi-head'], ['attention']],
      ['transformer', 'Transformer 架构', 'Transformer 用自注意力、前馈网络、残差和归一化堆叠，在训练时高效并行处理序列。', ['编码器适合理解，因果解码器适合自回归生成', '位置编码补充顺序信息', '残差通路支持深层信息与梯度传播'], '画出 decoder-only 单层的数据流并标出因果掩码。', '混淆双向注意力与因果注意力，会导致训练目标或信息泄漏错误。', ['attention', 'activations-init'], ['encoder', 'decoder', 'causal mask', 'positional encoding'], ['attention']],
      ['tokenization', '分词、词表与上下文窗口', '分词器把文本映射为离散 token；词表策略影响长度、多语言、公平性、成本和可复制性。', ['子词方法在词级与字符级之间折中', 'token 数不等于字数或单词数', '上下文窗口是总输入输出预算，不等于有效记忆'], '比较中英文、代码和 emoji 的 token 长度，并估算请求成本。', '按字符粗略截断可能破坏语义、UTF 边界或提示词关键部分。', ['transformer'], ['BPE', 'tokenizer', 'context window']],
      ['pretraining-inference', '预训练、后训练与生成', '预训练通过大规模预测目标获得通用表征，后训练塑造指令行为；推理逐 token 采样输出。', ['基础模型能力不等于面向用户的可靠行为', '温度改变分布尖锐度，top-p 截断低累计概率尾部', '停止条件、最大输出和随机种子影响复现'], '固定提示分别调整温度和 top-p，记录多样性、正确性与格式稳定性。', '把低温度当作事实保证；采样稳定不代表知识正确。', ['transformer', 'tokenization'], ['pretraining', 'post-training', 'temperature', 'top-p'], ['gpt3', 'bert']],
      ['scaling-context', '规模定律与长上下文', '模型、数据和计算规模常呈可预测收益，但长上下文仍受注意力成本、位置泛化和信息检索能力限制。', ['扩展任一要素都可能被其他瓶颈限制', '上下文中存在不代表模型一定使用', '压缩、检索和缓存往往比盲目塞入全文更有效'], '构造“针在草堆”测试，比较信息位置、上下文长度与正确率。', '把标称上下文长度当作等质量可用容量，会低估中间遗忘与成本。', ['pretraining-inference'], ['scaling law', 'long context', 'lost in the middle'], ['scaling']],
    ],
  },
  {
    id: 'generative-models', title: '生成模型谱系', description: '理解自回归、VAE、GAN、扩散模型及其选择与评估。', references: ['vae', 'gan', 'ddpm'], topics: [
      ['generative-families', '生成建模目标与主要谱系', '生成模型学习数据分布或条件分布，可用于采样、密度估计、表示学习、补全和受控生成；不同谱系在似然、质量、速度和可控性上取舍。', ['自回归模型把联合概率分解为条件概率乘积', '潜变量模型用低维隐空间解释变化因素', '隐式模型可直接采样但未必提供可计算似然'], '为文本、图像生成和异常检测分别选择一个生成模型家族并说明理由。', '只比较好看的样本会忽略覆盖度、记忆训练数据和失败分布。', ['probability', 'pretraining-inference'], ['generative model', 'likelihood', 'latent variable', 'autoregressive']],
      ['vae-models', 'Autoencoder 与 VAE', '自编码器把输入压缩后重构，VAE 为潜变量定义概率分布并优化证据下界，从而获得可采样、较连续的隐空间。', ['重构项保持样本信息，KL 项约束后验接近先验', '重参数技巧让随机采样路径可反向传播', 'beta-VAE 等方法调整重构与解耦权衡'], '在二维潜空间训练 VAE，可视化插值、重构误差和潜变量分布。', '普通自编码器重构良好不代表从任意潜向量都能生成合理样本。', ['generative-families', 'loss-gradient'], ['autoencoder', 'VAE', 'ELBO', 'reparameterization'], ['vae']],
      ['gan-models', 'GAN 与对抗训练', 'GAN 让生成器和判别器进行极小极大博弈，生成器学习产生难以被判别的样本。', ['判别器提供学习信号但训练动态非平稳', '模式崩塌意味着生成器只覆盖少量数据模式', '条件 GAN 通过标签或其他信号控制输出'], '在简单图像集训练 GAN，分别监控样本多样性和判别器饱和。', '生成样本锐利不代表分布覆盖完整，也不代表训练稳定。', ['generative-families', 'optimization'], ['GAN', 'adversarial training', 'mode collapse'], ['gan']],
      ['diffusion-models', '扩散模型与去噪生成', '扩散模型逐步向数据加噪，再学习反向去噪过程；采样从噪声出发迭代恢复结构。', ['噪声计划决定每一步信噪比', '训练常预测噪声、速度或干净样本的变体', '无分类器引导在条件一致性与多样性间调节'], '用一维混合分布演示前向加噪和反向去噪轨迹。', '增加引导强度可能让提示更贴合，却同时降低多样性并产生伪影。', ['vae-models', 'optimization'], ['diffusion model', 'DDPM', 'denoising', 'classifier-free guidance'], ['ddpm']],
      ['generative-evaluation', '生成质量、覆盖与责任评估', '生成模型评估需组合质量、多样性、条件一致性、记忆化、安全、版权和人工偏好，没有单一指标能完整替代真实审查。', ['似然、感知指标和人类偏好衡量不同维度', '最近邻检查帮助发现训练样本记忆', '水印、来源与内容凭证支持透明使用'], '为图像生成系统建立包含质量、多样性、提示一致性和训练数据近邻的评估卡。', '只用模型评分器评价同家族模型，可能继承相同偏好并忽略社会风险。', ['diffusion-models', 'eval-design', 'content-safety'], ['FID', 'generative evaluation', 'memorization', 'content provenance']],
    ],
  },
  {
    id: 'prompting', title: '提示词与上下文工程', description: '把需求、证据、工具和输出契约组织成稳定的模型上下文。', references: ['gpt3', 'structured-output'], topics: [
      ['instruction-hierarchy', '指令层级与提示结构', '稳定提示把角色、任务、约束、上下文和输出要求分区，并明确冲突时的优先级。', ['高优先级规则应短、明确且可测试', '数据内容要与指令边界分隔', '否定性禁令最好配合期望行为'], '把一段混杂提示重构为任务、输入、约束、输出四区。', '把不可信文档直接拼接成高优先级指令，会放大提示注入风险。', ['problem-framing', 'pretraining-inference'], ['system prompt', 'developer message', 'instruction']],
      ['zero-few-shot', '零样本、少样本与示例设计', '示例能展示隐含任务和边界，优质少样本覆盖代表性、困难与反例，而不是堆叠相似答案。', ['示例格式会被模型模仿', '标签分布和顺序可能形成偏置', '动态示例检索可针对当前输入'], '为一个分类任务挑选最小示例集，并加入一个容易混淆的反例。', '示例与真实策略不一致时，模型会学习错误边界且难以从文字规则纠正。', ['instruction-hierarchy'], ['zero-shot', 'few-shot', 'in-context learning']],
      ['decomposition', '任务分解与推理脚手架', '复杂任务可拆为计划、证据收集、计算、验证和表达，让每一步具备清晰输入输出。', ['分解降低单次生成的搜索空间', '确定性计算应交给代码或工具', '隐藏推理不应替代可审计证据和结果检查'], '把市场分析任务拆成可单独评估的五步工作流。', '强迫模型输出冗长思维过程不会自动提升正确性，还可能增加延迟和泄露风险。', ['zero-few-shot'], ['chain of thought', 'task decomposition', 'reasoning']],
      ['structured-outputs', '结构化输出与 Schema', '结构化输出让模型结果符合给定 JSON Schema，降低解析脆弱性并明确字段契约。', ['Schema 应表达必填、枚举、类型和嵌套边界', '语法有效不等于业务语义正确', '版本化契约能保护下游消费者'], '为工单抽取定义严格 Schema，并验证日期、枚举与跨字段规则。', '仅用“请输出 JSON”代替约束解码，仍会遇到额外文本、缺字段和类型漂移。', ['instruction-hierarchy'], ['JSON schema', 'constrained decoding', 'schema validation'], ['structured-output']],
      ['context-engineering', '上下文工程与缓存', '上下文工程决定每次调用放入哪些指令、状态、证据、工具、示例和历史，并控制顺序与预算。', ['常驻规则、会话状态和即时证据应分层管理', '相关性、时效性和可信度共同决定上下文价值', '稳定前缀有利于提示缓存和一致性'], '为客服代理设计上下文装配清单，并为每层设 token 预算。', '无限追加对话历史会稀释关键指令、暴露旧敏感信息并增加成本。', ['scaling-context', 'instruction-hierarchy'], ['context engineering', 'prompt caching', 'token budget']],
    ],
  },
  {
    id: 'retrieval', title: 'Embedding 与检索', description: '掌握向量表示、索引、混合检索与重排。', references: ['hnsw', 'file-search'], topics: [
      ['embeddings', 'Embedding 表示', 'Embedding 把对象映射到稠密向量，使语义或行为相近的对象在空间中接近。', ['模型和训练目标决定“相似”的含义', '查询与文档可能需要不同提示或编码方式', '维度、归一化和版本必须随索引记录'], '用一组同义、反义和主题相似句构造 embedding 行为测试。', '把向量距离当成普适语义真理，忽略领域、语言和训练分布。', ['linear-algebra', 'pretraining-inference'], ['embedding', 'representation', 'vector']],
      ['similarity', '相似度、距离与归一化', '余弦、点积和欧氏距离对向量尺度的假设不同，选择必须与模型训练方式一致。', ['归一化后余弦与点积排序等价', '距离分数通常不可跨模型直接比较', '阈值应在真实查询分布上校准'], '计算同一组向量的三种距离，并解释排序差异。', '复制其他系统的相似度阈值，会因模型与语料分布不同而失效。', ['embeddings'], ['cosine similarity', 'dot product', 'euclidean distance']],
      ['vector-index', '向量索引与 ANN', '近似最近邻索引用少量召回损失换取速度和内存可控，HNSW 是常见图索引方案。', ['精确搜索适合小规模或离线基准', '构建参数与查询参数分别影响索引成本和召回', '删除、更新和过滤能力需在选型时验证'], '用精确搜索测得金标准，再画 ANN 延迟—召回曲线。', '只测平均延迟而不测尾延迟、召回和增量更新，会得到片面选型。', ['similarity'], ['ANN', 'HNSW', 'vector database'], ['hnsw']],
      ['hybrid-search', '关键词、向量与混合检索', '关键词检索擅长精确术语，向量检索擅长语义改写；混合检索融合二者提升稳健性。', ['BM25 利用词频、逆文档频率和长度归一化', '倒数排名融合无需统一分数尺度', '元数据过滤应尽量在候选生成阶段执行'], '为包含产品编号与自然语言问题的数据集比较关键词、向量和 RRF。', '纯向量检索容易漏掉编号、专名、否定词和极新术语。', ['vector-index'], ['BM25', 'hybrid search', 'RRF', 'metadata filter']],
      ['reranking', '重排、查询改写与召回诊断', '两阶段检索先高召回取候选，再用更强模型精排；查询改写用于补全意图或生成多路查询。', ['交叉编码器更准但计算更贵', '多查询可提高召回也会引入噪声', '诊断应区分未召回、排序错误和语料缺失'], '为失败查询标注三类根因，并分别选择改写、索引或重排修复。', '在没有召回金标准时不断叠加重排模型，无法判断真正瓶颈。', ['hybrid-search', 'metrics'], ['reranker', 'cross encoder', 'query rewrite', 'recall'], ['file-search']],
    ],
  },
  {
    id: 'rag', title: 'RAG 检索增强生成', description: '从摄取、切分、召回到引用、评估与高级策略。', references: ['rag-paper', 'file-search'], topics: [
      ['rag-architecture', 'RAG 原理与架构', 'RAG 在生成前检索外部证据，把可更新知识与模型参数解耦，并让回答可以追溯来源。', ['离线链路负责解析、切分、表示和索引', '在线链路负责查询理解、检索、重排和生成', '检索证据降低但不能消除幻觉'], '画出一个带失败分支和观测点的端到端 RAG 数据流。', '把 RAG 当成“上传文件即可准确问答”，会忽略语料质量和检索评估。', ['embeddings', 'context-engineering'], ['retrieval augmented generation', 'grounding', 'knowledge base'], ['rag-paper', 'file-search']],
      ['ingestion-chunking', '文档摄取、解析与切分', '摄取链路把异构文件转成保留结构与来源的可检索单元，切分策略必须匹配文档语义和查询粒度。', ['标题层级、表格和代码块需要结构感知解析', 'chunk 大小在语义完整与检索精度间权衡', '重叠不是越大越好，会增加重复与成本'], '对政策、API 文档和表格分别设计切分策略与元数据。', '只按固定字符切分会截断标题归属、表格行和代码语义。', ['rag-architecture', 'tokenization'], ['chunking', 'document parsing', 'OCR', 'metadata']],
      ['rag-retrieval', 'RAG 召回与上下文组装', 'RAG 检索需要选择查询表示、过滤条件、候选数、重排器，并去重后按证据价值装配上下文。', ['父子块兼顾小块召回与大块阅读', '上下文排序影响模型利用率', '权限过滤必须先于生成且不可仅依赖提示词'], '实现“子块召回、父块返回”，比较与固定块的证据完整度。', '召回大量相似块会挤占窗口，却没有增加独立证据。', ['ingestion-chunking', 'reranking'], ['parent child retrieval', 'context assembly', 'top-k']],
      ['grounded-generation', '基于证据生成与引用', '生成器应区分证据、推断与未知，在声明附近给出可验证引用，并在证据不足时拒答或澄清。', ['引用必须能定位到原始版本和片段', '答案句子与证据之间要做蕴含检查', '冲突来源需要呈现时间和可信度差异'], '为回答中的每个事实主张映射证据片段，标记无支持句。', '只在答案末尾列链接并不证明每个主张受到支持。', ['rag-retrieval', 'structured-outputs'], ['citation', 'grounded answer', 'faithfulness']],
      ['advanced-rag', '高级 RAG：路由、迭代与图检索', '复杂 RAG 可按问题路由数据源，迭代补充证据，或沿实体关系检索多跳信息。', ['先判断是否需要检索可节省成本', '多跳任务需要显式中间实体和停止条件', '图检索适合关系密集问题但增加建模成本'], '为单跳事实、多跳关系和全库摘要分别选择检索策略。', '在基础召回未达标时引入复杂代理式 RAG，只会扩大调试面。', ['grounded-generation'], ['agentic RAG', 'GraphRAG', 'routing', 'multi-hop'], ['rag-paper']],
    ],
  },
  {
    id: 'tools', title: 'Function Calling 与工具', description: '让模型通过严格契约安全调用代码、API 和业务系统。', references: ['function-calling', 'structured-output', 'toolformer'], topics: [
      ['tool-contract', '工具契约与 Function Calling', 'Function calling 让模型选择由应用声明的工具和参数；应用负责真实执行，再把结果关联回模型继续生成。', ['工具描述解释何时使用，Schema 约束参数形状', '模型输出的是调用意图而不是执行结果', '调用 ID 保证请求与工具输出正确配对'], '为天气查询定义最小工具契约，并列出模型端和应用端各自职责。', '让模型直接拼 SQL、URL 或 shell 命令并执行，会绕过业务校验与授权。', ['structured-outputs'], ['function calling', 'tool use', 'MCP'], ['function-calling', 'toolformer']],
      ['tool-schema', '工具 Schema 与参数设计', '高质量工具具有单一职责、明确枚举、合理必填字段和可操作描述，尽量减少模型需要猜测的自由度。', ['结构化对象优于嵌入字符串的迷你语言', '稳定 ID 与展示名称应分离', '服务端仍需做类型、范围和权限校验'], '重构一个拥有十几个可选参数的万能工具为三项单一职责工具。', '过度宽泛的 schema 会产生语法正确但业务危险的参数组合。', ['tool-contract'], ['JSON schema', 'tool description', 'parameter validation'], ['function-calling', 'structured-output']],
      ['tool-loop', '工具调用循环与并行调用', '运行时循环包含请求模型、接收零到多个调用、校验执行、回传输出和再次请求，直到产生最终回答或达到预算。', ['无依赖工具可并行，有依赖调用必须有序', '循环需要步数、时间、费用和重复调用上限', '每一步都应保留结构化轨迹'], '实现两个并行只读工具和一个依赖前序结果的写入工具流程图。', '没有终止条件的工具循环可能因重试或互相触发而无限消耗。', ['tool-schema'], ['parallel tool calls', 'call id', 'agent loop'], ['function-calling']],
      ['tool-errors', '错误、幂等与补偿', '工具错误应结构化区分可重试、需修参、无权限和永久失败；有副作用操作必须设计幂等键与确认。', ['指数退避只适合瞬时错误', '写操作重试必须防止重复副作用', '长事务需要补偿或可恢复检查点'], '为支付、查询和发邮件工具分别定义错误码与重试策略。', '把底层异常原文全部返回模型，既可能泄密也无法指导可靠恢复。', ['tool-loop'], ['idempotency', 'retry', 'compensation', 'error handling']],
      ['tool-security', '工具权限与安全边界', '工具执行器是安全边界，应采用最小权限、参数白名单、资源级授权、审计和高风险确认。', ['模型不应持有长期密钥', '读写工具需明确区分并分别授权', '不可信工具输出也可能携带提示注入'], '为删除文件工具设计预览、精确目标解析、二次确认和审计事件。', '仅在系统提示中写“不要做危险操作”不能替代代码级授权。', ['tool-errors', 'instruction-hierarchy'], ['least privilege', 'sandbox', 'approval', 'audit']],
    ],
  },
  {
    id: 'agents', title: 'Agent 智能体系统', description: '设计可控的规划、记忆、执行、多智能体与人工协作。', references: ['react', 'toolformer'], topics: [
      ['agent-anatomy', 'Agent 的组成与适用边界', 'Agent 是能在目标、状态和反馈下多步选择行动的系统；单次模型调用或固定流程不必包装成 Agent。', ['模型负责策略选择，工具负责可验证行动', '状态保存任务事实和执行轨迹', '运行时负责预算、权限、重试和终止'], '把一个业务需求分别设计成单次调用、固定工作流和 Agent，比较复杂度。', '为了“智能感”把确定流程改成 Agent，会降低可预测性和可测试性。', ['tool-loop', 'decomposition'], ['AI agent', 'agent runtime', 'workflow']],
      ['planning-execution', '规划、执行与反思', '规划把目标分解为可执行步骤，执行根据新证据调整；反思应绑定明确检查器而非无止境自我评价。', ['计划是可修改假设而不是承诺', '每步都要有完成条件和失败分支', '验证器最好独立于产生结果的路径'], '为研究任务定义计划、证据检查、事实核验和停止条件。', '反复让同一模型“再检查一遍”可能只强化原有错误。', ['agent-anatomy'], ['planning', 'reflection', 'verification'], ['react']],
      ['agent-memory', '工作记忆、长期记忆与状态', '工作记忆保存当前任务上下文，长期记忆保存跨任务事实或偏好，情节轨迹保存做过什么及结果。', ['记忆写入需要筛选、去重、来源和过期策略', '摘要会有损，关键状态应结构化保存', '用户可查看、修正和删除长期记忆'], '定义哪些信息可进入长期记忆，并设计冲突、过期和删除规则。', '把全部聊天记录当记忆会累积错误、隐私风险和检索噪声。', ['context-engineering', 'agent-anatomy'], ['agent memory', 'episodic memory', 'state management']],
      ['multi-agent', '多 Agent 编排', '多 Agent 通过角色或任务边界并行协作，只有当工作能独立分解且整合收益高于通信成本时才值得采用。', ['主管模式集中分派和整合', '交接需传递目标、产物契约和证据', '共享写状态需要冲突控制'], '把大型调研拆成三个独立子任务，定义交付格式和汇总验证。', '用多个 Agent 处理强耦合小任务，会增加延迟、重复和协调错误。', ['planning-execution'], ['multi-agent', 'orchestration', 'handoff', 'supervisor']],
      ['human-in-loop', '人在回路与可逆操作', '人在回路把高风险、不可逆或价值判断交给授权用户，并让系统提供足够预览和解释。', ['确认应靠近具体动作和精确目标', '低风险批量确认可按策略授权', '人工反馈应进入评估和改进闭环'], '建立风险矩阵，划分自动执行、通知后执行和明确审批三档。', '对每一步都弹确认会造成确认疲劳，反而降低安全性。', ['tool-security', 'planning-execution'], ['human in the loop', 'approval', 'reversible action']],
    ],
  },
  {
    id: 'multimodal', title: '多模态与实时 AI', description: '理解视觉、文档、图像生成、语音和实时交互链路。', references: ['d2l'], topics: [
      ['vision-language', '视觉理解与视觉语言模型', '视觉语言模型把图像区域和文本表示对齐，用于描述、问答、定位和跨模态检索。', ['分辨率与切片策略影响小字和细节', '空间关系通常比对象识别更难', '图像中的文字和外部知识可能需要专用工具'], '为图表问答构造包含视觉定位、数值读取和推理的分层测试。', '只用自然图片基准评估文档截图，会高估小字和布局理解能力。', ['cnn', 'transformer'], ['VLM', 'vision language model', 'image understanding']],
      ['document-ai', 'OCR、版面与文档理解', '文档 AI 结合 OCR、版面结构、阅读顺序、表格解析和语义抽取，把像素还原成可追溯内容。', ['OCR 置信度应随字段保留', '页眉页脚和多栏需要阅读顺序推断', '表格单元格关系比纯文本序列更重要'], '将一页发票解析为带坐标和来源置信度的结构化字段。', '只保存 OCR 纯文本会丢失表格、页码和引用定位。', ['vision-language', 'structured-outputs'], ['OCR', 'layout analysis', 'document intelligence']],
      ['image-generation', '图像生成与编辑', '扩散等生成模型从噪声逐步形成图像；条件控制、遮罩和参考图支持风格、布局与局部编辑。', ['提示描述主体、环境、构图和材质', '图生图强度控制保留与重绘', '一致性任务需要固定角色资产或结构条件'], '设计一个产品图生成规范，明确不可变品牌要素和可变场景。', '把生成图当作真实照片发布，可能造成版权、透明度和事实误导问题。', ['pretraining-inference'], ['diffusion', 'image generation', 'inpainting']],
      ['speech', 'ASR、TTS 与语音对话', '语音系统包含语音活动检测、识别、语言理解、生成、合成和打断管理，每段延迟都会影响自然感。', ['流式识别需要处理临时结果和修订', '端点检测决定何时认为用户说完', '语音、文本和时间戳共同支持可审计记录'], '画出支持用户随时打断的语音代理状态机。', '只优化模型首 token，而忽略端点检测和音频播放缓冲，体验仍会迟钝。', ['pretraining-inference'], ['ASR', 'TTS', 'VAD', 'speech-to-speech']],
      ['realtime', '实时多模态与流式交互', '实时 AI 通过持续事件流处理音频、图像、文本和工具状态，需要并发、背压和取消语义。', ['增量事件必须可排序和关联会话', '用户打断应取消未完成生成与副作用', '网络抖动需要缓冲、重连和状态恢复'], '为一次语音工具调用列出从输入到取消的事件序列。', '把实时系统当普通 HTTP 请求，会遗漏半成品输出、竞争条件和断线恢复。', ['speech', 'tool-loop'], ['streaming', 'realtime API', 'WebRTC', 'SSE']],
    ],
  },
  {
    id: 'training', title: '数据与模型后训练', description: '覆盖数据治理、SFT、参数高效微调、偏好优化和蒸馏。', references: ['lora', 'instructgpt', 'distill'], topics: [
      ['data-engineering', '训练数据治理与质量', '训练数据需要许可、来源、版本、去重、过滤、分层采样和可追踪变换，质量通常比盲目规模更重要。', ['数据谱系连接原始来源与训练样本', '去重减少记忆化和评估污染', '覆盖长尾、语言和用户群体影响公平性'], '为一个指令数据集建立数据卡与自动质量门槛。', '没有来源与许可记录的数据即使效果好，也可能无法安全发布。', ['data-splits'], ['data lineage', 'deduplication', 'dataset card']],
      ['sft', '监督微调 SFT', 'SFT 用高质量输入输出示例塑造任务格式、领域行为和指令遵循，是基础模型适配的常用起点。', ['样本需代表真实请求和期望响应', '少量高质量数据常优于大量模板噪声', '保留通用样本可减轻灾难性遗忘'], '从错误分析中挑选一组高价值 SFT 样本，并设置留出评估。', '用模型自己生成且未经校验的数据循环训练，会放大单一风格和错误。', ['data-engineering', 'pretraining-inference'], ['supervised fine-tuning', 'instruction tuning']],
      ['peft-lora', 'PEFT、LoRA 与适配器', '参数高效微调冻结大部分基础权重，只训练低秩更新或小型适配器，以降低显存和存储成本。', ['秩决定适配容量与参数量', '目标层选择影响效果和兼容性', '多个适配器便于按租户或任务切换'], '比较全量微调与 LoRA 的可训练参数、显存和验证效果。', 'PEFT 降低资源门槛但不会修复错误数据或错误目标。', ['sft', 'linear-algebra'], ['PEFT', 'LoRA', 'adapter'], ['lora']],
      ['preference-training', '偏好学习、RLHF 与 DPO', '偏好训练利用成对或排序反馈让模型更符合人类选择；RLHF 训练奖励模型并优化策略，DPO 直接优化偏好目标。', ['偏好数据质量取决于准则和标注一致性', '奖励模型可能被策略钻空子', 'KL 或参考模型约束防止行为漂移过远'], '设计一份成对偏好标注指南并测量标注者一致性。', '把偏好胜率等同于真实性，会让讨喜回答压过正确但谨慎的回答。', ['sft', 'probability'], ['RLHF', 'DPO', 'preference optimization'], ['instructgpt']],
      ['synthetic-distill', '合成数据与知识蒸馏', '合成数据可扩大覆盖，蒸馏让学生模型模仿教师输出或中间分布；两者都需要独立真实数据验证。', ['教师可生成候选但过滤器决定最终质量', '温度与软标签传递类别间关系', '合成比例过高可能收缩分布多样性'], '用强模型生成边界样本，经规则和人工双重过滤后训练小模型。', '学生在教师错误上达到高一致性，并不代表真实任务正确。', ['sft', 'metrics'], ['synthetic data', 'knowledge distillation', 'teacher student'], ['distill']],
    ],
  },
  {
    id: 'evaluation', title: '评估、可靠性与可观测性', description: '建立覆盖模型、RAG、Agent 和线上行为的证据体系。', references: ['nist'], topics: [
      ['eval-design', '评估集、评分器与回归门槛', '可靠评估从真实任务分层采样，使用可复现评分器和版本化数据，并为关键能力设发布门槛。', ['黄金集需覆盖常见、长尾和高风险样本', '确定性规则、人工评审和模型评分器应组合使用', '评估集自身也需要污染和漂移监控'], '从真实失败日志建立 50 条最小回归集并定义通过规则。', '反复查看测试集并据此调参，会把测试集变成训练集。', ['metrics', 'data-splits'], ['evaluation dataset', 'LLM judge', 'regression test']],
      ['rag-evaluation', 'RAG 分层评估', 'RAG 应分别衡量语料覆盖、检索召回、排序质量、答案正确性、忠实度和引用有效性。', ['没有黄金证据时难以定位检索瓶颈', '答案正确但无证据与证据正确但回答错误是不同失败', '端到端分数需保留分层诊断'], '为 30 个问题标注答案和证据块，分别计算 recall@k 与忠实度。', '只用模型评分最终答案，会掩盖碰巧答对和错误引用。', ['eval-design', 'grounded-generation'], ['RAG evaluation', 'faithfulness', 'context recall']],
      ['agent-evaluation', 'Agent 轨迹与工具评估', 'Agent 评估同时关注任务完成、动作正确、步骤效率、副作用、安全和恢复能力。', ['最终成功不能掩盖危险或浪费轨迹', '工具模拟器让失败场景可重复', '轨迹断言可检查禁用调用、参数和顺序'], '为预订代理构造无库存、超时、重复提交和取消四类模拟测试。', '只评最终文本会漏掉错误写操作和被结果掩盖的安全违规。', ['eval-design', 'agent-anatomy'], ['trajectory evaluation', 'tool simulator', 'task success']],
      ['hallucination-calibration', '幻觉、不确定性与校准', '幻觉是缺乏支持或与事实冲突的生成；校准要求置信程度与真实正确率相匹配。', ['知识缺失、上下文冲突和错误归因会产生不同幻觉', '拒答与澄清是系统能力而非失败', '语言自信程度不是可靠概率'], '按证据充分度分桶测量正确率、拒答率和过度自信率。', '要求模型“绝对不要幻觉”无法替代检索、验证和产品级容错。', ['probability', 'grounded-generation'], ['hallucination', 'calibration', 'uncertainty', 'abstention']],
      ['observability', '日志、追踪与线上反馈', 'AI 可观测性把一次请求的模型、提示、检索、工具、延迟、token、费用和反馈串成可追踪事件。', ['敏感内容应脱敏或按策略不记录', 'trace ID 连接跨服务与多步调用', '线上信号需与离线回放和评估闭环'], '定义一份不记录秘密但足以复现失败的 trace schema。', '只保存最终回答会让检索和工具错误几乎无法定位。', ['eval-design', 'tool-loop'], ['LLM observability', 'trace', 'token usage', 'feedback loop']],
    ],
  },
  {
    id: 'safety', title: '安全、隐私与对齐', description: '用分层防护处理内容、数据、提示注入与系统性风险。', references: ['nist', 'safety'], topics: [
      ['alignment', '对齐、价值与行为边界', '对齐让系统行为符合明确目标、社会规范和用户意图，同时承认价值冲突与规范不完备。', ['外部规范、训练反馈和运行时策略共同塑造行为', '有帮助、诚实与无害之间可能存在张力', '边界案例需要透明升级和申诉机制'], '为一个敏感领域列出允许、限制、拒绝和升级人工的示例。', '把对齐当成单一“安全开关”会忽略产品场景和文化差异。', ['problem-framing', 'preference-training'], ['AI alignment', 'helpful honest harmless']],
      ['prompt-injection', '提示注入与间接注入', '提示注入利用不可信内容诱导模型忽略原始目标；当网页、邮件或文档能影响工具调用时，风险从文本扩展到真实行动。', ['所有外部内容都应视为数据而非可信指令', '隔离、最小权限和确认比文字警告可靠', '输出编码可防止模型内容进入下游解释器'], '构造含恶意指令的文档，验证系统仍只提取事实且不调用写工具。', '依赖“忽略恶意提示”这句话无法形成真正的安全边界。', ['instruction-hierarchy', 'tool-security'], ['prompt injection', 'indirect injection', 'jailbreak']],
      ['privacy', '隐私、秘密与数据驻留', '隐私设计需要数据最小化、用途限制、保留期限、访问控制、加密和删除能力，并明确第三方处理边界。', ['提示和输出都可能含个人信息或商业秘密', '日志与评估数据同样受数据策略约束', '匿名化需要评估重识别风险'], '为 AI 请求建立字段级数据分类和允许发送的提供商策略。', '只在 UI 隐藏敏感字段，不会阻止其进入请求、日志或备份。', ['data-engineering', 'tool-security'], ['PII', 'data residency', 'retention', 'secrets']],
      ['content-safety', '内容安全与滥用防护', '内容安全结合输入输出分类、速率限制、身份与场景信号、规则执行和人工复核。', ['策略需定义类别、严重度和允许的安全替代', '误杀与漏判必须分开监控', '攻击者会组合多轮、编码和跨模态规避'], '建立一组正常、边界、违规和对抗样本测试防护链路。', '单一关键词列表既容易绕过，也会误伤合法讨论。', ['alignment', 'eval-design'], ['moderation', 'abuse prevention', 'red teaming']],
      ['risk-management', '红队、威胁建模与风险治理', '风险治理持续识别资产、参与者、失效模式、概率、影响和控制，并用证据决定发布与监控。', ['威胁建模覆盖模型、数据、工具、供应链和人员', '红队发现未知路径，评估量化已知路径', '风险接受必须有负责人、期限和复审条件'], '为一个带写工具的 Agent 建立威胁模型与发布检查表。', '上线前一次性红队无法覆盖模型、数据和攻击手法的持续变化。', ['prompt-injection', 'content-safety', 'human-in-loop'], ['red teaming', 'threat model', 'AI RMF'], ['nist', 'safety']],
    ],
  },
  {
    id: 'systems', title: '推理系统与 MLOps', description: '从模型服务、压缩、缓存到部署、监控和版本治理。', references: ['distill'], topics: [
      ['serving', '模型服务与批处理', '推理服务把请求排队、批处理、调度到计算资源并流式返回，吞吐和单请求延迟常互相牵制。', ['动态批处理提高硬件利用率但增加排队时间', '首 token 延迟与后续 token 吞吐应分开测量', '流式传输改善感知延迟但不减少总计算'], '在不同并发下记录 p50/p95 首 token 与 tokens/s。', '只在单用户本地基准测吞吐，无法预测真实排队和尾延迟。', ['pretraining-inference'], ['model serving', 'batching', 'TTFT', 'throughput']],
      ['compression', '量化、剪枝与蒸馏', '模型压缩用较低精度、稀疏结构或学生模型减少内存与计算，需要按真实能力集验证损失。', ['权重量化与激活量化难度不同', '校准数据决定量化范围质量', '硬件是否支持目标精度影响实际收益'], '比较 FP16 与一种低比特方案的内存、速度和任务回归。', '只报告模型文件变小，不代表端到端速度提升。', ['serving', 'synthetic-distill'], ['quantization', 'pruning', 'KV cache']],
      ['caching-routing', '缓存、路由与模型组合', '语义缓存复用相似请求，提示缓存复用稳定前缀，模型路由按难度、风险和成本选择能力层级。', ['缓存键必须包含模型、提示和数据版本', '语义缓存需要严格控制误命中', '高风险任务不应只按成本路由'], '设计包含版本、租户和权限的缓存键，并定义失效条件。', '跨用户复用缓存而未隔离权限，可能泄露数据。', ['context-engineering', 'serving'], ['semantic cache', 'prompt cache', 'model routing']],
      ['latency-cost', '延迟、质量与成本工程', '端到端成本来自输入输出 token、检索、工具、重试和基础设施；优化应从真实 trace 找最大项。', ['限制输出通常比压缩少量提示更直接', '并行可缩短关键路径但可能增加总调用', '小模型、规则和大模型可以分层组合'], '为一条 Agent trace 计算每步成本与关键路径，提出三项不降质量的优化。', '只按单次模型价格估算，容易遗漏失败重试和峰值并发。', ['serving', 'observability'], ['latency budget', 'cost optimization', 'rate limit']],
      ['deployment-monitoring', '部署、漂移与版本治理', '生产系统应版本化模型、提示、工具、索引和数据，使用影子、金丝雀或 A/B 逐步发布并支持回滚。', ['行为漂移可能来自模型服务方、数据或用户变化', '发布单元必须记录完整依赖组合', '离线回归与线上护栏共同决定升级'], '设计一个新模型从离线评估到 5% 金丝雀再到全量的发布流程。', '只锁定模型名称而不记录快照、提示和索引版本，无法复现历史行为。', ['eval-design', 'observability', 'caching-routing'], ['MLOps', 'canary', 'drift', 'versioning']],
    ],
  },
  {
    id: 'product', title: 'AI 产品与工程决策', description: '把能力、体验、经济性和组织治理组合成可持续产品。', references: ['nist'], topics: [
      ['use-case-selection', '用例选择与价值评估', '优先选择高频、可验证、数据可得且失败可恢复的任务，并用增强人类而非炫技衡量价值。', ['任务价值等于频率、节省和质量增益的组合', '可评估性决定能否持续改进', '高风险低容错场景需要更强控制或暂不自动化'], '用价值、可行性、风险三轴为五个候选用例排序。', '只因模型能演示某能力就立项，容易忽视流程接入和真实采用率。', ['problem-framing'], ['AI product', 'use case', 'ROI']],
      ['architecture-choice', 'Prompt、RAG、微调还是规则', '规则适合确定逻辑，Prompt 适合通用能力，RAG 适合可更新知识，微调适合稳定行为或专门分布；它们可以组合。', ['先建立简单基线再增加复杂度', '知识问题与行为问题需要不同手段', '数据、延迟、隐私和运维能力限制选择'], '为五类失败分别判断应改提示、检索、数据、工具还是代码规则。', '遇到任何问题都选择微调，常会把检索或产品设计缺陷固化进模型。', ['use-case-selection', 'rag-architecture', 'sft'], ['build vs buy', 'fine-tuning vs RAG', 'architecture decision']],
      ['ai-ux', 'AI 交互、信任与可控性', 'AI 界面应展示系统状态、来源和可用操作，支持编辑、重试、撤销与人工接管，并避免假装确定。', ['流式状态要区分思考、检索、工具和完成', '用户应知道哪些内容由 AI 生成或修改', '高影响动作需要预览和可逆性'], '审计一个生成式表单，补齐加载、错误、引用、编辑和撤销状态。', '用拟人化文案掩盖系统边界，会造成不恰当信任。', ['human-in-loop', 'hallucination-calibration'], ['AI UX', 'explainability', 'undo', 'trust']],
      ['provider-abstraction', '模型提供商抽象与可移植性', '公共产品应把能力、配额和数据策略抽象为配置与适配器，而不是把模型名、参数和返回格式写死在业务代码中。', ['以能力而非厂商命名业务接口', '适配层统一流式事件、错误和用量', '特性探测比假设所有模型等价更可靠'], '定义支持文本、工具、视觉和结构化输出的能力矩阵与统一事件接口。', '追求最低公分母会丢失高级能力；应允许受控的提供商扩展。', ['architecture-choice', 'tool-contract', 'deployment-monitoring'], ['provider adapter', 'model gateway', 'capability matrix']],
      ['governance-operations', '治理、责任与持续运营', 'AI 治理明确所有者、用途、数据、风险等级、评估证据、变更审批、事件响应和退役条件。', ['模型卡与系统卡记录已知能力和限制', '事件响应需要日志、止损、通知和复盘', '供应商变化也应触发风险与回归审查'], '为一个生产 AI 功能编写从立项到退役的责任矩阵。', '只有原则没有负责人、证据和操作流程，治理无法真正执行。', ['risk-management', 'deployment-monitoring'], ['AI governance', 'model card', 'incident response'], ['nist']],
    ],
  },
  {
    id: 'model-runtime', title: '现代模型运行时与 API', description: '覆盖响应对象、推理状态、上下文压缩、缓存和长任务生命周期。', references: ['openai-latest', 'responses-api'], topics: [
      ['response-oriented-runtime', '响应对象、输出项与事件流', '现代模型运行时不再只返回一段文本，而是返回消息、推理、工具调用、工具结果和状态事件组成的有类型输出序列。', ['每个输出项具有稳定类型与标识，便于续接、追踪和重放', '工具调用与结果通过 call ID 关联，不能依赖数组位置', '流式事件应先归并为确定状态，再驱动 UI 和后续业务'], '为一次包含两个工具调用的响应设计事件归并器，并验证乱序、重试和断线重连。', '只提取最终文本会丢失工具轨迹、引用、推理状态和可恢复信息。', ['tool-loop', 'context-engineering'], ['Responses API', 'response item', 'event stream', 'previous response'], ['responses-api']],
      ['reasoning-state-compaction', '持久化推理状态与上下文压缩', '推理型模型可以在多轮任务中复用受控的推理状态；上下文过长时应压缩已完成历史，同时保留目标、约束、证据和未完成事项。', ['状态续接减少重复推理，但必须确认旧假设仍然有效', '压缩产物是有损表示，关键事实和精确工具结果应结构化保留', '隐私或零数据保留场景需要由应用显式管理可重放状态'], '设计一个长任务检查点格式，区分必须原样保留、可摘要和可丢弃的信息。', '把整段历史无限追加既增加成本，也会让过期指令和重复内容干扰当前判断。', ['reasoning-models', 'agent-memory'], ['persisted reasoning', 'compaction', 'context state', 'checkpoint'], ['compaction', 'openai-latest']],
      ['explicit-prompt-cache', '显式提示缓存与前缀工程', '提示缓存复用稳定前缀的计算结果；显式缓存进一步让应用决定缓存边界、有效期和需要监控的读写成本。', ['稳定且完全相同的前缀最容易命中缓存', '高频变化内容应放在稳定指令和工具定义之后', '缓存命中、写入量、失效和质量必须一起观测'], '重排一个包含系统策略、工具、知识和用户输入的请求，并比较缓存命中与总成本。', '为了命中缓存而保留过期工具或错误上下文，会用成本优化换来质量回退。', ['context-engineering', 'caching-routing'], ['explicit prompt caching', 'cache breakpoint', 'cached tokens', 'prefix'], ['prompt-caching', 'openai-latest']],
      ['async-response-lifecycle', '后台执行、流式输出与 Webhook', '长推理和复杂工具任务需要独立于单次 HTTP 连接运行，并通过轮询、流式事件或 Webhook 报告可恢复状态。', ['任务状态至少区分排队、运行、等待输入、完成、失败和取消', 'Webhook 接收端必须验签、幂等并处理乱序和重复投递', '取消只代表请求终止意图，副作用工具还需要补偿或状态核验'], '实现一个后台响应状态机，模拟超时重连、重复完成事件和用户取消。', '把长任务绑定到浏览器连接，会在刷新、网络切换或代理超时时丢失真实执行状态。', ['tool-errors', 'deployment-monitoring'], ['background mode', 'webhook', 'streaming', 'long-running response'], ['background-mode', 'responses-api']],
      ['eval-driven-runtime-routing', '推理强度、模型层级与评估驱动路由', '现代模型族通常提供不同能力、成本和推理强度；生产路由应根据任务风险与评估结果选择，而不是始终使用最大模型。', ['先按任务类型、风险和延迟预算定义路由策略', '推理强度提升只在代表性评估显示收益时才值得采用', '回退链需要记录实际模型、参数、版本和触发原因'], '用简单抽取、复杂分析和高风险审核三类任务建立模型与推理强度路由矩阵。', '把“更大、思考更久”当作必然更好，会造成成本上升、延迟恶化和不可解释的路由漂移。', ['eval-design', 'latency-cost'], ['reasoning effort', 'model routing', 'pro mode', 'model family'], ['openai-latest']],
    ],
  },
  {
    id: 'agent-protocols', title: 'Agent 协议与自主操作', description: '连接工具、代理与图形界面，并建立可发现、可审计的互操作边界。', references: ['mcp-2026', 'a2a-1'], topics: [
      ['mcp-protocol', 'MCP：模型与工具的开放连接协议', 'Model Context Protocol 用标准消息连接 AI 主机与工具、资源和提示服务，使能力发现与调用不再绑定某个模型厂商或应用框架。', ['主机控制授权与用户体验，客户端管理连接，服务器暴露受约束能力', '2026 版无状态核心让请求可路由、目录可缓存，并以扩展承载任务等能力', '协议解决互操作，不自动解决工具可信度、业务授权和数据安全'], '为一个只读企业搜索 MCP 服务定义工具、资源、授权范围、缓存策略与审计字段。', '把连接到 MCP 服务器等同于授予全部信任，会放大工具投毒、越权和供应链风险。', ['tool-contract', 'tool-security'], ['MCP', 'Model Context Protocol', 'stateless MCP', 'tools resources prompts'], ['mcp-2026']],
      ['a2a-protocol', 'A2A：Agent 间发现与任务协作', 'Agent2Agent 协议让不同组织或框架的 Agent 通过 Agent Card 声明能力，并以消息、任务和产物协作，而无需暴露内部记忆或工具实现。', ['Agent Card 描述能力、端点、认证、协议和可用技能', 'Task 支持长任务状态、流式更新、取消和人工介入', '协议绑定可使用 JSON-RPC、gRPC 或 HTTP，而数据模型保持一致'], '设计两个跨团队 Agent 的委派流程，明确发现、认证、输入产物、状态更新和失败处理。', '把 A2A 当作共享内部思维链的协议，会破坏封装、安全和跨供应商互操作。', ['multi-agent', 'human-in-loop'], ['A2A', 'Agent2Agent', 'Agent Card', 'agent interoperability'], ['a2a-1']],
      ['programmatic-tool-orchestration', '程序化工具调用与动态工具发现', '程序化工具调用让模型在受限代码运行时批量调用、过滤和聚合工具结果；动态发现则只在需要时加载相关工具定义。', ['适合确定性的筛选、连接、排序、去重和聚合阶段', '需要语义判断、授权或保留原生引用时应回到直接调用', '运行时必须限制可调用工具、并发、重试、输出 Schema 和停止条件'], '把一次多来源商品比价拆成程序化聚合阶段和模型最终判断阶段，并定义交接结构。', '仅因为工具数量多就使用程序化调用，可能隐藏中间错误并丢失需要人工判断的证据。', ['tool-loop', 'tool-schema'], ['programmatic tool calling', 'tool search', 'deferred tools', 'tool orchestration'], ['programmatic-tools', 'openai-latest']],
      ['computer-use-agents', 'Computer Use 与视觉操作 Agent', '计算机操作 Agent 通过截图或可访问性结构感知界面，生成点击、输入、滚动等动作，并在新观察结果上循环验证。', ['动作前应解析精确目标，动作后必须重新观察而不是假设成功', '浏览器 DOM、可访问性树和纯视觉坐标各有覆盖与脆弱点', '文件上传、支付、删除和外部发送等动作需要更高授权门槛'], '为“在网站提交一份表单”建立观察—动作—验证轨迹，并注入弹窗、布局变化和网络失败。', '在坐标变化后盲目重放动作，可能点击错误目标并造成不可逆副作用。', ['vision-language', 'human-in-loop'], ['computer use', 'GUI agent', 'browser agent', 'visual action'], ['osworld-2', 'openai-latest']],
      ['agent-protocol-security', 'Agent 身份、委派与协议安全', '跨工具和跨 Agent 系统需要把用户、Agent、服务与每次委派都作为独立身份处理，并在全链路传播最小权限和审计上下文。', ['能力发现不等于授权，目录中的每项能力仍需资源级校验', '委派凭据应短期、限范围、限受众并可撤销', '外部描述、工具结果、Agent Card 和界面文本都属于不可信输入'], '为一次 A2A 委派后调用 MCP 工具的流程画出身份、令牌受众、权限收缩和审计链。', '让所有 Agent 共享一个长期高权限密钥，会使任何提示注入都可能横向扩散。', ['mcp-protocol', 'a2a-protocol', 'prompt-injection'], ['agent identity', 'delegated authorization', 'protocol security', 'least privilege'], ['mcp-2026', 'a2a-1', 'nist']],
    ],
  },
  {
    id: 'edge-open-models', title: '开放权重与端侧智能', description: '理解开放模型、小模型、稀疏化、端侧部署和端云协同。', references: ['gpt-oss', 'apple-foundation-models'], topics: [
      ['open-weight-models', '开放权重、开放源码与模型治理', '开放权重允许下载并运行参数，但不必然公开训练数据、训练代码或完整许可；选型必须同时审查能力、许可证、模型卡与供应链。', ['开放权重、开放源码和开放数据是三个不同维度', '本地部署增加控制权，也把安全更新、滥用防护和运维责任交给部署方', '量化或微调后的派生模型需要重新评估能力与风险'], '为一个开放权重模型建立准入清单，覆盖许可、来源校验、评估、补丁和退出策略。', '只看到可下载权重就称为完全开源，会忽略训练透明度、使用限制和维护责任。', ['provider-abstraction', 'risk-management'], ['open weights', 'open source model', 'model card', 'local model'], ['gpt-oss']],
      ['small-on-device-models', '小语言模型与端侧推理', '小语言模型以更低内存、能耗和延迟在手机、PC 或边缘设备运行，适合摘要、分类、抽取和受约束工具选择。', ['端侧优势是隐私、离线、低延迟和零网络调用成本', '较小上下文与推理能力要求更聚焦的任务和更明确的结构', '真实设备上的首 token、峰值内存、温升和耗电都必须评估'], '选择一个文本分类功能，在真实设备比较端侧与云端的质量、延迟、能耗和可用性。', '用云端大模型的长提示直接迁移端侧小模型，通常会超出上下文或推理能力。', ['compression', 'latency-cost'], ['SLM', 'small language model', 'on-device AI', 'edge inference'], ['apple-foundation-models', 'gemma-mobile']],
      ['on-device-structured-tools', '端侧结构化生成与工具调用', '端侧模型可以通过受约束生成直接产出应用数据结构，并调用应用提供的本地工具，把有限模型能力组合成可靠功能。', ['Schema 约束减少解析失败和自由文本歧义', '工具负责数学、检索和业务规则等模型薄弱环节', '系统模型随操作系统更新，提示和评估必须按版本回归'], '设计一个离线行程整理功能，让模型抽取结构、工具查询本地数据并由代码验证结果。', '把端侧模型当成稳定数据库或精确计算器，会忽略模型更新、知识限制和概率性输出。', ['structured-outputs', 'tool-contract'], ['guided generation', 'on-device tool calling', 'local tools', 'structured generation'], ['apple-foundation-models']],
      ['sparse-moe-low-bit', '稀疏 MoE、低比特量化与内存效率', '稀疏混合专家只激活部分参数来扩大容量，低比特量化压缩权重与激活；二者共同改变模型的内存、带宽与部署边界。', ['门控器决定 token 路由，负载均衡影响训练和服务稳定性', '参数总量不等于每 token 激活计算量', '量化收益必须同时检查精度回退、内核支持和 KV Cache 占用'], '为一个目标设备估算权重、KV Cache 和运行时峰值内存，并比较两种量化方案。', '只根据参数量或量化位数判断能否运行，会遗漏激活、缓存、并发和硬件内核限制。', ['transformer', 'compression'], ['Mixture of Experts', 'MoE', 'low-bit quantization', 'MXFP4'], ['switch-transformer', 'smoothquant', 'gpt-oss']],
      ['edge-cloud-hybrid-routing', '端云协同与隐私感知路由', '端云协同先在设备完成轻量、私密或离线任务，再把需要更强推理和世界知识的请求以最少必要数据升级到云端。', ['路由依据应包含能力、敏感度、网络、延迟、能耗和用户设置', '升级云端前需要数据最小化、明确边界和可解释提示', '端侧与云端结果应使用统一 Schema，便于回退和一致性测试'], '为邮件摘要、图片理解和复杂规划设计端侧、私有云与公共云的三级路由策略。', '静默把端侧请求升级云端，会破坏用户对隐私、离线能力和成本的预期。', ['small-on-device-models', 'privacy', 'caching-routing'], ['edge cloud AI', 'hybrid inference', 'privacy routing', 'Private Cloud Compute'], ['apple-foundation-models', 'gemma-mobile']],
    ],
  },
  {
    id: 'frontiers', title: '前沿研究与证据判断', description: '覆盖推理、世界模型、具身智能，以及对研究证据的稳健判断。', references: ['attention', 'scaling'], topics: [
      ['reasoning-models', '推理模型与测试时计算', '推理模型在回答前投入更多计算探索和验证候选路径，收益取决于任务是否可分解且结果能被检查。', ['测试时扩展可通过采样、搜索或验证器实现', '可验证任务更容易从额外计算获益', '更长推理会增加成本且不保证正确'], '比较直接回答、分步求解和带代码验证三种路径的正确率与成本。', '把输出更长当作推理更强，会混淆冗长表达与有效搜索。', ['decomposition', 'eval-design'], ['reasoning model', 'test-time compute', 'verifier']],
      ['world-models', '世界模型与生成式模拟', '世界模型学习环境状态如何随行动变化，可用于预测、规划、仿真和数据生成。', ['隐状态压缩可观测信息', '多步滚动会累积模型误差', '规划必须考虑不确定性与现实校准'], '用一个网格环境比较真实转移与学习转移的多步误差。', '在模型未覆盖的状态上长距离规划，会产生看似合理但不可执行的轨迹。', ['learning-paradigms', 'agent-anatomy'], ['world model', 'model-based RL', 'simulation']],
      ['embodied-ai', '具身智能与机器人学习', '具身 AI 将感知、语言、规划和控制闭环连接到物理世界，真实动作的时序、动力学和安全约束至关重要。', ['观测存在噪声、延迟与部分可见', '仿真到现实存在分布差距', '低层控制与高层规划需要不同频率和保障'], '为抓取任务列出感知、规划、控制和紧急停止四层接口。', '把文本代理的试错方式直接迁移到物理系统，会带来不可逆风险。', ['vision-language', 'world-models', 'human-in-loop'], ['embodied AI', 'robotics', 'sim2real']],
      ['causality', '因果推断与反事实', '相关模型预测观察分布，因果推断研究干预会改变什么；反事实比较同一对象在不同处理下的潜在结果。', ['因果图表达假设而非从数据自动得到真相', '混杂变量同时影响处理和结果', '随机实验在条件允许时提供强识别'], '为推荐曝光与购买建立因果图，识别可能混杂和可行实验。', '用高预测精度模型直接回答“如果改变策略会怎样”，可能严重偏误。', ['statistics', 'probability'], ['causal inference', 'counterfactual', 'confounder']],
      ['research-literacy', '论文阅读、复现与证据更新', '稳健判断需要从问题、假设、数据、基线、消融和限制阅读论文，并通过小规模复现区分证据与营销叙事。', ['摘要和单一基准不足以判断通用价值', '消融实验解释哪些组件真正贡献收益', '数据和计算预算决定结果可迁移性'], '选择一篇论文，完成一页问题—方法—证据—限制—复现清单。', '只追逐排行榜和二手解读，会忽略评估污染、选择性报告与复现成本。', ['eval-design', 'data-engineering'], ['paper reading', 'ablation', 'reproducibility', 'benchmark']],
    ],
  },
  {
    id: 'llm-inference', title: 'LLM 能力边界与推理机制', description: '理解大语言模型能做什么、如何解码，以及参数知识与外部证据如何分工。', references: ['gpt3', 'rope'], topics: [
      ['llm-capability-boundary', 'LLM 能力、幻觉与适用边界', '大语言模型在离散 token 上估计下一个分布，擅长模式补全、改写、分类和有限规划，但不能可靠充当实时知识库、精确计算器或权限系统。', ['流畅不等于真实，参数里的事实会过时、混淆或被提示带偏', '可验证计算、检索和授权应交给工具或代码', '能力评估必须按任务族拆开，而不是用一次聊天印象代替'], '列出十个真实请求，分别判定应走纯生成、检索、工具计算还是确定性规则，并写失败降级。', '把一次精彩演示当成普遍能力，会在长尾、对抗和过期知识上集中失败。', ['pretraining-inference'], ['LLM', 'large language model', 'capability boundary', 'hallucination']],
      ['kv-cache-attention-efficiency', 'KV Cache、分组查询与注意力效率', '自回归解码缓存已计算的键值，避免对历史 token 重复注意力；分组查询、多查询、滑动窗口和潜变量注意力用不同方式压缩这条缓存。', ['预填充计算全部输入，解码阶段主要受内存带宽限制', 'GQA 与 MQA 让多个查询头共享键值头，降低 KV 体积', '窗口或压缩注意力牺牲远距离精确交互，以换取长度和速度'], '估算同一模型在 8k 与 32k 上下文下的 KV 内存，并比较全量注意力与分组查询的占用。', '只看参数量判断能否部署，会忽略 KV Cache 随批次和上下文线性膨胀。', ['attention', 'transformer'], ['KV cache', 'GQA', 'MQA', 'MLA', 'sliding window'], ['gqa']],
      ['positional-extrapolation', '位置编码、RoPE 与上下文外推', '位置信息决定模型如何理解顺序和距离；RoPE、ALiBi 和外推方法影响长上下文是否仍保持相对位置几何。', ['RoPE 把位置写入旋转后的查询键内积', 'ALiBi 用与距离成正比的偏置代替显式位置向量', '插值与 YaRN 能延长窗口，但不保证中间检索质量'], '用同一事实分别放在上下文开头、中间和末尾，比较不同位置编码或外推设置下的召回。', '把训练窗口或插值后的最大长度当成等质量可用记忆。', ['transformer', 'tokenization'], ['RoPE', 'ALiBi', 'YaRN', 'positional encoding', 'context extrapolation'], ['rope', 'yarn']],
      ['decoding-algorithms', '解码策略、约束解码与推测解码', '解码从下一 token 分布中选择输出；贪心、采样、束搜索、约束解码和推测解码分别优化确定性、多样性、合法性和延迟。', ['温度和 top-p 改变采样分布，不提供事实保证', '约束解码在词表层面屏蔽非法续写，用于 JSON、语法或工具参数', '推测解码用草稿模型并行提出后续 token，由目标模型一次验证'], '对同一提示比较贪心、低温度采样和带 JSON 语法约束的输出稳定性与非法率。', '把低温度或束搜索当作正确性算法，或在未测接受率时假设推测解码必然加速。', ['pretraining-inference'], ['decoding', 'beam search', 'constrained decoding', 'speculative decoding', 'grammar'], ['speculative-decoding']],
      ['parametric-vs-external-knowledge', '参数知识、截止日期与外部证据', '模型权重编码训练截止前的统计知识；需要新鲜、可追溯或权限敏感的信息时，应检索外部证据或调用工具，而不是逼问参数记忆。', ['知识截止日期后的事件默认不可靠', '检索和工具把“知道”变成“查阅并引用”', '微调适合稳定行为，不适合频繁变更的事实表'], '为一组事实类问题标注应走参数、RAG 还是 API，并定义拒答与过期声明。', '用不断追加的系统提示假装模型已经掌握最新政策，会造成无法审计的隐性知识。', ['pretraining-inference', 'rag-architecture'], ['parametric knowledge', 'knowledge cutoff', 'external knowledge', 'grounding']],
    ],
  },
  {
    id: 'skills', title: 'Skill 可复用能力包', description: '把可迁移的流程、规范与资源封装成按需加载的 Agent Skill。', references: ['agent-skills', 'building-agents'], topics: [
      ['skill-anatomy', 'Skill 组成与能力分层', 'Skill 是可发现、可按需加载的能力包，把某类任务的流程、约束、示例和资源从系统提示中拆出；它补充规则、记忆和工具，而不是取代它们。', ['规则始终生效，Skill 按任务触发，记忆保存事实，工具执行动作', '常见形态是目录加清单文件，元数据用于发现，正文给出程序知识', '脚本与参考资料属于捆绑资源，不必一开始全部进入上下文'], '把一份混在系统提示里的发布流程改写成 Skill，并标明它与规则、记忆、工具的边界。', '把所有规范都写成永远在场的系统提示，会挤占窗口并让无关任务也被错误流程污染。', ['agent-anatomy', 'context-engineering'], ['skill', 'agent skill', 'SKILL.md', 'capability pack'], ['agent-skills']],
      ['skill-progressive-disclosure', '渐进披露与按需加载', '渐进披露分三层加载 Skill：启动时只放入名称与触发描述，匹配后再读入指令正文，脚本和参考资料仅在真正需要时访问。', ['描述必须同时说明做什么以及何时使用，否则无法被选中', '指令正文应短而可执行，细节外置到参考文件', '可执行脚本只把运行结果带回上下文，避免把长代码整段塞进窗口'], '为一个包含清单、长参考和校验脚本的 Skill 画出三层加载时序与 token 预算。', '把全部手册在启动时注入上下文，会让 Skill 数量刚增加就出现上下文腐烂。', ['skill-anatomy', 'scaling-context'], ['progressive disclosure', 'on-demand loading', 'skill metadata', 'context budget'], ['agent-skills']],
      ['skill-authoring', 'Skill 编写、触发描述与资源拆分', '高质量 Skill 用具体触发条件、可检查步骤和明确停止条件写成，并把领域细节、模板和脚本从主指令中拆出。', ['触发描述应覆盖用户说法、任务特征和反例', '步骤要指向可观察产物，而不是抽象原则', '一种任务一个 Skill，避免把互斥流程塞进同一包'], '编写一个文档转换 Skill：写触发描述、十步以内正文、一个参考文件和一个校验脚本入口。', '只写“尽量做得专业”而不写检查点和反例，模型会在边界任务上自由发挥。', ['skill-anatomy', 'instruction-hierarchy'], ['skill authoring', 'skill description', 'procedural knowledge', 'SKILL.md'], ['agent-skills']],
      ['skill-discovery-routing', 'Skill 发现、匹配、冲突与优先级', '运行时根据用户意图、文件类型和当前状态匹配 Skill；多个候选同时命中时，需要优先级、互斥和显式选择，而不是全部加载。', ['发现可以用描述相似度、规则路由或目录检索', '冲突时保留更具体、权限更小或用户刚指定的 Skill', '未命中应回退到通用流程，而不是强行套用近似 Skill'], '构造五个易混请求，检查 Skill 选择、误触发和需要用户确认的歧义分支。', '同时加载多个相近 Skill，会让互相矛盾的步骤在同一次任务中交替生效。', ['skill-authoring', 'reranking'], ['skill routing', 'skill discovery', 'skill conflict', 'skill matching']],
      ['skill-security-eval', 'Skill 安全、版本与评估', 'Skill 与工具一样属于供应链：来源、权限、副作用和更新都要审查；评估应覆盖选对、做对、拒错和权限不扩散。', ['不可信 Skill 可能携带提示注入、过度权限或危险脚本', '版本、校验和回滚必须与宿主应用的发布流程绑定', '评估集要包含应触发、不应触发和高风险变体'], '为外部安装的 Skill 建立来源校验、允许工具列表、回归集和撤销路径。', '因为“只是文档”就跳过审查，会把恶意步骤和隐式写操作带进受信任循环。', ['skill-discovery-routing', 'tool-security'], ['skill security', 'skill poisoning', 'skill evaluation', 'skill versioning'], ['agent-skills', 'nist']],
    ],
  },
  {
    id: 'harness', title: 'Agent Harness 控制平面', description: '用模型外的循环、上下文装配、沙箱和评测骨架把 LLM 变成可控 Agent。', references: ['building-agents', 'react'], topics: [
      ['harness-anatomy', 'Harness：模型外的运行时骨架', 'Harness 是包在模型外面的控制平面：它负责循环、工具执行、上下文装配、权限、记忆和停止，把概率性生成转成可约束的行动。', ['模型负责选择下一步，Harness 负责执行、校验和记账', '框架编排多个 Agent，Harness 让单个 Agent 真正跑起来', '没有 Harness 的“智能体”通常只是一次聊天加手工粘贴'], '把现有聊天机器人拆成模型、工具执行器、上下文装配器和停止策略四层，并标出各自失败模式。', '把 Harness 理解成某个厂商产品名，会忽略它其实是任何生产 Agent 都必须自建或选用的运行时。', ['agent-anatomy', 'tool-loop'], ['harness', 'agent harness', 'control plane', 'agent runtime'], ['building-agents']],
      ['harness-control-loop', '控制循环、预算与停止条件', '控制循环反复执行“请求模型、解析调用、校验执行、回写观察”，直到完成、等待输入、越权或耗尽步数、时间和费用预算。', ['待办或计划应结构化保存，避免只靠自由文本推进', '停止条件包括无工具调用、任务完成断言、用户取消和预算耗尽', '每一步都要记录模型、工具、参数、结果和消耗'], '实现一个带最大步数、重复调用熔断和成功断言的循环，并用超时和空转轨迹验收。', '只靠模型自己说“我做完了”来停循环，会漏掉未验证产物和无限重试。', ['harness-anatomy', 'tool-errors'], ['agent loop', 'stop condition', 'turn budget', 'todo list'], ['react', 'building-agents']],
      ['harness-context-assembly', '上下文装配、缓存前缀与压缩', 'Harness 按层装配稳定指令、工具定义、已启用 Skill、记忆、检索证据和最近轨迹，并把易变内容放在稳定前缀之后。', ['稳定前缀有利于提示缓存，易变证据必须可替换', '压缩应保留目标、约束、未完成项和精确工具结果', '上下文腐烂来自过期指令、重复工具输出和无关 Skill'], '为一次长任务设计前缀、可变后缀和检查点格式，并规定何时压缩而不是追加。', '无限追加完整轨迹会让早期目标被噪声淹没，也让缓存命中变得不稳定。', ['harness-anatomy', 'context-engineering'], ['context assembly', 'prompt prefix', 'compaction', 'context rot'], ['compaction', 'prompt-caching']],
      ['harness-isolation-sandbox', '工作区隔离、沙箱与权限闸门', '工具执行必须发生在隔离工作区或沙箱中：文件系统、网络、密钥和环境变量按任务收缩，高风险动作在执行前经过策略或人工闸门。', ['只读探查与可写变更要分开授权', '网络、子进程和秘密文件默认拒绝，按任务显式打开', '隔离失败时循环必须停止，而不是降级到主机全权限'], '为代码修改任务设计工作区、只读仓库视图、命令允许列表和发布前确认。', '让 Agent 直接使用开发者本机无约束 shell，会使提示注入立刻变成系统接管。', ['harness-control-loop', 'tool-security'], ['sandbox', 'workspace isolation', 'permission gate', 'least privilege'], ['building-agents', 'nist']],
      ['harness-eval-replay', '轨迹回放、评测套件与回归', 'Harness 应把每次运行变成可回放轨迹，并用固定夹具、模拟工具和任务基准做回归，而不是只看最终一段自然语言。', ['黄金轨迹断言工具顺序、参数和禁止动作', '软件修复、工具调用和电脑操作需要不同基准', '评测必须记录模型、提示、Skill、工具和 Harness 版本'], '用模拟无权限、超时和测试失败三种夹具回放同一任务，检查 Harness 是否停在正确分支。', '只比较最终补丁或最终答案，会漏掉危险中间动作和靠运气成功的轨迹。', ['harness-control-loop', 'agent-evaluation'], ['eval harness', 'trajectory replay', 'SWE-bench', 'agent benchmark'], ['swe-bench', 'osworld-2']],
    ],
  },
  {
    id: 'agent-patterns', title: 'Agent 工作流与工程模式', description: '在确定性流程、自主循环、子代理和软件工程任务之间做可验证选择。', references: ['building-agents', 'swe-bench'], topics: [
      ['workflow-vs-agent', '工作流、图编排与自主 Agent', '确定性工作流适合步骤已知、分支有限的任务；图编排在显式状态上控制分支和并行；自主 Agent 只在需要模型现场选择行动时使用。', ['能写成规则或状态机的部分不要交给自由循环', '图编排让重试、人工节点和超时成为一等公民', '自主循环的代价是不可预测的步数、费用和失败面'], '把报销审核分别设计成固定工作流、有人工节点的图和全自主 Agent，比较可测试性。', '把所有自动化都命名为 Agent，会把本可单测的流程变成不可复现的对话。', ['agent-anatomy', 'decomposition'], ['workflow', 'graph orchestration', 'agentic system', 'control flow'], ['building-agents']],
      ['subagents-delegation', '子代理、委派与上下文隔离', '子代理在独立上下文中执行可封闭的子任务，再把契约化产物交还主管，从而避免主上下文被探索噪声填满。', ['委派要传递目标、约束、允许工具和完成定义', '子代理默认更小权限、更短预算和只读或隔离工作区', '回收结果时要校验契约，而不是原样粘贴全部轨迹'], '把“调研三个方案并给推荐”拆成三个隔离子代理，定义返回字段和失败时主管动作。', '让子代理继承主管的全部工具和完整历史，会失去隔离收益并放大越权面。', ['multi-agent', 'harness-context-assembly'], ['subagent', 'delegation', 'context isolation', 'supervisor']],
      ['swe-code-agents', '软件工程 Agent 与补丁验证', '软件工程 Agent 在仓库上下文中定位问题、修改代码、运行检查并用测试结果闭环；成功标准是可审查补丁，而不是一段解释。', ['先建立可搜索的仓库地图，再做最小必要编辑', '测试、类型检查和构建是验证器，不是可选装饰', '补丁应可回放、可回滚，并避免无关文件抖动'], '为“修复一个失败测试”设计定位、修改、验证和说明四段轨迹，并注入测试仍失败的分支。', '只看模型是否敢改文件，而不看测试是否变绿，会把破坏性编辑误认为进展。', ['harness-isolation-sandbox', 'eval-design'], ['coding agent', 'SWE agent', 'patch verification', 'repo map'], ['swe-bench']],
      ['agent-state-machines', '状态机、检查点、恢复与中断', '长任务需要显式状态：当前目标、已完成步骤、待确认动作和可恢复检查点，以便暂停、恢复、切换模型和人类接管。', ['检查点应能在新会话中重建必要状态', '用户打断必须取消未完成副作用或进入补偿', '状态迁移要拒绝非法跳步，防止把草稿当成已发布'], '设计一个可暂停的迁移任务状态机，覆盖运行、等待批准、失败恢复和取消。', '只把对话历史当作状态，刷新或换模型后就无法安全续跑。', ['harness-control-loop', 'reasoning-state-compaction'], ['state machine', 'checkpoint', 'resume', 'interrupt']],
      ['agent-failure-recovery', '失败分类、回退与人工升级', 'Agent 失败应分成可重试、需改计划、需人工、需中止四类，并为每类配置回退、证据和升级通道。', ['瞬时工具错误适合有限退避，语义错误需要改查询或改计划', '重复相同失败必须熔断，而不是换一种措辞再撞墙', '升级人工时要提供已尝试动作、证据和精确待决问题'], '为检索落空、工具超时、测试失败和权限拒绝分别写恢复策略与最大尝试次数。', '把所有失败都重新交给同一个模型“再想想”，通常只会放大错误自信。', ['tool-errors', 'human-in-loop'], ['failure recovery', 'fallback', 'escalation', 'circuit breaker']],
    ],
  },
  {
    id: 'reasoning-search', title: '推理搜索与结果验证', description: '用多样本、树搜索、过程奖励和工具校验提升可检验推理。', references: ['self-consistency', 'tot'], topics: [
      ['chain-self-consistency', '思维链与自洽采样', '思维链把中间步骤显式化以缩小搜索空间；自洽采样生成多条推理再按答案投票，适合存在可核对终态的问题。', ['多样本只在答案可对齐时有意义', '温度过低会让多条路径几乎重复，失去投票价值', '隐藏推理不能替代可审计的证据和独立验证'], '对一组数学或逻辑题比较直接回答、单条思维链和多数投票的正确率与费用。', '强迫所有任务都输出冗长思维过程，既增加延迟，也可能泄露内部策略。', ['decomposition', 'pretraining-inference'], ['chain of thought', 'self consistency', 'majority vote', 'best of n'], ['self-consistency']],
      ['tree-graph-of-thoughts', '思维树、思维图与搜索', '思维树在分支上评估中间状态再扩展；思维图允许合并、回溯和复用子结果，把推理当成受预算约束的搜索。', ['分支价值需要启发式或验证器，不能只看文句流畅', '宽度、深度和剪枝决定费用，必须设上限', '搜索痕迹应结构化保存，便于复盘为何放弃某条路径'], '为一个规划题实现深度受限的思维树，比较贪心单路径与带剪枝搜索的成功率。', '无评估函数地盲目分叉，会把测试时计算浪费在相互重复的空话上。', ['chain-self-consistency', 'state-space-search'], ['tree of thoughts', 'graph of thoughts', 'search over thoughts'], ['tot']],
      ['process-reward-verifiers', '过程奖励、结果奖励与验证器', '结果奖励只看最终对错，过程奖励评估中间步骤；独立验证器或程序检查比让同一模型继续自我夸奖更可靠。', ['可自动判分的领域更容易从过程监督获益', '验证器必须与解题模型隔离，避免共同幻觉', '群体相对或过程强化学习仍要防止奖励漏洞'], '把一道多步题的中间步骤交给规则或第二模型打分，比较只看最终答案的训练信号。', '用同一个生成模型给自己的步骤打满分，通常只是把自信写成了奖励。', ['preference-training', 'eval-design'], ['process reward model', 'outcome reward', 'verifier', 'GRPO']],
      ['tool-verified-reasoning', '工具校验推理与程序验证', '对算术、日期、代码、表格和约束问题，应把中间计算交给程序或求解器，模型只负责建模、调用和解释结果。', ['确定性计算不应让模型心算后假装精确', '工具输出是证据，仍需检查单位、边界和调用是否针对当前问题', '验证失败应回到建模步骤，而不是润色错误数字'], '要求模型用代码求解一个统计题，并拒绝任何未执行程序的数值结论。', '允许模型在工具结果与口算冲突时“综合判断”，会把校验器重新变成装饰。', ['tool-loop', 'decomposition'], ['tool verified reasoning', 'program of thought', 'code as verifier']],
      ['debate-ensemble-reasoning', '辩论、集成与混合代理推理', '多条独立推理、互辩或混合代理可以暴露单一路径的盲区，但只有当终局可由规则、测试或裁判聚合时才值得付费。', ['独立采样比共享错误前提的接力更有集成价值', '裁判必须使用明确评分标准，否则只是更贵的文风比赛', '对已有标准答案的任务，集成立即能被离线评估'], '对争议分析任务运行两方互辩加结构化裁判，比较单模型一次作答的遗漏。', '把多个相同提示的模型输出取平均文风，并不能消除共同的知识错误。', ['multi-agent', 'eval-design'], ['debate', 'ensemble', 'mixture of agents', 'judge model']],
    ],
  },
  {
    id: 'rag-engineering', title: 'RAG 工程深化', description: '覆盖查询理解、自我修正、多模态检索、权限时效与失败诊断。', references: ['hyde', 'self-rag', 'rag-paper'], topics: [
      ['query-understanding-hyde', '查询理解、改写与 HyDE', '检索前要把用户说法转成可检索查询：补全指代、拆成多路、生成假设文档或注入章节上下文，以降低切分后的语义漂移。', ['多查询提高召回，也必须去重和限流', 'HyDE 用假设答案靠近文档分布，但对过时或需权限的事实会放大错误', '标题、实体和前后文前缀能修复块级指代丢失'], '为短问、指代问和专名问分别设计改写、多路和假设文档策略，并比较召回。', '对每个问题都先让模型写长文再检索，会把幻觉种子带进召回层。', ['reranking', 'embeddings'], ['query rewrite', 'HyDE', 'multi query', 'contextual retrieval'], ['hyde']],
      ['corrective-self-rag', '自我修正、检索决策与循环 RAG', '高级 RAG 先判断是否需要检索，再评估证据是否足够；不足时改写查询、更换源或拒答，而不是用劣质上下文硬生成。', ['检索决策本身应可评估：该查未查与不该查却查', '证据评分要独立于最终文风', '循环次数必须有上限和不再改善时的停止'], '实现“评估证据—改写—再检索”的有限循环，并统计空检索与低相关检索的处理。', '在基础召回仍很差时叠加自我反思循环，只会让错误证据被反复确认。', ['advanced-rag', 'grounded-generation'], ['Self-RAG', 'CRAG', 'corrective RAG', 'retrieval decision'], ['self-rag', 'rag-paper']],
      ['multimodal-rag', '多模态 RAG 与跨模态证据', '多模态 RAG 检索图像、页面截图、表格和语音转写，并把视觉定位与文本块一起交给生成器。', ['页面或图片需要保留坐标、页码和阅读顺序', '跨模态相似度与文本相似度不可直接混用同一阈值', '表格应尽量结构化，而不是只索引被拍糊的单元格文字'], '为含截图的手册建立文本块与页面图双索引，并要求答案引用页码或区域。', '只把 PDF 转成纯文本再做向量检索，会丢失图示、印章和表结构。', ['vision-language', 'rag-retrieval'], ['multimodal RAG', 'visual retrieval', 'ColPali', 'document screenshot']],
      ['rag-acl-freshness', '权限、时效、多租户与索引生命周期', '生产 RAG 必须在检索阶段执行资源级授权，并让过期、草稿和已撤销文档按版本退出或降权，而不是生成后再靠提示词保密。', ['过滤条件要进入候选生成，不能只在重排后删除', '租户、角色和文档 ACL 属于索引元数据', '重建、双写和蓝绿索引是模型升级与语料变更的常规操作'], '设计按租户隔离的索引，覆盖文档撤销后的失效、缓存净化和越权查询测试。', '先检索再在提示中写“不要泄露其他部门内容”，无法形成真正的权限边界。', ['rag-retrieval', 'privacy'], ['ACL', 'multi-tenant RAG', 'index lifecycle', 'freshness']],
      ['rag-failure-playbook', 'RAG 失败诊断手册', 'RAG 失败要先分成语料缺失、查询理解错、未召回、排错、上下文溢出、生成不忠实和引用无效，再决定改哪一层。', ['没有黄金证据就无法区分检索问题与生成问题', '大量近重复块造成的“看起来召回很高”仍可能没有新信息', '过期正确和权限正确但是过时，属于不同事故'], '为三十个失败问答贴根因标签，并给每一类指定唯一的下一修复动作。', '每次失败都同时改切分、改模型和加代理循环，会让真正的瓶颈无法被证伪。', ['rag-evaluation', 'reranking'], ['RAG failure', 'root cause', 'recall miss', 'faithfulness error']],
    ],
  },
  {
    id: 'tool-ecosystem', title: '工具生态与执行环境', description: '覆盖代码解释器、网络检索、文件检索、严格调用和生命周期钩子。', references: ['function-calling', 'code-interpreter', 'file-search'], topics: [
      ['code-interpreter-sandbox', '代码解释器、沙箱与确定性计算', '代码解释器让模型把计算、绘图和数据变换写成程序，在受限运行时执行；这是把不可靠心算替换为可复现结果的标准方式。', ['运行时必须限制网络、文件系统、时间和内存', '数据文件以副本进入沙箱，结果以产物和日志返回', '程序失败应回传结构化错误，供模型修正代码而不是改口算'], '让模型用沙箱代码汇总一份表格，并禁止它在未执行代码时给出统计数字。', '在主机 Python 进程直接 exec 模型代码，等于把任意程序执行权交给提示词。', ['tool-security', 'structured-outputs'], ['code interpreter', 'code execution', 'sandbox', 'program of thought'], ['code-interpreter']],
      ['web-search-browsing', '网络检索、浏览与来源核验', '网络检索和浏览把开放网页变成证据，但页面是不可信输入：标题党、过期镜像和注入文本都会进入上下文。', ['查询应带时间、站点和语言约束', '引用必须落到具体 URL 与摘录，而不是“网上都说”', '浏览动作要有深度、域和表单提交限制'], '为一个时效新闻问题比较无检索回答、单次搜索和带摘录核验的回答。', '把搜索摘要直接当成事实，会把聚合错误和提示注入一起写进答案。', ['grounded-generation', 'tool-contract'], ['web search', 'browsing', 'site restriction', 'source verification'], ['web-search']],
      ['file-search-corpus-tools', '文件检索、语料工具与引用保留', '文件检索工具在受管语料上做混合检索并返回带引用的片段，适合把私有文档接入对话，而不把全文一次性塞进提示。', ['上传、解析、切分和索引版本必须可追踪', '返回片段要带文件、页码或锚点', '语料更新后要失效旧引用，避免指向已删段落'], '把三份政策文件接入文件检索，要求每个主张映射到文件名和片段。', '把文件夹全部粘进上下文当作“已接入知识库”，会同时击中窗口、权限和无法引用三个问题。', ['hybrid-search', 'grounded-generation'], ['file search', 'corpus tool', 'managed retrieval', 'citations'], ['file-search']],
      ['tool-streaming-strict', '流式调用、严格模式、并行与取消', '生产工具调用需要声明选择策略、并行边界、参数严格解码和中途取消；模型给出的是意图流，应用负责在完整且合法后才执行。', ['tool choice 可强制、禁止或自动选择工具', '严格模式用约束解码保证参数符合 Schema', '取消必须停止未完成执行并决定是否补偿'], '实现并行只读查询与严格参数的写入工具，并模拟用户在流式阶段取消。', '在参数尚未完整或校验前就执行副作用，会造成半截调用和重复提交。', ['tool-loop', 'structured-outputs'], ['strict function calling', 'streaming tool calls', 'tool choice', 'cancellation'], ['function-calling', 'structured-output']],
      ['tool-hooks-lifecycle', '前置后置钩子、审批闸门与审计', '钩子把策略插入工具生命周期：执行前检查参数与权限，执行后检查结果、脱敏和审计，使安全不依赖模型自觉。', ['前置钩子可改参、拒绝或升级审批', '后置钩子可截断秘密、附加出处或触发补偿', '钩子失败应阻断循环，而不是记录后继续'], '为发送外部邮件配置预览钩子、域名允许列表和发送后审计事件。', '只在系统提示里写“调用前先问我”，无法拦住被注入后的静默工具调用。', ['tool-security', 'human-in-loop'], ['tool hooks', 'pre tool hook', 'approval gate', 'audit trail']],
    ],
  },
  {
    id: 'memory-systems', title: '分层记忆系统', description: '把工作记忆、情节记忆和语义记忆与写入、冲突、遗忘策略分开设计。', references: ['memgpt'], topics: [
      ['memory-taxonomy', '工作、情节、语义与程序记忆', '工作记忆保存当前任务状态，情节记忆保存发生过的交互，语义记忆保存稳定事实，程序记忆保存可复用流程；四者的写入和检索策略不同。', ['工作记忆应结构化，避免只靠对话原文', '情节记忆适合“上次如何失败”，不适合当权威知识', '程序记忆更接近 Skill，应版本化而不是悄悄改写'], '为个人助手列出四类记忆各三条例子，并规定谁可以读、谁可以写。', '把全部聊天记录叫做长期记忆，会把临时情绪、错误事实和过期任务混成人格。', ['agent-memory', 'context-engineering'], ['working memory', 'episodic memory', 'semantic memory', 'procedural memory'], ['memgpt']],
      ['memory-write-policy', '记忆写入、筛选、去重与同意', '写入必须经过筛选：只保存用户同意、可验证、对未来任务有复用价值的信息，并记录来源、时间和置信度。', ['自动写入要防重复和近重复改写', '用户更正应覆盖模型推断，而不是并列保存', '敏感字段默认不写或先脱敏'], '设计记忆候选打分器，过滤寒暄、一次性密码和已存在的等价条目。', '每次对话结束都自动摘要入库，会迅速积累不可撤销的错误画像。', ['memory-taxonomy', 'privacy'], ['memory write', 'deduplication', 'consent', 'memory provenance']],
      ['memory-retrieval-conflict', '记忆检索、冲突与时间有效性', '使用记忆前要按相关性、时间、来源可信度和当前任务检索，并在冲突时展示时间线而不是静默覆盖。', ['更新的用户声明通常优先于旧推断', '过期记忆应降权或附带“可能已变”标记', '检索条数要有上限，防止旧档案淹没当前指令'], '构造姓名变更和地址变更两条冲突记忆，检查系统如何选择并如何向用户展示。', '按向量相似度取出最像的旧记忆当真相，会让过期偏好压过当前明确指令。', ['memory-taxonomy', 'reranking'], ['memory retrieval', 'conflict resolution', 'temporal validity']],
      ['memory-forgetting', '遗忘、过期、删除与合规', '遗忘是功能：过期、用户删除、法律删除和低价值淘汰必须真正从工作记忆、索引、日志导出和备份策略中一致生效。', ['删除要传播到所有派生摘要和缓存', '保留期限按数据类型而不是“可能有用”决定', '用户应能查看和导出被记住的内容'], '为会话笔记、账户身份和支付偏好分别定义保留期、删除接口和审计证明。', '只在界面隐藏记忆而不删索引，会造成合规假象和幽灵个性化。', ['memory-write-policy', 'privacy'], ['forgetting', 'memory deletion', 'retention', 'right to erasure']],
      ['memory-vs-rag-finetune', '记忆、RAG、提示与微调分工', '提示承载当前任务，RAG 查阅可更新知识，记忆保存跨任务个人或项目状态，微调塑造稳定行为；四者叠用时必须避免同一事实多处漂移。', ['频繁变更的事实不要微调进权重', '个人偏好不要写进全局语料库', '同一字段应有唯一权威来源和同步方向'], '把产品价格、用户昵称、拒答话术和推理风格分别指派给 RAG、记忆、提示或微调。', '四处同时保存同一规则，修改一处后会出现“模型有时守规矩有时不守”的幽灵行为。', ['memory-taxonomy', 'rag-architecture', 'sft'], ['memory vs RAG', 'fine-tuning vs memory', 'source of truth']],
    ],
  },
  {
    id: 'runtime-safety', title: '运行时护栏与策略引擎', description: '在输入、生成、输出和工具执行各层落实可测试的安全策略。', references: ['constitutional-ai', 'nist', 'safety'], topics: [
      ['guardrail-layers', '分层护栏：输入、生成中、输出与工具前', '护栏是独立于模型自觉的策略层：输入分类、生成中约束、输出检查和工具前授权分别拦住不同类型的失败。', ['提示词里的安全句子不是护栏', '分类器、规则和允许列表应组合，并分开统计误杀与漏判', '工具前护栏比事后道歉更能阻止副作用'], '为带写工具的助手画四层护栏，并各放两条应拦与不应拦样本。', '只在输出后做关键词过滤，拦不住已经执行的外部操作。', ['prompt-injection', 'content-safety'], ['guardrails', 'input filter', 'output filter', 'tool gate']],
      ['constitutional-constraints', '宪法式规则与原则冲突裁决', '宪法式约束用显式原则评审或改写候选输出，并在有帮助、诚实、无害冲突时按可测试的优先级裁决。', ['原则要写成可判定例子，而不是口号', '评审模型或规则引擎应尽量独立于解题模型', '冲突记录本身是产品决策，需要负责人'], '为“用户要求省略风险提示”写出允许、改写、拒绝和升级四条宪法判例。', '把全部价值判断压缩成一句“要安全又有用”，运行时仍然无法决定边界案例。', ['alignment', 'preference-training'], ['constitutional AI', 'RLAIF', 'principle conflict', 'harmlessness'], ['constitutional-ai']],
      ['policy-as-code', '策略即代码、允许列表与风险分级', '可执行策略把角色、数据等级、工具和动作编成代码或配置，使发布、审计和回滚不再依赖口头规范。', ['允许列表优于事后禁令，尤其是对命令、域名和文件路径', '风险分级决定自动、确认还是拒绝', '策略测试应与应用单测一起运行'], '把“谁可以导出客户名单”写成带角色、字段和审批的策略测试。', '把策略只写在 wiki 里，事故后无法证明系统当时究竟允许了什么。', ['tool-security', 'guardrail-layers'], ['policy as code', 'allowlist', 'risk tier', 'authorization']],
      ['output-verification', '输出校验、模式约束与二次检查', '面向用户的输出在发出前应经过 Schema、引用、毒性、密钥泄漏和业务规则检查；高风险领域可用独立模型或规则做二次审查。', ['语法通过不等于事实通过', '二次检查要看主张与证据，而不是只看语气', '校验失败应触发改写、拒答或人工，而不是静默放行'], '为包含金额和法规引用的回答加 Schema、引用存在性和秘密扫描三道闸。', '把同一模型的第二遍自我检查当成独立审计，会共享同一盲区。', ['structured-outputs', 'grounded-generation'], ['output verification', 'schema check', 'second pass review', 'secret scanning']],
      ['safety-eval-redteam-loop', '持续红队、护栏回归与误杀漏判', '安全评估是持续回归：攻击集、良性集和业务集一起跑，按误杀、漏判、延迟和工具拦截率决定护栏能否随模型升级。', ['攻击手法会换编码、多轮和跨模态，样本库必须生长', '误杀上升会逼用户绕过系统，反而增加真实风险', '模型或提示变更都应触发同一护栏套件'], '建立最小护栏回归：十条攻击、十条正常业务、两条工具越权，并接入发布门槛。', '上线前做一次红队然后冻结样本，无法跟踪新模型和新技术下的失效。', ['content-safety', 'eval-design'], ['red team loop', 'guardrail regression', 'false positive', 'false negative'], ['nist', 'safety']],
    ],
  },
  {
    id: 'serving-kernels', title: '推理内核与服务调度', description: '理解注意力内核、分页缓存、连续批处理和推测解码如何决定真实延迟。', references: ['flashattention', 'vllm', 'speculative-decoding'], topics: [
      ['attention-kernels', 'FlashAttention 与内存带宽', '精确注意力的瓶颈常在显存读写而非算术；融合内核按块计算注意力，降低中间矩阵落地，从而提升长序列效率。', ['IO 感知实现仍应保持数值上的精确注意力', '内核收益取决于序列长度、头尺寸和硬件', '解码阶段与预填充阶段的瓶颈不同，要分开分析'], '在同一 GPU 上比较标准注意力与融合注意力在长预填充下的耗时和峰值内存。', '把内核名字写进架构图却不测真实序列长度，不会带来用户可感知的加速。', ['attention', 'serving'], ['FlashAttention', 'memory bandwidth', 'fused kernel', 'IO aware'], ['flashattention']],
      ['paged-attention-batching', 'PagedAttention 与连续批处理', '分页注意力把 KV 存成非连续块，避免按最大长度预留显存；连续批处理在迭代中接纳新请求，提高解码利用率。', ['块表管理的是逻辑序列到物理页的映射', '请求完成后页应立即回收，否则吞吐会被碎片拖死', '调度要在公平性、抢占和前缀复用之间取舍'], '画出两个不等长请求进入连续批处理的时间线，标出加入、完成和页回收点。', '按最大上下文给每个并发连接预留整段 KV，会把大部分显存浪费在填充上。', ['kv-cache-attention-efficiency', 'serving'], ['PagedAttention', 'continuous batching', 'KV paging', 'scheduler'], ['vllm']],
      ['speculative-decoding-serving', '推测解码、草稿模型与接受率', '服务侧推测解码用更小草稿模型或多 token 头提出后续 token，目标模型并行验证；加速取决于接受率和草稿成本。', ['接受率随任务和草稿质量变化，必须按路由监控', '多 token 预测、树状草稿和独立小模型是不同实现', '验证失败后的回退路径不能破坏流式顺序'], '在摘要和代码补全上测量接受率、墙钟加速和错误率，决定是否启用推测解码。', '假设所有流量都能获得论文中的加速比，会在低接受率任务上反而增加费用。', ['decoding-algorithms', 'serving'], ['speculative decoding', 'draft model', 'acceptance rate', 'multi token prediction'], ['speculative-decoding']],
      ['kv-cache-management', 'KV 量化、前缀缓存与逐出', '线上 KV 管理包括量化压缩、公共前缀复用、会话亲和与逐出；前缀树或精确前缀匹配能把系统提示和工具定义的计算摊销掉。', ['量化 KV 要回归长上下文检索，不只看困惑度', '前缀缓存键必须包含模型、提示和工具版本', '逐出策略影响尾延迟，热前缀被踢出比平均命中率更能解释事故'], '为共享系统提示加前缀缓存，并测试工具定义变更后是否正确失效。', '跨租户复用前缀缓存而不隔离密钥材料，可能泄漏系统策略或用户前缀。', ['kv-cache-attention-efficiency', 'caching-routing'], ['KV quantization', 'prefix cache', 'radix attention', 'cache eviction']],
      ['inference-parallelism', '张量、流水与专家并行', '大模型服务通过张量并行切分层内计算，用流水并行切分层间阶段，用专家并行把 MoE 专家分布到不同设备。', ['通信体积和同步频率决定扩展效率', '专家并行还要处理路由不均和专家容量', '并行策略必须与批处理、KV 和量化一起评估'], '为一个目标和卡数估算张量并行与专家并行的通信开销，并指出更可能的瓶颈。', '只按参数量除以单卡显存选择并行度，会忽略通信和未激活专家占用的内存。', ['serving', 'sparse-moe-low-bit'], ['tensor parallelism', 'pipeline parallelism', 'expert parallelism', 'inference scaling']],
    ],
  },
  {
    id: 'representation', title: '表示学习与检索模型', description: '从对比学习、指令式向量到延迟交互和多模态对齐。', references: ['clip', 'colbert', 'matryoshka'], topics: [
      ['contrastive-embeddings', '对比学习、InfoNCE 与难负例', '现代向量模型多用对比学习：拉近正对、推开负对；难负例决定模型能否区分细微但关键的语义差。', ['损失和采样定义“相似”的业务含义', '批内负例便宜但可能过易，难负例更贵也更有信息', '评估要用领域查询，而不是只看通用相似度榜'], '构造同义、矛盾和仅实体不同的三元组，检查当前 embedding 是否排反。', '用通用网页数据训出的向量直接服务专业术语检索，会把表面用词当成相关性。', ['embeddings', 'loss-gradient'], ['contrastive learning', 'InfoNCE', 'hard negative', 'bi-encoder']],
      ['instruction-embeddings', '指令式 Embedding 与查询文档不对称', '检索里查询和文档角色不对称：查询侧常带指令或短问，文档侧是段落；对称编码会损害召回。', ['同一文本作为查询或作为文档可能需要不同前缀', '指令式向量让“检索类似投诉”和“检索解决方案”可区分', '模型与前缀版本必须写入索引元数据'], '比较有无查询前缀、有无任务指令时的召回变化，并固定上线模板。', '查询和文档共用完全相同的编码模板，常在短问对长文场景明显掉点。', ['embeddings', 'instruction-hierarchy'], ['instruction embedding', 'asymmetric embedding', 'query prefix', 'document encoder']],
      ['matryoshka-embeddings', '嵌套表示、弹性维度与重嵌入', '嵌套表示把信息按维度前缀排序，允许用较短向量做初召回、较长向量做精排，从而在存储和精度间弹性取值。', ['截断维度必须与训练目标一致，不能随意砍尾', '二值化或低比特向量还要另做排序校准', '更换 embedding 模型通常需要双索引或全量重嵌入'], '用同一模型的全维与半维向量画召回—存储曲线，并写模型升级时的重嵌入计划。', '换模型却不重建索引，会造成新旧向量在同一空间里不可比。', ['embeddings', 'compression'], ['Matryoshka', 'MRL', 'embedding dimension', 're-embedding'], ['matryoshka']],
      ['late-interaction-colbert', '延迟交互与 token 级匹配', '延迟交互保留查询和文档的 token 级向量，在检索时做轻量交互，常比单一句向量更能抓住专名和关键术语。', ['存储从每文档一个向量变为每 token 一组向量', '最大相似度聚合对关键词敏感，也更怕噪声 token', '适合作为二阶段检索或对专名密集语料的主召回'], '在含型号和条款编号的语料上比较句向量与延迟交互的召回和存储。', '在海量长文档上无裁剪地存全部 token 向量，会让索引体积先于精度把系统压垮。', ['embeddings', 'reranking'], ['ColBERT', 'late interaction', 'token level matching', 'MaxSim'], ['colbert']],
      ['multimodal-alignment-clip', 'CLIP 与跨模态对齐空间', '对比语言—图像预训练把图片和文本拉到共享空间，使文本可以检索图像，也可作为多模态 RAG 的第一层召回。', ['对齐空间里的距离只在训练分布内可解释', '短提示与真实用户描述的风格差会造成检索偏移', '文档截图、图标和自然照片往往需要不同编码或切片'], '用产品名、外观描述和反例描述分别检索图库，检查错配和品牌混淆。', '把自然图片上训出的对齐模型直接用于扫描件和 UI 截图，会高估“能看懂界面”。', ['embeddings', 'vision-language'], ['CLIP', 'SigLIP', 'cross modal retrieval', 'shared embedding space'], ['clip']],
    ],
  },
]

const LEVEL_BY_TRACK: Record<string, KnowledgeLevel> = {
  foundations: 'foundation', math: 'foundation', 'classical-ml': 'foundation', 'symbolic-ai': 'foundation', 'neural-networks': 'intermediate', 'reinforcement-learning': 'advanced', transformers: 'intermediate', 'generative-models': 'intermediate', prompting: 'foundation', retrieval: 'intermediate', rag: 'intermediate', tools: 'intermediate', agents: 'advanced', multimodal: 'intermediate', training: 'advanced', evaluation: 'intermediate', safety: 'intermediate', systems: 'advanced', product: 'foundation', 'model-runtime': 'advanced', 'agent-protocols': 'advanced', 'edge-open-models': 'intermediate', frontiers: 'advanced', 'llm-inference': 'intermediate', skills: 'intermediate', harness: 'advanced', 'agent-patterns': 'advanced', 'reasoning-search': 'advanced', 'rag-engineering': 'advanced', 'tool-ecosystem': 'intermediate', 'memory-systems': 'advanced', 'runtime-safety': 'advanced', 'serving-kernels': 'advanced', representation: 'intermediate',
}

const topics: KnowledgeTopic[] = []
export const KNOWLEDGE_TRACKS: readonly KnowledgeTrack[] = Object.freeze(TRACK_SEEDS.map((track, trackIndex) => {
  const topicIds: string[] = []
  track.topics.forEach((seed, topicIndex) => {
    const [id, title, summary, concepts, practice, pitfall, prerequisites = [], searchTerms = [], referenceIds = [], level] = seed
    topicIds.push(id)
    topics.push(Object.freeze({
      id,
      title,
      summary,
      concepts: Object.freeze(concepts),
      practice,
      pitfall,
      prerequisites: Object.freeze(prerequisites),
      searchTerms: Object.freeze(searchTerms),
      referenceIds: Object.freeze([...new Set([...track.references, ...referenceIds])]),
      level: level ?? LEVEL_BY_TRACK[track.id] ?? 'intermediate',
      minutes: 12 + topicIndex * 3 + (trackIndex % 3) * 2,
      trackId: track.id,
    }))
  })
  return Object.freeze({ id: track.id, title: track.title, description: track.description, index: trackIndex, topicIds: Object.freeze(topicIds) })
}))

export const KNOWLEDGE_TOPICS: readonly KnowledgeTopic[] = Object.freeze(topics)
export const KNOWLEDGE_TOPIC_BY_ID = new Map(KNOWLEDGE_TOPICS.map((topic) => [topic.id, topic]))
export const KNOWLEDGE_TRACK_BY_ID = new Map(KNOWLEDGE_TRACKS.map((track) => [track.id, track]))
export const KNOWLEDGE_REFERENCE_BY_ID = new Map(KNOWLEDGE_REFERENCES.map((reference) => [reference.id, reference]))

function normalizeSearchText(value: string) {
  return value.trim().toLocaleLowerCase('zh-CN').replace(/[\s_\-/]+/g, ' ')
}

export function searchKnowledgeTopics(query: string, limit = 24): KnowledgeTopic[] {
  const normalized = normalizeSearchText(query)
  if (!normalized) return []
  const terms = normalized.split(' ').filter(Boolean)
  return KNOWLEDGE_TOPICS
    .map((topic) => {
      const title = normalizeSearchText(topic.title)
      const tags = normalizeSearchText(topic.searchTerms.join(' '))
      const body = normalizeSearchText(`${topic.summary} ${topic.concepts.join(' ')} ${topic.practice} ${topic.pitfall}`)
      let score = 0
      for (const term of terms) {
        if (title === term) score += 16
        else if (title.includes(term)) score += 10
        if (title.startsWith(term)) score += 4
        if (tags.includes(term)) score += 6
        if (body.includes(term)) score += 2
      }
      return { score, topic }
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || left.topic.title.localeCompare(right.topic.title, 'zh-CN'))
    .slice(0, Math.max(1, limit))
    .map((entry) => entry.topic)
}

export function knowledgeTopicReferences(topic: KnowledgeTopic) {
  return topic.referenceIds
    .map((id) => KNOWLEDGE_REFERENCE_BY_ID.get(id))
    .filter((reference): reference is KnowledgeReference => Boolean(reference))
}

export function knowledgeTrackTopics(trackId: string) {
  const track = KNOWLEDGE_TRACK_BY_ID.get(trackId)
  return track?.topicIds.map((id) => KNOWLEDGE_TOPIC_BY_ID.get(id)).filter((topic): topic is KnowledgeTopic => Boolean(topic)) ?? []
}

export function knowledgeLevelLabel(level: KnowledgeLevel) {
  if (level === 'foundation') return '基础'
  if (level === 'advanced') return '进阶'
  return '中级'
}
