import { feedbackInbox, type FeedbackInboxItem } from './feedbackPlatform'
import {
  activeFeedbackEvents,
  type FeedbackDecisionAudit,
  type FeedbackEvent,
  type FeedbackSettings,
} from './feedbackSystem'
import { feedbackCompletedVerificationEvents, feedbackTrainingRecords } from './feedbackTraining'

export type FeedbackInterventionAction = 'adjust' | 'calibrate' | 'capture' | 'continue' | 'evidence' | 'human-review' | 'none' | 'transfer' | 'verify'

export type FeedbackDecisionContext = {
  availability?: 'available' | 'busy' | 'offline' | 'unknown'
  device?: 'desktop' | 'phone' | 'watch' | 'web'
  opportunityId?: string
  safetyRisk?: 'high' | 'low' | 'normal'
}

export type FeedbackDecisionPolicyConfig = {
  baseBenefit: Readonly<Record<FeedbackInterventionAction, number>>
  busyBurden: number
  coachingBurden: Readonly<Record<FeedbackSettings['coachingMode'], number>>
  dependencyGraceDecisions: number
  dependencyRiskStep: number
  fadeOutMinimumLoops: number
  fadeOutSuccessRate: number
  frictionLimit: number
  helpfulRateAdjustment: number
  interventionThreshold: number
  lifeRisk: number
  lowRisk: number
  normalRisk: number
  opportunityWindowMinutes: number
  researchInterventionProbability: number
  uncertaintyScale: number
  watchBurden: number
}

export const DEFAULT_FEEDBACK_DECISION_POLICY_CONFIG: FeedbackDecisionPolicyConfig = Object.freeze({
  baseBenefit: Object.freeze({
    adjust: 0.66,
    calibrate: 0.62,
    capture: 0.5,
    continue: 0.52,
    evidence: 0.72,
    'human-review': 0.45,
    none: 0,
    transfer: 0.58,
    verify: 0.82,
  }),
  busyBurden: 0.35,
  coachingBurden: Object.freeze({ active: 0.12, balanced: 0.18, gentle: 0.25 }),
  dependencyGraceDecisions: 5,
  dependencyRiskStep: 0.035,
  fadeOutMinimumLoops: 6,
  fadeOutSuccessRate: 0.75,
  frictionLimit: 2,
  helpfulRateAdjustment: 0.18,
  interventionThreshold: 0.05,
  lifeRisk: 0.12,
  lowRisk: 0.02,
  normalRisk: 0.04,
  opportunityWindowMinutes: 60,
  researchInterventionProbability: 0.5,
  uncertaintyScale: 0.32,
  watchBurden: 0.25,
})

export type FeedbackDecisionPolicyOverrides = Partial<Omit<FeedbackDecisionPolicyConfig, 'baseBenefit' | 'coachingBurden'>> & {
  baseBenefit?: Partial<Record<FeedbackInterventionAction, number>>
  coachingBurden?: Partial<Record<FeedbackSettings['coachingMode'], number>>
}

export function feedbackDecisionPolicyConfig(
  overrides: FeedbackDecisionPolicyOverrides = {},
): FeedbackDecisionPolicyConfig {
  return {
    ...DEFAULT_FEEDBACK_DECISION_POLICY_CONFIG,
    ...overrides,
    baseBenefit: { ...DEFAULT_FEEDBACK_DECISION_POLICY_CONFIG.baseBenefit, ...overrides.baseBenefit },
    coachingBurden: { ...DEFAULT_FEEDBACK_DECISION_POLICY_CONFIG.coachingBurden, ...overrides.coachingBurden },
  }
}

export type FeedbackInterventionCandidate = {
  action: FeedbackInterventionAction
  burden: number
  dependencyRisk: number
  expectedBenefit: number
  id: string
  probability: number
  reason: string
  risk: number
  score: number
  scoreLowerBound: number
  uncertainty: number
}

