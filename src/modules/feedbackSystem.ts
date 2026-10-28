export type FeedbackContext = 'generation' | 'learning' | 'life' | 'system' | 'work'

export const FEEDBACK_CLEAR_CONFIRMATION = {
  eyebrow: '反馈数据管理',
  title: '清空全部反馈记录？',
  description: '这会跨标签页和设备清除反馈事件，并阻止离线旧记录重新出现；生成历史、素材、记忆和系统设置不会受到影响。建议先导出归档。',
  confirmText: '确认清空反馈',
  danger: true,
} as const
export type FeedbackCheckInContext = Exclude<FeedbackContext, 'generation' | 'system'>
export type FeedbackPhase = 'action' | 'assessment' | 'intent' | 'outcome' | 'reflection'
export type FeedbackSource = 'explicit' | 'system'
export type LearningConfidence = 'high' | 'low' | 'medium'
export type FeedbackCoachingMode = 'active' | 'balanced' | 'gentle'
export type FeedbackResearchDesign = 'aa' | 'micro-randomized' | 'off' | 'shadow'
export type FeedbackActor = 'ai' | 'expert' | 'sensor' | 'system' | 'user'
export type FeedbackVerificationStatus = 'disputed' | 'unverified' | 'user-confirmed' | 'verified'
export type FeedbackEvidenceKind = 'answer' | 'artifact' | 'event' | 'external' | 'human' | 'sensor' | 'test'
export type FeedbackSensitivity = 'normal' | 'personal' | 'sensitive'

export type FeedbackEvidenceReference = {
  id: string
  kind: FeedbackEvidenceKind
  label?: string
  verificationStatus: FeedbackVerificationStatus
}

export type FeedbackDecisionCandidateAudit = {
  action: string
  burden: number
  dependencyRisk: number
  expectedBenefit: number
  probability: number
  reason: string
  risk: number
  scoreLowerBound: number
}

export type FeedbackDecisionAudit = {
  candidates: FeedbackDecisionCandidateAudit[]
  chosenAction: string
  decisionReason: string
  expectedBenefit: number
  expectedBurden: number
  modelVersion?: string
  opportunityId?: string
  policyVersion: string
  researchArm?: string
}

/** 中文注释：V2 信封把事实来源、隐私和算法决策从自由文本 meta 中提升为可验证协议。 */
export type FeedbackEventEnvelopeV2 = {
  actor: FeedbackActor
  consentScope: 'local-analysis' | 'research-opt-in' | 'sync'
  correctionReason?: string
  decision?: FeedbackDecisionAudit
  deviceId?: string
  evidenceReferences: FeedbackEvidenceReference[]
  occurredAt: string
  previousEventId?: string
  provenance: {
    detail?: string
    source: FeedbackActor
    uncertainty?: number
    verificationStatus: FeedbackVerificationStatus
  }
  recordedAt: string
  retentionPolicy: 'account-setting' | 'local-only' | 'session'
  schemaVersion: 2
  sensitivity: FeedbackSensitivity
  storageScope: 'account' | 'device' | 'local-only'
}

export type FeedbackAction = {
  id: string
  label: string
  target: 'generator' | 'history' | 'materials' | 'memory'
}

export type FeedbackActionRequest = {
  action: FeedbackAction
  context: FeedbackContext
  loopId?: string
  sourceId: string
}

export type FeedbackOption = {
  action?: FeedbackAction
  description?: string
  displayLabel?: string
  label: string
  placement?: 'more'
  tone?: 'neutral' | 'positive' | 'warning'
  value: string
}

export type FeedbackDefinition = {
  description: string
  id: string
  label: string
  options: readonly FeedbackOption[]
}

export type FeedbackEvent = {
  context: FeedbackContext
  createdAt: string
  envelope?: FeedbackEventEnvelopeV2
  id: string
  label: string
  loopId?: string
  meta?: Record<string, boolean | number | string | null>
  note?: string
  phase: FeedbackPhase
  reason?: string
  source: FeedbackSource
  value: string
}

export type FeedbackSettings = {
  adaptiveInterventionsEnabled: boolean
  allowExperimentalInterventions: boolean
  captureSystemNotices: boolean
  coachEnabled: boolean
  coachingMode: FeedbackCoachingMode
  enabled: boolean
  fadeOutEnabled: boolean
  promptAfterGeneration: boolean
  quietHoursEnd: number
  quietHoursStart: number
  researchDesign: FeedbackResearchDesign
  retentionDays: number
  researchModeEnabled: boolean
  sensitiveMode: boolean
  trainingReminders: boolean
}

export type FeedbackState = {
  events: FeedbackEvent[]
  settings: FeedbackSettings
  version: 1
}

export type FeedbackLoop = {
  assessment?: FeedbackEvent
  closedAt?: string
  context: FeedbackContext
  createdAt: string
  followUpAt?: string
  historyCreatedAt?: string
  historyId?: number
  id: string
  intent?: FeedbackEvent
  outcome?: FeedbackEvent
  reflection?: FeedbackEvent
}

