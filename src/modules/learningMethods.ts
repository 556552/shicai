import type {
  LearningErrorType,
  LearningGoal,
  LearningMethod,
  LearningMethodCategory,
  LearningSourceType,
} from './learningTypes'
import type { ConfigTemplate } from './configTemplateTypes'
import { LEARNING_METHOD_CATALOG } from './learningMethodCatalog'

function method(
  id: string,
  name: string,
  category: LearningMethodCategory,
  summary: string,
  suitableFor: string,
  defaultGoal: LearningGoal,
  defaultMinutes: number,
  evidence: LearningMethod['evidence'],
  steps: LearningMethod['steps'],
): LearningMethod {
  return { id, version: 1, name, category, summary, suitableFor, defaultGoal, defaultMinutes, evidence, steps }
}

export const FEATURED_LEARNING_METHODS: readonly LearningMethod[] = Object.freeze([
  method('active-recall', '主动回忆', 'memory', '先尝试想起，再对照来源反馈。', '事实、术语、概念与几乎所有需要长期保持的内容', 'remember', 15, 'core', [
    { key: 'recall', action: 'recall', title: '先回忆', prompt: '不要查看原文，写下你现在能够想起的内容。' },
    { key: 'compare', action: 'compare', title: '对照来源', prompt: '查看原始内容，标记遗漏、混淆和不准确之处。' },
    { key: 'repair', action: 'explain', title: '修正表达', prompt: '用更准确、更简短的话重新回答一次。' },
    { key: 'schedule', action: 'schedule', title: '安排复习', prompt: '根据本次表现决定是否需要更早复习。' },
  ]),
  method('spaced-review', '间隔学习', 'memory', '在即将遗忘时再次检索，而不是集中重复。', '需要跨天、跨周保持的知识', 'remember', 10, 'core', [
    { key: 'recall', action: 'recall', title: '延迟回忆', prompt: '在不查看答案的情况下回忆核心内容。' },
    { key: 'feedback', action: 'feedback', title: '检查保持情况', prompt: '判断本次是否无提示想起，并记录模糊部分。' },
    { key: 'schedule', action: 'schedule', title: '安排下一次', prompt: '系统会结合表现安排下一次复习。' },
  ]),
  method('pretest', '先测后学', 'understanding', '学习前先回答，用真实差距指导后续注意力。', '新章节、新概念和学习前诊断', 'understand', 10, 'strong', [
    { key: 'predict', action: 'answer', title: '先做判断', prompt: '根据现有理解回答这个主题最重要的问题。答错没有关系。' },
    { key: 'questions', action: 'reflect', title: '提出问题', prompt: '写下你最不确定、最希望通过学习解决的三个问题。' },
    { key: 'read', action: 'read', title: '带着问题学习', prompt: '阅读或观察来源，优先寻找刚才问题的答案。' },
    { key: 'retest', action: 'answer', title: '再次回答', prompt: '不看来源，重新回答学习前的问题。' },
  ]),
  method('feynman', '费曼学习法', 'understanding', '像教给初学者一样解释，暴露理解断点。', '概念、原理、因果关系与综合理解', 'understand', 20, 'strong', [
    { key: 'explain', action: 'explain', title: '讲给初学者', prompt: '不用术语堆砌，用自己的话解释这个主题。' },
    { key: 'gaps', action: 'compare', title: '寻找断点', prompt: '对照来源，找出无法解释、跳步或含糊的地方。' },
    { key: 'simplify', action: 'explain', title: '简化重讲', prompt: '补齐遗漏后，用更简单的语言再解释一次。' },
    { key: 'example', action: 'create', title: '创造例子', prompt: '给出一个生活化例子，验证解释是否真正可用。' },
  ]),
  method('elaboration', '精细加工', 'understanding', '通过为什么、联系和边界条件建立知识网络。', '需要深入理解和建立联系的概念', 'understand', 15, 'strong', [
    { key: 'why', action: 'explain', title: '追问为什么', prompt: '为什么会这样？写出因果链，而不只重复结论。' },
    { key: 'link', action: 'compare', title: '建立联系', prompt: '它与已经知道的什么内容相似、不同或有关？' },
    { key: 'boundary', action: 'reflect', title: '寻找边界', prompt: '它在什么条件下不成立，或者容易被误用？' },
  ]),
  method('examples', '正例与反例', 'understanding', '用成立与不成立的例子明确概念边界。', '抽象定义、分类标准和易混概念', 'apply', 15, 'strong', [
    { key: 'positive', action: 'create', title: '构造正例', prompt: '给出一个明确符合该概念的例子，并说明原因。' },
    { key: 'negative', action: 'create', title: '构造反例', prompt: '给出一个看似相近但不符合的反例，并说明差异。' },
    { key: 'boundary', action: 'compare', title: '比较边界', prompt: '总结判断正例和反例时真正关键的条件。' },
  ]),
  method('interleaving', '交错学习', 'practice', '混合相似但不同的内容，练习识别该用什么方法。', '数学题型、语言辨析和相似概念', 'solve', 20, 'strong', [
    { key: 'classify', action: 'compare', title: '先辨类型', prompt: '在解答前判断这是什么类型，以及为什么。' },
    { key: 'solve', action: 'solve', title: '独立完成', prompt: '选择合适策略完成当前问题。' },
    { key: 'contrast', action: 'compare', title: '比较相似项', prompt: '说明它与最容易混淆的另一类问题有什么关键差别。' },
  ]),
  method('worked-example', '完整例题', 'practice', '先研究专家步骤，再解释每一步的目的。', '新的解题程序、操作流程和复杂技能', 'solve', 20, 'strong', [
    { key: 'observe', action: 'read', title: '观察完整过程', prompt: '阅读完整例题或示范，暂时不要急于记步骤。' },
    { key: 'explain-steps', action: 'explain', title: '解释每一步', prompt: '逐步说明为什么这样做，以及这一步解决了什么。' },
    { key: 'rebuild', action: 'solve', title: '遮住后重做', prompt: '隐藏示范，独立重建整个过程。' },
  ]),
  method('faded-guidance', '支架渐隐', 'practice', '逐步减少提示，从模仿过渡到独立完成。', '有固定步骤的解题和操作技能', 'solve', 20, 'strong', [
    { key: 'guided', action: 'solve', title: '带提示完成', prompt: '参考关键提示完成一次，并标记最依赖的提示。' },
    { key: 'partial', action: 'solve', title: '减少提示', prompt: '只保留一个关键提示，再完成一次。' },
    { key: 'independent', action: 'solve', title: '独立完成', prompt: '不使用任何提示，完整完成并自检。' },
  ]),
  method('deliberate-practice', '刻意练习', 'practice', '只训练当前最薄弱、又可以反馈的具体环节。', '解题、语言表达、操作与专业技能', 'apply', 25, 'strong', [
    { key: 'target', action: 'reflect', title: '确定薄弱点', prompt: '把“需要提高”缩小成一个可观察的具体动作。' },
    { key: 'attempt', action: 'solve', title: '集中练习', prompt: '只围绕这个薄弱点完成一次高质量尝试。' },
    { key: 'feedback', action: 'feedback', title: '立即反馈', prompt: '记录哪里改善、哪里仍然偏离标准。' },
    { key: 'retry', action: 'solve', title: '带着修正重试', prompt: '应用反馈再次完成相同核心动作。' },
  ]),
  method('error-review', '错题复盘', 'practice', '分类错误原因，用变式和延迟练习阻止复发。', '考试、题目训练和反复出现的错误', 'solve', 20, 'core', [
    { key: 'retry', action: 'solve', title: '先重新作答', prompt: '暂时不看原答案，重新完成一次。' },
    { key: 'cause', action: 'reflect', title: '判断错因', prompt: '错误来自概念、记忆、条件、计算、理解还是表达？' },
    { key: 'repair', action: 'explain', title: '写出修正规则', prompt: '用一句可以在下次执行的规则总结如何避免再错。' },
    { key: 'variant', action: 'solve', title: '完成变式', prompt: '换一个表现形式，再次应用同一知识。' },
  ]),
  method('cornell', '康奈尔笔记', 'reading', '用线索、笔记和总结把阅读转化为自测材料。', '课堂、长文阅读和系统整理', 'understand', 25, 'supporting', [
    { key: 'cues', action: 'reflect', title: '写下线索', prompt: '先写出希望这次阅读回答的问题和关键词。' },
    { key: 'notes', action: 'read', title: '记录要点', prompt: '阅读时记录事实、论证、步骤和例子，不抄写整段。' },
    { key: 'summary', action: 'explain', title: '完成总结', prompt: '合上来源，用自己的话写出整体总结。' },
    { key: 'review', action: 'recall', title: '遮住笔记自测', prompt: '只看线索区，尝试回忆笔记和总结。' },
  ]),
  method('dual-coding', '双重编码', 'reading', '把文字与结构化图示结合，建立第二条提取线索。', '流程、结构、空间关系和时间顺序', 'understand', 20, 'supporting', [
    { key: 'verbal', action: 'explain', title: '提炼文字结构', prompt: '用几句话总结关键对象及其关系。' },
    { key: 'visual', action: 'create', title: '转成图示', prompt: '用流程图、时间线、表格或概念图表示相同内容。' },
    { key: 'translate', action: 'recall', title: '双向转换', prompt: '只看图示讲回文字，再只看文字重建图示。' },
  ]),
  method('cumulative-review', '累积复习', 'memory', '新内容与早期内容共同抽取，防止学完一章忘掉上一章。', '课程、考试和长期技能训练', 'remember', 20, 'strong', [
    { key: 'new', action: 'recall', title: '回忆近期内容', prompt: '先完成本阶段最新内容的无提示回忆。' },
    { key: 'old', action: 'recall', title: '抽取早期内容', prompt: '随机选择一个更早学习的主题进行回忆。' },
    { key: 'link', action: 'compare', title: '建立跨阶段联系', prompt: '说明新旧内容之间的联系、区别或依赖。' },
  ]),
  method('self-questioning', '自我提问', 'understanding', '在阅读和练习中持续提出可检验的问题。', '阅读理解、课堂学习和自主研究', 'understand', 15, 'strong', [
    { key: 'before', action: 'reflect', title: '学习前提问', prompt: '根据标题和现有知识，提出三个希望回答的问题。' },
    { key: 'during', action: 'read', title: '边学边验证', prompt: '学习时寻找证据，并标记仍未解决的问题。' },
    { key: 'after', action: 'answer', title: '学习后作答', prompt: '合上来源，逐一回答刚才的问题。' },
  ]),
  method('concept-map', '概念图', 'understanding', '把概念、关系词和层级组织成可检查的网络。', '复杂体系、跨章节联系和知识结构整理', 'understand', 25, 'supporting', [
    { key: 'concepts', action: 'create', title: '提取核心概念', prompt: '列出不超过十个真正必要的概念。' },
    { key: 'relations', action: 'compare', title: '连接关系', prompt: '用明确关系词连接概念，不只画无意义的线。' },
    { key: 'explain', action: 'explain', title: '沿图讲解', prompt: '沿着概念图完整讲一遍，找出断裂或循环。' },
  ]),
  method('comparison-matrix', '比较矩阵', 'understanding', '按相同维度比较相似对象，减少混淆。', '相似概念、方案选择、语言辨析和分类知识', 'apply', 15, 'supporting', [
    { key: 'dimensions', action: 'reflect', title: '确定比较维度', prompt: '选择真正影响判断的三到五个维度。' },
    { key: 'matrix', action: 'compare', title: '逐项比较', prompt: '让每个对象都按同一组维度填写，避免随意描述。' },
    { key: 'decision', action: 'answer', title: '总结判断规则', prompt: '写出什么时候应选择哪个对象的简明规则。' },
  ]),
  method('sq3r', 'SQ3R 阅读法', 'reading', '浏览、提问、阅读、回忆和复习组成完整阅读循环。', '教材、章节和结构清晰的长文章', 'understand', 30, 'strong', [
    { key: 'survey', action: 'read', title: '浏览结构', prompt: '查看标题、摘要、图表和段落结构，建立全局地图。' },
    { key: 'question', action: 'reflect', title: '转成问题', prompt: '把每个标题改写成一个需要回答的问题。' },
    { key: 'read', action: 'read', title: '带问阅读', prompt: '阅读并寻找证据，不以划线数量作为完成标准。' },
    { key: 'recite', action: 'recall', title: '合上回忆', prompt: '不看来源回答问题，并用自己的话复述。' },
    { key: 'review', action: 'feedback', title: '检查与复习', prompt: '对照来源修正遗漏，并安排后续复习。' },
  ]),
  method('pq4r', 'PQ4R 阅读法', 'reading', '预览、提问、阅读、反思、复述和复习，强调深入加工。', '需要理解论证、因果和应用的长文', 'understand', 35, 'strong', [
    { key: 'preview', action: 'read', title: '预览', prompt: '快速确定结构、重点和已有知识。' },
    { key: 'question', action: 'reflect', title: '提问', prompt: '把标题转化成具体、可回答的问题。' },
    { key: 'read', action: 'read', title: '阅读', prompt: '围绕问题寻找结论、证据和例子。' },
    { key: 'reflect', action: 'explain', title: '反思', prompt: '说明它与已有知识的联系、用途和边界。' },
    { key: 'recite', action: 'recall', title: '复述', prompt: '合上来源，回答问题并概括全文。' },
    { key: 'review', action: 'feedback', title: '复习', prompt: '检查遗漏，提取需要延迟复习的内容。' },
  ]),
  method('mock-exam', '模拟考试', 'practice', '在接近真实限制的条件下检验提取、速度和策略。', '考试准备、认证和综合能力检测', 'solve', 45, 'strong', [
    { key: 'conditions', action: 'reflect', title: '设置真实条件', prompt: '确定时间、工具、题量和允许查看的资料。' },
    { key: 'perform', action: 'solve', title: '独立完成', prompt: '按真实条件完成，中途不查答案。' },
    { key: 'analyze', action: 'feedback', title: '分析表现', prompt: '分别记录知识错误、策略错误和时间分配问题。' },
    { key: 'repair', action: 'solve', title: '针对性修复', prompt: '选择影响最大的一个问题完成一次修正练习。' },
  ]),
  method('teach-back', '教给别人', 'output', '通过组织讲解和回应问题检验可用理解。', '概念整合、表达训练和学习成果检查', 'understand', 20, 'strong', [
    { key: 'plan', action: 'reflect', title: '设计讲解顺序', prompt: '确定听众、起点、核心结论和例子。' },
    { key: 'teach', action: 'explain', title: '完整讲解', prompt: '像真正面对听众一样讲，不照读来源。' },
    { key: 'questions', action: 'answer', title: '预判追问', prompt: '列出听众最可能提出的问题并回答。' },
    { key: 'revise', action: 'feedback', title: '改进讲解', prompt: '缩短冗余，补齐无法回答或跳步的部分。' },
  ]),
  method('project-based', '项目式学习', 'output', '围绕真实成果整合知识、决策、制作和复盘。', '跨学科应用、作品和复杂能力培养', 'create', 60, 'supporting', [
    { key: 'outcome', action: 'create', title: '定义真实成果', prompt: '明确最终要交付什么，以及谁会使用或评价。' },
    { key: 'gaps', action: 'reflect', title: '识别知识缺口', prompt: '列出完成成果仍需要学习和验证的内容。' },
    { key: 'build', action: 'create', title: '制作最小版本', prompt: '先完成一个可以检查的最小成果。' },
    { key: 'feedback', action: 'feedback', title: '获取反馈', prompt: '根据标准或真实使用反馈找出最大差距。' },
    { key: 'iterate', action: 'create', title: '迭代改进', prompt: '用反馈完成一次有明确变化的改进。' },
  ]),
  method('language-production', '语言产出训练', 'output', '优先从意思产出语言，再用反馈修正表达。', '外语口语、写作、词汇和句型应用', 'apply', 20, 'strong', [
    { key: 'intent', action: 'reflect', title: '确定表达意图', prompt: '先明确想表达的意思和交流场景。' },
    { key: 'produce', action: 'create', title: '无提示产出', prompt: '不看范例，先说或写出完整表达。' },
    { key: 'compare', action: 'compare', title: '对照范例', prompt: '比较准确性、自然度和语境是否合适。' },
    { key: 'reproduce', action: 'recall', title: '延迟重说', prompt: '稍后不看范例，再次表达相同意思。' },
  ]),
  method('metacognitive-review', '元认知复盘', 'planning', '比较计划、信心与真实表现，调整下一轮策略。', '阶段总结、考试复盘和长期自学', 'apply', 15, 'strong', [
    { key: 'predict', action: 'reflect', title: '回看原先判断', prompt: '学习前你认为哪里最难、能做到什么？' },
    { key: 'evidence', action: 'feedback', title: '检查真实证据', prompt: '用作答、作品和延迟表现判断，而不是凭感觉。' },
    { key: 'gap', action: 'compare', title: '比较偏差', prompt: '哪些地方过度自信，哪些地方低估了自己？' },
    { key: 'adjust', action: 'schedule', title: '调整策略', prompt: '下一轮继续什么、停止什么、改变什么？' },
  ]),
  method('timebox', '时间盒', 'planning', '给学习设定清晰边界，结束后用结果而非时长复盘。', '启动困难、容易分心或任务范围模糊时', 'apply', 15, 'supporting', [
    { key: 'outcome', action: 'reflect', title: '定义成果', prompt: '这段时间结束时，你希望留下什么可检查的成果？' },
    { key: 'focus', action: 'solve', title: '专注执行', prompt: '只完成当前目标，把临时想到的其他任务记到一旁。' },
    { key: 'review', action: 'feedback', title: '检查成果', prompt: '目标是否完成？下一次需要继续、缩小还是改变方法？' },
  ]),
])

