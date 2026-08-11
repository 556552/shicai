import type { FeedbackTrainingContext } from './feedbackTraining'

export type BehaviorMechanismDomain = 'cognitive' | 'environment' | 'learning' | 'motivation' | 'self-regulation' | 'social'
export type BehaviorMechanismStage = 'action' | 'expectation' | 'maintenance' | 'outcome'
export type BehaviorMechanismGoal = 'collaborate' | 'decide' | 'habit' | 'initiate' | 'learn' | 'persist' | 'regulate'
export type BehaviorMechanismEvidence = 'context-dependent' | 'established' | 'supported'
export type BehaviorMechanismRisk = 'low' | 'moderate'

export type BehaviorMechanism = {
  actionTemplate: string
  cautions: readonly string[]
  contexts: readonly FeedbackTrainingContext[]
  domain: BehaviorMechanismDomain
  ethicalBoundary: string
  evidence: BehaviorMechanismEvidence
  goals: readonly BehaviorMechanismGoal[]
  id: string
  label: string
  mechanism: string
  risk: BehaviorMechanismRisk
  stages: readonly BehaviorMechanismStage[]
  summary: string
  tags: readonly string[]
}

export type BehaviorMechanismMatch = {
  mechanism: BehaviorMechanism
  reasons: string[]
  score: number
}

export type BehaviorMechanismTrainingDraft = {
  confidence: number
  context: FeedbackTrainingContext
  mechanismId: string
  prediction: string
  signal: string
  stopCondition: string
  successCriterion: string
  title: string
}

export const BEHAVIOR_MECHANISM_DOMAIN_LABELS: Readonly<Record<BehaviorMechanismDomain, string>> = Object.freeze({
  cognitive: '认知与预期',
  environment: '环境与选择',
  learning: '学习与反馈',
  motivation: '动机与目标',
  'self-regulation': '自我调节',
  social: '社会影响',
})

export const BEHAVIOR_MECHANISM_STAGE_LABELS: Readonly<Record<BehaviorMechanismStage, string>> = Object.freeze({
  action: '行动中',
  expectation: '行动前',
  maintenance: '长期保持',
  outcome: '结果后',
})

export const BEHAVIOR_MECHANISM_GOAL_LABELS: Readonly<Record<BehaviorMechanismGoal, string>> = Object.freeze({
  collaborate: '促进协作',
  decide: '改善决策',
  habit: '形成习惯',
  initiate: '开始行动',
  learn: '促进学习',
  persist: '持续坚持',
  regulate: '调节情绪',
})

export const BEHAVIOR_MECHANISM_EVIDENCE_LABELS: Readonly<Record<BehaviorMechanismEvidence, string>> = Object.freeze({
  'context-dependent': '情境依赖',
  established: '证据较稳健',
  supported: '有研究支持',
})

const ALL_CONTEXTS: readonly FeedbackTrainingContext[] = Object.freeze(['work', 'learning', 'life'])