export type FeedbackSummary = {
  closedToday: number
  closureRate: number
  dueCount: number
  pendingCount: number
  scheduledCount: number
  sevenDayCount: number
}

export type FeedbackInsight = {
  action?: FeedbackAction
  context: FeedbackContext
  detail: string
  id: string
  title: string
  tone: 'neutral' | 'positive' | 'warning'
}

export const FEEDBACK_STORAGE_KEY = 'random-token-studio:feedback:v1'
// 中文注释：本地缓存覆盖普通用户多年的训练量；服务端仍是跨设备长期历史的事实来源。
export const FEEDBACK_EVENT_LIMIT = 20_000
export const FEEDBACK_CONNECTIVITY_OUTAGE_THRESHOLD_MS = 30_000
export const FEEDBACK_CONNECTIVITY_GROUP_WINDOW_MS = 24 * 60 * 60 * 1000
export const GENERATION_FOLLOW_UP_DELAY_DAYS: Readonly<Record<string, number>> = Object.freeze({
  adopted: 3,
  inspired: 2,
  later: 1,
})

export const FEEDBACK_DEFAULT_SETTINGS: FeedbackSettings = Object.freeze({
  adaptiveInterventionsEnabled: true,
  allowExperimentalInterventions: false,
  captureSystemNotices: true,
  coachEnabled: true,
  coachingMode: 'balanced',
  enabled: true,
  fadeOutEnabled: true,
  promptAfterGeneration: false,
  quietHoursEnd: 8,
  quietHoursStart: 22,
  researchDesign: 'off',
  retentionDays: 0,
  researchModeEnabled: false,
  sensitiveMode: false,
  trainingReminders: false,
})

export const GENERATION_INTENT_DEFINITION: FeedbackDefinition = Object.freeze({
  id: 'generation-intent',
  label: '这次想解决什么',
  description: '意图只用于帮助您回看结果价值，不会改变随机规则。',
  options: Object.freeze([
    { value: 'direction', label: '寻找方向' },
    { value: 'progress', label: '推进任务' },
    { value: 'learn', label: '学习', displayLabel: '学习练习' },
    { value: 'decide', label: '做决定', placement: 'more' as const },
    { value: 'create', label: '创作', placement: 'more' as const },
    { value: 'reflect', label: '复盘', placement: 'more' as const },
  ]),
})

export const GENERATION_ASSESSMENT_DEFINITION: FeedbackDefinition = Object.freeze({
  id: 'generation-assessment',
  label: '这次结果对您有什么价值',
  description: '一次轻触即可，后续仍可在反馈中心补充结果。',
  options: Object.freeze([
    { value: 'adopted', label: '已采用', tone: 'positive' as const },
    { value: 'inspired', label: '有启发', tone: 'positive' as const },
    { value: 'irrelevant', label: '不相关', tone: 'warning' as const },
    { value: 'later', label: '稍后处理' },
  ]),
})

export const GENERATION_REASON_DEFINITION: FeedbackDefinition = Object.freeze({
  id: 'generation-reason',
  label: '哪里不合适',
  description: '原因用于帮助下一次调整。',
  options: Object.freeze([
    { value: 'scope', label: '范围不对', displayLabel: '范围不合适' },
    { value: 'content', label: '内容不合适' },
    { value: 'timing', label: '时机不合适' },
    { value: 'duplicate', label: '内容重复', placement: 'more' as const },
    { value: 'display', label: '展示不清楚', placement: 'more' as const },
  ]),
})

export const LEARNING_CONFIDENCE_DEFINITION: FeedbackDefinition = Object.freeze({
  id: 'learning-confidence',
  label: '显示答案前，我有多确定',
  description: '先记录判断，再对照真实回忆，帮助发现“以为会了”的内容。',
  options: Object.freeze([
    { value: 'low', label: '不太确定' },
    { value: 'medium', label: '有些把握' },
    { value: 'high', label: '非常确定' },
  ]),
})

export const REFLECTION_DEFINITION: FeedbackDefinition = Object.freeze({
  id: 'feedback-reflection',
  label: '后来结果如何',
  description: '闭环评价关注真实结果，不评价个人好坏。',
  options: Object.freeze([
    { value: 'achieved', label: '已经达成', tone: 'positive' as const },
    { value: 'partial', label: '部分达成' },
    { value: 'missed', label: '没有达成', tone: 'warning' as const },
  ]),
})

