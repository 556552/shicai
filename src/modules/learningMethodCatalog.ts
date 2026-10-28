import catalogSource from './learningMethodCatalog.tsv?raw'
import type {
  LearningGoal,
  LearningMethod,
  LearningMethodCategory,
  LearningStep,
} from './learningTypes'

type CatalogFamily =
  | 'memory'
  | 'understanding'
  | 'practice'
  | 'reading'
  | 'notes'
  | 'planning'
  | 'mnemonic'
  | 'social'
  | 'language'
  | 'stem'
  | 'support'

type FamilyConfig = {
  category: LearningMethodCategory
  goal: LearningGoal
  minutes: number
  steps: (name: string, purpose: string) => LearningStep[]
}

function step(key: string, action: LearningStep['action'], title: string, prompt: string): LearningStep {
  return { key, action, title, prompt }
}

// 中文注释：目录方法复用少量底层学习动作；新增方法只需增加数据行，不需要复制页面和会话逻辑。
const FAMILY_CONFIG: Record<CatalogFamily, FamilyConfig> = {
  memory: {
    category: 'memory', goal: 'remember', minutes: 15,
    steps: (name, purpose) => [
      step('attempt', 'recall', '先独立提取', `不查看来源，先用“${name}”完成一次尝试。目标：${purpose}。`),
      step('compare', 'compare', '对照来源', '查看原始内容，标记遗漏、混淆和不准确之处。'),
      step('repair', 'recall', '修正后再提取', '隐藏来源，用更准确、更简洁的方式重新完成一次。'),
      step('schedule', 'schedule', '安排延迟复习', '根据本次正确度、信心和提示依赖安排下一次复习。'),
    ],
  },
  understanding: {
    category: 'understanding', goal: 'understand', minutes: 20,
    steps: (name, purpose) => [
      step('question', 'reflect', '明确理解问题', `写下“${name}”这次要解决的核心问题。目标：${purpose}。`),
      step('explain', 'explain', '用自己的话加工', '解释关键机制、因果或关系，不照抄来源。'),
      step('connect', 'compare', '建立联系与边界', '连接已有知识，并给出相似项、差异项或不成立的条件。'),
      step('verify', 'feedback', '对照证据修正', '对照来源检查解释，补齐跳步、误解和缺少的证据。'),
    ],
  },
  practice: {
    category: 'practice', goal: 'apply', minutes: 25,
    steps: (name, purpose) => [
      step('standard', 'reflect', '确定练习标准', `把“${name}”的完成标准写清楚。目标：${purpose}。`),
      step('attempt', 'solve', '完成独立尝试', '在不查看答案的情况下完成一次可检查的练习。'),
      step('feedback', 'feedback', '定位差距', '对照标准判断知识、策略、条件或执行上的差距。'),
      step('retry', 'solve', '带着修正重试', '改变一个关键点，再完成一次并检查能否稳定做到。'),
    ],
  },
  reading: {
    category: 'reading', goal: 'understand', minutes: 25,
    steps: (name, purpose) => [
      step('purpose', 'reflect', '带着问题开始', `用“${name}”阅读前，先写下希望解决的问题。目标：${purpose}。`),
      step('read', 'read', '按方法阅读', '阅读时寻找结构、证据、关键词和仍不理解的部分。'),
      step('recall', 'recall', '合上来源复述', '不看原文，写出主旨、关键证据和自己的推断。'),
      step('review', 'feedback', '对照并修正', '检查遗漏与误读，把需要复习的内容改写成问题。'),
    ],
  },
  notes: {
    category: 'reading', goal: 'understand', minutes: 25,
    steps: (name, purpose) => [
      step('questions', 'reflect', '确定记录问题', `明确“${name}”需要回答或保存什么。目标：${purpose}。`),
      step('select', 'read', '选择而非抄写', '阅读或观察来源，只选取支持问题、结构和判断的信息。'),
      step('organize', 'create', '重组为可用笔记', '按该方法重组内容，加入关系、解释、来源或下一步。'),
      step('retrieve', 'recall', '把笔记变成自测', '遮住正文，只看线索或标题，尝试还原核心内容。'),
    ],
  },
  planning: {
    category: 'planning', goal: 'apply', minutes: 15,
    steps: (name, purpose) => [
      step('target', 'reflect', '明确目标和证据', `用“${name}”定义本轮结果与判断证据。目标：${purpose}。`),
      step('plan', 'schedule', '安排可执行动作', '确定下一步、时间边界、触发条件和完成标准。'),
      step('observe', 'feedback', '检查真实表现', '用作答、作品或行为记录判断，而不是只凭熟悉感。'),
      step('adjust', 'schedule', '调整下一轮', '保留有效策略，停止无效动作，并安排一个具体改进。'),
    ],
  },
  mnemonic: {
    category: 'memory', goal: 'remember', minutes: 15,
    steps: (name, purpose) => [
      step('select', 'reflect', '选择记忆对象', `明确哪些有限信息适合使用“${name}”。目标：${purpose}。`),
      step('encode', 'create', '建立助记编码', '创建清晰、具体且能与目标信息一一对应的线索。'),
      step('recall', 'recall', '只凭线索回忆', '隐藏原始内容，沿助记线索完整还原信息。'),
      step('verify', 'feedback', '检查并简化', '对照答案修正混淆，删除无法稳定触发记忆的线索。'),
    ],
  },
  social: {
    category: 'output', goal: 'understand', minutes: 25,
    steps: (name, purpose) => [
      step('position', 'answer', '先形成独立观点', `交流前先独立回答，避免被他人答案替代思考。方法：${name}；目标：${purpose}。`),
      step('exchange', 'explain', '解释并交换证据', '清楚表达理由，同时记录对方不同的前提、证据和结论。'),
      step('compare', 'compare', '比较观点', '判断分歧来自事实、概念、标准还是推理过程。'),
      step('revise', 'feedback', '修订最终答案', '根据讨论重新回答，并说明哪些地方发生了变化。'),
    ],
  },
  language: {
    category: 'output', goal: 'apply', minutes: 20,
    steps: (name, purpose) => [
      step('input', 'read', '获取可理解范例', `选择适合当前水平的输入，用“${name}”完成观察。目标：${purpose}。`),
      step('produce', 'create', '主动产出', '不照抄范例，先说、写或辨认出自己的答案。'),
      step('compare', 'feedback', '接受纠正反馈', '比较准确性、自然度、语音和语境，记录最关键差异。'),
      step('repeat', 'recall', '延迟再次产出', '移开范例，稍后在新句子或新场景中再使用一次。'),
    ],
  },
  stem: {
    category: 'practice', goal: 'solve', minutes: 25,
    steps: (name, purpose) => [
      step('predict', 'explain', '先预测与解释', `在计算、运行或实验前预测结果。方法：${name}；目标：${purpose}。`),
      step('solve', 'solve', '完整执行', '写出关键步骤、假设、单位或代码行为，不跳过中间判断。'),
      step('verify', 'feedback', '验证结果', '用反例、边界、测试、量纲或另一种方法检查答案。'),
      step('transfer', 'solve', '完成迁移', '改变条件或表现形式，再解决一个底层结构相同的问题。'),
    ],
  },
  support: {
    category: 'planning', goal: 'apply', minutes: 15,
    steps: (name, purpose) => [
      step('outcome', 'reflect', '定义可检查成果', `使用“${name}”前先明确本次要留下的成果。目标：${purpose}。`),
      step('setup', 'schedule', '设置时间与环境', '配置开始线索、时间边界和需要移除的干扰。'),
      step('focus', 'solve', '单任务执行', '只推进当前成果；临时出现的其他任务先记录，不立即切换。'),
      step('review', 'feedback', '检查支持效果', '判断这个工具是否帮助产生学习成果，而不只记录投入时长。'),
    ],
  },
}

