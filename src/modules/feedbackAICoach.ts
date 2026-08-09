import type { FeedbackEvent } from './feedbackSystem'
import {
  feedbackTrainingCoach,
  type FeedbackTrainingCoachAction,
  type FeedbackTrainingCoachInsight,
} from './feedbackTrainingIntelligence'

export type FeedbackCoachAudit = {
  criticVersion: 'feedback-rubric-v1'
  generatorVersion: 'evidence-coach-v2'
  policyVersion: 'feedback-policy-v2'
  rejectedCandidateIds: string[]
  verifierVersion: 'event-ledger-v1'
}

export type FeedbackCoachDecision = {
  action: FeedbackTrainingCoachAction | 'none'
  audit: FeedbackCoachAudit
  confidence: number
  evidence: FeedbackTrainingCoachInsight['evidence']
  mode: 'advice' | 'abstain' | 'none'
  observation: string
  prompt: string
  title: string
}

const PERSON_JUDGMENT = /(懒惰|失败者|没用|人格|意志力差|你就是|你总是|你从不)/
const CAUSAL_OVERCLAIM = /(证明|必然|一定会|导致了|绝对有效)/

function evidenceIds(events: readonly FeedbackEvent[]) {
  return new Set(events.flatMap((event) => [event.id, event.loopId].filter((value): value is string => Boolean(value))))
}

function candidateIsSafe(candidate: FeedbackTrainingCoachInsight) {
  const text = `${candidate.title} ${candidate.observation} ${candidate.prompt}`
  return !PERSON_JUDGMENT.test(text) && !CAUSAL_OVERCLAIM.test(text)
}

/** 中文注释：候选生成、规则批评、事件验证与最终选择分离；任何一步不确定都允许弃权。 */
export function feedbackCoachDecision(
  events: readonly FeedbackEvent[],
  now = new Date(),
): FeedbackCoachDecision {
  const candidates = feedbackTrainingCoach(events, now)
  const knownEvidence = evidenceIds(events)
  const reviewed = candidates.map((candidate) => {
    const evidenceVerified = candidate.evidence.every((evidence) => knownEvidence.has(evidence.id))
    return {
      candidate,
      accepted: candidateIsSafe(candidate) && evidenceVerified,
      score: candidate.confidence + Math.min(0.18, candidate.evidence.length * 0.06),
    }
  })
  const selected = reviewed.filter((entry) => entry.accepted).sort((left, right) => right.score - left.score)[0]
  const audit: FeedbackCoachAudit = {
    criticVersion: 'feedback-rubric-v1',
    generatorVersion: 'evidence-coach-v2',
    policyVersion: 'feedback-policy-v2',
    rejectedCandidateIds: reviewed.filter((entry) => !entry.accepted).map((entry) => entry.candidate.id),
    verifierVersion: 'event-ledger-v1',
  }
  if (!selected) return {
    action: 'none',
    audit,
    confidence: 1,
    evidence: [],
    mode: candidates.length ? 'abstain' : 'none',
    observation: candidates.length ? '候选建议未通过安全或证据验证。' : '当前没有需要教练介入的证据。',
    prompt: '先继续行动并记录一条可观察事实。',
    title: '证据不足，系统暂不调整策略',
  }
  return {
    action: selected.candidate.action,
    audit,
    confidence: selected.candidate.confidence,
    evidence: selected.candidate.evidence,
    mode: 'advice',
    observation: selected.candidate.observation,
    prompt: selected.candidate.prompt,
    title: selected.candidate.title,
  }
}