export type FeedbackInterventionDecision = {
  candidates: FeedbackInterventionCandidate[]
  chosenAction: FeedbackInterventionAction
  confidence: number
  decidedAt: string
  next?: FeedbackInboxItem
  opportunityId?: string
  policyVersion: 'feedback-policy-v3'
  reason: 'aa-control' | 'allowed' | 'disabled' | 'evidence-insufficient' | 'fade-out' | 'friction' | 'not-available' | 'quiet-hours' | 'randomized-holdout' | 'safety' | 'shadow'
  researchArm?: string
}

function clampRate(value: number) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
}

function inQuietHours(settings: FeedbackSettings, date: Date) {
  const hour = date.getHours()
  if (settings.quietHoursStart === settings.quietHoursEnd) return false
  return settings.quietHoursStart > settings.quietHoursEnd
    ? hour >= settings.quietHoursStart || hour < settings.quietHoursEnd
    : hour >= settings.quietHoursStart && hour < settings.quietHoursEnd
}

function recentExperience(events: readonly FeedbackEvent[], target: 'coach' | 'reminder') {
  return activeFeedbackEvents(events).filter((event) =>
    event.meta?.trainingExperience === true && event.meta?.experienceTarget === target).slice(-12)
}

function stableUnitInterval(value: string) {
  let hash = 2_166_136_261
  for (const character of value) {
    hash ^= character.charCodeAt(0)
    hash = Math.imul(hash, 16_777_619)
  }
  return (hash >>> 0) / 2 ** 32
}

export function feedbackDecisionOpportunityId(
  itemId: string,
  date: Date,
  context: FeedbackDecisionContext,
  config: FeedbackDecisionPolicyConfig,
) {
  const supplied = context.opportunityId?.trim().slice(0, 120)
  if (supplied) return supplied
  const windowMs = Math.max(1, Math.round(config.opportunityWindowMinutes)) * 60 * 1_000
  return `${itemId}:${context.device ?? 'unknown'}:${Math.floor(date.getTime() / windowMs)}`
}

function actionFor(item: FeedbackInboxItem): FeedbackInterventionAction {
  if (item.stage === 'verification') return 'verify'
  if (item.stage === 'outcome') return 'evidence'
  if (item.stage === 'calibration') return 'calibrate'
  if (item.stage === 'adjustment') return 'adjust'
  return 'continue'
}

function interventionCandidate(
  item: FeedbackInboxItem,
  settings: FeedbackSettings,
  events: readonly FeedbackEvent[],
  context: FeedbackDecisionContext,
  config: FeedbackDecisionPolicyConfig,
): FeedbackInterventionCandidate {
  const action = actionFor(item)
  const ratings = recentExperience(events, 'reminder')
  const helpfulRate = ratings.length ? ratings.filter((event) => event.value === 'helpful').length / ratings.length : 0.5
  const burden = clampRate(
    config.coachingBurden[settings.coachingMode]
      + (context.device === 'watch' && !['capture', 'verify'].includes(action) ? config.watchBurden : 0)
      + (context.availability === 'busy' ? config.busyBurden : 0),
  )
  const recentDecisions = activeFeedbackEvents(events).filter((event) =>
    event.meta?.trainingStage === 'decision' && event.value !== 'none').slice(-14)
  const dependencyRisk = clampRate(Math.max(0, recentDecisions.length - config.dependencyGraceDecisions) * config.dependencyRiskStep)
  const risk = context.safetyRisk === 'high' ? 1 : context.safetyRisk === 'low' ? config.lowRisk : item.context === 'life' ? config.lifeRisk : config.normalRisk
  const sampleCount = feedbackTrainingRecords(events).length
  const uncertainty = clampRate(config.uncertaintyScale / Math.sqrt(Math.max(1, sampleCount)))
  const expectedBenefit = clampRate(config.baseBenefit[action] + (helpfulRate - 0.5) * config.helpfulRateAdjustment)
  const score = expectedBenefit - burden - dependencyRisk - risk
  return {
    action,
    burden,
    dependencyRisk,
    expectedBenefit,
    id: item.id,
    probability: 1,
    reason: item.subtitle,
    risk,
    score,
    scoreLowerBound: score - uncertainty,
    uncertainty,
  }
}