export const CHECK_IN_DEFINITIONS: readonly FeedbackDefinition[] = Object.freeze([
  {
    id: 'learning-check-in',
    label: '学习',
    description: '此刻的理解与记忆状态',
    options: Object.freeze([
      {
        value: 'remembered',
        label: '记住了',
        description: '用自己的话复述一次，让“看懂”变成“能取出”。',
        tone: 'positive' as const,
      },
      {
        value: 'focused',
        label: '专注中',
        description: '保持当前节奏，先完成这个学习单元再切换。',
      },
      {
        value: 'confused',
        label: '有些模糊',
        description: '先缩小到一个最模糊的问题，再用主动回忆确认缺口。',
        action: { id: 'review-learning-gap', label: '打开学习', target: 'memory' },
      },
      {
        value: 'overloaded',
        label: '信息过载',
        description: '暂停加入新内容，只处理一项到期复习。',
        action: { id: 'reduce-learning-load', label: '只复习一项', target: 'memory' },
        tone: 'warning' as const,
      },
    ]),
  },
  {
    id: 'work-check-in',
    label: '工作',
    description: '当前任务的推进状态',
    options: Object.freeze([
      {
        value: 'completed',
        label: '已完成',
        description: '先确认成果已经落地，再选择下一件最重要的事。',
        tone: 'positive' as const,
      },
      {
        value: 'progressing',
        label: '推进中',
        description: '保持上下文，只完成当前最小步骤。',
      },
      {
        value: 'blocked',
        label: '被阻塞',
        description: '把阻塞点改写成一个可以回答的问题，再拆出下一步。',
        action: { id: 'unblock-next-step', label: '拆解下一步', target: 'generator' },
        tone: 'warning' as const,
      },
      {
        value: 'reprioritized',
        label: '已调整优先级',
        description: '只保留当前最高优先级，其余事项暂不展开。',
      },
    ]),
  },
  {
    id: 'life-check-in',
    label: '生活',
    description: '只记录感受，不做道德评价',
    options: Object.freeze([
      {
        value: 'energized',
        label: '有精力',
        description: '把这段精力留给今天最重要的一件事。',
        tone: 'positive' as const,
      },
      {
        value: 'steady',
        label: '平稳',
        description: '按原来的节奏继续，此刻无需额外优化。',
      },
      {
        value: 'tired',
        label: '有些疲惫',
        description: '缩小下一步规模，允许自己先完成最小动作。',
      },
      {
        value: 'stressed',
        label: '压力较高',
        description: '先暂停一分钟，不需要立刻解决全部问题。',
        tone: 'warning' as const,
      },
    ]),
  },
])

const FEEDBACK_CONTEXTS = new Set<FeedbackContext>(['generation', 'learning', 'life', 'system', 'work'])
const FEEDBACK_PHASES = new Set<FeedbackPhase>(['action', 'assessment', 'intent', 'outcome', 'reflection'])
const FEEDBACK_SOURCES = new Set<FeedbackSource>(['explicit', 'system'])
const DAY_MS = 24 * 60 * 60 * 1000

