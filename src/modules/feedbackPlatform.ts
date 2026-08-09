import {
  activeFeedbackEvents,
  feedbackLoops,
  isFeedbackLoopDue,
  type FeedbackCoachingMode,
  type FeedbackContext,
  type FeedbackEvent,
  type FeedbackSettings,
} from './feedbackSystem'
import {
  feedbackCompletedVerificationEvents,
  feedbackTrainingRecords,
  isFeedbackTrainingDue,
  type FeedbackTrainingRecord,
  type FeedbackTrainingStatus,
} from './feedbackTraining'

export type FeedbackSurface = 'ai' | 'generation' | 'learning' | 'life' | 'memory' | 'reading' | 'system' | 'work'
export type FeedbackCaptureMode = 'deep' | 'one-tap' | 'silent'
export type FeedbackSensitivity = 'local-only' | 'normal' | 'personal' | 'sensitive'

export type FeedbackMoment = {
  captureMode: FeedbackCaptureMode
  cooldownMinutes: number
  id: string
  prompt: string
  sensitivity: FeedbackSensitivity
  trigger: string
}

export type FeedbackSurfaceManifest = {
  context: FeedbackContext
  description: string
  id: FeedbackSurface
  label: string
  moments: readonly FeedbackMoment[]
}

function moment(
  id: string,
  trigger: string,
  prompt: string,
  captureMode: FeedbackCaptureMode,
  cooldownMinutes: number,
  sensitivity: FeedbackSensitivity = 'normal',
): FeedbackMoment {
  return Object.freeze({ captureMode, cooldownMinutes, id, prompt, sensitivity, trigger })
}

/** 中文注释：业务模块只声明高价值反馈时刻；捕捉、同步、隐私和复盘继续复用统一事件层。 */
export const FEEDBACK_SURFACE_MANIFESTS: readonly FeedbackSurfaceManifest[] = Object.freeze([
  {
    context: 'generation',
    description: '从生成意图追踪到真实采用结果',
    id: 'generation',
    label: '内容生成',
    moments: Object.freeze([
      moment('generation-intent', 'before_generation', '这次想解决什么？', 'one-tap', 0),
      moment('generation-result', 'generation_completed', '这次结果有用吗？', 'one-tap', 30),
      moment('generation-follow-up', 'result_revisited', '后来产生了什么真实结果？', 'deep', 1_440),
    ]),
  },
  {
    context: 'learning',
    description: '对照主观把握与真实回忆',
    id: 'learning',
    label: '学习',
    moments: Object.freeze([
      moment('learning-confidence', 'before_reveal', '现在有多确定？', 'one-tap', 0, 'personal'),
      moment('learning-recall', 'review_completed', '真实回忆结果如何？', 'one-tap', 15, 'personal'),
    ]),
  },
  {
    context: 'learning',
    description: '把理解、疑问和行动转化为可验证记录',
    id: 'reading',
    label: '阅读',
    moments: Object.freeze([
      moment('reading-signal', 'reading_paused', '哪一点值得停下来？', 'one-tap', 30, 'personal'),
      moment('reading-transfer', 'reading_completed', '能否用自己的话解释或应用？', 'deep', 120, 'personal'),
    ]),
  },
  {
    context: 'learning',
    description: '通过延迟验证判断记忆是否真正保留',
    id: 'memory',
    label: '记忆复习',
    moments: Object.freeze([
      moment('memory-prediction', 'before_review', '显示答案前有多确定？', 'one-tap', 0, 'personal'),
      moment('memory-outcome', 'after_review', '这次是否真正回忆出来？', 'one-tap', 10, 'personal'),
    ]),
  },
  {
    context: 'work',
    description: '围绕完成标准、阻塞和下一步形成工作闭环',
    id: 'work',
    label: '工作',
    moments: Object.freeze([
      moment('work-intent', 'task_started', '怎样才算完成？', 'deep', 30, 'personal'),
      moment('work-blocked', 'task_blocked', '当前最小阻塞点是什么？', 'one-tap', 15, 'personal'),
      moment('work-outcome', 'task_completed', '结果是否达到完成标准？', 'one-tap', 30, 'personal'),
    ]),
  },
  {
    context: 'life',
    description: '中立记录精力、情绪和环境，不评价个人',
    id: 'life',
    label: '生活',
    moments: Object.freeze([
      moment('life-check-in', 'user_requested', '此刻的状态是什么？', 'one-tap', 180, 'sensitive'),
      moment('life-pattern', 'pattern_revisit', '上次的小调整是否有帮助？', 'deep', 1_440, 'sensitive'),
    ]),
  },
  {
    context: 'generation',
    description: '记录建议是否可执行，以及系统实际改变了什么',
    id: 'ai',
    label: '智能建议',
    moments: Object.freeze([
      moment('ai-helpfulness', 'suggestion_completed', '这条建议能帮助下一步吗？', 'one-tap', 60, 'personal'),
      moment('ai-change', 'adjustment_applied', '系统调整后是否真的更好？', 'deep', 1_440, 'personal'),
    ]),
  },
  {
    context: 'system',
    description: '自动追踪失败、恢复和重复异常',
    id: 'system',
    label: '系统可靠性',
    moments: Object.freeze([
      moment('system-failure', 'recoverable_error', '操作失败但数据是否安全？', 'silent', 5),
      moment('system-recovery', 'retry_completed', '恢复操作是否成功？', 'silent', 5),
    ]),
  },
])