function noneCandidate(reason: string): FeedbackInterventionCandidate {
  return {
    action: 'none',
    burden: 0,
    dependencyRisk: 0,
    expectedBenefit: 0,
    id: 'none',
    probability: 1,
    reason,
    risk: 0,
    score: 0,
    scoreLowerBound: 0,
    uncertainty: 0,
  }
}

/** 中文注释：策略生成完整候选集并始终保留不反馈；只有收益保守下界为正且风险允许时才介入。 */
export function feedbackInterventionDecision(
  events: readonly FeedbackEvent[],
  settings: FeedbackSettings,
  now = new Date(),
  context: FeedbackDecisionContext = {},
  config = DEFAULT_FEEDBACK_DECISION_POLICY_CONFIG,
): FeedbackInterventionDecision {
  const base = {
    confidence: 1,
    decidedAt: now.toISOString(),
    policyVersion: 'feedback-policy-v3' as const,
  }
  const none = (reason: FeedbackInterventionDecision['reason'], detail: string): FeedbackInterventionDecision => ({
    ...base,
    candidates: [noneCandidate(detail)],
    chosenAction: 'none',
    reason,
  })
  if (!settings.enabled || !settings.adaptiveInterventionsEnabled) return none('disabled', '自适应反馈未开启')
  if (inQuietHours(settings, now)) return none('quiet-hours', '当前处于安静时段')
  if (context.availability === 'busy' || context.availability === 'offline') return none('not-available', '当前设备状态不适合反馈')
  if (context.safetyRisk === 'high') {
    const review = { ...noneCandidate('高风险场景不自动探索，请由用户或专业人员复核'), action: 'human-review' as const, id: 'human-review', probability: 0, risk: 1 }
    return { ...none('safety', '高风险场景禁止自动干预'), candidates: [review, noneCandidate('保持安静并等待人工复核')] }
  }

  const reminderRatings = recentExperience(events, 'reminder')
  const friction = reminderRatings.filter((event) => event.value !== 'helpful').length
  if (friction >= config.frictionLimit) return none('friction', '近期提醒反馈显示打扰成本较高')

  const records = feedbackTrainingRecords(events)
  // 提前点击仍处于待验证，不能据此淡出提醒；复用保持率对观察窗口的判定。
  const verifiedRecent = records.filter((record) => record.verificationEvent
    && feedbackCompletedVerificationEvents(record).some((event) => event.id === record.verificationEvent?.id)
    && Date.parse(record.verificationEvent.createdAt) >= now.getTime() - 30 * 24 * 60 * 60 * 1_000)
  const successfulRecent = verifiedRecent.filter((record) => record.verificationValue === 'effective')
  if (settings.fadeOutEnabled && verifiedRecent.length >= config.fadeOutMinimumLoops && successfulRecent.length / verifiedRecent.length >= config.fadeOutSuccessRate) {
    return none('fade-out', '近期闭环稳定，系统主动减少反馈以培养独立性')
  }

  const dueItems = feedbackInbox(events, now).filter((item) => item.due).slice(0, 3)
  if (!dueItems.length) return none('evidence-insufficient', '当前没有值得打断用户的到期事项')
  const candidates = dueItems.map((item) => interventionCandidate(item, settings, events, context, config))
    .sort((left, right) => right.scoreLowerBound - left.scoreLowerBound)
    .filter((candidate, index, values) => values.findIndex((item) => item.action === candidate.action) === index)
  const selected = candidates[0]
  // 自定义收益可能改变候选顺序，提醒对象必须与实际选中的动作一致。
  const next = dueItems.find((item) => item.id === selected.id) as FeedbackInboxItem
  const noFeedback = noneCandidate('保持安静并等待更高价值时机')
  const supportsIntervention = selected.scoreLowerBound > config.interventionThreshold
  if (!supportsIntervention) return {
    ...base,
    candidates: [...candidates.map((candidate) => ({ ...candidate, probability: 0 })), noFeedback],
    chosenAction: 'none',
    confidence: clampRate(1 - selected.uncertainty),
    next,
    reason: 'evidence-insufficient',
  }

  const requestedStudyMode = settings.researchDesign !== 'off'
    ? settings.researchDesign
    : settings.researchModeEnabled ? 'micro-randomized' : 'off'
  // 中文注释：Shadow 只观察；会改变实际反馈的 A/A 与 MRT 必须另有明确同意。
  const studyMode = requestedStudyMode === 'shadow' || settings.allowExperimentalInterventions
    ? requestedStudyMode
    : 'off'
  const opportunityId = feedbackDecisionOpportunityId(next.id, now, context, config)
  const unit = stableUnitInterval(`${opportunityId}:${studyMode}`)
  const probability = studyMode === 'micro-randomized' ? clampRate(config.researchInterventionProbability) : 1
  const researchArm = studyMode === 'aa' ? (unit < 0.5 ? 'aa-a' : 'aa-b')
    : studyMode === 'shadow' ? 'shadow' : studyMode === 'micro-randomized' ? (unit < probability ? 'intervention' : 'holdout') : undefined
  const shadow = studyMode === 'shadow'
  const randomizedHoldout = studyMode === 'micro-randomized' && unit >= probability
  const aaControl = studyMode === 'aa' && researchArm === 'aa-b'
  const chosenAction = shadow || randomizedHoldout ? 'none' : selected.action
  const finalCandidates = [
    ...candidates.map((candidate, index) => ({ ...candidate, probability: index === 0 && !shadow ? probability : 0 })),
    { ...noFeedback, probability: studyMode === 'micro-randomized' ? 1 - probability : shadow ? 1 : 0 },
  ]
  return {
    ...base,
    candidates: finalCandidates,
    chosenAction,
    confidence: clampRate(1 - selected.uncertainty),
    next,
    opportunityId,
    reason: shadow ? 'shadow' : randomizedHoldout ? 'randomized-holdout' : aaControl ? 'aa-control' : 'allowed',
    researchArm,
  }
}