function safeText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function safeRecord(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function safeUnitInterval(value: unknown) {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : undefined
}

function normalizeFeedbackEnvelope(value: unknown): FeedbackEventEnvelopeV2 | undefined {
  const source = safeRecord(value)
  if (!source || source.schemaVersion !== 2) return undefined
  const occurredAt = safeText(source.occurredAt)
  const recordedAt = safeText(source.recordedAt)
  if (!Number.isFinite(Date.parse(occurredAt)) || !Number.isFinite(Date.parse(recordedAt))) return undefined
  const actors = new Set<FeedbackActor>(['ai', 'expert', 'sensor', 'system', 'user'])
  const statuses = new Set<FeedbackVerificationStatus>(['disputed', 'unverified', 'user-confirmed', 'verified'])
  const kinds = new Set<FeedbackEvidenceKind>(['answer', 'artifact', 'event', 'external', 'human', 'sensor', 'test'])
  const actor = actors.has(source.actor as FeedbackActor) ? source.actor as FeedbackActor : 'system'
  const provenanceSource = safeRecord(source.provenance)
  const provenanceActor = actors.has(provenanceSource?.source as FeedbackActor)
    ? provenanceSource?.source as FeedbackActor : actor
  const verificationStatus = statuses.has(provenanceSource?.verificationStatus as FeedbackVerificationStatus)
    ? provenanceSource?.verificationStatus as FeedbackVerificationStatus : 'unverified'
  const decisionSource = safeRecord(source.decision)
  const candidates = Array.isArray(decisionSource?.candidates)
    ? decisionSource.candidates.flatMap((value) => {
        const candidate = safeRecord(value)
        const action = safeText(candidate?.action)
        if (!candidate || !action) return []
        return [{
          action,
          burden: safeUnitInterval(candidate.burden) ?? 0,
          dependencyRisk: safeUnitInterval(candidate.dependencyRisk) ?? 0,
          expectedBenefit: safeUnitInterval(candidate.expectedBenefit) ?? 0,
          probability: safeUnitInterval(candidate.probability) ?? 0,
          reason: safeText(candidate.reason).slice(0, 240),
          risk: safeUnitInterval(candidate.risk) ?? 0,
          scoreLowerBound: Math.max(-1, Math.min(1, Number(candidate.scoreLowerBound) || 0)),
        }]
      }).slice(0, 12)
    : []
  const decision = decisionSource && safeText(decisionSource.chosenAction) && safeText(decisionSource.policyVersion)
    ? {
        candidates,
        chosenAction: safeText(decisionSource.chosenAction),
        decisionReason: safeText(decisionSource.decisionReason).slice(0, 240),
        expectedBenefit: safeUnitInterval(decisionSource.expectedBenefit) ?? 0,
        expectedBurden: safeUnitInterval(decisionSource.expectedBurden) ?? 0,
        modelVersion: safeText(decisionSource.modelVersion) || undefined,
        opportunityId: safeText(decisionSource.opportunityId).slice(0, 160) || undefined,
        policyVersion: safeText(decisionSource.policyVersion),
        researchArm: safeText(decisionSource.researchArm) || undefined,
      }
    : undefined
  const evidenceReferences = Array.isArray(source.evidenceReferences)
    ? source.evidenceReferences.flatMap((value) => {
        const reference = safeRecord(value)
        const id = safeText(reference?.id)
        if (!reference || !id || !kinds.has(reference.kind as FeedbackEvidenceKind)) return []
        return [{
          id: id.slice(0, 120),
          kind: reference.kind as FeedbackEvidenceKind,
          label: safeText(reference.label).slice(0, 120) || undefined,
          verificationStatus: statuses.has(reference.verificationStatus as FeedbackVerificationStatus)
            ? reference.verificationStatus as FeedbackVerificationStatus : 'unverified',
        }]
      }).slice(0, 24)
    : []
  const sensitivity = ['normal', 'personal', 'sensitive'].includes(String(source.sensitivity))
    ? source.sensitivity as FeedbackSensitivity : 'personal'
  const storageScope = ['account', 'device', 'local-only'].includes(String(source.storageScope))
    ? source.storageScope as FeedbackEventEnvelopeV2['storageScope'] : 'account'
  const retentionPolicy = ['account-setting', 'local-only', 'session'].includes(String(source.retentionPolicy))
    ? source.retentionPolicy as FeedbackEventEnvelopeV2['retentionPolicy'] : 'account-setting'
  const consentScope = ['local-analysis', 'research-opt-in', 'sync'].includes(String(source.consentScope))
    ? source.consentScope as FeedbackEventEnvelopeV2['consentScope'] : 'sync'
  return {
    actor,
    consentScope,
    correctionReason: safeText(source.correctionReason).slice(0, 240) || undefined,
    decision,
    deviceId: safeText(source.deviceId).slice(0, 120) || undefined,
    evidenceReferences,
    occurredAt: new Date(occurredAt).toISOString(),
    previousEventId: safeText(source.previousEventId).slice(0, 120) || undefined,
    provenance: {
      detail: safeText(provenanceSource?.detail).slice(0, 240) || undefined,
      source: provenanceActor,
      uncertainty: safeUnitInterval(provenanceSource?.uncertainty),
      verificationStatus,
    },
    recordedAt: new Date(recordedAt).toISOString(),
    retentionPolicy,
    schemaVersion: 2,
    sensitivity,
    storageScope,
  }
}

function normalizeFeedbackEvent(value: unknown): FeedbackEvent | null {
  const record = safeRecord(value)
  if (!record) return null
  const context = record.context as FeedbackContext
  const phase = record.phase as FeedbackPhase
  const source = record.source as FeedbackSource
  const id = safeText(record.id)
  const label = safeText(record.label)
  const createdAt = safeText(record.createdAt)
  const eventTime = Date.parse(createdAt)
  if (
    !id ||
    !label ||
    !Number.isFinite(eventTime) ||
    !FEEDBACK_CONTEXTS.has(context) ||
    !FEEDBACK_PHASES.has(phase) ||
    !FEEDBACK_SOURCES.has(source)
  ) return null
  const metaSource = safeRecord(record.meta)
  const meta = metaSource
    ? Object.fromEntries(Object.entries(metaSource).filter(([, item]) =>
      item === null || typeof item === 'boolean' || typeof item === 'number' || typeof item === 'string')) as FeedbackEvent['meta']
    : undefined
  const envelope = normalizeFeedbackEnvelope(record.envelope)
  return {
    context,
    createdAt: new Date(eventTime).toISOString(),
    envelope,
    id,
    label,
    loopId: safeText(record.loopId) || undefined,
    meta: meta && Object.keys(meta).length ? meta : undefined,
    note: safeText(record.note) || undefined,
    phase,
    reason: safeText(record.reason) || undefined,
    source,
    value: safeText(record.value),
  }
}

export function normalizeFeedbackSettings(value: unknown): FeedbackSettings {
  const record = safeRecord(value)
  const retentionDays = Number(record?.retentionDays)
  const coachingMode = record?.coachingMode
  const researchDesign = record?.researchDesign
  return {
    adaptiveInterventionsEnabled: typeof record?.adaptiveInterventionsEnabled === 'boolean'
      ? record.adaptiveInterventionsEnabled
      : FEEDBACK_DEFAULT_SETTINGS.adaptiveInterventionsEnabled,
    allowExperimentalInterventions: typeof record?.allowExperimentalInterventions === 'boolean'
      ? record.allowExperimentalInterventions
      : FEEDBACK_DEFAULT_SETTINGS.allowExperimentalInterventions,
    captureSystemNotices: typeof record?.captureSystemNotices === 'boolean'
      ? record.captureSystemNotices
      : FEEDBACK_DEFAULT_SETTINGS.captureSystemNotices,
    coachEnabled: typeof record?.coachEnabled === 'boolean'
      ? record.coachEnabled
      : FEEDBACK_DEFAULT_SETTINGS.coachEnabled,
    coachingMode: coachingMode === 'active' || coachingMode === 'gentle' ? coachingMode : 'balanced',
    enabled: typeof record?.enabled === 'boolean' ? record.enabled : FEEDBACK_DEFAULT_SETTINGS.enabled,
    fadeOutEnabled: typeof record?.fadeOutEnabled === 'boolean'
      ? record.fadeOutEnabled
      : FEEDBACK_DEFAULT_SETTINGS.fadeOutEnabled,
    promptAfterGeneration: typeof record?.promptAfterGeneration === 'boolean'
      ? record.promptAfterGeneration
      : FEEDBACK_DEFAULT_SETTINGS.promptAfterGeneration,
    quietHoursEnd: Number.isInteger(Number(record?.quietHoursEnd))
      ? Math.max(0, Math.min(23, Number(record?.quietHoursEnd)))
      : FEEDBACK_DEFAULT_SETTINGS.quietHoursEnd,
    quietHoursStart: Number.isInteger(Number(record?.quietHoursStart))
      ? Math.max(0, Math.min(23, Number(record?.quietHoursStart)))
      : FEEDBACK_DEFAULT_SETTINGS.quietHoursStart,
    researchDesign: researchDesign === 'aa' || researchDesign === 'micro-randomized' || researchDesign === 'shadow'
      ? researchDesign : 'off',
    retentionDays: [0, 30, 90, 180, 365, 1095].includes(retentionDays)
      ? retentionDays
      : FEEDBACK_DEFAULT_SETTINGS.retentionDays,
    researchModeEnabled: typeof record?.researchModeEnabled === 'boolean'
      ? record.researchModeEnabled
      : FEEDBACK_DEFAULT_SETTINGS.researchModeEnabled,
    sensitiveMode: typeof record?.sensitiveMode === 'boolean'
      ? record.sensitiveMode
      : FEEDBACK_DEFAULT_SETTINGS.sensitiveMode,
    trainingReminders: typeof record?.trainingReminders === 'boolean'
      ? record.trainingReminders
      : FEEDBACK_DEFAULT_SETTINGS.trainingReminders,
  }
}

export function normalizeFeedbackState(
  value: unknown,
  now = new Date(),
  eventLimit = FEEDBACK_EVENT_LIMIT,
): FeedbackState {
  const record = safeRecord(value)
  const settings = normalizeFeedbackSettings(record?.settings)
  const oldest = settings.retentionDays ? now.getTime() - settings.retentionDays * DAY_MS : Number.NEGATIVE_INFINITY
  const events = Array.isArray(record?.events)
    ? record.events
      .map(normalizeFeedbackEvent)
      .filter((event): event is FeedbackEvent => event !== null)
      .filter((event) => Date.parse(event.createdAt) >= oldest)
      .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
      .slice(-Math.max(0, eventLimit))
    : []
  return { events, settings, version: 1 }
}

/** 中文注释：反馈事件以不可变 ID 合并，因此离线设备重连时不需要覆盖另一端已经完成的闭环。 */
export function mergeFeedbackStates(
  local: FeedbackState,
  remote: FeedbackState & { clearedAt?: string | null },
  remoteSettingsConfigured: boolean,
  now = new Date(),
): FeedbackState {
  const byId = new Map<string, FeedbackEvent>()
  const clearedAt = Date.parse(remote.clearedAt ?? '')
  const localEvents = Number.isFinite(clearedAt)
    ? local.events.filter((event) => Date.parse(event.createdAt) > clearedAt)
    : local.events
  ;[...remote.events, ...localEvents].forEach((event) => {
    const current = byId.get(event.id)
    if (!current || Date.parse(event.createdAt) >= Date.parse(current.createdAt)) byId.set(event.id, event)
  })
  return normalizeFeedbackState({
    events: [...byId.values()],
    settings: remoteSettingsConfigured ? remote.settings : local.settings,
    version: 1,
  }, now)
}

export function readFeedbackState(storage?: Pick<Storage, 'getItem'>, now = new Date()): FeedbackState {
  if (!storage) return normalizeFeedbackState(null, now)
  try {
    const value = storage.getItem(FEEDBACK_STORAGE_KEY)
    return normalizeFeedbackState(value ? JSON.parse(value) : null, now)
  } catch {
    return normalizeFeedbackState(null, now)
  }
}

export function writeFeedbackState(state: FeedbackState, storage?: Pick<Storage, 'setItem'>) {
  if (!storage) return
  try {
    storage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 中文注释：反馈属于辅助体验，本地空间不足时不能阻断生成和复习主流程。
  }
}

export function feedbackId(prefix = 'feedback') {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `${prefix}:${random}`
}

export function createFeedbackEvent(
  input: Omit<FeedbackEvent, 'createdAt' | 'id'>,
  now = new Date(),
): FeedbackEvent {
  const actor: FeedbackActor = input.source === 'system' ? 'system' : 'user'
  const sensitivity: FeedbackSensitivity = input.context === 'life' ? 'sensitive' : 'personal'
  const envelope = input.envelope ?? {
    actor,
    consentScope: 'sync' as const,
    evidenceReferences: [],
    occurredAt: now.toISOString(),
    provenance: {
      source: actor,
      verificationStatus: input.source === 'system' ? 'unverified' as const : 'user-confirmed' as const,
    },
    recordedAt: now.toISOString(),
    retentionPolicy: 'account-setting' as const,
    schemaVersion: 2 as const,
    sensitivity,
    storageScope: 'account' as const,
  }
  return {
    ...input,
    createdAt: now.toISOString(),
    envelope,
    id: feedbackId('event'),
  }
}

export function appendFeedbackEvent(state: FeedbackState, event: FeedbackEvent, now = new Date()): FeedbackState {
  if (!state.settings.enabled) return state
  const oldest = state.settings.retentionDays
    ? now.getTime() - state.settings.retentionDays * DAY_MS
    : Number.NEGATIVE_INFINITY
  const events = [...state.events, event]
    .filter((item) => Date.parse(item.createdAt) >= oldest)
    .slice(-FEEDBACK_EVENT_LIMIT)
  return { ...state, events }
}

/** 中文注释：删除记录以墓碑事件跨设备传播；所有派生视图统一隐藏对应闭环及其原始内容。 */
const activeFeedbackEventsCache = new WeakMap<readonly FeedbackEvent[], FeedbackEvent[]>()

export function activeFeedbackEvents(events: readonly FeedbackEvent[]) {
  const cached = activeFeedbackEventsCache.get(events)
  if (cached) return cached
  const deletedLoopIds = new Set(events
    .filter((event) => event.loopId && event.meta?.deleted === true)
    .map((event) => event.loopId as string))
  const active = events.filter((event) => !event.loopId || !deletedLoopIds.has(event.loopId))
  activeFeedbackEventsCache.set(events, active)
  return active
}

export type FeedbackConnectivityNoticeState = 'offline' | 'online'

/** 中文注释：同时识别新版结构化标记和已持久化的旧版文案，便于无损治理历史记录。 */
export function feedbackConnectivityNoticeState(
  value: Pick<FeedbackEvent, 'label' | 'meta' | 'source'> | string,
): FeedbackConnectivityNoticeState | undefined {
  if (typeof value !== 'string' && value.source !== 'system') return undefined
  if (typeof value !== 'string' && value.meta?.noticeCategory === 'connectivity') {
    if (value.meta.noticeState === 'offline' || value.meta.noticeState === 'online') return value.meta.noticeState
  }
  const label = typeof value === 'string' ? value.trim() : value.label.trim()
  if (/^网络已断开(?:$|，)/.test(label)) return 'offline'
  if (/^网络已恢复(?:$|，)/.test(label)) return 'online'
  return undefined
}

/** 中文注释：先合并连续网络抖动再限制条数，避免旧系统提示挤出真正需要复盘的反馈。 */
export function feedbackTimelineEvents(events: readonly FeedbackEvent[], limit = 16) {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 16
  const visibleEvents = activeFeedbackEvents(events)
    .filter((event) => event.meta?.training !== true && event.value !== 'history-linked')
    .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
  const groupedEvents: FeedbackEvent[] = []
  let connectivityGroup: {
    count: number
    first: FeedbackEvent
    latest: FeedbackEvent
    latestState: FeedbackConnectivityNoticeState
  } | undefined

  const flushConnectivityGroup = () => {
    if (!connectivityGroup) return
    const { count, first, latest, latestState } = connectivityGroup
    groupedEvents.push(count === 1 ? latest : {
      ...latest,
      id: `connectivity:${first.id}:${latest.id}`,
      label: `网络状态变化 ${count} 次，最近状态：${latestState === 'online' ? '已恢复' : '已断开'}`,
      meta: {
        ...latest.meta,
        groupedNoticeCount: count,
        noticeCategory: 'connectivity',
        noticeState: latestState,
      },
    })
    connectivityGroup = undefined
  }

  visibleEvents.forEach((event) => {
    const noticeState = feedbackConnectivityNoticeState(event)
    const eventTime = Date.parse(event.createdAt)
    const groupStartTime = connectivityGroup ? Date.parse(connectivityGroup.first.createdAt) : Number.NaN
    if (!noticeState || !Number.isFinite(eventTime)) {
      flushConnectivityGroup()
      groupedEvents.push(event)
      return
    }
    if (!connectivityGroup || eventTime - groupStartTime > FEEDBACK_CONNECTIVITY_GROUP_WINDOW_MS) {
      flushConnectivityGroup()
      connectivityGroup = { count: 1, first: event, latest: event, latestState: noticeState }
      return
    }
    connectivityGroup.count += 1
    connectivityGroup.latest = event
    connectivityGroup.latestState = noticeState
  })
  flushConnectivityGroup()

  return safeLimit ? groupedEvents.slice(-safeLimit).reverse() : []
}

function validDateMeta(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined
}

const feedbackLoopsCache = new WeakMap<readonly FeedbackEvent[], FeedbackLoop[]>()

export function feedbackLoops(events: readonly FeedbackEvent[]): FeedbackLoop[] {
  const cached = feedbackLoopsCache.get(events)
  if (cached) return cached
  const grouped = new Map<string, FeedbackEvent[]>()
  activeFeedbackEvents(events).forEach((event) => {
    if (!event.loopId) return
    const current = grouped.get(event.loopId) ?? []
    current.push(event)
    grouped.set(event.loopId, current)
  })
  const loops = [...grouped.entries()].map(([id, loopEvents]) => {
    const sorted = [...loopEvents].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
    const reversed = [...sorted].reverse()
    const intent = sorted.find((event) => event.phase === 'intent')
    const outcome = sorted.find((event) => event.phase === 'outcome')
    const assessment = reversed.find((event) => event.phase === 'assessment')
    const reflection = reversed.find((event) => event.phase === 'reflection')
    const historyLink = reversed.find((event) =>
      Number.isInteger(event.meta?.historyId) && Number(event.meta?.historyId) > 0)
    const closedAt = reflection?.createdAt
      ?? (assessment?.value === 'irrelevant' ? assessment.createdAt : undefined)
      ?? (outcome?.value === 'cancelled' ? outcome.createdAt : undefined)
    return {
      assessment,
      closedAt,
      context: sorted[0]?.context ?? 'system',
      createdAt: sorted[0]?.createdAt ?? new Date(0).toISOString(),
      followUpAt: validDateMeta(assessment?.meta?.followUpAt),
      historyCreatedAt: validDateMeta(historyLink?.meta?.historyCreatedAt),
      historyId: historyLink ? Number(historyLink.meta?.historyId) : undefined,
      id,
      intent,
      outcome,
      reflection,
    }
  }).sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
  feedbackLoopsCache.set(events, loops)
  return loops
}

export function pendingFeedbackLoopsFromLoops(loops: readonly FeedbackLoop[]) {
  return loops.filter((loop) => {
    if (loop.context !== 'generation' || loop.closedAt) return false
    if (loop.outcome?.value !== 'generated') return false
    return !loop.assessment || ['adopted', 'inspired', 'later'].includes(loop.assessment.value)
  })
}

export function pendingFeedbackLoops(events: readonly FeedbackEvent[]) {
  return pendingFeedbackLoopsFromLoops(feedbackLoops(events))
}

export function isFeedbackLoopDue(loop: FeedbackLoop, now = new Date()) {
  return !loop.followUpAt || Date.parse(loop.followUpAt) <= now.getTime()
}

export function generationFollowUpAt(value: string, now = new Date()) {
  const delayDays = GENERATION_FOLLOW_UP_DELAY_DAYS[value]
  return delayDays === undefined ? undefined : new Date(now.getTime() + delayDays * DAY_MS).toISOString()
}

export function latestFeedbackCheckIns(events: readonly FeedbackEvent[]) {
  const latest: Partial<Record<FeedbackCheckInContext, FeedbackEvent>> = {}
  for (const event of activeFeedbackEvents(events)) {
    if (
      event.meta?.checkIn !== true
      || (event.context !== 'learning' && event.context !== 'life' && event.context !== 'work')
    ) continue
    const current = latest[event.context]
    if (current && Date.parse(current.createdAt) > Date.parse(event.createdAt)) continue
    latest[event.context] = event
  }
  return latest
}

function sameLocalDay(left: Date, right: Date) {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate()
}

export function feedbackSummaryFromLoops(loops: readonly FeedbackLoop[], now = new Date()): FeedbackSummary {
  const pending = pendingFeedbackLoopsFromLoops(loops)
  const dueCount = pending.filter((loop) => isFeedbackLoopDue(loop, now)).length
  const sevenDayStart = now.getTime() - 7 * DAY_MS
  const recent = loops.filter((loop) => Date.parse(loop.createdAt) >= sevenDayStart)
  const recentClosed = recent.filter((loop) => loop.closedAt)
  return {
    closedToday: loops.filter((loop) => loop.closedAt && sameLocalDay(new Date(loop.closedAt), now)).length,
    closureRate: recent.length ? recentClosed.length / recent.length : 0,
    dueCount,
    pendingCount: pending.length,
    scheduledCount: pending.length - dueCount,
    sevenDayCount: recent.length,
  }
}

export function feedbackSummary(events: readonly FeedbackEvent[], now = new Date()): FeedbackSummary {
  return feedbackSummaryFromLoops(feedbackLoops(events), now)
}

export function syncedFeedbackEventIds(
  events: readonly FeedbackEvent[],
  pendingIds: readonly string[],
  initialized: boolean,
) {
  if (!initialized) return new Set<string>()
  const pending = new Set(pendingIds)
  return new Set(events.map((event) => event.id).filter((id) => !pending.has(id)))
}

function mostCommon(values: string[]) {
  const counts = new Map<string, number>()
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1))
  return [...counts.entries()].sort((left, right) => right[1] - left[1])[0]
}