export type FeedbackInboxStage = 'adjustment' | 'assessment' | 'calibration' | 'outcome' | 'verification'

export type FeedbackInboxItem = {
  context: FeedbackContext
  due: boolean
  dueAt?: string
  id: string
  loopId: string
  priority: 1 | 2 | 3
  source: 'generation' | 'training'
  stage: FeedbackInboxStage
  subtitle: string
  title: string
}

const TRAINING_INBOX_COPY: Readonly<Record<Exclude<FeedbackTrainingStatus, 'verified'>, {
  stage: FeedbackInboxStage
  subtitle: string
}>> = Object.freeze({
  adjusting: { stage: 'adjustment', subtitle: '把发现变成下一次只改变的一件事' },
  calibrating: { stage: 'calibration', subtitle: '比较行动前预测与真实结果' },
  pending: { stage: 'verification', subtitle: '回到真实行动，验证调整是否有效' },
  recording: { stage: 'outcome', subtitle: '记录可以观察到的真实结果' },
})

function trainingInboxItem(record: FeedbackTrainingRecord, now: Date): FeedbackInboxItem | null {
  if (record.status === 'verified') return null
  const copy = TRAINING_INBOX_COPY[record.status]
  const due = record.status !== 'pending' || isFeedbackTrainingDue(record, now)
  return {
    context: record.context,
    due,
    dueAt: record.followUpAt,
    id: `training:${record.id}:${copy.stage}`,
    loopId: record.id,
    priority: due ? record.status === 'pending' ? 3 : 2 : 1,
    source: 'training',
    stage: copy.stage,
    subtitle: copy.subtitle,
    title: record.title,
  }
}

/** 中文注释：收件箱只是一份可重建投影，不创建第二套待办数据，避免跨设备状态漂移。 */
export function feedbackInbox(events: readonly FeedbackEvent[], now = new Date()): FeedbackInboxItem[] {
  const trainingItems = feedbackTrainingRecords(events)
    .map((record) => trainingInboxItem(record, now))
    .filter((item): item is FeedbackInboxItem => item !== null)
  const generationItems = feedbackLoops(events).filter((loop) =>
    loop.context === 'generation'
    && loop.outcome?.value === 'generated'
    && !loop.closedAt
    && (!loop.assessment || ['adopted', 'inspired', 'later'].includes(loop.assessment.value)))
    .map((loop): FeedbackInboxItem => {
      const due = isFeedbackLoopDue(loop, now)
      const goal = loop.intent?.meta?.goal
      const sourceLabel = loop.intent?.meta?.sourceLabel
      return {
        context: 'generation',
        due,
        dueAt: loop.followUpAt,
        id: `generation:${loop.id}:${loop.assessment ? 'verification' : 'assessment'}`,
        loopId: loop.id,
        priority: due ? loop.assessment ? 3 : 2 : 1,
        source: 'generation',
        stage: loop.assessment ? 'verification' : 'assessment',
        subtitle: loop.assessment ? '确认后来产生的真实结果' : '判断这次生成是否产生价值',
        title: typeof goal === 'string' && goal.trim()
          ? goal
          : typeof sourceLabel === 'string' && sourceLabel.trim() ? sourceLabel : '一次生成结果',
      }
    })
  return [...trainingItems, ...generationItems].sort((left, right) =>
    Number(right.due) - Number(left.due)
    || right.priority - left.priority
    || Date.parse(left.dueAt ?? '') - Date.parse(right.dueAt ?? ''))
}

export type FeedbackTrajectoryPoint = {
  at: string
  detail: string
  eventId: string
  label: string
  stage: string
}

export type FeedbackTrajectory = {
  context: FeedbackContext
  id: string
  points: FeedbackTrajectoryPoint[]
  status: 'closed' | 'follow-up' | 'open' | 'verified'
  title: string
  updatedAt: string
}

const STAGE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  action: '行动',
  adjustment: '调整',
  assessment: '判断',
  calibration: '校准',
  decision: '反馈决策',
  intent: '意图',
  outcome: '结果',
  prediction: '预测',
  reflection: '验证',
  result: '证据',
  result_marker: '结果标记',
  signal: '信号',
  strategy: '策略',
  verification: '延迟验证',
})