export function feedbackDecisionAudit(decision: FeedbackInterventionDecision): FeedbackDecisionAudit {
  const chosen = decision.candidates.find((candidate) => candidate.action === decision.chosenAction)
    ?? decision.candidates.find((candidate) => candidate.action === 'none')
  return {
    candidates: decision.candidates.map((candidate) => ({
      action: candidate.action,
      burden: candidate.burden,
      dependencyRisk: candidate.dependencyRisk,
      expectedBenefit: candidate.expectedBenefit,
      probability: candidate.probability,
      reason: candidate.reason,
      risk: candidate.risk,
      scoreLowerBound: candidate.scoreLowerBound,
    })),
    chosenAction: decision.chosenAction,
    decisionReason: decision.reason,
    expectedBenefit: chosen?.expectedBenefit ?? 0,
    expectedBurden: chosen?.burden ?? 0,
    opportunityId: decision.opportunityId,
    policyVersion: decision.policyVersion,
    researchArm: decision.researchArm,
  }
}

export function feedbackDecisionMeta(decision: FeedbackInterventionDecision) {
  return {
    actionProbabilitiesJson: JSON.stringify(Object.fromEntries(decision.candidates.map((candidate) => [candidate.action, candidate.probability]))),
    candidateActions: decision.candidates.map((candidate) => candidate.action).join(','),
    candidateLedgerJson: JSON.stringify(decision.candidates),
    decisionConfidence: decision.confidence,
    decisionReason: decision.reason,
    expectedBenefit: feedbackDecisionAudit(decision).expectedBenefit,
    expectedBurden: feedbackDecisionAudit(decision).expectedBurden,
    opportunityId: decision.opportunityId ?? null,
    policyVersion: decision.policyVersion,
    researchArm: decision.researchArm ?? null,
  }
}