export function feedbackInsights(events: readonly FeedbackEvent[], now = new Date()): FeedbackInsight[] {
  const recentStart = now.getTime() - 30 * DAY_MS
  const recent = activeFeedbackEvents(events).filter((event) => Date.parse(event.createdAt) >= recentStart)
  const assessments = recent.filter((event) => event.phase === 'assessment')
  const positive = assessments.filter((event) => event.value === 'adopted' || event.value === 'inspired')
  const reasons = assessments.map((event) => event.reason).filter((reason): reason is string => Boolean(reason))
  const checkIns = recent.filter((event) => event.phase === 'reflection' && event.meta?.checkIn === true)
  const learningLoops = feedbackLoops(recent).filter((loop) =>
    loop.context === 'learning' && loop.intent?.value && loop.reflection?.value)
  const insights: FeedbackInsight[] = []

  if (assessments.length) {
    const rate = positive.length / assessments.length
    insights.push({
      action: rate >= 0.6
        ? { id: 'continue-generation-value', label: '继续生成', target: 'generator' }
        : { id: 'improve-generation-value', label: '调整下一次生成', target: 'generator' },
      context: 'generation',
      id: 'generation-value',
      title: rate >= 0.6 ? '结果正在产生价值' : '可以进一步收紧生成范围',
      detail: `最近 30 天 ${assessments.length} 次评价中，${positive.length} 次被采用或带来启发。`,
      tone: rate >= 0.6 ? 'positive' : 'neutral',
    })
  }

  const commonReason = mostCommon(reasons)
  if (commonReason) {
    const option = GENERATION_REASON_DEFINITION.options.find((item) => item.value === commonReason[0])
    insights.push({
      action: { id: 'review-generation-scope', label: '检查生成范围', target: 'generator' },
      context: 'generation',
      id: 'generation-reason',
      title: `最常见阻力：${option?.label ?? commonReason[0]}`,
      detail: `已经出现 ${commonReason[1]} 次，可在下一次生成前优先检查对应设置。`,
      tone: 'warning',
    })
  }

  const commonCheckIn = mostCommon(checkIns.map((event) => `${event.context}:${event.value}`))
  if (commonCheckIn) {
    const [context, value] = commonCheckIn[0].split(':')
    const definition = CHECK_IN_DEFINITIONS.find((item) => item.id.startsWith(context))
    const option = definition?.options.find((item) => item.value === value)
    insights.push({
      action: option?.action,
      context: context as FeedbackContext,
      id: 'check-in-pattern',
      title: `${definition?.label ?? context}状态：${option?.label ?? value}`,
      detail: `这是最近 30 天记录最多的状态，共 ${commonCheckIn[1]} 次。先观察规律，再决定是否调整。`,
      tone: option?.tone === 'warning' ? 'warning' : option?.tone === 'positive' ? 'positive' : 'neutral',
    })
  }

  if (learningLoops.length) {
    const overconfident = learningLoops.filter((loop) =>
      loop.intent?.value === 'high' && (loop.reflection?.value === 'again' || loop.reflection?.value === 'hard')).length
    insights.push({
      action: { id: 'calibrate-learning', label: '打开学习复习', target: 'memory' },
      context: 'learning',
      id: 'learning-calibration',
      title: overconfident ? '发现了需要重新确认的知识' : '学习判断与真实回忆较一致',
      detail: overconfident
        ? `最近 ${learningLoops.length} 次置信度对照中，有 ${overconfident} 次“非常确定”但实际回忆困难。`
        : `最近 ${learningLoops.length} 次复习暂未发现明显的高估记忆。`,
      tone: overconfident ? 'warning' : 'positive',
    })
  }

  if (!insights.length) {
    insights.push({
      context: 'system',
      id: 'getting-started',
      title: '从一次真实反馈开始',
      detail: '生成后选择一次结果价值，或记录当前学习、工作、生活状态；积累后这里会显示趋势。',
      tone: 'neutral',
    })
  }

  return insights.slice(0, 4)
}

export function feedbackOptionLabel(definition: FeedbackDefinition, value: string) {
  return definition.options.find((option) => option.value === value)?.label ?? value
}

export function privacySafeSystemNotice(value: string) {
  return value
    .replace(/https?:\/\/[^\s，；]+/gi, '[链接]')
    .replace(/(?:\/[^/\s，；]+){2,}/g, '[本机路径]')
    .replace(/[^\s/\\:：，；]+\.(?:csv|docx?|epub|html?|json|md|pdf|png|jpe?g|tsv|txt|xlsx?|zip)\b/gi, '[文件]')
    .replace(/请求\s*ID\s*[：:]\s*[A-Za-z0-9_-]+/gi, '技术详情已隐藏')
    .trim()
    .slice(0, 240)
}