function evidenceFromLabel(label: string): LearningMethod['evidence'] {
  if (label === '核心型') return 'core'
  if (label === '条件型') return 'conditional'
  return 'supporting'
}

function parseCatalogLine(line: string, index: number): LearningMethod | null {
  const [familyValue, nameValue, evidenceLabel, purposeValue, suitableForValue, stepOverridesValue] = line.split('\t')
  const family = familyValue as CatalogFamily
  const config = FAMILY_CONFIG[family]
  const name = nameValue?.trim()
  const purpose = purposeValue?.trim()
  if (!config || !name || !purpose) return null
  // 可选列仅覆盖适用场景与步骤文案；缺省或无效配置继续使用通用动作模板。
  let stepOverrides: unknown = []
  try { stepOverrides = JSON.parse(stepOverridesValue || '[]') } catch { /* 保留默认步骤。 */ }
  const steps = config.steps(name, purpose).map((item, stepIndex) => {
    const override: unknown = Array.isArray(stepOverrides) ? stepOverrides[stepIndex] : null
    if (!Array.isArray(override)) return item
    return {
      ...item,
      title: typeof override[0] === 'string' && override[0].trim() || item.title,
      prompt: typeof override[1] === 'string' && override[1].trim() || item.prompt,
    }
  })
  return {
    id: `catalog-${family}-${String(index + 1).padStart(3, '0')}`,
    version: 1,
    name,
    category: config.category,
    summary: purpose,
    suitableFor: suitableForValue?.trim() || `需要${purpose}的学习场景`,
    defaultGoal: config.goal,
    defaultMinutes: config.minutes,
    evidence: evidenceFromLabel(evidenceLabel?.trim() ?? ''),
    steps,
  }
}

export const LEARNING_METHOD_CATALOG = Object.freeze(
  catalogSource
    .trim()
    .split(/\r?\n/)
    .map(parseCatalogLine)
    .filter((item): item is LearningMethod => Boolean(item)),
)

export const LEARNING_METHOD_CATALOG_NAMES = Object.freeze(LEARNING_METHOD_CATALOG.map((item) => item.name))