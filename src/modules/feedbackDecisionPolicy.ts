import { feedbackInbox, type FeedbackInboxItem } from './feedbackPlatform'
import {
  activeFeedbackEvents,
  type FeedbackDecisionAudit,
  type FeedbackEvent,
  type FeedbackSettings,
} from './feedbackSystem'
import { feedbackTrainingRecords } from './feedbackTraining'

export type FeedbackInterventionAction = 'adjust' | 'calibrate' | 'capture' | 'continue' | 'evidence' | 'human-review' | 'none' | 'transfer' | 'verify'

export type FeedbackDecisionContext = {
  availability?: 'available' | 'busy' | 'offline' | 'unknown'
  device?: 'desktop' | 'phone' | 'watch' | 'web'
  safetyRisk?: 'high' | 'low' | 'normal'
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

function localDateKey(date: Date) {
  const pad = (value: number) => `${value}`.padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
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
): FeedbackInterventionCandidate {
  const action = actionFor(item)
  const baseBenefit: Readonly<Record<FeedbackInterventionAction, number>> = {
    adjust: 0.66,
    calibrate: 0.62,
    capture: 0.5,
    continue: 0.52,
    evidence: 0.72,
    'human-review': 0.45,
    none: 0,
    transfer: 0.58,
    verify: 0.82,
  }
  const ratings = recentExperience(events, 'reminder')
  const helpfulRate = ratings.length ? ratings.filter((event) => event.value === 'helpful').length / ratings.length : 0.5
  const burden = clampRate(
    (settings.coachingMode === 'gentle' ? 0.25 : settings.coachingMode === 'active' ? 0.12 : 0.18)
      + (context.device === 'watch' && !['capture', 'verify'].includes(action) ? 0.25 : 0)
      + (context.availability === 'busy' ? 0.35 : 0),
  )
  const recentDecisions = activeFeedbackEvents(events).filter((event) =>
    event.meta?.trainingStage === 'decision' && event.value !== 'none').slice(-14)
  const dependencyRisk = clampRate(Math.max(0, recentDecisions.length - 5) * 0.035)
  const risk = context.safetyRisk === 'high' ? 1 : context.safetyRisk === 'low' ? 0.02 : item.context === 'life' ? 0.12 : 0.04
  const sampleCount = feedbackTrainingRecords(events).length
  const uncertainty = clampRate(0.32 / Math.sqrt(Math.max(1, sampleCount)))
  const expectedBenefit = clampRate(baseBenefit[action] + (helpfulRate - 0.5) * 0.18)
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
  if (friction >= 2) return none('friction', '近期提醒反馈显示打扰成本较高')

  const records = feedbackTrainingRecords(events)
  const verifiedRecent = records.filter((record) => record.verificationEvent
    && Date.parse(record.verificationEvent.createdAt) >= now.getTime() - 30 * 24 * 60 * 60 * 1_000)
  const successfulRecent = verifiedRecent.filter((record) => record.verificationValue === 'effective')
  if (settings.fadeOutEnabled && verifiedRecent.length >= 6 && successfulRecent.length / verifiedRecent.length >= 0.75) {
    return none('fade-out', '近期闭环稳定，系统主动减少反馈以培养独立性')
  }

  const dueItems = feedbackInbox(events, now).filter((item) => item.due).slice(0, 3)
  const next = dueItems[0]
  if (!next) return none('evidence-insufficient', '当前没有值得打断用户的到期事项')
  const candidates = dueItems.map((item) => interventionCandidate(item, settings, events, context))
    .filter((candidate, index, values) => values.findIndex((item) => item.action === candidate.action) === index)
    .sort((left, right) => right.scoreLowerBound - left.scoreLowerBound)
  const selected = candidates[0]
  const noFeedback = noneCandidate('保持安静并等待更高价值时机')
  const supportsIntervention = selected.scoreLowerBound > 0.05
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
  const unit = stableUnitInterval(`${next.id}:${localDateKey(now)}:${studyMode}`)
  const probability = studyMode === 'micro-randomized' ? 0.5 : 1
  const researchArm = studyMode === 'aa' ? (unit < 0.5 ? 'aa-a' : 'aa-b')
    : studyMode === 'shadow' ? 'shadow' : studyMode === 'micro-randomized' ? (unit < probability ? 'intervention' : 'holdout') : undefined
  const shadow = studyMode === 'shadow'
  const randomizedHoldout = studyMode === 'micro-randomized' && unit >= probability
  const aaControl = studyMode === 'aa' && researchArm === 'aa-b'
  const chosenAction = shadow || randomizedHoldout ? 'none' : selected.action
  const finalCandidates = [
    ...candidates.map((candidate, index) => ({ ...candidate, probability: index === 0 ? probability : 0 })),
    { ...noFeedback, probability: studyMode === 'micro-randomized' ? 1 - probability : shadow ? 1 : 0 },
  ]
  return {
    ...base,
    candidates: finalCandidates,
    chosenAction,
    confidence: clampRate(1 - selected.uncertainty),
    next,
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
    policyVersion: decision.policyVersion,
    researchArm: decision.researchArm ?? null,
  }
}
