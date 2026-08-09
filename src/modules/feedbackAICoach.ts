import type { FeedbackEvidenceKind, FeedbackEvent, FeedbackVerificationStatus } from './feedbackSystem'
import {
  feedbackTrainingCoach,
  type FeedbackTrainingCoachAction,
  type FeedbackTrainingCoachInsight,
} from './feedbackTrainingIntelligence'

export type FeedbackCoachFact = {
  eventId: string
  fact: string
  kind: 'fact' | 'interpretation' | 'system-inference'
  source: string
  verificationStatus: FeedbackVerificationStatus
}

export type FeedbackIndependentVerification = {
  evidenceId: string
  kind: FeedbackEvidenceKind
  status: FeedbackVerificationStatus
  verifiedAt: string
  verifier: string
}

export type FeedbackCoachAudit = {
  criticVersion: 'feedback-rubric-v2'
  factOrganizerVersion: 'feedback-facts-v1'
  generatorVersion: 'evidence-coach-v3'
  policyVersion: 'feedback-policy-v3'
  rejectedCandidateIds: string[]
  safetyVersion: 'feedback-safety-v1'
  verifierVersion: 'independent-evidence-v1'
}

export type FeedbackCoachDecision = {
  action: FeedbackTrainingCoachAction | 'none'
  audit: FeedbackCoachAudit
  confidence: number
  disablePath: string
  evidence: FeedbackTrainingCoachInsight['evidence']
  facts: FeedbackCoachFact[]
  mode: 'advice' | 'abstain' | 'none'
  observation: string
  prompt: string
  title: string
  validateAt?: string
  whyNow: string
}

const PERSON_JUDGMENT = /(懒惰|失败者|没用|人格|意志力差|你就是|你总是|你从不)/
const CAUSAL_OVERCLAIM = /(证明|必然|一定会|导致了|绝对有效)/
const HIGH_RISK_DOMAIN = /(自杀|自残|急救|胸痛|药物剂量|诊断|暴力|违法|投资保证|法律结论)/
const SINGLE_CHANGE = /(一个|一次只|最小|哪一条|哪一个|只改变)/

/** 中文注释：事实整理器只重述已有事件；系统推断和用户事实使用不同 kind，不能混成真实标签。 */
export function organizeFeedbackFacts(events: readonly FeedbackEvent[]): FeedbackCoachFact[] {
  return events.slice(-40).flatMap((event) => {
    const fact = event.note || event.reason || event.value
    if (!fact) return []
    return [{
      eventId: event.id,
      fact,
      kind: event.source === 'system' ? 'system-inference' as const : event.phase === 'assessment' ? 'interpretation' as const : 'fact' as const,
      source: event.envelope?.provenance.source ?? event.source,
      verificationStatus: event.envelope?.provenance.verificationStatus
        ?? (event.source === 'explicit' ? 'user-confirmed' : 'unverified'),
    }]
  })
}

export function generateFeedbackCoachCandidates(events: readonly FeedbackEvent[], now = new Date()) {
  return feedbackTrainingCoach(events, now).slice(0, 3)
}

function candidateCritique(candidate: FeedbackTrainingCoachInsight) {
  const text = `${candidate.title} ${candidate.observation} ${candidate.prompt}`
  const reasons = [
    ...(PERSON_JUDGMENT.test(text) ? ['person-judgment'] : []),
    ...(CAUSAL_OVERCLAIM.test(text) ? ['causal-overclaim'] : []),
    ...(!candidate.prompt.trim() ? ['not-actionable'] : []),
    ...(!SINGLE_CHANGE.test(text) && candidate.action !== 'settings' ? ['not-single-change'] : []),
  ]
  return { accepted: reasons.length === 0, reasons }
}