/** 中文注释：目录只收录透明、自主且可验证的机制；新增机制不需要修改推荐与训练流程。 */
export const BEHAVIOR_MECHANISMS: readonly BehaviorMechanism[] = Object.freeze([
  {
    id: 'transparent-suggestion',
    label: '透明暗示与预期',
    summary: '用真实、明确的语言建立可检验预期，影响注意、解释和行动投入。',
    domain: 'cognitive',
    stages: ['expectation'],
    goals: ['initiate', 'persist', 'regulate'],
    contexts: ALL_CONTEXTS,
    evidence: 'context-dependent',
    risk: 'moderate',
    mechanism: '语言和情境先改变预期，预期再通过注意、情绪与投入间接影响结果。',
    actionTemplate: '在行动前写下一句真实且可检验的预期：完成这一步可能带来什么变化，同时保留失败的可能。',
    cautions: ['不得虚构效果、冒充权威，或把主观预期描述成必然因果。'],
    ethicalBoundary: '仅用于本人或明确知情同意的参与者，不提供隐蔽操控方案。',
    tags: ['心理暗示', '预期', '安慰剂', '反安慰剂', '自我对话'],
  },
  {
    id: 'framing',
    label: '框架与认知重评',
    summary: '改变对同一事实的表达和解释角度，但不隐瞒事实。',
    domain: 'cognitive',
    stages: ['expectation', 'outcome'],
    goals: ['decide', 'regulate', 'persist'],
    contexts: ALL_CONTEXTS,
    evidence: 'established',
    risk: 'moderate',
    mechanism: '表达方式影响注意重点、风险感受和情绪反应，进而影响选择。',
    actionTemplate: '分别用收益、损失和中性事实三种方式描述当前问题，再依据完整事实做决定。',
    cautions: ['必须同时保留关键概率、成本和替代方案，避免选择性呈现。'],
    ethicalBoundary: '框架用于帮助理解，不得利用信息不对称诱导他人。',
    tags: ['框架效应', '认知重评', '损失', '决策'],
  },
  {
    id: 'goal-setting',
    label: '目标设定',
    summary: '把抽象愿望转成明确、适度挑战并可衡量的结果。',
    domain: 'motivation',
    stages: ['expectation', 'action'],
    goals: ['initiate', 'persist', 'learn'],
    contexts: ALL_CONTEXTS,
    evidence: 'established',
    risk: 'low',
    mechanism: '具体目标聚焦注意与努力，并为反馈提供比较基准。',
    actionTemplate: '把目标改写为一个有截止时间、可观察结果和完成标准的最小任务。',
    cautions: ['避免只优化单一数字而牺牲质量、安全或长期价值。'],
    ethicalBoundary: '目标由行动者确认，允许调整和退出。',
    tags: ['目标', 'SMART', '衡量', '截止时间'],
  },
  {
    id: 'implementation-intention',
    label: '实施意图',
    summary: '用“如果出现X，我就做Y”提前连接情境与行动。',
    domain: 'self-regulation',
    stages: ['expectation', 'action'],
    goals: ['initiate', 'persist', 'habit'],
    contexts: ALL_CONTEXTS,
    evidence: 'established',
    risk: 'low',
    mechanism: '预先决定触发条件和动作，减少临场选择成本并提高线索识别。',
    actionTemplate: '写下一个明确句式：如果出现可观察情境X，我就在两分钟内执行最小动作Y。',
    cautions: ['触发条件必须具体，动作必须在当时情境中可执行。'],
    ethicalBoundary: '由本人设置并可随时修改，不替代安全判断。',
    tags: ['如果那么', '行动计划', '执行意图', '拖延'],
  },
  {
    id: 'timely-feedback',
    label: '及时过程反馈',
    summary: '返回目标差距和下一步调整，而不是评价人格。',
    domain: 'learning',
    stages: ['action', 'outcome'],
    goals: ['learn', 'persist', 'collaborate'],
    contexts: ['work', 'learning'],
    evidence: 'established',
    risk: 'low',
    mechanism: '可行动信息缩短行为与结果之间的距离，使下一次尝试能够纠偏。',
    actionTemplate: '完成一个最小动作后，记录“发生了什么、距离标准差多少、下一次只改哪一点”。',
    cautions: ['反馈过密可能增加依赖；能力稳定后应逐步减少提示。'],
    ethicalBoundary: '描述行为和结果，不给人贴标签，也不公开羞辱。',
    tags: ['反馈', '纠偏', '过程反馈', '刻意练习'],
  },
  {
    id: 'reinforcement',
    label: '强化',
    summary: '让目标行为之后稳定出现一个适度、及时的结果。',
    domain: 'learning',
    stages: ['outcome', 'maintenance'],
    goals: ['persist', 'habit', 'learn'],
    contexts: ALL_CONTEXTS,
    evidence: 'established',
    risk: 'moderate',
    mechanism: '行为后果改变该行为未来再次发生的概率。',
    actionTemplate: '为完成最小目标安排一个即时、低成本且不会挤压内在动机的回报或自然结果。',
    cautions: ['奖励过强、撤除过快或只奖励数量，可能造成依赖和目标替代。'],
    ethicalBoundary: '不使用成瘾性奖励、羞辱、剥夺基本需要或不透明惩罚。',
    tags: ['强化', '奖励', '行为主义', '后果'],
  },
  {
    id: 'shaping',
    label: '行为塑造',
    summary: '把困难行为拆成连续的小步，逐步提高完成标准。',
    domain: 'learning',
    stages: ['action', 'maintenance'],
    goals: ['initiate', 'learn', 'habit'],
    contexts: ALL_CONTEXTS,
    evidence: 'established',
    risk: 'low',
    mechanism: '先强化接近目标的行为，再逐步提高要求，降低初始门槛。',
    actionTemplate: '定义今天能完成的最小版本，并写明连续成功几次后才提高哪一个标准。',
    cautions: ['每次只提高一个维度，避免跨度过大导致退出。'],
    ethicalBoundary: '进阶标准透明且可协商，不以隐性标准控制参与者。',
    tags: ['小步', '渐进', '塑造', '最小行动'],
  },
  {
    id: 'observational-learning',
    label: '观察学习与示范',
    summary: '通过可见范例展示过程、决策点和纠错方法。',
    domain: 'social',
    stages: ['expectation', 'action'],
    goals: ['learn', 'initiate', 'collaborate'],
    contexts: ['work', 'learning'],
    evidence: 'established',
    risk: 'low',
    mechanism: '观察相似者如何行动及其后果，可以降低探索成本并提升可行性感受。',
    actionTemplate: '选择一个与当前水平相近的完整示例，先标记关键步骤，再模仿其中一个步骤。',
    cautions: ['只展示完美结果会低估过程成本，应同时展示错误和修正。'],
    ethicalBoundary: '注明示例条件和局限，不伪造成功案例。',
    tags: ['榜样', '模仿', '示范', '社会学习'],
  },
  {
    id: 'social-norms',
    label: '社会规范',
    summary: '用真实群体行为和共同约定降低协作不确定性。',
    domain: 'social',
    stages: ['expectation', 'action'],
    goals: ['collaborate', 'initiate', 'persist'],
    contexts: ['work', 'learning'],
    evidence: 'established',
    risk: 'moderate',
    mechanism: '人会参考相关群体实际怎么做，以及群体认可什么行为。',
    actionTemplate: '明确相关群体已经同意的一条行为规范，并展示可核验的实际执行情况。',
    cautions: ['不得捏造“多数人都这样做”；低遵从率信息可能产生反效果。'],
    ethicalBoundary: '数据真实、群体相关，并允许成员表达异议。',
    tags: ['社会认同', '从众', '规范', '协作'],
  },
  {
    id: 'self-efficacy',
    label: '自我效能',
    summary: '通过小步成功、相似示范和具体反馈建立任务信心。',
    domain: 'motivation',
    stages: ['expectation', 'maintenance'],
    goals: ['initiate', 'persist', 'learn'],
    contexts: ALL_CONTEXTS,
    evidence: 'supported',
    risk: 'low',
    mechanism: '对具体任务能力的判断影响目标选择、努力与失败后的坚持。',
    actionTemplate: '选择一个成功概率较高但真实有用的小任务，完成后记录哪项能力或策略促成了结果。',
    cautions: ['具体成功经验通常比空泛肯定语可靠。'],
    ethicalBoundary: '鼓励必须基于事实，不承诺无法保证的结果。',
    tags: ['信心', '小成功', '能力感', '坚持'],
  },
  {
    id: 'attribution',
    label: '可控归因',
    summary: '区分能力、策略、努力、环境和随机因素，寻找可改变部分。',
    domain: 'cognitive',
    stages: ['outcome'],
    goals: ['learn', 'persist', 'regulate'],
    contexts: ALL_CONTEXTS,
    evidence: 'supported',
    risk: 'moderate',
    mechanism: '对结果原因的解释影响后续情绪、责任判断和行动选择。',
    actionTemplate: '把结果原因分别列为可控、部分可控和不可控，并只选择一个可控因素进入下一轮。',
    cautions: ['不要把结构性限制都归咎于个人，也不要用外部原因逃避可控责任。'],
    ethicalBoundary: '归因针对一次情境，不推断人格或永久能力。',
    tags: ['归因', '成长型思维', '复盘', '责任'],
  },
  {
    id: 'metacognition',
    label: '元认知校准',
    summary: '先预测自己的理解或表现，再用结果校准判断。',
    domain: 'self-regulation',
    stages: ['expectation', 'outcome'],
    goals: ['learn', 'decide'],
    contexts: ['work', 'learning'],
    evidence: 'established',
    risk: 'low',
    mechanism: '显式比较信心与真实结果，可以发现过度自信、知识错觉和策略偏差。',
    actionTemplate: '行动前记录0至100%的信心和理由，结果后只比较预测、证据与误差。',
    cautions: ['少量样本不能证明稳定能力，应累计多次再判断模式。'],
    ethicalBoundary: '数据用于校准判断，不用于给人固定排名或贴标签。',
    tags: ['元认知', '置信度', '校准', '知识错觉'],
  },
  {
    id: 'habit-design',
    label: '习惯与环境线索',
    summary: '稳定线索、降低摩擦并设计自然回报，让行为更容易重复。',
    domain: 'environment',
    stages: ['action', 'maintenance'],
    goals: ['habit', 'initiate', 'persist'],
    contexts: ALL_CONTEXTS,
    evidence: 'supported',
    risk: 'low',
    mechanism: '重复的情境线索逐渐自动触发行为，环境摩擦决定行为发生难度。',
    actionTemplate: '固定一个已有线索，把所需物品提前放好，并把目标行为缩小到两分钟版本。',
    cautions: ['先调整环境和动作大小，不把偶尔中断解释成意志力失败。'],
    ethicalBoundary: '用户能看见并控制全部线索，不制造无法关闭的诱导。',
    tags: ['习惯', '线索', '摩擦', '环境设计'],
  },
  {
    id: 'choice-architecture',
    label: '选择架构',
    summary: '调整默认项、选项顺序和操作成本，让有益选择更容易。',
    domain: 'environment',
    stages: ['expectation', 'action'],
    goals: ['decide', 'initiate', 'habit'],
    contexts: ['work', 'life'],
    evidence: 'established',
    risk: 'moderate',
    mechanism: '人在时间和注意有限时会受默认设置、显著性与摩擦影响。',
    actionTemplate: '让推荐选项成为清晰但可撤销的默认项，同时保留同等可见的退出和替代路径。',
    cautions: ['默认项可能利用惰性，必须披露目的并确保退出成本低。'],
    ethicalBoundary: '不使用暗黑模式，不隐藏费用、后果或退出入口。',
    tags: ['默认选项', '助推', '摩擦', '选择'],
  },
])

