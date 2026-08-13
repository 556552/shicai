import { CORE_BEHAVIOR_MECHANISM_PACKAGE } from './behaviorMechanismCorePack'
import { BEHAVIOR_ALIGNMENT_COVERAGE } from './behaviorMechanismAlignmentMeta'
import type {
  BehaviorMechanism,
  BehaviorMechanismDiscipline,
  BehaviorMechanismDistinction,
  BehaviorMechanismDomain,
  BehaviorMechanismEvidence,
  BehaviorMechanismGoal,
  BehaviorMechanismLibraryPackage,
  BehaviorMechanismMatch,
  BehaviorMechanismRegistry,
  BehaviorMechanismStage,
  BehaviorMechanismTrainingDraft,
} from './behaviorMechanismTypes'
import type { FeedbackTrainingContext } from './feedbackTraining'

export type {
  BehaviorMechanism,
  BehaviorMechanismClassification,
  BehaviorMechanismContentPoint,
  BehaviorMechanismDiscipline,
  BehaviorMechanismDistinction,
  BehaviorMechanismDomain,
  BehaviorMechanismEvidence,
  BehaviorMechanismExample,
  BehaviorMechanismGoal,
  BehaviorMechanismLibraryPackage,
  BehaviorMechanismMatch,
  BehaviorMechanismReference,
  BehaviorMechanismRegistry,
  BehaviorMechanismRisk,
  BehaviorMechanismStage,
  BehaviorMechanismTrainingDraft,
} from './behaviorMechanismTypes'