export function learningMethodNameKey(value: string) {
  const acronym = value.match(/\b[A-Z][A-Z0-9]{1,}\b/i)?.[0]
  if (acronym && /\d|^(?:AAR|FSRS|KWL|PQ4R|SQ3R|WOOP)$/i.test(acronym)) return acronym.toLocaleLowerCase()
  const chinese = value.match(/\p{Script=Han}+/gu)?.join('') ?? ''
  return chinese || value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '')
}

const featuredMethodKeys = new Set(FEATURED_LEARNING_METHODS.map((item) => learningMethodNameKey(item.name)))

function supplementalCatalogMethods() {
  const methodKeys = new Set(featuredMethodKeys)
  return LEARNING_METHOD_CATALOG.filter((item) => {
    const key = learningMethodNameKey(item.name)
    if (methodKeys.has(key)) return false
    methodKeys.add(key)
    return true
  })
}

/** 精选方法保留经过产品打磨的步骤，其余目录项由通用动作模板生成并自动去重。 */
export const BUILT_IN_LEARNING_METHODS: readonly LearningMethod[] = Object.freeze([
  ...FEATURED_LEARNING_METHODS,
  ...supplementalCatalogMethods(),
])

export const LEARNING_METHOD_CATEGORY_LABELS: Record<LearningMethodCategory, string> = {
  memory: '记忆复习',
  understanding: '理解加工',
  practice: '练习解题',
  reading: '阅读笔记',
  output: '输出迁移',
  planning: '专注规划',
}