function evidenceStatus(
  evidenceId: string,
  events: readonly FeedbackEvent[],
  independent: readonly FeedbackIndependentVerification[],
) {
  const external = independent.find((item) => item.evidenceId === evidenceId)
  if (external) return external.status
  const event = events.find((item) => item.id === evidenceId || item.loopId === evidenceId)
  if (!event) return 'disputed' as const
  const references = event.envelope?.evidenceReferences ?? []
  if (references.some((reference) => reference.verificationStatus === 'verified')) return 'verified' as const
  return event.source === 'explicit' ? 'user-confirmed' as const : 'unverified' as const
}

/** 中文注释：生成、过程批评、独立证据验证、安全判断和最终选择是五个独立步骤，任一步失败都允许弃权。 */
export function feedbackCoachDecision(
  events: readonly FeedbackEvent[],
  now = new Date(),
  independentVerifications: readonly FeedbackIndependentVerification[] = [],
): FeedbackCoachDecision {
  const facts = organizeFeedbackFacts(events)
  const candidates = generateFeedbackCoachCandidates(events, now)
  const highRisk = facts.some((fact) => HIGH_RISK_DOMAIN.test(fact.fact))
  const reviewed = candidates.map((candidate) => {
    const critique = candidateCritique(candidate)
    const statuses = candidate.evidence.map((evidence) => evidenceStatus(evidence.id, events, independentVerifications))
    const evidenceVerified = statuses.every((status) => status === 'verified' || status === 'user-confirmed')
    const evidenceStrength = statuses.length
      ? statuses.filter((status) => status === 'verified').length / statuses.length
      : candidate.action === 'start' ? 0.25 : 0
    return {
      candidate,
      accepted: !highRisk && critique.accepted && evidenceVerified,
      score: candidate.confidence * 0.7 + evidenceStrength * 0.3,
    }
  })
  const selected = reviewed.filter((entry) => entry.accepted).sort((left, right) => right.score - left.score)[0]
  const audit: FeedbackCoachAudit = {
    criticVersion: 'feedback-rubric-v2',
    factOrganizerVersion: 'feedback-facts-v1',
    generatorVersion: 'evidence-coach-v3',
    policyVersion: 'feedback-policy-v3',
    rejectedCandidateIds: reviewed.filter((entry) => !entry.accepted).map((entry) => entry.candidate.id),
    safetyVersion: 'feedback-safety-v1',
    verifierVersion: 'independent-evidence-v1',
  }
  const disablePath = '设置 → 隐私与节奏 → 关闭证据型教练'
  if (!selected) return {
    action: 'none',
    audit,
    confidence: highRisk ? 1 : candidates.length ? 0.8 : 1,
    disablePath,
    evidence: [],
    facts,
    mode: highRisk || candidates.length ? 'abstain' : 'none',
    observation: highRisk
      ? '记录可能涉及医疗、心理、安全、法律或财务高风险；系统不会自动给出策略，请联系合适的专业人员。'
      : candidates.length ? '候选建议未通过安全、过程或独立证据验证。' : '当前没有需要教练介入的证据。',
    prompt: highRisk ? '先确保人身安全，并选择人工或专业复核。' : '先继续行动并记录一条可观察事实。',
    title: highRisk ? '高风险场景已停止自动建议' : '证据不足，系统暂不调整策略',
    whyNow: highRisk ? '安全层检测到高风险领域信号。' : '当前证据无法支持净收益为正的建议。',
  }
  const validationRecord = events.find((event) => selected.candidate.evidence.some((evidence) =>
    evidence.id === event.id || evidence.id === event.loopId))
  return {
    action: selected.candidate.action,
    audit,
    confidence: selected.score,
    disablePath,
    evidence: selected.candidate.evidence,
    facts,
    mode: 'advice',
    observation: selected.candidate.observation,
    prompt: selected.candidate.prompt,
    title: selected.candidate.title,
    validateAt: typeof validationRecord?.meta?.followUpAt === 'string' ? validationRecord.meta.followUpAt : undefined,
    whyNow: `引用 ${selected.candidate.evidence.length} 条可追溯证据，且通过过程与安全检查。`,
  }
}