export const BEHAVIOR_MECHANISM_DOMAIN_LABELS: Readonly<Record<BehaviorMechanismDomain, string>> = Object.freeze({
  cognitive: '认知与预期',
  environment: '环境与选择',
  learning: '学习与反馈',
  motivation: '动机与目标',
  'self-regulation': '自我调节',
  social: '社会影响',
  systems: '系统与回路',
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

export const BEHAVIOR_DISCIPLINE_GROUP_LABELS: Readonly<Record<BehaviorMechanismDiscipline['group'], string>> = Object.freeze({
  application: '应用领域',
  economics: '经济与决策',
  management: '管理与组织',
  psychology: '心理学',
  systems: '系统科学',
})

export type BehaviorMechanismPackageValidation = {
  errors: string[]
  valid: boolean
}

/** 中文注释：包校验同时覆盖结构、安全边界和命名空间，避免扩展包覆盖核心知识。 */
export function validateBehaviorMechanismPackage(
  pack: BehaviorMechanismLibraryPackage,
  knownDisciplineIds: ReadonlySet<string> = new Set(pack.disciplines.map((discipline) => discipline.id)),
): BehaviorMechanismPackageValidation {
  const errors: string[] = []
  const disciplineIds = new Set<string>()
  const mechanismIds = new Set<string>()
  const distinctionIds = new Set<string>()
  if (!pack.id.trim() || !pack.namespace.trim() || !pack.version.trim() || !pack.locale.trim()) errors.push('机制包缺少 ID、命名空间、版本或语言')
  pack.disciplines.forEach((discipline) => {
    if (!discipline.id.trim() || !discipline.label.trim()) errors.push('学科缺少 ID 或名称')
    if (pack.namespace !== 'core' && !discipline.id.startsWith(`${pack.namespace}:`)) errors.push(`扩展学科必须使用命名空间 ${pack.namespace}:：${discipline.id}`)
    if (disciplineIds.has(discipline.id)) errors.push(`机制包内学科 ID 重复：${discipline.id}`)
    disciplineIds.add(discipline.id)
  })
  const availableDisciplines = new Set([...knownDisciplineIds, ...disciplineIds])
  pack.mechanisms.forEach((entry) => {
    if (!entry.id.trim() || !entry.label.trim() || !entry.definition.trim()) errors.push(`机制缺少 ID、名称或定义：${entry.id || 'unknown'}`)
    if (pack.namespace !== 'core' && !entry.id.startsWith(`${pack.namespace}:`)) errors.push(`扩展机制必须使用命名空间 ${pack.namespace}:：${entry.id}`)
    if (mechanismIds.has(entry.id)) errors.push(`机制包内机制 ID 重复：${entry.id}`)
    mechanismIds.add(entry.id)
    entry.legacyIds.forEach((legacyId) => {
      if (!legacyId.trim()) errors.push(`机制历史 ID 不能为空：${entry.id}`)
      if (pack.namespace !== 'core' && !legacyId.startsWith(`${pack.namespace}:`)) errors.push(`扩展机制历史 ID 必须使用命名空间 ${pack.namespace}:：${legacyId}`)
      if (mechanismIds.has(legacyId)) errors.push(`机制包内机制或历史 ID 冲突：${legacyId}`)
      mechanismIds.add(legacyId)
    })
    if (!entry.ethicalBoundary.trim() || !entry.cautions.length) errors.push(`机制缺少安全边界：${entry.id}`)
    if (pack.namespace === 'core' && !entry.references.length) errors.push(`核心机制缺少研究来源：${entry.id}`)
    const referenceIds = new Set<string>()
    entry.references.forEach((reference) => {
      if (!reference.id.trim() || !reference.label.trim()) errors.push(`机制来源缺少 ID 或名称：${entry.id}`)
      if (referenceIds.has(reference.id)) errors.push(`机制来源重复：${entry.id} → ${reference.id}`)
      referenceIds.add(reference.id)
    })
    entry.disciplines.forEach((disciplineId) => {
      if (!availableDisciplines.has(disciplineId)) errors.push(`机制引用未知学科：${entry.id} → ${disciplineId}`)
    })
    const axisIds = new Set<string>()
    entry.classificationAxes.forEach((axis) => {
      if (axisIds.has(axis.id)) errors.push(`机制分类轴重复：${entry.id} → ${axis.id}`)
      axisIds.add(axis.id)
      if (!axis.options.length) errors.push(`机制分类轴没有选项：${entry.id} → ${axis.id}`)
      const optionIds = new Set<string>()
      axis.options.forEach((option) => {
        if (!option.id.trim() || !option.label.trim()) errors.push(`机制分类选项缺少 ID 或名称：${entry.id} → ${axis.id}`)
        if (optionIds.has(option.id)) errors.push(`机制分类选项重复：${entry.id} → ${axis.id} → ${option.id}`)
        optionIds.add(option.id)
      })
    })
  })
  pack.distinctions.forEach((distinction) => {
    if (pack.namespace !== 'core' && !distinction.id.startsWith(`${pack.namespace}:`)) errors.push(`扩展辨析必须使用命名空间 ${pack.namespace}:：${distinction.id}`)
    if (distinctionIds.has(distinction.id)) errors.push(`机制包内辨析 ID 重复：${distinction.id}`)
    distinctionIds.add(distinction.id)
  })
  return { errors, valid: errors.length === 0 }
}

export function createBehaviorMechanismRegistry(
  packages: readonly BehaviorMechanismLibraryPackage[],
): BehaviorMechanismRegistry {
  const disciplineById = new Map<string, BehaviorMechanismDiscipline>()
  const mechanismById = new Map<string, BehaviorMechanism>()
  const distinctionById = new Map<string, BehaviorMechanismDistinction>()
  const packageIds = new Set<string>()
  packages.forEach((pack) => {
    if (packageIds.has(pack.id)) throw new Error(`机制包 ID 重复：${pack.id}`)
    packageIds.add(pack.id)
    const validation = validateBehaviorMechanismPackage(pack, new Set(disciplineById.keys()))
    if (!validation.valid) throw new Error(`机制包 ${pack.id} 无效：${validation.errors.join('；')}`)
    pack.disciplines.forEach((discipline) => {
      if (disciplineById.has(discipline.id)) throw new Error(`学科 ID 重复：${discipline.id}`)
      disciplineById.set(discipline.id, discipline)
    })
    pack.mechanisms.forEach((entry) => {
      if (mechanismById.has(entry.id)) throw new Error(`机制 ID 重复：${entry.id}`)
      mechanismById.set(entry.id, entry)
      entry.legacyIds.forEach((legacyId) => {
        if (mechanismById.has(legacyId)) throw new Error(`机制历史 ID 冲突：${legacyId}`)
        mechanismById.set(legacyId, entry)
      })
    })
    pack.distinctions.forEach((distinction) => {
      if (distinctionById.has(distinction.id)) throw new Error(`辨析 ID 重复：${distinction.id}`)
      distinctionById.set(distinction.id, distinction)
    })
  })
  const mechanisms = packages.flatMap((pack) => pack.mechanisms)
  const distinctions = packages.flatMap((pack) => pack.distinctions)
  const validMechanismIds = new Set(mechanisms.map((entry) => entry.id))
  mechanisms.forEach((entry) => {
    entry.relatedMechanismIds.forEach((id) => {
      if (!validMechanismIds.has(id)) throw new Error(`机制关联目标不存在：${entry.id} → ${id}`)
    })
    entry.misconceptionIds.forEach((id) => {
      if (!distinctionById.has(id)) throw new Error(`机制辨析目标不存在：${entry.id} → ${id}`)
    })
  })
  distinctions.forEach((distinction) => distinction.mechanismIds.forEach((id) => {
    if (!validMechanismIds.has(id)) throw new Error(`辨析关联机制不存在：${distinction.id} → ${id}`)
  }))
  return Object.freeze({
    disciplineById,
    disciplines: packages.flatMap((pack) => pack.disciplines),
    distinctionById,
    distinctions,
    mechanismById,
    mechanisms,
    packages: [...packages],
  })
}

export const BEHAVIOR_MECHANISM_REGISTRY = createBehaviorMechanismRegistry([CORE_BEHAVIOR_MECHANISM_PACKAGE])
export const BEHAVIOR_MECHANISMS = BEHAVIOR_MECHANISM_REGISTRY.mechanisms
export const BEHAVIOR_MECHANISM_DISCIPLINES = BEHAVIOR_MECHANISM_REGISTRY.disciplines
export const BEHAVIOR_MECHANISM_DISTINCTIONS = BEHAVIOR_MECHANISM_REGISTRY.distinctions
export const BEHAVIOR_MECHANISM_LIBRARY_VERSION = CORE_BEHAVIOR_MECHANISM_PACKAGE.version

const bctTaxonomy = BEHAVIOR_MECHANISM_REGISTRY.mechanismById.get('behavior-change-technique-taxonomy')
const theoreticalDomains = BEHAVIOR_MECHANISM_REGISTRY.mechanismById.get('theoretical-domains-framework')

/** 中文注释：把“完整”转成可测试的框架覆盖数字，目录升级后可直接发现漏项。 */
export const BEHAVIOR_MECHANISM_COVERAGE = Object.freeze({
  alignedMechanisms: BEHAVIOR_ALIGNMENT_COVERAGE.mechanisms,
  alignedRecords: BEHAVIOR_ALIGNMENT_COVERAGE.total,
  alignedTechniques: BEHAVIOR_ALIGNMENT_COVERAGE.techniques,
  alignedTheories: BEHAVIOR_ALIGNMENT_COVERAGE.theories,
  alignmentSnapshotDate: BEHAVIOR_ALIGNMENT_COVERAGE.snapshotDate,
  bctGroups: bctTaxonomy?.classificationAxes.length ?? 0,
  bctTechniques: bctTaxonomy?.classificationAxes.reduce((sum, axis) => sum + axis.options.length, 0) ?? 0,
  frameworkIds: Object.freeze(['capability-opportunity-motivation', 'theoretical-domains-framework', 'behavior-change-technique-taxonomy']),
  tdfDomains: theoreticalDomains?.classificationAxes.reduce((sum, axis) => sum + axis.options.length, 0) ?? 0,
})

export function behaviorMechanismById(id: string, registry: BehaviorMechanismRegistry = BEHAVIOR_MECHANISM_REGISTRY) {
  return registry.mechanismById.get(id)
}

export function behaviorMechanismsByDiscipline(id: string, registry: BehaviorMechanismRegistry = BEHAVIOR_MECHANISM_REGISTRY) {
  return registry.mechanisms.filter((entry) => entry.disciplines.includes(id))
}

export function behaviorMechanismDistinctionsFor(id: string, registry: BehaviorMechanismRegistry = BEHAVIOR_MECHANISM_REGISTRY) {
  const entry = behaviorMechanismById(id, registry)
  return entry
    ? registry.distinctions.filter((distinction) => distinction.mechanismIds.includes(entry.id))
    : []
}

function normalizeSearch(value: string) {
  return value.trim().toLocaleLowerCase('zh-CN')
}

function mechanismSearchText(entry: BehaviorMechanism, registry: BehaviorMechanismRegistry) {
  const distinctions = behaviorMechanismDistinctionsFor(entry.id, registry)
  return normalizeSearch([
    entry.label,
    ...entry.aliases,
    entry.summary,
    entry.definition,
    entry.mechanism,
    ...entry.tags,
    ...entry.disciplines.map((id) => registry.disciplineById.get(id)?.label ?? id),
    ...entry.whyItWorks.flatMap((item) => [item.label, item.detail, item.example ?? '']),
    ...entry.factors.flatMap((item) => [item.label, item.detail, item.example ?? '']),
    ...entry.classificationAxes.flatMap((axis) => [axis.label, ...axis.options.flatMap((option) => [option.label, option.detail, option.example ?? ''])]),
    ...entry.examples.flatMap((example) => [example.title, example.description]),
    ...entry.references.flatMap((reference) => [reference.label, reference.publisher ?? '', reference.note ?? '']),
    ...entry.limitations,
    ...entry.cautions,
    entry.ethicalBoundary,
    ...distinctions.flatMap((distinction) => [distinction.left, distinction.right, distinction.summary, distinction.criterion, distinction.example, ...distinction.keywords]),
  ].join(' '))
}

export function searchBehaviorMechanisms(input: {
  disciplineId?: string
  domain?: BehaviorMechanismDomain | 'all'
  query?: string
}, registry: BehaviorMechanismRegistry = BEHAVIOR_MECHANISM_REGISTRY) {
  const terms = normalizeSearch(input.query ?? '').split(/\s+/).filter(Boolean)
  return registry.mechanisms
    .filter((entry) => !input.domain || input.domain === 'all' || entry.domain === input.domain)
    .filter((entry) => !input.disciplineId || input.disciplineId === 'all' || entry.disciplines.includes(input.disciplineId))
    .filter((entry) => {
      if (!terms.length) return true
      const text = mechanismSearchText(entry, registry)
      return terms.every((term) => text.includes(term))
    })
}

function evidenceScore(evidence: BehaviorMechanismEvidence) {
  return evidence === 'established' ? 1.5 : evidence === 'supported' ? 1 : 0.5
}

export function recommendBehaviorMechanisms(input: {
  context: FeedbackTrainingContext
  disciplineId?: string
  domain?: BehaviorMechanismDomain | 'all'
  goal: BehaviorMechanismGoal
  query?: string
  stage: BehaviorMechanismStage
}, registry: BehaviorMechanismRegistry = BEHAVIOR_MECHANISM_REGISTRY): BehaviorMechanismMatch[] {
  return searchBehaviorMechanisms(input, registry)
    .map((entry) => {
      const reasons: string[] = []
      let score = evidenceScore(entry.evidence)
      if (entry.goals.includes(input.goal)) {
        score += 5
        reasons.push(`匹配“${BEHAVIOR_MECHANISM_GOAL_LABELS[input.goal]}”`)
      }
      if (entry.stages.includes(input.stage)) {
        score += 3
        reasons.push(`适合${BEHAVIOR_MECHANISM_STAGE_LABELS[input.stage]}`)
      }
      if (entry.contexts.includes(input.context)) {
        score += 2
        reasons.push('适合当前场景')
      }
      if (entry.risk === 'low') score += 0.5
      return { mechanism: entry, reasons, score }
    })
    .filter((match) => match.mechanism.contexts.includes(input.context))
    .sort((left, right) => right.score - left.score || left.mechanism.label.localeCompare(right.mechanism.label, 'zh-CN'))
}

export function behaviorMechanismPackageVersion(id: string, registry: BehaviorMechanismRegistry = BEHAVIOR_MECHANISM_REGISTRY) {
  const entry = behaviorMechanismById(id, registry)
  if (!entry) return ''
  return registry.packages.find((pack) => pack.mechanisms.includes(entry))?.version ?? ''
}

/** 中文注释：目录跳转优先保留用户场景，机制不支持时才退回到首个可用场景。 */
export function resolveBehaviorMechanismContext(entry: BehaviorMechanism, preferred: FeedbackTrainingContext) {
  return entry.contexts.includes(preferred) ? preferred : entry.contexts[0] ?? preferred
}

export function buildBehaviorMechanismTrainingDraft(
  entry: BehaviorMechanism,
  input: {
    context: FeedbackTrainingContext
    obstacle?: string
    successCriterion: string
    target: string
  },
  registry: BehaviorMechanismRegistry = BEHAVIOR_MECHANISM_REGISTRY,
): BehaviorMechanismTrainingDraft {
  const target = input.target.trim().slice(0, 160)
  const successCriterion = input.successCriterion.trim().slice(0, 300)
  const obstacle = input.obstacle?.trim().slice(0, 300)
  return {
    confidence: entry.evidence === 'context-dependent' ? 55 : 65,
    context: input.context,
    mechanismId: entry.id,
    mechanismVersion: behaviorMechanismPackageVersion(entry.id, registry),
    prediction: `采用「${entry.label}」：${entry.actionTemplate} 预计这会让“${target}”更容易发生，但结果仍需验证。`,
    signal: obstacle || `希望改善：${target}`,
    stopCondition: `${entry.cautions[0]} 如出现明显不利效果、负担不可接受或安全风险，立即停止并复盘。`,
    successCriterion,
    title: `验证「${entry.label}」：${target}`,
  }
}