export const LEARNING_GOAL_LABELS: Record<LearningGoal, string> = {
  remember: '记住',
  understand: '理解',
  apply: '应用',
  solve: '解题',
  create: '创造',
}

export const LEARNING_ERROR_LABELS: Record<Exclude<LearningErrorType, ''>, string> = {
  concept: '概念没有理解',
  memory: '记忆不准确',
  condition: '遗漏条件',
  calculation: '计算失误',
  comprehension: '题意理解错误',
  expression: '表达不完整',
  uncertain: '暂时不确定',
}

export function learningMethodById(id: string) {
  return BUILT_IN_LEARNING_METHODS.find((item) => item.id === id) ?? BUILT_IN_LEARNING_METHODS[0]
}

export type LearningRecommendation = {
  methodId: string
  reason: string
}

/** Keeps method selection explainable and deterministic, while leaving the final choice to the learner. */
export function recommendLearningMethod(input: {
  goal: LearningGoal
  sourceType: LearningSourceType
  sourceTitle: string
  hasWeakErrors?: boolean
}): LearningRecommendation {
  const title = input.sourceTitle.toLocaleLowerCase()
  if (input.sourceType === 'memory') {
    return { methodId: 'spaced-review', reason: '这是待复习内容，间隔检索更适合长期保持。' }
  }
  if (input.sourceType === 'reading' || /文章|章节|论文|教材|书籍|阅读/.test(title)) {
    return { methodId: 'sq3r', reason: '内容以阅读理解为主，先建立结构再回忆更有效。' }
  }
  if (/错题|错因|失分/.test(title) || (input.goal === 'solve' && input.hasWeakErrors)) {
    return { methodId: 'error-review', reason: '近期已有薄弱记录，先定位错因并完成变式更合适。' }
  }
  if (/数学|公式|题型|算法|代码|操作|步骤/.test(title) || input.goal === 'solve') {
    return { methodId: 'worked-example', reason: '这类内容需要理解步骤并独立重建解法。' }
  }
  if (input.goal === 'remember') {
    return { methodId: 'active-recall', reason: '目标是形成可靠记忆，主动提取比重复浏览更合适。' }
  }
  if (input.goal === 'apply') {
    return { methodId: 'deliberate-practice', reason: '目标是能够应用，针对具体薄弱环节练习更有效。' }
  }
  if (input.goal === 'create') {
    return { methodId: 'project-based', reason: '目标是产出成果，围绕真实交付边做边学更合适。' }
  }
  return { methodId: 'feynman', reason: '目标是深入理解，用自己的话解释最容易暴露知识断点。' }
}