export function feedbackTrajectories(events: readonly FeedbackEvent[]): FeedbackTrajectory[] {
  const groups = new Map<string, FeedbackEvent[]>()
  activeFeedbackEvents(events).forEach((event) => {
    if (!event.loopId || event.meta?.checkIn === true) return
    const current = groups.get(event.loopId) ?? []
    current.push(event)
    groups.set(event.loopId, current)
  })
  return [...groups.entries()].map(([id, rawEvents]) => {
    const sorted = [...rawEvents].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
    const first = sorted[0]
    const last = sorted.at(-1) as FeedbackEvent
    const titleEvent = sorted.find((event) => typeof event.meta?.goal === 'string' && event.meta.goal.trim())
    const title = typeof titleEvent?.meta?.goal === 'string' ? titleEvent.meta.goal : first.label
    const trainingRecord = feedbackTrainingRecords(sorted).find((record) => record.id === id)
    const verification = trainingRecord
      ? feedbackCompletedVerificationEvents(trainingRecord).at(-1)
      : [...sorted].reverse().find((event) => event.meta?.trainingStage === 'verification')
    const reflected = [...sorted].reverse().find((event) => event.phase === 'reflection')
    const status: FeedbackTrajectory['status'] = trainingRecord
      ? verification?.meta?.nextFollowUpAt
        ? 'follow-up'
        : verification ? 'verified' : 'open'
      : verification ? 'verified' : reflected ? 'closed' : 'open'
    return {
      context: first.context,
      id,
      points: sorted.filter((event) => event.value !== 'history-linked').map((event) => {
        const stage = typeof event.meta?.trainingStage === 'string' ? event.meta.trainingStage : event.phase
        return {
          at: event.createdAt,
          detail: event.note || event.reason || event.value || '已记录',
          eventId: event.id,
          label: event.label,
          stage: STAGE_LABELS[stage] ?? stage,
        }
      }),
      status,
      title,
      updatedAt: last.createdAt,
    }
  }).sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
}

export type FeedbackPlatformMetrics = {
  actionableRate: number
  closedLoopRate: number
  interruptionAcceptanceRate?: number
  medianFeedbackLatencyHours?: number
  outcomeCount: number
  startedCount: number
  verifiedCount: number
  verifiedImprovementRate: number
}

function median(values: number[]) {
  if (!values.length) return undefined
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export function feedbackPlatformMetrics(events: readonly FeedbackEvent[]): FeedbackPlatformMetrics {
  const records = feedbackTrainingRecords(events)
  const generation = feedbackLoops(events).filter((loop) => loop.context === 'generation' && loop.outcome)
  const startedCount = records.length + generation.length
  const closedCount = records.filter((record) => feedbackCompletedVerificationEvents(record).length > 0).length
    + generation.filter((loop) => loop.closedAt).length
  const outcomes = records.filter((record) => record.resultEvent)
  const adjusted = outcomes.filter((record) => record.adjustmentEvent)
  const verified = records.flatMap(feedbackCompletedVerificationEvents)
  const improved = verified.filter((event) => event.value === 'effective')
  const latencyHours = [
    ...records.flatMap((record) => record.resultEvent
      ? [(Date.parse(record.resultEvent.createdAt) - Date.parse(record.createdAt)) / 3_600_000]
      : []),
    ...generation.flatMap((loop) => loop.assessment
      ? [(Date.parse(loop.assessment.createdAt) - Date.parse(loop.createdAt)) / 3_600_000]
      : []),
  ].filter((value) => Number.isFinite(value) && value >= 0)
  const experience = activeFeedbackEvents(events).filter((event) => event.meta?.trainingExperience === true)
  const acceptedExperience = experience.filter((event) => event.value === 'helpful' || event.value === 'partial')
  return {
    actionableRate: outcomes.length ? adjusted.length / outcomes.length : 0,
    closedLoopRate: startedCount ? closedCount / startedCount : 0,
    interruptionAcceptanceRate: experience.length ? acceptedExperience.length / experience.length : undefined,
    medianFeedbackLatencyHours: median(latencyHours),
    outcomeCount: outcomes.length,
    startedCount,
    verifiedCount: verified.length,
    verifiedImprovementRate: verified.length ? improved.length / verified.length : 0,
  }
}

const DAILY_NOTIFICATION_BUDGET: Readonly<Record<FeedbackCoachingMode, number>> = Object.freeze({
  active: 3,
  balanced: 2,
  gentle: 1,
})

export type FeedbackNotificationDecision = {
  allowed: boolean
  budget: number
  next?: FeedbackInboxItem
  reason: 'allowed' | 'disabled' | 'empty' | 'quiet-hours'
}

export function feedbackNotificationDecision(
  events: readonly FeedbackEvent[],
  settings: FeedbackSettings,
  now = new Date(),
): FeedbackNotificationDecision {
  const budget = DAILY_NOTIFICATION_BUDGET[settings.coachingMode]
  if (!settings.enabled || !settings.trainingReminders) return { allowed: false, budget, reason: 'disabled' }
  const hour = now.getHours()
  const quiet = settings.quietHoursStart === settings.quietHoursEnd
    ? false
    : settings.quietHoursStart > settings.quietHoursEnd
      ? hour >= settings.quietHoursStart || hour < settings.quietHoursEnd
      : hour >= settings.quietHoursStart && hour < settings.quietHoursEnd
  if (quiet) return { allowed: false, budget, reason: 'quiet-hours' }
  const next = feedbackInbox(events, now).find((item) => item.due)
  return next ? { allowed: true, budget, next, reason: 'allowed' } : { allowed: false, budget, reason: 'empty' }
}
