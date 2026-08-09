import {
  Activity,
  ArrowRight,
  Brain,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  CircleDot,
  Download,
  GitCompareArrows,
  HeartPulse,
  History,
  Inbox,
  LibraryBig,
  LineChart,
  LockKeyhole,
  MessageCircleQuestion,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Trash2,
  Upload,
  Waypoints,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import {
  CHECK_IN_DEFINITIONS,
  GENERATION_ASSESSMENT_DEFINITION,
  REFLECTION_DEFINITION,
  activeFeedbackEvents,
  feedbackOptionLabel,
  isFeedbackLoopDue,
  latestFeedbackCheckIns,
  type FeedbackActionRequest,
  type FeedbackContext,
  type FeedbackEvent,
  type FeedbackInsight,
  type FeedbackLoop,
  type FeedbackSettings,
  type FeedbackSummary,
} from './feedbackSystem'
import {
  FEEDBACK_TRAINING_CONTEXT_LABELS,
  FEEDBACK_TRAINING_OUTCOME_LABELS,
  FEEDBACK_TRAINING_VERIFICATION_LABELS,
  feedbackTrainingCapabilities,
  feedbackTrainingDailyCounts,
  feedbackTrainingNextStage,
  feedbackTrainingRecords,
  feedbackTrainingSummary,
  isFeedbackTrainingDue,
  type BeginFeedbackTrainingInput,
  type FeedbackTrainingContext,
  type FeedbackTrainingCriterionResult,
  type FeedbackTrainingEvidenceSource,
  type FeedbackTrainingExperimentCondition,
  type FeedbackTrainingOutcome,
  type FeedbackTrainingRecord,
  type FeedbackTrainingRevisionStage,
  type FeedbackTrainingStatus,
  type FeedbackTrainingStrategyStatus,
  type FeedbackTrainingVerification,
} from './feedbackTraining'
import {
  feedbackTrainingCurriculum,
  feedbackTrainingGrowth,
  feedbackTrainingEffectInterval,
  feedbackTrainingExperiments,
  feedbackTrainingPersonalBaseline,
  feedbackTrainingRetention,
  feedbackTrainingStageVersions,
  feedbackTrainingStrategies,
} from './feedbackTrainingIntelligence'
import {
  FEEDBACK_SURFACE_MANIFESTS,
  feedbackInbox,
  feedbackPlatformMetrics,
  feedbackTrajectories,
  type FeedbackInboxItem,
} from './feedbackPlatform'
import { feedbackInterventionDecision } from './feedbackDecisionPolicy'
import { feedbackCoachDecision } from './feedbackAICoach'
import {
  DialogPortal,
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeProgressBar,
  NativeSearchField,
  NativeSegmentedControl,
  NativeSheet,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'

type FeedbackCenterView = 'capability' | 'coach' | 'history' | 'review' | 'settings' | 'strategy' | 'train'

export type FeedbackCenterProps = {
  events: readonly FeedbackEvent[]
  insights: readonly FeedbackInsight[]
  onAction: (request: FeedbackActionRequest) => void
  onAssess: (loopId: string, value: string) => void
  onBeginTraining: (input: BeginFeedbackTrainingInput) => string
  onCheckIn: (context: 'learning' | 'life' | 'work', value: string) => void
  onClear: () => void
  onClose: () => void
  onDeleteTraining: (loopId: string) => void
  onExport: (password?: string) => void
  onImport: (text: string, mode: 'merge' | 'replace', password?: string) => Promise<{ importedCount: number; skippedCount: number }>
  onEnableTrainingReminders: () => Promise<boolean>
  onOpenHistory: (loop: FeedbackLoop) => void | Promise<void>
  onRecordTrainingAdjustment: (loopId: string, context: FeedbackTrainingContext, note: string, delayDays: number) => void
  onRecordTrainingCalibration: (loopId: string, context: FeedbackTrainingContext, note: string) => void
  onRecordTrainingOutcome: (
    loopId: string,
    context: FeedbackTrainingContext,
    value: FeedbackTrainingOutcome,
    note: string,
    criterionResult?: FeedbackTrainingCriterionResult,
    completionDegree?: number,
    evidenceSource?: FeedbackTrainingEvidenceSource,
    durationMinutes?: number,
    metricValue?: number,
    experimentAdhered?: boolean,
    experimentConfounders?: string,
  ) => void
  onRateTrainingExperience: (
    target: 'coach' | 'reminder',
    value: 'helpful' | 'partial' | 'unhelpful',
    reason?: string,
  ) => void
  onReflect: (loopId: string, value: string, note?: string) => void
  onReviseTraining: (loopId: string, context: FeedbackTrainingContext, stage: FeedbackTrainingRevisionStage, note: string) => void
  onSetTrainingStrategy: (loopId: string, context: FeedbackTrainingContext, status: FeedbackTrainingStrategyStatus) => void
  onSettingsChange: (patch: Partial<FeedbackSettings>) => void
  onVerifyTraining: (
    loopId: string,
    context: FeedbackTrainingContext,
    value: FeedbackTrainingVerification,
    note?: string,
  ) => void
  pending: readonly FeedbackLoop[]
  settings: FeedbackSettings
  summary: FeedbackSummary
}

const TRAINING_STEP_LABELS = ['捕捉', '预测', '行动', '证据', '校准', '迁移'] as const
const TRAINING_STATUS_LABELS: Readonly<Record<FeedbackTrainingStatus, string>> = Object.freeze({
  adjusting: '待写调整',
  calibrating: '待校准',
  pending: '待验证',
  recording: '进行中',
  verified: '已验证',
})

function contextForDefinition(id: string): FeedbackTrainingContext {
  if (id.startsWith('learning')) return 'learning'
  if (id.startsWith('work')) return 'work'
  return 'life'
}

function contextIcon(context: FeedbackContext) {
  if (context === 'learning') return <Brain size={18} />
  if (context === 'work') return <BriefcaseBusiness size={18} />
  if (context === 'life') return <HeartPulse size={18} />
  return <Activity size={18} />
}

function formatFeedbackTime(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return value
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function loopTitle(loop: FeedbackLoop) {
  const goal = loop.intent?.meta?.goal
  if (typeof goal === 'string' && goal.trim()) return goal
  const source = loop.intent?.meta?.sourceLabel
  return typeof source === 'string' && source.trim() ? source : '一次生成结果'
}

function followUpLabel(loop: FeedbackLoop, now: Date) {
  if (isFeedbackLoopDue(loop, now)) return loop.assessment ? '现在可以确认真实结果' : '等待评价结果价值'
  return `计划 ${formatFeedbackTime(loop.followUpAt as string)} 确认`
}

function recordStatusTone(record: FeedbackTrainingRecord) {
  if (record.status === 'verified') return record.verificationValue === 'effective' ? 'positive' : 'neutral'
  if (record.status === 'pending') return isFeedbackTrainingDue(record) ? 'warning' : 'neutral'
  return 'neutral'
}

function trainingResultLabel(record: FeedbackTrainingRecord) {
  return record.outcome ? FEEDBACK_TRAINING_OUTCOME_LABELS[record.outcome] : '尚未记录结果'
}

function privateAwareText(event: FeedbackEvent | undefined, value: string | undefined, empty: string) {
  return value || (event ? '内容未保存（敏感模式）' : empty)
}

type VerificationEditorProps = {
  onVerify: (value: FeedbackTrainingVerification, note?: string) => void
  record: FeedbackTrainingRecord
}

function VerificationEditor({ onVerify, record }: VerificationEditorProps) {
  const [note, setNote] = useState('')
  return (
    <div className="feedback-training-verification-editor">
      <span>
        <strong>验证这次调整</strong>
        <small>{isFeedbackTrainingDue(record)
          ? '回到真实行动：上次的调整产生了什么变化？'
          : `已安排在 ${formatFeedbackTime(record.followUpAt ?? record.createdAt)} 确认，也可以现在验证。`}</small>
      </span>
      <NativeTextArea
        aria-label="调整验证事实"
        maxLength={500}
        placeholder="可选：记录可观察到的变化"
        rows={2}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="feedback-option-row" role="group" aria-label="调整验证结果">
        {(Object.entries(FEEDBACK_TRAINING_VERIFICATION_LABELS) as [FeedbackTrainingVerification, string][]).map(([value, label]) => (
          <NativeButton
            className="feedback-option"
            data-tone={value === 'effective' ? 'positive' : value === 'ineffective' ? 'warning' : 'neutral'}
            key={value}
            type="button"
            onClick={() => onVerify(value, note)}
          >
            {label}
          </NativeButton>
        ))}
      </div>
    </div>
  )
}

export function FeedbackCenter({
  events,
  insights,
  onAction,
  onAssess,
  onBeginTraining,
  onCheckIn,
  onClear,
  onClose,
  onDeleteTraining,
  onEnableTrainingReminders,
  onExport,
  onImport,
  onOpenHistory,
  onRecordTrainingAdjustment,
  onRecordTrainingCalibration,
  onRecordTrainingOutcome,
  onRateTrainingExperience,
  onReflect,
  onReviseTraining,
  onSetTrainingStrategy,
  onSettingsChange,
  onVerifyTraining,
  pending,
  settings,
}: FeedbackCenterProps) {
  const [view, setView] = useState<FeedbackCenterView>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('feedback') === '1'
      ? 'review'
      : 'train',
  )
  const [activeTrainingId, setActiveTrainingId] = useState<string | null>(null)
  const [trainingStep, setTrainingStep] = useState(0)
  const [title, setTitle] = useState('')
  const [context, setContext] = useState<FeedbackTrainingContext>('work')
  const [signal, setSignal] = useState('')
  const [prediction, setPrediction] = useState('')
  const [successCriterion, setSuccessCriterion] = useState('')
  const [confidence, setConfidence] = useState(70)
  const [result, setResult] = useState('')
  const [outcome, setOutcome] = useState<FeedbackTrainingOutcome>('partial')
  const [criterionResult, setCriterionResult] = useState<FeedbackTrainingCriterionResult>('unresolved')
  const [completionDegree, setCompletionDegree] = useState(50)
  const [evidenceSource, setEvidenceSource] = useState<FeedbackTrainingEvidenceSource>('observation')
  const [duration, setDuration] = useState('')
  const [experimentCondition, setExperimentCondition] = useState<FeedbackTrainingExperimentCondition>('baseline')
  const [experimentRandomized, setExperimentRandomized] = useState(true)
  const [experimentId, setExperimentId] = useState('')
  const [metricName, setMetricName] = useState('')
  const [metricValue, setMetricValue] = useState('')
  const [metricDirection, setMetricDirection] = useState<'higher' | 'lower'>('lower')
  const [experimentTargetPerCondition, setExperimentTargetPerCondition] = useState(3)
  const [washoutHours, setWashoutHours] = useState(0)
  const [experimentAdhered, setExperimentAdhered] = useState(true)
  const [experimentConfounders, setExperimentConfounders] = useState('')
  const [calibration, setCalibration] = useState('')
  const [adjustment, setAdjustment] = useState('')
  const [delayDays, setDelayDays] = useState(1)
  const [parentLoopId, setParentLoopId] = useState<string | undefined>()
  const [historySearch, setHistorySearch] = useState('')
  const [historyContext, setHistoryContext] = useState<'all' | FeedbackTrainingContext>('all')
  const [historyStatus, setHistoryStatus] = useState<'all' | FeedbackTrainingStatus>('all')
  const [historyPage, setHistoryPage] = useState(1)
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null)
  const [reflectionNotes, setReflectionNotes] = useState<Record<string, string>>({})
  const [revisionStage, setRevisionStage] = useState<FeedbackTrainingRevisionStage>('adjustment')
  const [revisionNote, setRevisionNote] = useState('')
  const [reminderMessage, setReminderMessage] = useState('')
  const [archivePassword, setArchivePassword] = useState('')
  const importInputRef = useRef<HTMLInputElement>(null)
  const generationPendingRef = useRef<HTMLElement>(null)

  const records = useMemo(() => feedbackTrainingRecords(events), [events])
  const trainingSummary = useMemo(() => feedbackTrainingSummary(events), [events])
  const capabilities = useMemo(() => feedbackTrainingCapabilities(events), [events])
  const effectInterval = useMemo(() => feedbackTrainingEffectInterval(events), [events])
  const experiments = useMemo(() => feedbackTrainingExperiments(events), [events])
  const personalBaseline = useMemo(() => feedbackTrainingPersonalBaseline(events), [events])
  const retention = useMemo(() => feedbackTrainingRetention(events), [events])
  const coachDecision = useMemo(() => feedbackCoachDecision(events), [events])
  // 中文注释：界面只展示通过批评、证据验证与策略选择的候选，不绕过教练审计链。
  const visibleCoachInsights = coachDecision.mode === 'advice' && coachDecision.action !== 'none'
    ? [{
        action: coachDecision.action,
        confidence: coachDecision.confidence,
        evidence: coachDecision.evidence,
        id: 'coach-policy-selection',
        observation: coachDecision.observation,
        prompt: coachDecision.prompt,
        title: coachDecision.title,
      }]
    : []
  const curriculum = useMemo(() => feedbackTrainingCurriculum(events), [events])
  const currentCurriculum = curriculum.find((unit) => unit.status === 'current') ?? curriculum.at(-1)
  const growth = useMemo(() => feedbackTrainingGrowth(events), [events])
  const strategies = useMemo(() => feedbackTrainingStrategies(events), [events])
  const dailyCounts = useMemo(() => feedbackTrainingDailyCounts(events), [events])
  const maxDailyCount = Math.max(1, ...dailyCounts.map((item) => item.count))
  const activeRecord = records.find((record) => record.id === activeTrainingId)
  const selectedRecord = records.find((record) => record.id === selectedRecordId) ?? records[0]
  const selectedStrategy = selectedRecord ? strategies.find((strategy) => strategy.id === selectedRecord.id) : undefined
  const selectedVersions = selectedRecord ? feedbackTrainingStageVersions(selectedRecord, revisionStage) : []
  const filteredRecords = records.filter((record) => {
    const query = historySearch.trim().toLocaleLowerCase('zh-CN')
    const textMatches = !query || [record.title, record.signal, record.prediction, record.result, record.calibration, record.adjustment, record.verification]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase('zh-CN')
      .includes(query)
    return textMatches
      && (historyContext === 'all' || record.context === historyContext)
      && (historyStatus === 'all' || record.status === historyStatus)
  })
  const historyPageSize = 12
  const historyPageCount = Math.max(1, Math.ceil(filteredRecords.length / historyPageSize))
  const safeHistoryPage = Math.min(historyPage, historyPageCount)
  const visibleRecords = filteredRecords.slice((safeHistoryPage - 1) * historyPageSize, safeHistoryPage * historyPageSize)
  const dueTrainingRecords = records.filter((record) => isFeedbackTrainingDue(record))
  const recentEvents = activeFeedbackEvents(events)
    .filter((event) => event.meta?.training !== true && event.value !== 'history-linked')
    .slice(-16)
    .reverse()
  const latestCheckIns = latestFeedbackCheckIns(events)
  const now = new Date()
  const inboxItems = feedbackInbox(events, now)
  const dueInboxItems = inboxItems.filter((item) => item.due)
  const trajectories = useMemo(() => feedbackTrajectories(events), [events])
  const platformMetrics = useMemo(() => feedbackPlatformMetrics(events), [events])
  const notificationDecision = feedbackInterventionDecision(events, settings, now)
  const sortedPending = [...pending].sort((left, right) => {
    const dueDelta = Number(isFeedbackLoopDue(right, now)) - Number(isFeedbackLoopDue(left, now))
    if (dueDelta) return dueDelta
    return Date.parse(left.followUpAt ?? left.createdAt) - Date.parse(right.followUpAt ?? right.createdAt)
  })

  function resetTraining() {
    setActiveTrainingId(null)
    setTrainingStep(0)
    setTitle('')
    setContext('work')
    setSignal('')
    setPrediction('')
    setSuccessCriterion('')
    setConfidence(70)
    setResult('')
    setOutcome('partial')
    setCriterionResult('unresolved')
    setCompletionDegree(50)
    setEvidenceSource('observation')
    setDuration('')
    setExperimentCondition('baseline')
    setExperimentRandomized(true)
    setExperimentId('')
    setMetricName('')
    setMetricValue('')
    setMetricDirection('lower')
    setExperimentTargetPerCondition(3)
    setWashoutHours(0)
    setExperimentAdhered(true)
    setExperimentConfounders('')
    setCalibration('')
    setAdjustment('')
    setDelayDays(1)
    setParentLoopId(undefined)
  }

  function beginTraining() {
    if (!title.trim() || !prediction.trim() || !successCriterion.trim()) return
    const loopId = onBeginTraining({
      confidence,
      context,
      experimentCondition: experimentId.trim() ? experimentCondition : undefined,
      experimentId: experimentId.trim() || undefined,
      experimentRandomized: experimentId.trim() ? experimentRandomized : undefined,
      experimentTargetPerCondition,
      loopId: activeRecord?.predictionEvent ? undefined : activeTrainingId ?? undefined,
      parentLoopId,
      prediction,
      metricName: experimentId.trim() ? metricName.trim() || undefined : undefined,
      metricDirection,
      signal,
      successCriterion,
      title,
      washoutHours,
    })
    setActiveTrainingId(loopId)
    setTrainingStep(2)
  }

  function resumeTraining(record: FeedbackTrainingRecord) {
    setActiveTrainingId(record.id)
    setTitle(record.title)
    setContext(record.context)
    setSignal(record.signal ?? '')
    setPrediction(record.prediction)
    setSuccessCriterion(record.successCriterion ?? '')
    setConfidence(record.confidence)
    setResult(record.result ?? '')
    setOutcome(record.outcome ?? 'partial')
    setCriterionResult(record.criterionResult ?? 'unresolved')
    setCompletionDegree(record.completionDegree ?? 50)
    setEvidenceSource(record.evidenceSource ?? 'observation')
    setDuration(record.durationMinutes === undefined ? '' : String(record.durationMinutes))
    setExperimentCondition(record.experimentCondition ?? 'baseline')
    setExperimentRandomized(record.experimentRandomized ?? true)
    setExperimentId(record.experimentId ?? '')
    setMetricName(record.metricName ?? '')
    setMetricValue(record.metricValue === undefined ? '' : String(record.metricValue))
    setMetricDirection(record.metricDirection ?? 'lower')
    setExperimentTargetPerCondition(record.experimentTargetPerCondition ?? 3)
    setWashoutHours(record.washoutHours ?? 0)
    setExperimentAdhered(record.experimentAdhered ?? true)
    setExperimentConfounders(record.experimentConfounders ?? '')
    setCalibration(record.calibration ?? '')
    setAdjustment(record.adjustment ?? '')
    setParentLoopId(record.parentLoopId)
    setTrainingStep(feedbackTrainingNextStage(record))
    setView('train')
  }

  function repeatTraining(record: FeedbackTrainingRecord) {
    resetTraining()
    setTitle(record.title)
    setSignal(record.signal ?? '')
    setContext(record.context)
    setPrediction(record.adjustment ? `应用“${record.adjustment}”后，我预计：` : '')
    setSuccessCriterion(record.successCriterion ?? '')
    setParentLoopId(record.id)
    setView('train')
  }

  function saveTrainingResult() {
    if (!activeTrainingId || !result.trim()) return
    const parsedDuration = Number(duration)
    const parsedMetric = Number(metricValue)
    onRecordTrainingOutcome(
      activeTrainingId,
      activeRecord?.context ?? context,
      outcome,
      result,
      criterionResult,
      completionDegree,
      evidenceSource,
      Number.isFinite(parsedDuration) && parsedDuration >= 0 ? parsedDuration : undefined,
      metricValue.trim() && Number.isFinite(parsedMetric) ? parsedMetric : undefined,
      experimentId.trim() ? experimentAdhered : undefined,
      experimentId.trim() ? experimentConfounders : undefined,
    )
    setTrainingStep(4)
  }

  function saveCalibration() {
    if (!activeTrainingId || !calibration.trim()) return
    onRecordTrainingCalibration(activeTrainingId, activeRecord?.context ?? context, calibration)
    setTrainingStep(5)
  }

  function saveAdjustment() {
    if (!activeTrainingId || !adjustment.trim()) return
    onRecordTrainingAdjustment(activeTrainingId, activeRecord?.context ?? context, adjustment, delayDays)
    setSelectedRecordId(activeTrainingId)
    setView('history')
  }

  function saveRevision(record: FeedbackTrainingRecord) {
    if (!revisionNote.trim()) return
    onReviseTraining(record.id, record.context, revisionStage, revisionNote)
    setRevisionNote('')
  }

  async function enableReminders() {
    try {
      const granted = await onEnableTrainingReminders()
      setReminderMessage(granted ? '训练提醒已开启' : '系统通知未授权或不可用')
    } catch (error) {
      setReminderMessage(error instanceof Error ? error.message : '训练提醒开启失败')
    }
  }

  function followCoachAction(action: 'continue' | 'settings' | 'start' | 'transfer' | 'verify', recordId?: string) {
    if (action === 'settings') {
      setView('settings')
      return
    }
    if (action === 'verify') {
      setView('review')
      return
    }
    if (action === 'transfer') {
      setView('strategy')
      return
    }
    const record = recordId ? records.find((item) => item.id === recordId) : undefined
    if (action === 'continue' && record) {
      resumeTraining(record)
      return
    }
    resetTraining()
    setView('train')
  }

  function deleteTraining(record: FeedbackTrainingRecord) {
    if (!window.confirm(`确认删除“${record.title}”的完整反馈训练记录？此操作会同步到其他设备。`)) return
    onDeleteTraining(record.id)
    if (activeTrainingId === record.id) resetTraining()
  }

  function openInboxItem(item: FeedbackInboxItem) {
    if (item.source === 'generation') {
      setView('review')
      window.requestAnimationFrame(() => generationPendingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      return
    }
    const record = records.find((candidate) => candidate.id === item.loopId)
    if (!record) return
    if (item.stage === 'verification') {
      setSelectedRecordId(record.id)
      setView('history')
      return
    }
    resumeTraining(record)
  }

  const summaryItems = [
    ['今日训练', trainingSummary.todayCount],
    ['待验证', trainingSummary.pendingCount],
    ['反馈延迟', growth.feedbackLatencyHours === undefined ? '—' : `${growth.feedbackLatencyHours.toFixed(1)}h`],
    ['迁移有效', `${Math.round(growth.northStarRate * 100)}%`],
  ]

  return (
    <DialogPortal>
      <NativeSheet
        className="feedback-center-sheet feedback-training-center-sheet"
        description="预测、行动、结果、校准、调整与延迟验证使用同一条私密证据链。"
        label="反馈训练"
        onClose={onClose}
        title="反馈训练"
        footer={(
          <div className="feedback-center-footer">
            <NativeTextField aria-label="反馈归档密码" autoComplete="new-password" minLength={8} placeholder="归档密码（可选）" type="password" value={archivePassword} onChange={(event) => setArchivePassword(event.target.value)} />
            <NativeButton className="native-action-button" type="button" onClick={() => onExport(archivePassword || undefined)} disabled={!events.length || Boolean(archivePassword && archivePassword.length < 8)}>
              <Download size={16} /><span>导出反馈</span>
            </NativeButton>
            <NativeTextField
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (!file) return
                const mode = window.confirm('是否用归档替换现有反馈？选择“取消”将安全合并并保留现有记录。')
                  ? 'replace'
                  : 'merge'
                void file.text()
                  .then((text) => onImport(text, mode, archivePassword || undefined))
                  .then((result) => setReminderMessage(`已导入 ${result.importedCount} 条，跳过 ${result.skippedCount} 条重复或失效记录`))
                  .catch((error: unknown) => setReminderMessage(error instanceof Error ? error.message : '反馈归档导入失败'))
              }}
            />
            <NativeButton className="native-action-button" type="button" onClick={() => importInputRef.current?.click()}>
              <Upload size={16} /><span>导入反馈</span>
            </NativeButton>
            <NativeButton className="native-action-button danger-text" type="button" onClick={onClear} disabled={!events.length}>
              <Trash2 size={16} /><span>清空反馈</span>
            </NativeButton>
          </div>
        )}
      >
        <NativeSegmentedControl
          className="feedback-center-tabs"
          label="反馈训练区域"
          onChange={setView}
          options={[
            { label: '训练', value: 'train' },
            { label: '收件箱', value: 'review' },
            { label: '历史', value: 'history' },
            { label: '教练', value: 'coach' },
            { label: '策略', value: 'strategy' },
            { label: '能力', value: 'capability' },
            { label: '设置', value: 'settings' },
          ]}
          value={view}
        />

        <section className="feedback-summary-grid" aria-label="反馈训练摘要">
          {summaryItems.map(([label, value]) => <span key={label}><small>{label}</small><strong>{value}</strong></span>)}
        </section>

        {view === 'train' ? (
          <div className="feedback-training-view">
            <section className="feedback-training-workspace">
              <article className="feedback-training-focus-card">
                <header>
                  <span><small>今日微训练 · 一次只改变一个变量</small><strong>{TRAINING_STEP_LABELS[trainingStep]}</strong></span>
                  {activeTrainingId ? <span className="feedback-training-id">已保存草稿</span> : null}
                </header>
                <div className="feedback-training-steps" aria-label="反馈训练步骤">
                  {TRAINING_STEP_LABELS.map((label, index) => (
                    <NativeButton
                      aria-current={index === trainingStep ? 'step' : undefined}
                      className="feedback-training-step"
                      disabled={index > trainingStep || Boolean(activeRecord?.predictionEvent && index < 2)}
                      key={label}
                      type="button"
                      onClick={() => setTrainingStep(index)}
                    >
                      <span>{index + 1}</span>{label}
                    </NativeButton>
                  ))}
                </div>

                {trainingStep === 0 ? (
                  <div className="feedback-training-form">
                    {parentLoopId ? <p className="feedback-training-lineage"><RotateCcw size={15} />正在把上一轮调整带入新训练</p> : null}
                    <span><strong>什么信号让你觉得值得停下来观察？</strong><small>先捕捉触发反馈的时刻，不急着解释原因。</small></span>
                    <div className="feedback-training-field-row">
                      <label><span>场景</span><NativeMenu value={context} onChange={(event) => setContext(event.target.value as FeedbackTrainingContext)}><option value="work">工作</option><option value="learning">学习</option><option value="life">生活</option></NativeMenu></label>
                      <label className="feedback-training-field-grow"><span>这次行动</span><NativeTextField maxLength={160} placeholder="例如：30 分钟完成报告提纲" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
                    </div>
                    <label><span>捕捉到的信号</span><NativeTextArea maxLength={500} placeholder="例如：我发现自己准备直接开始，但还没有写清完成标准" rows={3} value={signal} onChange={(event) => setSignal(event.target.value)} /></label>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button primary" disabled={!settings.enabled || !title.trim() || !signal.trim()} type="button" onClick={() => setTrainingStep(1)}><ArrowRight size={16} /><span>继续写下预测</span></NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 1 ? (
                  <div className="feedback-training-form">
                    <span><strong>行动前，你预计会发生什么？</strong><small>写下可观察结果与置信度，避免事后用新结论覆盖原判断。</small></span>
                    <div className="feedback-training-current-target"><CircleDot size={18} /><span><small>刚才捕捉到</small><strong>{title}</strong><p>{signal}</p></span></div>
                    <label><span>怎样才算达到标准</span><NativeTextArea maxLength={300} placeholder="例如：30 分钟内完成提纲，并明确写出下一步" rows={2} value={successCriterion} onChange={(event) => setSuccessCriterion(event.target.value)} /></label>
                    <label><span>具体预测</span><NativeTextArea maxLength={500} placeholder="写下可观察、可对照的结果" rows={3} value={prediction} onChange={(event) => setPrediction(event.target.value)} /></label>
                    <label><span className="feedback-training-range-label"><span>我有多确定</span><strong>{confidence}%</strong></span><NativeTextField className="feedback-training-range" type="range" min={10} max={100} step={10} value={confidence} onChange={(event) => setConfidence(Number(event.target.value))} /></label>
                    <details>
                      <summary>个人 N-of-1 对照实验（可选）</summary>
                      <div className="feedback-training-field-row">
                        <label className="feedback-training-field-grow"><span>实验名称</span><NativeTextField maxLength={120} placeholder="例如：先写完成标准" value={experimentId} onChange={(event) => setExperimentId(event.target.value)} /></label>
                        <label className="native-toggle"><NativeTextField type="checkbox" checked={experimentRandomized} disabled={!settings.researchModeEnabled} onChange={(event) => setExperimentRandomized(event.target.checked)} /><span>由系统等概率随机分配条件</span></label>
                        <label><span>本轮条件</span><NativeMenu disabled={experimentRandomized && settings.researchModeEnabled} value={experimentCondition} onChange={(event) => setExperimentCondition(event.target.value as FeedbackTrainingExperimentCondition)}><option value="baseline">A · 原方法</option><option value="intervention">B · 新调整</option></NativeMenu></label>
                        <label><span>量化指标</span><NativeTextField maxLength={80} placeholder="例如：用时分钟" value={metricName} onChange={(event) => setMetricName(event.target.value)} /></label>
                        <label><span>更好方向</span><NativeMenu value={metricDirection} onChange={(event) => setMetricDirection(event.target.value as 'higher' | 'lower')}><option value="lower">越低越好</option><option value="higher">越高越好</option></NativeMenu></label>
                        <label><span>每组预注册样本</span><NativeTextField min={3} max={50} type="number" value={experimentTargetPerCondition} onChange={(event) => setExperimentTargetPerCondition(Math.max(3, Math.min(50, Number(event.target.value) || 3)))} /></label>
                        <label><span>洗脱间隔（小时）</span><NativeTextField min={0} max={720} type="number" value={washoutHours} onChange={(event) => setWashoutHours(Math.max(0, Math.min(720, Number(event.target.value) || 0)))} /></label>
                      </div>
                      <small>{settings.researchModeEnabled ? '开始前固定指标方向、样本量和洗脱期；随机分配概率会写入历史。' : '研究模式未开启时只能手动选择条件，结果只作为描述性对照，不宣称因果。'}</small>
                    </details>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button" disabled={Boolean(activeTrainingId)} type="button" onClick={() => setTrainingStep(0)}>上一步</NativeButton><NativeButton className="native-action-button primary" disabled={!settings.enabled || !prediction.trim() || !successCriterion.trim()} type="button" onClick={beginTraining}><Target size={16} /><span>保存标准与预测</span></NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 2 ? (
                  <div className="feedback-training-form">
                    <span><strong>保持目标，先去行动</strong><small>系统不会连续打断；完成或决定停止时，再回来记录事实。</small></span>
                    <div className="feedback-training-current-target"><CircleDot size={18} /><span><small>当前目标</small><strong>{activeRecord?.title ?? title}</strong><p>{activeRecord?.prediction ?? prediction}</p></span></div>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button primary" type="button" onClick={() => setTrainingStep(3)}><CheckCircle2 size={16} /><span>行动结束，记录证据</span></NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 3 ? (
                  <div className="feedback-training-form">
                    <span><strong>实际发生了什么？</strong><small>记录可观察事实，不评价自己的人格。</small></span>
                    <NativeSegmentedControl label="是否达到预先标准" value={criterionResult} onChange={(value) => { setCriterionResult(value); setOutcome(value === 'met' ? 'achieved' : value === 'not-met' ? 'missed' : 'partial') }} options={[{ label: '达到', value: 'met' }, { label: '未达到', value: 'not-met' }, { label: '无法判定', value: 'unresolved' }]} />
                    <label><span className="feedback-training-range-label"><span>完成程度（独立记录）</span><strong>{completionDegree}%</strong></span><NativeTextField className="feedback-training-range" type="range" min={0} max={100} step={5} value={completionDegree} onChange={(event) => setCompletionDegree(Number(event.target.value))} /></label>
                    <label><span>证据来源</span><NativeMenu value={evidenceSource} onChange={(event) => setEvidenceSource(event.target.value as FeedbackTrainingEvidenceSource)}><option value="observation">可观察事实</option><option value="measurement">量化测量</option><option value="artifact">交付物或文件</option><option value="external">外部确认</option><option value="self-report">主观自述</option></NativeMenu></label>
                    <NativeTextArea aria-label="真实结果事实" maxLength={500} placeholder="例如：用了 42 分钟，提纲完成，下一步仍不够清晰" rows={3} value={result} onChange={(event) => setResult(event.target.value)} />
                    <label className="feedback-training-duration"><span>实际用时（分钟，可选）</span><NativeTextField inputMode="decimal" min={0} type="number" value={duration} onChange={(event) => setDuration(event.target.value)} /></label>
                    {experimentId.trim() ? <label className="feedback-training-duration"><span>{metricName.trim() || '实验指标'}（本轮实测值）</span><NativeTextField inputMode="decimal" type="number" value={metricValue} onChange={(event) => setMetricValue(event.target.value)} /></label> : null}
                    {experimentId.trim() ? <><label className="native-toggle"><NativeTextField type="checkbox" checked={experimentAdhered} onChange={(event) => setExperimentAdhered(event.target.checked)} /><span>本轮按预先设定的方法执行</span></label><label><span>混杂因素（可选）</span><NativeTextField maxLength={300} placeholder="例如：睡眠不足、临时中断" value={experimentConfounders} onChange={(event) => setExperimentConfounders(event.target.value)} /></label></> : null}
                    <div className="feedback-training-actions"><NativeButton className="native-action-button" type="button" onClick={() => setTrainingStep(2)}>上一步</NativeButton><NativeButton className="native-action-button primary" disabled={!result.trim() || Boolean(experimentId.trim() && !metricValue.trim())} type="button" onClick={saveTrainingResult}>保存证据并校准</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 4 ? (
                  <div className="feedback-training-form">
                    <span><strong>预测和真实结果之间，最重要的差距是什么？</strong><small>系统保留事实对照，原因由你判断。</small></span>
                    <div className="feedback-training-comparison"><span><small>预测 · {activeRecord?.confidence ?? confidence}%</small><strong>{activeRecord?.prediction ?? prediction}</strong></span><ArrowRight size={18} /><span><small>真实结果 · {activeRecord?.outcome ? FEEDBACK_TRAINING_OUTCOME_LABELS[activeRecord.outcome] : FEEDBACK_TRAINING_OUTCOME_LABELS[outcome]}</small><strong>{activeRecord?.result ?? result}</strong></span></div>
                    <NativeTextArea aria-label="校准发现" maxLength={500} placeholder="例如：我对完成内容判断较准，但低估了澄清下一步所需的时间" rows={3} value={calibration} onChange={(event) => setCalibration(event.target.value)} />
                    <div className="feedback-training-actions"><NativeButton className="native-action-button primary" disabled={!calibration.trim()} type="button" onClick={saveCalibration}>保存校准发现</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 5 ? (
                  <div className="feedback-training-form">
                    <span><strong>把发现迁移成下一次行动</strong><small>只调整一个可控制变量，并在真实场景延迟验证。</small></span>
                    <NativeTextArea aria-label="下一次调整" maxLength={500} placeholder="例如：开始前先写出完成标准，再开始计时" rows={3} value={adjustment} onChange={(event) => setAdjustment(event.target.value)} />
                    <label className="feedback-training-duration"><span>多久后验证</span><NativeMenu value={delayDays} onChange={(event) => setDelayDays(Number(event.target.value))}><option value={1}>明天</option><option value={3}>3 天后</option><option value={7}>7 天后</option><option value={14}>14 天后</option></NativeMenu></label>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button primary" disabled={!adjustment.trim()} type="button" onClick={saveAdjustment}>完成闭环并安排验证</NativeButton></div>
                  </div>
                ) : null}
              </article>

              <aside className="feedback-training-principles">
                <span><Sparkles size={18} /><span><strong>训练原则</strong><small>每轮只保留真正影响下一次行动的信息。</small></span></span>
                <dl><div><dt>短</dt><dd>一次只回答一个问题</dd></div><div><dt>真</dt><dd>先写事实，再解释原因</dd></div><div><dt>可验</dt><dd>调整必须回到行动中验证</dd></div></dl>
                {activeRecord ? <NativeButton className="native-action-button" type="button" onClick={() => { setSelectedRecordId(activeRecord.id); setView('history') }}><History size={15} /><span>查看当前记录</span></NativeButton> : null}
              </aside>
            </section>

            <section className="feedback-center-section">
              <header><span><Activity size={18} /><strong>日常反馈</strong></span><small>不开始完整训练时，也可以留下一次轻量状态</small></header>
              <div className="feedback-check-in-grid">
                {CHECK_IN_DEFINITIONS.map((definition) => {
                  const checkInContext = contextForDefinition(definition.id)
                  const latest = latestCheckIns[checkInContext]
                  const latestOption = definition.options.find((option) => option.value === latest?.value)
                  return (
                    <article className="feedback-check-in-card" key={definition.id}>
                      <span className="feedback-check-in-title">{contextIcon(checkInContext)}<span><strong>{definition.label}</strong><small>{definition.description}</small></span></span>
                      <div className="feedback-option-row" role="group" aria-label={`${definition.label}状态`}>
                        {definition.options.map((option) => <NativeButton aria-pressed={latest?.value === option.value} className={latest?.value === option.value ? 'feedback-option active' : 'feedback-option'} data-tone={option.tone ?? 'neutral'} key={option.value} type="button" onClick={() => onCheckIn(checkInContext, option.value)}>{option.label}</NativeButton>)}
                      </div>
                      {latestOption ? <small className="feedback-training-check-in-copy">{latestOption.description}</small> : null}
                    </article>
                  )
                })}
              </div>
            </section>
          </div>
        ) : null}

        {view === 'history' ? (
          <div className="feedback-history-view">
            <div className="feedback-history-toolbar">
              <NativeSearchField aria-label="搜索反馈训练历史" placeholder="搜索目标、结果或调整" value={historySearch} onValueChange={(value) => { setHistorySearch(value); setHistoryPage(1) }} />
              <NativeMenu aria-label="筛选场景" value={historyContext} onChange={(event) => { setHistoryContext(event.target.value as typeof historyContext); setHistoryPage(1) }}><option value="all">全部场景</option><option value="work">工作</option><option value="learning">学习</option><option value="life">生活</option></NativeMenu>
              <NativeMenu aria-label="筛选状态" value={historyStatus} onChange={(event) => { setHistoryStatus(event.target.value as typeof historyStatus); setHistoryPage(1) }}><option value="all">全部状态</option><option value="recording">进行中</option><option value="calibrating">待校准</option><option value="adjusting">待写调整</option><option value="pending">待验证</option><option value="verified">已验证</option></NativeMenu>
            </div>
            {records.length ? (
              <div className="feedback-history-layout">
                <section className="feedback-history-list" aria-label="反馈训练历史记录">
                  <header><span><strong>训练记录</strong><small>{filteredRecords.length} 条符合条件 · 第 {safeHistoryPage}/{historyPageCount} 页</small></span></header>
                  {filteredRecords.length ? visibleRecords.map((record) => (
                    <NativeButton aria-pressed={selectedRecord?.id === record.id} className="feedback-training-record-button" key={record.id} type="button" onClick={() => setSelectedRecordId(record.id)}>
                      <span><strong>{record.title}</strong><small>{formatFeedbackTime(record.createdAt)} · {FEEDBACK_TRAINING_CONTEXT_LABELS[record.context]}</small><small>{record.predictionEvent ? `信心 ${record.confidence}% → ${trainingResultLabel(record)}` : '来自 Apple Watch · 等待补充预测'}</small></span>
                      <i data-tone={recordStatusTone(record)}>{TRAINING_STATUS_LABELS[record.status]}</i>
                    </NativeButton>
                  )) : <NativeEmptyState description="调整搜索或筛选条件后再试。" icon={<History size={22} />} title="没有匹配的训练记录" />}
                  {historyPageCount > 1 ? <div className="feedback-history-pagination"><NativeButton className="native-action-button" disabled={safeHistoryPage <= 1} type="button" onClick={() => setHistoryPage((page) => Math.max(1, page - 1))}>上一页</NativeButton><span>{safeHistoryPage} / {historyPageCount}</span><NativeButton className="native-action-button" disabled={safeHistoryPage >= historyPageCount} type="button" onClick={() => setHistoryPage((page) => Math.min(historyPageCount, page + 1))}>下一页</NativeButton></div> : null}
                </section>

                {selectedRecord ? (
                  <article className="feedback-history-detail">
                    <header>
                      <span><small>{formatFeedbackTime(selectedRecord.createdAt)} · {FEEDBACK_TRAINING_CONTEXT_LABELS[selectedRecord.context]}</small><strong>{selectedRecord.title}</strong></span>
                      <div><span className="feedback-training-status" data-tone={recordStatusTone(selectedRecord)}>{TRAINING_STATUS_LABELS[selectedRecord.status]}</span><NativeButton className="native-action-button danger-text" type="button" onClick={() => deleteTraining(selectedRecord)}><Trash2 size={14} /><span>删除</span></NativeButton></div>
                    </header>
                    {selectedRecord.events.filter((event) => event.meta?.trainingStage === 'decision').slice(-1).map((decision) => (
                      <section className="feedback-capability-explanation" key={decision.id}><ShieldCheck size={18} /><span><strong>为什么显示这次反馈</strong><p>策略 {String(decision.meta?.policyVersion ?? '旧版本')} · 候选 {String(decision.meta?.candidateActions ?? '未记录')} · 决策 {decision.value} · 原因 {String(decision.meta?.decisionReason ?? '旧记录未保存')}</p></span></section>
                    ))}
                    <div className="feedback-history-events">
                      <span><i>1</i><span><small>捕捉信号</small><strong>{privateAwareText(selectedRecord.signalEvent, selectedRecord.signal, '旧记录未单独保存信号')}</strong></span></span>
                      <span><i>2</i><span><small>成功标准 · {selectedRecord.successCriterion || (selectedRecord.successCriterionRecorded ? '私密内容未保存' : '旧记录未单独保存')} · 信心 {selectedRecord.confidence}%</small><strong>{privateAwareText(selectedRecord.predictionEvent, selectedRecord.prediction, '等待记录行动前预测')}</strong></span></span>
                      <span><i>3</i><span><small>{selectedRecord.outcomeMarkerEvent && !selectedRecord.resultEvent ? 'Apple Watch 结果标记 · 待补充证据' : '真实证据'} · {trainingResultLabel(selectedRecord)}{selectedRecord.durationMinutes === undefined ? '' : ` · ${selectedRecord.durationMinutes} 分钟`}</small><strong>{privateAwareText(selectedRecord.resultEvent, selectedRecord.result, selectedRecord.outcomeMarkerEvent ? '手表只完成了结果标记，请补充一句可观察事实' : '等待记录真实结果')}</strong></span></span>
                      <span><i>4</i><span><small>校准发现</small><strong>{privateAwareText(selectedRecord.calibrationEvent, selectedRecord.calibration, '等待比较预测与真实结果')}</strong></span></span>
                      <span><i>5</i><span><small>迁移调整</small><strong>{privateAwareText(selectedRecord.adjustmentEvent, selectedRecord.adjustment, '等待写下一个可控制的调整')}</strong></span></span>
                      <span data-complete={selectedRecord.status === 'verified'}><i>6</i><span><small>延迟验证 · 已完成 {selectedRecord.verificationEvents.length} 次{selectedRecord.followUpAt && selectedRecord.status === 'pending' ? ` · 下次 ${formatFeedbackTime(selectedRecord.followUpAt)}` : ''}</small><strong>{selectedRecord.verificationEvent ? `${FEEDBACK_TRAINING_VERIFICATION_LABELS[selectedRecord.verificationValue ?? 'skipped']} · ${privateAwareText(selectedRecord.verificationEvent, selectedRecord.verification, '已完成验证')}` : '等待回到真实行动中验证'}</strong></span></span>
                    </div>
                    {selectedRecord.parentLoopId ? <p className="feedback-training-lineage"><RotateCcw size={15} />这次训练承接了上一轮调整</p> : null}
                    <section className="feedback-version-editor">
                      <header><span><GitCompareArrows size={16} /><span><strong>版本与修订</strong><small>新增版本，不覆盖当时的原始判断</small></span></span><small>{selectedVersions.length} 个版本</small></header>
                      <div className="feedback-version-form">
                        <NativeMenu aria-label="选择修订阶段" value={revisionStage} onChange={(event) => { setRevisionStage(event.target.value as FeedbackTrainingRevisionStage); setRevisionNote('') }}><option value="prediction">行动前预测</option><option value="calibration">校准发现</option><option value="adjustment">迁移调整</option></NativeMenu>
                        <NativeTextArea aria-label="修订内容" maxLength={500} placeholder="补充新的理解；原版本会继续保留" rows={2} value={revisionNote} onChange={(event) => setRevisionNote(event.target.value)} />
                        <NativeButton className="native-action-button" disabled={!revisionNote.trim() || settings.sensitiveMode} type="button" onClick={() => saveRevision(selectedRecord)}>保存新版本</NativeButton>
                      </div>
                      {settings.sensitiveMode ? <small className="feedback-version-private"><LockKeyhole size={13} />敏感模式下不保存正文修订</small> : null}
                      {selectedVersions.length ? <div className="feedback-version-list">{selectedVersions.slice(0, 4).map((version) => <span key={version.eventId}><i>v{version.version}</i><span><strong>{version.note || '内容未保存（敏感模式）'}</strong><small>{formatFeedbackTime(version.createdAt)}</small></span></span>)}</div> : <small>这个阶段还没有历史版本。</small>}
                    </section>
                    {selectedRecord.status === 'pending' ? <VerificationEditor record={selectedRecord} onVerify={(value, note) => onVerifyTraining(selectedRecord.id, selectedRecord.context, value, note)} /> : null}
                    <div className="feedback-training-actions">
                      {selectedRecord.status !== 'pending' && selectedRecord.status !== 'verified' ? <NativeButton className="native-action-button primary" type="button" onClick={() => resumeTraining(selectedRecord)}>继续训练</NativeButton> : null}
                      {selectedRecord.adjustment ? <NativeButton className="native-action-button" type="button" onClick={() => repeatTraining(selectedRecord)}><RotateCcw size={15} /><span>把调整带入下一轮</span></NativeButton> : null}
                      {selectedRecord.adjustment ? <NativeButton className="native-action-button" type="button" onClick={() => onSetTrainingStrategy(selectedRecord.id, selectedRecord.context, selectedStrategy?.archived ? 'active' : selectedStrategy ? 'archived' : 'active')}><LibraryBig size={15} /><span>{selectedStrategy?.archived ? '恢复策略' : selectedStrategy ? '归档策略' : '保存为策略'}</span></NativeButton> : null}
                    </div>
                  </article>
                ) : null}
              </div>
            ) : <NativeEmptyState description="完成一次预测、行动、结果、校准和调整后，这里会形成可追踪的证据链。" icon={<History size={22} />} title="还没有反馈训练历史" />}

            {recentEvents.length ? (
              <section className="feedback-center-section">
                <header><span><Activity size={18} /><strong>全部反馈动态</strong></span><small>包括生成评价、学习反馈、日常状态与系统回应</small></header>
                <div className="feedback-timeline">{recentEvents.map((event) => <span key={event.id}><i data-context={event.context}>{contextIcon(event.context)}</i><span><strong>{event.label}</strong><small>{formatFeedbackTime(event.createdAt)} · {event.source === 'system' ? '系统回应' : '主动记录'}</small></span></span>)}</div>
              </section>
            ) : null}
            <section className="feedback-center-section">
              <header><span><Waypoints size={18} /><strong>变化轨迹</strong></span><small>从意图、信号、结果到调整与验证，所有结论都能回到原始事件</small></header>
              {trajectories.length ? (
                <div className="feedback-insight-list">
                  {trajectories.slice(0, 30).map((trajectory) => (
                    <article data-tone={trajectory.status === 'verified' ? 'positive' : trajectory.status === 'open' ? 'warning' : 'neutral'} key={trajectory.id}>
                      <strong>{trajectory.title}</strong>
                      <small>{formatFeedbackTime(trajectory.updatedAt)} · {trajectory.status === 'verified' ? '已验证' : trajectory.status === 'closed' ? '已闭环' : '进行中'} · {trajectory.points.length} 个事实节点</small>
                      <details>
                        <summary>查看完整证据链</summary>
                        <div className="feedback-history-events">
                          {trajectory.points.map((point, index) => (
                            <span key={point.eventId}><i>{index + 1}</i><span><small>{point.stage} · {formatFeedbackTime(point.at)}</small><strong>{point.detail}</strong></span></span>
                          ))}
                        </div>
                      </details>
                    </article>
                  ))}
                </div>
              ) : <NativeEmptyState description="开始一次训练或生成反馈后，系统会自动建立变化轨迹。" icon={<Waypoints size={22} />} title="还没有变化轨迹" />}
            </section>
          </div>
        ) : null}

        {view === 'coach' ? (
          <div className="feedback-coach-view">
            <section className="feedback-coach-hero">
              <span className="feedback-coach-icon"><MessageCircleQuestion size={22} /></span>
              <span><small>当前训练重点 · 第 {currentCurriculum?.week ?? 1} 周</small><strong>{currentCurriculum?.label ?? '建立反馈基线'}</strong><p>{currentCurriculum?.practice ?? '选择一个即将发生的场景，先写预测，再看结果。'}</p></span>
              <NativeButton className="native-action-button primary" type="button" onClick={() => followCoachAction('start')}>开始今日练习</NativeButton>
            </section>
            <section className="feedback-curriculum" aria-label="四周反馈训练课程">
              {curriculum.map((unit) => <article data-status={unit.status} key={unit.id}><span><i>{unit.status === 'completed' ? <CheckCircle2 size={15} /> : unit.week}</i><span><small>第 {unit.week} 周</small><strong>{unit.label}</strong></span></span><p>{unit.description}</p></article>)}
            </section>
            <section className="feedback-center-section">
              <header><span><Sparkles size={18} /><strong>证据型教练</strong></span><small>候选生成、规则批评、事件验证与最终选择相互分离；不能验证时会弃权</small></header>
              <div className="feedback-insight-list"><article data-tone={coachDecision.mode === 'advice' ? 'positive' : 'neutral'}><strong>{coachDecision.mode === 'advice' ? '教练审计已通过' : '教练当前选择不介入'}</strong><small>{coachDecision.audit.generatorVersion} → {coachDecision.audit.criticVersion} → {coachDecision.audit.verifierVersion} · 拒绝 {coachDecision.audit.rejectedCandidateIds.length} 个候选</small></article></div>
              <div className="feedback-coach-insights">
                {settings.coachEnabled && visibleCoachInsights.length ? visibleCoachInsights.map((insight) => (
                  <article key={insight.id}>
                    <header><span><strong>{insight.title}</strong><small>证据置信度 {Math.round(insight.confidence * 100)}%</small></span><NativeButton className="native-action-button" type="button" onClick={() => followCoachAction(insight.action, insight.evidence[0]?.id)}>{insight.action === 'verify' ? '去验证' : insight.action === 'transfer' ? '打开策略库' : insight.action === 'settings' ? '调整设置' : insight.action === 'continue' ? '继续训练' : '开始练习'}</NativeButton></header>
                    <p>{insight.observation}</p>
                    <blockquote>{insight.prompt}</blockquote>
                    {insight.evidence.length ? <details><summary>查看引用的 {insight.evidence.length} 条证据</summary><div>{insight.evidence.map((evidence) => <NativeButton className="feedback-coach-evidence" key={evidence.id} type="button" onClick={() => { setSelectedRecordId(evidence.id); setView('history') }}><span><strong>{evidence.label}</strong><small>{evidence.value}</small></span><ArrowRight size={14} /></NativeButton>)}</div></details> : <small>当前样本不足，先把这条建议当作起点而不是结论。</small>}
                  </article>
                )) : <NativeEmptyState description={settings.coachEnabled ? coachDecision.observation : '教练不会分析或推断你的训练模式；历史、课程与能力指标仍可正常使用。'} icon={<ShieldCheck size={22} />} title={settings.coachEnabled ? '当前保持安静' : '证据型教练已关闭'} />}
              </div>
            </section>
          </div>
        ) : null}

        {view === 'strategy' ? (
          <div className="feedback-strategy-view">
            <section className="feedback-strategy-hero">
              <span><small>北极星指标</small><strong>{Math.round(growth.northStarRate * 100)}%</strong></span>
              <div><strong>30 天内，在新场景再次验证有效的策略比例</strong><p>策略不是收藏夹：只有完成真实复用与延迟验证，才计入迁移。</p></div>
            </section>
            {strategies.length ? <div className="feedback-strategy-list">{strategies.map((strategy) => (
              <article data-archived={strategy.archived} key={strategy.id}>
                <header><span><small>{FEEDBACK_TRAINING_CONTEXT_LABELS[strategy.context]} · {strategy.archived ? '已归档' : '可复用'}</small><strong>{strategy.text}</strong></span><LibraryBig size={18} /></header>
                <p>{strategy.evidence} · 长期保持：{strategy.retentionStatus === 'supported' ? '仍有效' : strategy.retentionStatus === 'mixed' ? '效果减弱' : strategy.retentionStatus === 'failed' ? '后续未保持' : '等待验证'}</p>
                <dl><div><dt>复用</dt><dd>{strategy.usageCount} 次</dd></div><div><dt>迁移验证</dt><dd>{strategy.verifiedTransferCount} 次</dd></div><div><dt>来源</dt><dd>{strategy.sourceRecord.title}</dd></div></dl>
                <div className="feedback-training-actions"><NativeButton className="native-action-button primary" disabled={strategy.archived} type="button" onClick={() => repeatTraining(strategy.sourceRecord)}><RotateCcw size={15} /><span>带入新场景</span></NativeButton><NativeButton className="native-action-button" type="button" onClick={() => onSetTrainingStrategy(strategy.id, strategy.context, strategy.archived ? 'active' : 'archived')}>{strategy.archived ? '恢复' : '归档'}</NativeButton><NativeButton className="feedback-inline-action" type="button" onClick={() => { setSelectedRecordId(strategy.id); setView('history') }}>查看证据<ArrowRight size={14} /></NativeButton></div>
              </article>
            ))}</div> : <NativeEmptyState description="完成延迟验证并确认调整有效后，策略会自动沉淀；也可以在历史记录中主动保存。" icon={<LibraryBig size={22} />} title="还没有经过验证的个人策略" />}
          </div>
        ) : null}

        {view === 'review' ? (
          <div className="feedback-review-view">
            <section className="feedback-growth-metrics" aria-label="反馈闭环指标">
              <span><small>统一待处理</small><strong>{dueInboxItems.length}</strong></span>
              <span><small>闭环完成率</small><strong>{Math.round(platformMetrics.closedLoopRate * 100)}%</strong></span>
              <span><small>调整转化率</small><strong>{Math.round(platformMetrics.actionableRate * 100)}%</strong></span>
              <span><small>验证改善率</small><strong>{Math.round(platformMetrics.verifiedImprovementRate * 100)}%</strong></span>
            </section>
            <section className="feedback-center-section">
              <header><span><Inbox size={18} /><strong>反馈收件箱</strong></span><small>学习、工作、生活与生成反馈在同一处继续，不复制原始数据</small></header>
              {inboxItems.length ? (
                <div className="feedback-pending-list">
                  {inboxItems.slice(0, 30).map((item) => (
                    <article className="feedback-pending-card" key={item.id}>
                      <span>
                        <strong>{item.title}</strong>
                        <small>{item.subtitle}</small>
                        <small className="feedback-follow-up-time"><CalendarClock size={13} />{item.due ? '现在可以处理' : `计划 ${formatFeedbackTime(item.dueAt ?? '')} 验证`}</small>
                      </span>
                      <NativeButton className={item.due ? 'native-action-button primary' : 'native-action-button'} type="button" onClick={() => openInboxItem(item)}>
                        <span>{item.stage === 'outcome' ? '记录结果' : item.stage === 'calibration' ? '完成校准' : item.stage === 'adjustment' ? '写下调整' : item.stage === 'assessment' ? '评价结果' : '去验证'}</span><ArrowRight size={14} />
                      </NativeButton>
                    </article>
                  ))}
                </div>
              ) : <NativeEmptyState description="新的真实结果、待调整事项和到期验证会自动汇总到这里。" icon={<Inbox size={22} />} title="所有反馈都已闭环" />}
            </section>
            <section className="feedback-capability-explanation"><ShieldCheck size={20} /><span><strong>收件箱不是第二套任务系统</strong><p>它完全从不可变反馈事件实时派生；处理原始闭环后会自动消失，离线设备重连也不会制造重复事项。</p></span></section>
            <section className="feedback-review-grid">
              <article className="feedback-review-chart">
                <header><span><small>过去 7 天</small><strong>反馈训练节奏</strong></span></header>
                <div className="feedback-review-bars" aria-label="过去七天反馈训练次数">{dailyCounts.map((item) => <span key={item.key}><i style={{ height: `${Math.max(8, item.count / maxDailyCount * 100)}%` }}></i><small>{item.label}</small><strong>{item.count}</strong></span>)}</div>
                <small>只统计主动开始的训练，不计算连续签到。</small>
              </article>
              <article className="feedback-review-chart">
                <header><span><small>经过验证</small><strong>真正有效的调整</strong></span></header>
                <div className="feedback-effective-list">{records.filter((record) => record.verificationValue === 'effective').slice(0, 4).map((record) => <span key={record.id}><CheckCircle2 size={16} /><span><strong>{record.adjustment}</strong><small>{FEEDBACK_TRAINING_CONTEXT_LABELS[record.context]} · {formatFeedbackTime(record.verificationEvent?.createdAt ?? record.createdAt)}</small></span></span>)}{!records.some((record) => record.verificationValue === 'effective') ? <p>完成一次延迟验证后，这里会沉淀真正有效的调整。</p> : null}</div>
              </article>
            </section>

            <section className="feedback-center-section">
              <header><span><CalendarClock size={18} /><strong>现在需要验证</strong></span><small>{dueTrainingRecords.length ? `${dueTrainingRecords.length} 个调整已经到期` : '当前没有到期的训练调整'}</small></header>
              {dueTrainingRecords.length ? <div className="feedback-pending-list">{dueTrainingRecords.map((record) => <article className="feedback-pending-card" key={record.id}><span><strong>{record.title}</strong><small>{record.adjustment}</small></span><VerificationEditor record={record} onVerify={(value, note) => onVerifyTraining(record.id, record.context, value, note)} /></article>)}</div> : <NativeEmptyState description="完成训练并安排验证后，到期调整会出现在这里。" icon={<CheckCircle2 size={22} />} title="验证已经处理完毕" />}
            </section>

            <section className="feedback-center-section" ref={generationPendingRef}>
              <header><span><CheckCircle2 size={18} /><strong>生成结果待闭环</strong></span><small>{pending.length ? '确认真实结果，系统才知道什么真正有用' : '当前没有待确认事项'}</small></header>
              {pending.length ? <div className="feedback-pending-list">{sortedPending.slice(0, 12).map((loop) => <article className="feedback-pending-card" key={loop.id}><span><strong>{loopTitle(loop)}</strong><small>{formatFeedbackTime(loop.createdAt)} · {loop.assessment ? feedbackOptionLabel(GENERATION_ASSESSMENT_DEFINITION, loop.assessment.value) : '尚未评价结果'}</small><small className="feedback-follow-up-time"><CalendarClock size={13} />{followUpLabel(loop, now)}</small></span><div className="feedback-pending-actions">{loop.assessment ? <NativeTextArea aria-label={`${loopTitle(loop)}的复盘备注`} className="feedback-reflection-note" maxLength={500} placeholder="可选：后来发生了什么，或下一次怎样调整" rows={2} value={reflectionNotes[loop.id] ?? ''} onChange={(event) => setReflectionNotes((current) => ({ ...current, [loop.id]: event.target.value }))} /> : null}<div className="feedback-pending-toolbar">{loop.historyId ? <NativeButton className="native-action-button" type="button" onClick={() => void onOpenHistory(loop)}><History size={15} /><span>查看原结果</span></NativeButton> : null}<div className="feedback-option-row" role="group" aria-label={`${loopTitle(loop)}的后续结果`}>{(loop.assessment ? REFLECTION_DEFINITION : GENERATION_ASSESSMENT_DEFINITION).options.map((option) => <NativeButton className="feedback-option" data-tone={option.tone ?? 'neutral'} key={option.value} type="button" onClick={() => loop.assessment ? onReflect(loop.id, option.value, reflectionNotes[loop.id]) : onAssess(loop.id, option.value)}>{option.label}</NativeButton>)}</div></div></div></article>)}</div> : <NativeEmptyState description="采用、启发或稍后处理的结果会出现在这里。" icon={<CheckCircle2 size={22} />} title="所有生成事项都已闭环" />}
            </section>

            <section className="feedback-center-section">
              <header><span><Sparkles size={18} /><strong>跨记录洞察</strong></span><small>只描述观察到的模式，不替您做决定</small></header>
              <div className="feedback-insight-list">{insights.map((insight) => <article data-tone={insight.tone} key={insight.id}><strong>{insight.title}</strong><small>{insight.detail}</small>{insight.action ? <NativeButton className="feedback-inline-action" type="button" onClick={() => { if (insight.action) onAction({ action: insight.action, context: insight.context, sourceId: `insight:${insight.id}` }) }}><span>{insight.action.label}</span><ArrowRight size={14} /></NativeButton> : null}</article>)}</div>
            </section>
          </div>
        ) : null}

        {view === 'capability' ? (
          <div className="feedback-capability-view">
            <section className="feedback-growth-metrics" aria-label="反馈训练行为指标">
              <span><small>反馈延迟</small><strong>{growth.feedbackLatencyHours === undefined ? '样本不足' : `${growth.feedbackLatencyHours.toFixed(1)} 小时`}</strong></span>
              <span><small>证据完成率</small><strong>{Math.round(growth.resultRate * 100)}%</strong></span>
              <span><small>调整形成率</small><strong>{Math.round(growth.adjustmentRate * 100)}%</strong></span>
              <span><small>策略迁移率</small><strong>{Math.round(growth.transferRate * 100)}%</strong></span>
            </section>
            <section className="feedback-capability-grid">
              {capabilities.map((capability) => <article key={capability.id}><span><strong>{capability.label}</strong><small>{capability.status === 'supported' ? `${capability.sampleCount} 次证据 · 区间 ${Math.round(capability.low * 100)}%–${Math.round(capability.high * 100)}%` : capability.status === 'emerging' ? `${capability.sampleCount} 次证据 · 仍在形成` : `证据不足 · ${capability.sampleCount} 次`}</small></span><strong>{capability.status === 'insufficient' ? '—' : `${Math.round(capability.value * 100)}%`}</strong><NativeProgressBar aria-label={capability.status === 'insufficient' ? `${capability.label}证据不足` : `${capability.label} ${Math.round(capability.value * 100)}%`} value={capability.status === 'insufficient' ? 0 : capability.value} /><p>{capability.detail}</p></article>)}
            </section>
            <section className="feedback-center-section">
              <header><span><GitCompareArrows size={18} /><strong>个人基线与不确定性</strong></span><small>使用 95% 区间；部分有效保持独立类别，不折算成半次成功</small></header>
              <div className="feedback-insight-list">
                <article data-tone="neutral"><strong>明确效果区间</strong><small>{effectInterval.sampleCount < 8 ? `明确有效/无效 ${effectInterval.sampleCount} 次，部分有效 ${effectInterval.partialCount} 次；暂不下确定结论` : `${Math.round(effectInterval.value * 100)}%，95% 区间 ${Math.round(effectInterval.low * 100)}%–${Math.round(effectInterval.high * 100)}%；另有 ${effectInterval.partialCount} 次部分有效未折算`}</small></article>
                <article data-tone={personalBaseline.reliable && personalBaseline.delta > 0 ? 'positive' : 'neutral'}><strong>近期相对个人基线</strong><small>{personalBaseline.reliable ? `${personalBaseline.delta >= 0 ? '+' : ''}${Math.round(personalBaseline.delta * 100)} 个百分点；基线 ${Math.round(personalBaseline.baseline.value * 100)}%，近期 ${Math.round(personalBaseline.recent.value * 100)}%` : `前后阶段各需 5 次验证，目前 ${personalBaseline.baseline.sampleCount}/${personalBaseline.recent.sampleCount}`}</small></article>
              </div>
            </section>
            <section className="feedback-center-section">
              <header><span><LineChart size={18} /><strong>N-of-1 对照实验</strong></span><small>研究模式使用等概率随机分配并记录选择概率；差值为 B 减 A</small></header>
              {experiments.length ? <div className="feedback-insight-list">{experiments.map((experiment) => <article data-tone={experiment.conclusion === 'beneficial' ? 'positive' : 'neutral'} key={experiment.id}><strong>{experiment.id} · {experiment.metricName}（{experiment.metricDirection === 'lower' ? '越低越好' : '越高越好'}）</strong><small>{experiment.baselineCount >= experiment.targetPerCondition && experiment.interventionCount >= experiment.targetPerCondition && experiment.delta !== undefined ? `A ${experiment.baselineMean?.toFixed(2)}，B ${experiment.interventionMean?.toFixed(2)}，差值 ${experiment.delta >= 0 ? '+' : ''}${experiment.delta.toFixed(2)}（95% 区间 ${experiment.confidenceLow?.toFixed(2)}–${experiment.confidenceHigh?.toFixed(2)}）；结论：${experiment.conclusion === 'beneficial' ? '新调整方向获支持' : experiment.conclusion === 'harmful' ? '新调整可能更差' : experiment.conclusion === 'inconclusive' ? '区间仍跨过无差异' : '协议或样本不足'}；随机分配覆盖 ${Math.round(experiment.randomizedRate * 100)}%${experiment.limitations.length ? `；证据限制：${experiment.limitations.join('、')}` : '；协议检查通过'}` : `继续采样：A ${experiment.baselineCount}/${experiment.targetPerCondition}，B ${experiment.interventionCount}/${experiment.targetPerCondition}`}</small></article>)}</div> : <NativeEmptyState description="在训练预测中展开“个人 N-of-1 对照实验”，开启研究模式后由系统随机分配 A 原方法或 B 新调整。" icon={<GitCompareArrows size={22} />} title="还没有对照实验" />}
            </section>
            <section className="feedback-center-section">
              <header><span><CalendarClock size={18} /><strong>长期保持</strong></span><small>分别观察首次、7、30、90 与 180 天验证，不用即时效果代替长期学习</small></header>
              {retention.length ? <div className="feedback-insight-list">{retention.map((point) => <article data-tone={point.sampleCount >= 8 && point.value >= 0.6 ? 'positive' : 'neutral'} key={point.horizonDays}><strong>{point.horizonDays ? `${point.horizonDays} 天验证` : '旧记录或首次验证'}</strong><small>明确有效率 {point.sampleCount ? `${Math.round(point.value * 100)}% · 95% 区间 ${Math.round(point.low * 100)}%–${Math.round(point.high * 100)}%` : '证据不足'}；部分有效 {point.partialCount} 次</small></article>)}</div> : <NativeEmptyState description="完成一次延迟验证后，系统会逐步安排 7、30、90 与 180 天保持检查。" icon={<CalendarClock size={22} />} title="还没有长期保持证据" />}
            </section>
            <section className="feedback-calibration-trend">
              <header><span><TrendingUp size={18} /><span><strong>12 周判断校准</strong><small>只显示有预测与真实结果对照的周；空白代表样本不足</small></span></span></header>
              <div aria-label="最近十二周判断校准趋势">{growth.weeklyCalibration.map((week) => <span key={week.key}><i style={{ height: week.value === undefined ? '4px' : `${Math.max(8, week.value * 100)}%` }} data-empty={week.value === undefined}></i><small>{week.label}</small><strong>{week.value === undefined ? '—' : Math.round(week.value * 100)}</strong></span>)}</div>
            </section>
            <section className="feedback-capability-explanation"><LineChart size={20} /><span><strong>能力不是总分</strong><p>每项能力只使用对应阶段的真实记录计算。数据不足时保持空白，不根据一次结果定义你的能力上限。</p></span></section>
          </div>
        ) : null}

        {view === 'settings' ? (
          <div className="feedback-settings-view">
            <section className="feedback-center-section feedback-privacy-section">
              <header><span><ShieldCheck size={18} /><strong>隐私与节奏</strong></span><small>本机即时保存并同步结构化信号，不保存素材正文、生成正文、文件名、网址或访问凭据</small></header>
              <div className="feedback-settings">
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.enabled} onChange={(event) => onSettingsChange({ enabled: event.target.checked })} /><span>启用反馈层</span></label>
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.promptAfterGeneration} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ promptAfterGeneration: event.target.checked })} /><span>生成后显示轻反馈</span></label>
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.captureSystemNotices} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ captureSystemNotices: event.target.checked })} /><span>保留最近系统回应</span></label>
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.coachEnabled} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ coachEnabled: event.target.checked })} /><span>启用证据型教练</span></label>
                <label><span>教练介入强度</span><NativeMenu value={settings.coachingMode} disabled={!settings.enabled || !settings.coachEnabled} onChange={(event) => onSettingsChange({ coachingMode: event.target.value as FeedbackSettings['coachingMode'] })}><option value="gentle">轻柔 · 仅关键节点</option><option value="balanced">平衡 · 每日一个重点</option><option value="active">积极 · 主动提示模式</option></NativeMenu></label>
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.adaptiveInterventionsEnabled} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ adaptiveInterventionsEnabled: event.target.checked })} /><span>启用最小必要自适应反馈</span></label>
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.fadeOutEnabled} disabled={!settings.enabled || !settings.adaptiveInterventionsEnabled} onChange={(event) => onSettingsChange({ fadeOutEnabled: event.target.checked })} /><span>能力稳定后主动减少反馈</span></label>
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.researchModeEnabled} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ researchModeEnabled: event.target.checked })} /><span>研究模式：允许个人实验随机分配并记录概率</span></label>
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.trainingReminders} disabled={!settings.enabled} onChange={(event) => event.target.checked ? void enableReminders() : onSettingsChange({ trainingReminders: false })} /><span>到期验证系统提醒</span></label>
                <div className="feedback-quiet-hours"><label><span>安静时段开始</span><NativeMenu value={settings.quietHoursStart} disabled={!settings.enabled || !settings.trainingReminders} onChange={(event) => onSettingsChange({ quietHoursStart: Number(event.target.value) })}>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}</NativeMenu></label><label><span>安静时段结束</span><NativeMenu value={settings.quietHoursEnd} disabled={!settings.enabled || !settings.trainingReminders} onChange={(event) => onSettingsChange({ quietHoursEnd: Number(event.target.value) })}>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}</NativeMenu></label></div>
                {reminderMessage ? <small className="feedback-settings-message">{reminderMessage}</small> : null}
                <label className="native-toggle"><NativeTextField type="checkbox" checked={settings.sensitiveMode} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ sensitiveMode: event.target.checked })} /><span>今后的敏感训练：仅保存结构，不保存正文</span></label>
                <label><span>反馈保留时间</span><NativeMenu value={settings.retentionDays} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ retentionDays: Number(event.target.value) })}><option value={0}>长期保留（推荐）</option><option value={30}>30 天</option><option value={90}>90 天</option><option value={180}>180 天</option><option value={365}>1 年</option><option value={1095}>3 年</option></NativeMenu></label>
              </div>
            </section>
            <section className="feedback-center-section">
              <header><span><Waypoints size={18} /><strong>系统反馈覆盖面</strong></span><small>各模块只声明高价值时刻，统一复用捕捉、同步、隐私与验证能力</small></header>
              <div className="feedback-insight-list">
                {FEEDBACK_SURFACE_MANIFESTS.map((manifest) => (
                  <article data-tone="neutral" key={manifest.id}>
                    <strong>{manifest.label}</strong>
                    <small>{manifest.description} · {manifest.moments.length} 个反馈时刻</small>
                  </article>
                ))}
              </div>
            </section>
            <section className="feedback-center-section">
              <header><span><CalendarClock size={18} /><strong>反馈决策</strong></span><small>候选动作始终包含“不反馈”，仅在保守净收益为正时介入</small></header>
              <div className="feedback-insight-list">
                <article data-tone={notificationDecision.chosenAction === 'none' ? 'neutral' : 'positive'}>
                  <strong>{notificationDecision.chosenAction === 'none' ? '当前保持安静' : '当前允许一个最小反馈'}</strong>
                  <small>策略 {notificationDecision.policyVersion} · 置信度 {Math.round(notificationDecision.confidence * 100)}% · {notificationDecision.candidates.find((candidate) => candidate.action === notificationDecision.chosenAction)?.reason}</small>
                </article>
              </div>
            </section>
            <section className="feedback-center-section">
              <header><span><MessageCircleQuestion size={18} /><strong>训练系统也接受反馈</strong></span><small>你的评价会成为可追踪事件，用于降低打扰与改进提示方式</small></header>
              <div className="feedback-check-in-grid">
                <article className="feedback-check-in-card"><span className="feedback-check-in-title"><CalendarClock size={18} /><span><strong>最近的验证提醒</strong><small>时机是否适合你？</small></span></span><div className="feedback-option-row" role="group" aria-label="评价验证提醒"><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('reminder', 'helpful', 'on-time')}>时机正好</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('reminder', 'unhelpful', 'too-early')}>太早</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('reminder', 'unhelpful', 'too-late')}>太晚</NativeButton></div></article>
                <article className="feedback-check-in-card"><span className="feedback-check-in-title"><Sparkles size={18} /><span><strong>最近的教练建议</strong><small>是否帮助你采取下一步？</small></span></span><div className="feedback-option-row" role="group" aria-label="评价教练建议"><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('coach', 'helpful', 'actionable')}>有帮助</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('coach', 'partial', 'too-complex')}>太复杂</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('coach', 'unhelpful', 'not-relevant')}>没帮助</NativeButton></div></article>
              </div>
            </section>
            <section className="feedback-capability-explanation"><ShieldCheck size={20} /><span><strong>你拥有并控制全部训练数据</strong><p>单条删除会跨设备清除原文并阻止离线数据复活；导出包含版本与关联关系，但不包含已删除记录。教练观察只引用可追溯证据，不进行人格判断。</p></span></section>
          </div>
        ) : null}
      </NativeSheet>
    </DialogPortal>
  )
}