const METHOD_CATEGORIES = new Set(Object.keys(LEARNING_METHOD_CATEGORY_LABELS))
const METHOD_GOALS = new Set(Object.keys(LEARNING_GOAL_LABELS))
const METHOD_EVIDENCE = new Set(['core', 'strong', 'conditional', 'supporting'])
const METHOD_ACTIONS = new Set(['read', 'recall', 'answer', 'explain', 'compare', 'solve', 'create', 'reflect', 'feedback', 'schedule'])

function templateString(value: unknown, fallback: string) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback
}

/** Converts portable learning templates into the same runtime contract as built-in methods. */
export function learningMethodFromTemplate(template: ConfigTemplate): LearningMethod | null {
  if (template.templateType !== 'learning') return null
  const config = template.config
  const id = templateString(config.id, `template-${template.id}`).trim().slice(0, 80)
  const category = templateString(config.category, 'understanding')
  const defaultGoal = templateString(config.defaultGoal, 'understand')
  const evidence = templateString(config.evidence, 'supporting')
  const rawSteps = Array.isArray(config.steps) ? config.steps : []
  const steps: LearningMethod['steps'] = []
  rawSteps.slice(0, 40).forEach((value, index) => {
    const step = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
    const action = templateString(step.action, 'reflect')
    const title = templateString(step.title, '').trim().slice(0, 120)
    if (!title || !METHOD_ACTIONS.has(action)) return
    steps.push({
      key: templateString(step.key, `step-${index + 1}`).trim().slice(0, 64),
      action: action as LearningMethod['steps'][number]['action'],
      title,
      prompt: templateString(step.prompt, '').trim().slice(0, 2_000),
      optional: step.optional === true,
    })
  })
  if (!id || !steps.length || !METHOD_CATEGORIES.has(category) || !METHOD_GOALS.has(defaultGoal) || !METHOD_EVIDENCE.has(evidence)) return null
  return {
    id,
    version: Math.max(1, Math.floor(Number(config.version) || 1)),
    name: template.name,
    category: category as LearningMethodCategory,
    summary: template.description || templateString(config.summary, '自定义学习方法').slice(0, 500),
    suitableFor: templateString(config.suitableFor, '由用户配置的学习场景').slice(0, 500),
    defaultGoal: defaultGoal as LearningGoal,
    defaultMinutes: Math.min(240, Math.max(1, Math.floor(Number(config.defaultMinutes) || 15))),
    evidence: evidence as LearningMethod['evidence'],
    steps,
  }
}
