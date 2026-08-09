import { feedbackInbox, type FeedbackInboxItem } from './feedbackPlatform'
import { activeFeedbackEvents, type FeedbackEvent, type FeedbackSettings } from './feedbackSystem'
import { feedbackTrainingRecords } from './feedbackTraining'

export type FeedbackInterventionAction = 'capture' | 'continue' | 'none' | 'transfer' | 'verify'

export type FeedbackInterventionCandidate = {
  action: FeedbackInterventionAction
  burden: number
  expectedBenefit: number
  id: string
  probability: number
  reason: string
  score: number
}

export type FeedbackInterventionDecision = {
  candidates: FeedbackInterventionCandidate[]
  chosenAction: FeedbackInterventionAction
  confidence: number
  decidedAt: string
  next?: FeedbackInboxItem
  policyVersion: 'feedback-policy-v2'
  reason: 'allowed' | 'disabled' | 'evidence-insufficient' | 'fade-out' | 'friction' | 'quiet-hours' | 'randomized-holdout'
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
    event.meta?.trainingExperience === true && event.meta?.experienceTarget === target).slice(-6)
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

/** 中文注释：策略始终把“不反馈”作为候选，并仅在预期净收益有保守余量时介入。 */
export function feedbackInterventionDecision(
  events: readonly FeedbackEvent[],
  settings: FeedbackSettings,
  now = new Date(),
): FeedbackInterventionDecision {
  const base = {
    confidence: 1,
    decidedAt: now.toISOString(),
    policyVersion: 'feedback-policy-v2' as const,
  }
  const none = (reason: FeedbackInterventionDecision['reason'], detail: string): FeedbackInterventionDecision => ({
    ...base,
    candidates: [{ action: 'none', burden: 0, expectedBenefit: 0, id: 'none', probability: 1, reason: detail, score: 0 }],
    chosenAction: 'none',
    reason,
  })
  if (!settings.enabled || !settings.adaptiveInterventionsEnabled) return none('disabled', '自适应反馈未开启')
  if (inQuietHours(settings, now)) return none('quiet-hours', '当前处于安静时段')

  const reminderRatings = recentExperience(events, 'reminder')
  const friction = reminderRatings.filter((event) => event.value !== 'helpful').length
  if (friction >= 2) return none('friction', '近期提醒反馈显示打扰成本较高')

  const inbox = feedbackInbox(events, now)
  const next = inbox.find((item) => item.due)
  const records = feedbackTrainingRecords(events)
  const verifiedRecent = records.filter((record) => record.verificationEvent
    && Date.parse(record.verificationEvent.createdAt) >= now.getTime() - 30 * 24 * 60 * 60 * 1_000)
  const successfulRecent = verifiedRecent.filter((record) => record.verificationValue === 'effective')
  if (settings.fadeOutEnabled && verifiedRecent.length >= 6 && successfulRecent.length / verifiedRecent.length >= 0.75) {
    return none('fade-out', '近期闭环稳定，系统主动减少反馈以培养独立性')
  }
  if (!next) return none('evidence-insufficient', '当前没有值得打断用户的到期事项')

  const expectedBenefit = next.stage === 'verification' ? 0.82 : next.stage === 'outcome' ? 0.68 : 0.55
  const burden = settings.coachingMode === 'gentle' ? 0.24 : settings.coachingMode === 'active' ? 0.12 : 0.18
  const action: FeedbackInterventionAction = next.stage === 'verification'
    ? 'verify'
    : next.stage === 'outcome' || next.stage === 'calibration' || next.stage === 'adjustment' ? 'continue' : 'capture'
  const candidate: FeedbackInterventionCandidate = {
    action,
    burden,
    expectedBenefit,
    id: next.id,
    probability: settings.researchModeEnabled ? 0.5 : 1,
    reason: next.subtitle,
    score: expectedBenefit - burden,
  }
  const candidates = [candidate, {
    action: 'none' as const,
    burden: 0,
    expectedBenefit: 0,
    id: 'none',
    probability: settings.researchModeEnabled ? 0.5 : 0,
    reason: '保持安静并等待更高价值时机',
    score: 0,
  }]
  const benefitSupportsIntervention = candidate.score > 0.25
  const randomizedHoldout = benefitSupportsIntervention && settings.researchModeEnabled
    && stableUnitInterval(`${next.id}:${localDateKey(now)}`) >= candidate.probability
  return {
    ...base,
    candidates,
    chosenAction: benefitSupportsIntervention && !randomizedHoldout ? action : 'none',
    confidence: Math.min(0.92, 0.55 + Math.min(0.3, records.length * 0.02)),
    next,
    reason: randomizedHoldout ? 'randomized-holdout' : benefitSupportsIntervention ? 'allowed' : 'evidence-insufficient',
  }
}

export function feedbackDecisionMeta(decision: FeedbackInterventionDecision) {
  return {
    actionProbabilitiesJson: JSON.stringify(Object.fromEntries(decision.candidates.map((candidate) => [candidate.action, candidate.probability]))),
    candidateActions: decision.candidates.map((candidate) => candidate.action).join(','),
    decisionConfidence: decision.confidence,
    decisionReason: decision.reason,
    policyVersion: decision.policyVersion,
  }
}