export function behaviorMechanismById(id: string) {
  return BEHAVIOR_MECHANISMS.find((mechanism) => mechanism.id === id)
}

function evidenceScore(evidence: BehaviorMechanismEvidence) {
  return evidence === 'established' ? 1.5 : evidence === 'supported' ? 1 : 0.5
}

export function recommendBehaviorMechanisms(input: {
  context: FeedbackTrainingContext
  domain?: BehaviorMechanismDomain | 'all'
  goal: BehaviorMechanismGoal
  query?: string
  stage: BehaviorMechanismStage
}): BehaviorMechanismMatch[] {
  const query = input.query?.trim().toLocaleLowerCase('zh-CN') ?? ''
  return BEHAVIOR_MECHANISMS
    .filter((mechanism) => input.domain === undefined || input.domain === 'all' || mechanism.domain === input.domain)
    .filter((mechanism) => !query || [mechanism.label, mechanism.summary, mechanism.mechanism, ...mechanism.tags]
      .join(' ')
      .toLocaleLowerCase('zh-CN')
      .includes(query))
    .map((mechanism) => {
      const reasons: string[] = []
      let score = evidenceScore(mechanism.evidence)
      if (mechanism.goals.includes(input.goal)) {
        score += 5
        reasons.push(`匹配“${BEHAVIOR_MECHANISM_GOAL_LABELS[input.goal]}”`)
      }
      if (mechanism.stages.includes(input.stage)) {
        score += 3
        reasons.push(`适合${BEHAVIOR_MECHANISM_STAGE_LABELS[input.stage]}`)
      }
      if (mechanism.contexts.includes(input.context)) {
        score += 2
        reasons.push('适合当前场景')
      }
      if (mechanism.risk === 'low') score += 0.5
      return { mechanism, reasons, score }
    })
    .filter((match) => match.mechanism.contexts.includes(input.context))
    .sort((left, right) => right.score - left.score || left.mechanism.label.localeCompare(right.mechanism.label, 'zh-CN'))
}

export function buildBehaviorMechanismTrainingDraft(
  mechanism: BehaviorMechanism,
  input: {
    context: FeedbackTrainingContext
    obstacle?: string
    successCriterion: string
    target: string
  },
): BehaviorMechanismTrainingDraft {
  const target = input.target.trim().slice(0, 160)
  const successCriterion = input.successCriterion.trim().slice(0, 300)
  const obstacle = input.obstacle?.trim().slice(0, 300)
  return {
    confidence: mechanism.evidence === 'context-dependent' ? 55 : 65,
    context: input.context,
    mechanismId: mechanism.id,
    prediction: `采用「${mechanism.label}」：${mechanism.actionTemplate} 预计这会让“${target}”更容易发生，但结果仍需验证。`,
    signal: obstacle || `希望改善：${target}`,
    stopCondition: `${mechanism.cautions[0]} 如出现明显不利效果、负担不可接受或安全风险，立即停止并复盘。`,
    successCriterion,
    title: `验证「${mechanism.label}」：${target}`,
  }
}
