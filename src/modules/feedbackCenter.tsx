import { ConfirmDialog } from './appLazyComponents'
import { downloadBlob } from '../downloadBlob'
import {
  Activity,
  ArrowRight,
  Brain,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  Download,
  GitCompareArrows,
  HeartPulse,
  History,
  LibraryBig,
  LineChart,
  LockKeyhole,
  MessageCircleQuestion,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Waypoints,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import feedbackEmptyGlyph from '../assets/system/file-text.svg'
import '../styles/apple-feedback.css'
import './feedbackPanelStyleLoader'
import {
  CHECK_IN_DEFINITIONS,
  GENERATION_ASSESSMENT_DEFINITION,
  REFLECTION_DEFINITION,
  feedbackTimelineEvents,
  feedbackOptionLabel,
  isFeedbackLoopDue,
  latestFeedbackCheckIns,
  type FeedbackActionRequest,
  type FeedbackActor,
  type FeedbackVerificationStatus,
  type FeedbackContext,
  type FeedbackEvidenceReference,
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
  feedbackCompletedVerificationEvents,
  feedbackTrainingCapabilities,
  feedbackTrainingDailyCounts,
  feedbackExperimentRecommendedSampleSize,
  feedbackTrainingNextStage,
  feedbackTrainingRecords,
  isFeedbackTrainingDue,
  type BeginFeedbackTrainingInput,
  type FeedbackTrainingContext,
  type FeedbackTrainingCriterionResult,
  type FeedbackTrainingEvidenceSource,
  type FeedbackTrainingExperimentCondition,
  type FeedbackTrainingOutcome,
  type FeedbackTrainingOptionalStage,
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
import { feedbackInterventionDecision, type FeedbackInterventionAction } from './feedbackDecisionPolicy'

const FEEDBACK_ACTION_LABELS: Record<FeedbackInterventionAction, string> = {
  adjust: '形成调整',
  calibrate: '校准发现',
  capture: '捕捉信号',
  continue: '继续训练',
  evidence: '记录证据',
  'human-review': '人工复核',
  none: '不介入',
  transfer: '迁移策略',
  verify: '提醒验证',
}

const TRAINING_STAGE_LABELS: Record<FeedbackTrainingOptionalStage, string> = {
  action: '开始行动',
  adjustment: '形成调整',
  calibration: '校准发现',
  criterion: '成功标准',
  evidence: '收集证据',
  prediction: '行动前预测',
  signal: '捕捉信号',
  transfer: '迁移策略',
}
import { feedbackCoachDecision } from './feedbackAICoach'
import { assertFeedbackArchiveFileSize, feedbackArchivePasswordByteLength, isFeedbackArchivePasswordValid } from './feedbackArchiveCrypto'
import { createFeedbackEvidenceRequestGate, feedbackArtifactEvidenceReference } from './feedbackEvidence'
import { behaviorMechanismById, type BehaviorMechanismTrainingDraft } from './behaviorMechanisms'
import {
  FEEDBACK_ALGORITHM_CARD,
  FEEDBACK_DATA_STATEMENT,
  feedbackDecisionStudyReport,
  feedbackLongitudinalOutcomes,
  feedbackResearchExport,
  feedbackValidationProtocols,
} from './feedbackGovernance'
import {
  DialogPortal,
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeSearchField,
  NativeSegmentedControl,
  NativeCheckbox,
  NativeSheet,
  NativeTable,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'

type FeedbackCenterView = 'capability' | 'coach' | 'focus' | 'governance' | 'history' | 'mechanism' | 'more' | 'review' | 'settings' | 'strategy' | 'train' | 'verify' | 'revision'

const FEEDBACK_ADVANCED_VIEWS: readonly FeedbackCenterView[] = ['mechanism', 'coach', 'strategy', 'capability', 'settings', 'governance']
const EMPTY_FEEDBACK_EVENTS: readonly FeedbackEvent[] = Object.freeze([])
const QUICK_CAPTURE_SIGNALS = [
  ['blocked', '卡住'], ['deviation', '出现偏差'], ['surprise', '意外结果'],
  ['opportunity', '发现机会'], ['uncertain', '不确定'], ['external-feedback', '外部反馈'],
] as const
const QUIET_CAPTURE_SIGNALS = new Set(['blocked', 'surprise', 'uncertain'])
// 展示短标题不改变课程身份或训练规则；扩展课程保留其自带标题。
const COURSE_DISPLAY_LABELS: Readonly<Record<string, string>> = Object.freeze({ capture: '建立基线', evidence: '比较预测与结果', calibrate: '可验证调整', transfer: '跨场景复用' })
const BehaviorMechanismExplorer = lazy(async () => {
  const module = await import('./behaviorMechanismExplorer')
  return { default: module.BehaviorMechanismExplorer }
})

export type FeedbackCenterProps = {
  events: readonly FeedbackEvent[]
  insights: readonly FeedbackInsight[]
  onAction: (request: FeedbackActionRequest) => void
  onAssess: (loopId: string, value: string) => void
  onBeginTraining: (input: BeginFeedbackTrainingInput) => string
  onCaptureTrainingSignal: (
    context: FeedbackTrainingContext,
    signalType: 'blocked' | 'deviation' | 'external-feedback' | 'opportunity' | 'surprise' | 'uncertain',
    note?: string,
  ) => string
  onCheckIn: (context: 'learning' | 'life' | 'work', value: string) => void
  onClear: () => void
  onClose: () => void
  onDeleteTraining: (loopId: string) => void
  onExport: (password?: string) => void | Promise<void>
  onImport: (text: string, mode: 'merge' | 'replace', password?: string) => Promise<{ availableCount: number; importedCount: number; skippedCount: number }>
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
    experimentMissingReason?: string,
    experimentViewedEarly?: boolean,
    experimentStoppedReason?: string,
    evidenceReference?: FeedbackEvidenceReference,
  ) => void
  onRecordTrainingStageDisposition: (
    loopId: string,
    context: FeedbackTrainingContext,
    stage: FeedbackTrainingOptionalStage,
    disposition: 'not-applicable' | 'skipped',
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
    prompted?: boolean,
  ) => void
  pending: readonly FeedbackLoop[]
  settings: FeedbackSettings
  summary: FeedbackSummary
}

const FEEDBACK_SOURCE_LABELS: Record<FeedbackActor | 'explicit', string> = {
  ai: '人工智能', expert: '专家', sensor: '传感器', system: '系统', user: '用户', explicit: '用户填写',
}
const VERIFICATION_LABELS: Record<FeedbackVerificationStatus, string> = {
  disputed: '有争议', unverified: '未验证', 'user-confirmed': '用户已确认', verified: '已验证',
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

function recordStatusLabel(record: FeedbackTrainingRecord) {
  if (record.status === 'pending' && feedbackCompletedVerificationEvents(record).length) return '已验证 · 待复验'
  if (record.status === 'verified' && record.verificationValue === 'skipped') return '已结束'
  return TRAINING_STATUS_LABELS[record.status]
}

function trainingResultLabel(record: FeedbackTrainingRecord) {
  return record.outcome ? FEEDBACK_TRAINING_OUTCOME_LABELS[record.outcome] : '尚未记录结果'
}

function privateAwareText(event: FeedbackEvent | undefined, value: string | undefined, empty: string) {
  return value || (event?.meta?.contentWithheld === true ? '内容未保存（敏感模式）' : empty)
}

function FeedbackEmptyState({ title, description }: { title: string; description: string }) {
  return <NativeEmptyState className="feedback-more-empty" title={title} description={description} icon={<img alt="" src={feedbackEmptyGlyph} width={24} height={24} />} />
}

type VerificationEditorProps = {
  backLabel?: string
  onBack?: () => void
  onVerify: (value: FeedbackTrainingVerification, note?: string, prompted?: boolean) => void
  record: FeedbackTrainingRecord
}

function VerificationEditor({ backLabel = '返回今日', onBack, onVerify, record }: VerificationEditorProps) {
  const [note, setNote] = useState('')
  const [independent, setIndependent] = useState(false)
  const due = isFeedbackTrainingDue(record)
  // 无法判定使用独立领域值，不与跳过验证合并。
  const outcomes = ['effective', 'partial', 'ineffective', 'unresolved'] as const
  const extraOutcomes = (Object.entries(FEEDBACK_TRAINING_VERIFICATION_LABELS) as [FeedbackTrainingVerification, string][])
    .filter(([value]) => !outcomes.some((outcome) => outcome === value))

  return (
    <section className="feedback-training-verification-editor feedback-verification-surface" aria-label="调整验证" data-due={due}>
      <header className="feedback-verification-heading">
        <strong>验证这次调整</strong>
        <p>{due
          ? '回到真实行动：上次的调整产生了什么变化？'
          : `已安排在 ${formatFeedbackTime(record.followUpAt ?? record.createdAt)} 确认；到期后才能计入长期效果。`}</p>
      </header>
      <label className="feedback-verification-field">
        <span>调整验证事实</span>
        <NativeTextArea
          aria-label="调整验证事实"
          disabled={!due}
          maxLength={500}
          placeholder={due ? '可选：记录可观察到的变化' : '到期后可填写'}
          rows={1}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {due ? (
        <>
          <NativeCheckbox rootClassName="feedback-verification-independent" checked={independent} onChange={(event) => setIndependent(event.target.checked)} label="我是在没有提醒时主动回来验证" />
          <div className="feedback-verification-actions" role="group" aria-label="调整验证结果">
            {outcomes.map((value) => (
              <NativeButton
                className={`native-action-button${value === 'effective' ? ' primary' : ''}`}
                data-verification={value}
                key={value}
                type="button"
                onClick={() => onVerify(value, note, !independent)}
              >
                {value === 'ineffective' ? '无效' : value === 'unresolved' ? '无法判定' : FEEDBACK_TRAINING_VERIFICATION_LABELS[value]}
              </NativeButton>
            ))}
          </div>
          {extraOutcomes.length || onBack ? (
            <details className="feedback-verification-more">
              <summary>更多验证操作</summary>
              <div className="feedback-verification-actions">
                {extraOutcomes.map(([value, label]) => <NativeButton className="native-action-button" key={value} type="button" onClick={() => onVerify(value, note, !independent)}>{label}</NativeButton>)}
                {onBack ? <NativeButton className="native-action-button" type="button" onClick={onBack}>{backLabel}</NativeButton> : null}
              </div>
            </details>
          ) : null}
        </>
      ) : (
        <>
          <p className="feedback-verification-notice" role="status">等待到期：输入、独立完成勾选和验证结果暂时禁用。</p>
          {onBack ? <div className="feedback-verification-actions"><NativeButton className="native-action-button" type="button" onClick={onBack}>{backLabel}</NativeButton></div> : null}
        </>
      )}
    </section>
  )
}

export function FeedbackCenter({
  events,
  insights,
  onAction,
  onAssess,
  onBeginTraining,
  onCaptureTrainingSignal,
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
  onRecordTrainingStageDisposition,
  onRateTrainingExperience,
  onReflect,
  onReviseTraining,
  onSetTrainingStrategy,
  onSettingsChange,
  onVerifyTraining,
  pending,
  settings,
  summary,
}: FeedbackCenterProps) {
  const [view, setView] = useState<FeedbackCenterView>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('feedback') === 'review'
      ? 'review'
      : 'focus',
  )
  const [pendingDelete, setPendingDelete] = useState<FeedbackTrainingRecord | null>(null)
  const [activeTrainingId, setActiveTrainingId] = useState<string | null>(null)
  // 切换独立分区从顶部开始，输入草稿仍由原状态保存。
  useLayoutEffect(() => { document.querySelector('.feedback-center-sheet > .native-sheet-body')?.scrollTo({ top: 0 }) }, [view])
  const [trainingStep, setTrainingStep] = useState(0)
  const [experimentOpen, setExperimentOpen] = useState(false)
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
  const [evidenceReference, setEvidenceReference] = useState<FeedbackEvidenceReference | undefined>()
  const [evidenceHashing, setEvidenceHashing] = useState(false)
  const [duration, setDuration] = useState('')
  const [experimentCondition, setExperimentCondition] = useState<FeedbackTrainingExperimentCondition>('baseline')
  const [experimentRandomized, setExperimentRandomized] = useState(true)
  const [experimentId, setExperimentId] = useState('')
  const [metricName, setMetricName] = useState('')
  const [mechanismId, setMechanismId] = useState('')
  const [mechanismVersion, setMechanismVersion] = useState('')
  const [metricValue, setMetricValue] = useState('')
  const [metricDirection, setMetricDirection] = useState<'higher' | 'lower'>('lower')
  const [experimentTargetPerCondition, setExperimentTargetPerCondition] = useState(3)
  const [washoutHours, setWashoutHours] = useState(0)
  const [experimentAdhered, setExperimentAdhered] = useState(true)
  const [experimentConfounders, setExperimentConfounders] = useState('')
  const [experimentDataMissing, setExperimentDataMissing] = useState(false)
  const [experimentMissingReason, setExperimentMissingReason] = useState('')
  const [experimentViewedEarly, setExperimentViewedEarly] = useState(false)
  const [experimentStoppedReason, setExperimentStoppedReason] = useState('')
  const [minimumMeaningfulDifference, setMinimumMeaningfulDifference] = useState('1')
  const [expectedStandardDeviation, setExpectedStandardDeviation] = useState('1')
  const [desiredPower, setDesiredPower] = useState(0.8)
  const [autocorrelation, setAutocorrelation] = useState(0)
  const [expectedMissingRate, setExpectedMissingRate] = useState(0.1)
  const [observationWindowHours, setObservationWindowHours] = useState(24)
  const [stopCondition, setStopCondition] = useState('出现明确不利效果、负担不可接受或安全风险时停止')
  const [skippedStages, setSkippedStages] = useState<FeedbackTrainingOptionalStage[]>([])
  const [quickCaptureMessage, setQuickCaptureMessage] = useState('')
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
  const [archiveMessage, setArchiveMessage] = useState('')
  const [archiveImportBusy, setArchiveImportBusy] = useState(false)
  const [archiveExportBusy, setArchiveExportBusy] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [researchSettingsOpen, setResearchSettingsOpen] = useState(true)
  const [pendingArchiveFile, setPendingArchiveFile] = useState<File | null>(null)
  const importInputRef = useRef<HTMLInputElement>(null)
  const generationPendingRef = useRef<HTMLElement>(null)
  const [evidenceHashGate] = useState(createFeedbackEvidenceRequestGate)

  useEffect(() => () => evidenceHashGate.invalidate(), [evidenceHashGate])

  const capabilityEvents = view === 'capability' ? events : EMPTY_FEEDBACK_EVENTS
  const coachEvents = view === 'coach' ? events : EMPTY_FEEDBACK_EVENTS
  const governanceEvents = view === 'governance' ? events : EMPTY_FEEDBACK_EVENTS
  const historyEvents = view === 'history' ? events : EMPTY_FEEDBACK_EVENTS
  const reviewEvents = view === 'review' ? events : EMPTY_FEEDBACK_EVENTS
  const summaryEvents = view === 'focus' ? EMPTY_FEEDBACK_EVENTS : events
  const strategyEvents = view === 'history' || view === 'strategy' || view === 'capability' ? events : EMPTY_FEEDBACK_EVENTS
  const decisionEvents = view === 'focus' || view === 'settings' ? events : EMPTY_FEEDBACK_EVENTS
  const inboxEvents = view === 'focus' || view === 'review' ? events : EMPTY_FEEDBACK_EVENTS
  // Reuse the controller's scheduled summary refresh so form keystrokes do not redo due-state work.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => new Date(), [events, summary, view])
  const records = useMemo(() => feedbackTrainingRecords(events), [events])
  const capabilities = useMemo(() => feedbackTrainingCapabilities(capabilityEvents), [capabilityEvents])
  const effectInterval = useMemo(() => feedbackTrainingEffectInterval(capabilityEvents), [capabilityEvents])
  const experiments = useMemo(() => feedbackTrainingExperiments(capabilityEvents), [capabilityEvents])
  const personalBaseline = useMemo(() => feedbackTrainingPersonalBaseline(capabilityEvents), [capabilityEvents])
  const retention = useMemo(() => feedbackTrainingRetention(capabilityEvents), [capabilityEvents])
  const longitudinal = useMemo(() => feedbackLongitudinalOutcomes(governanceEvents), [governanceEvents])
  const decisionStudy = useMemo(() => feedbackDecisionStudyReport(governanceEvents), [governanceEvents])
  const validationProtocols = useMemo(() => feedbackValidationProtocols(governanceEvents), [governanceEvents])
  const coachDecision = useMemo(() => feedbackCoachDecision(coachEvents), [coachEvents])
  // 中文注释：界面只展示通过批评、证据验证与策略选择的候选，不绕过教练审计链。
  const coachAdviceAvailable = coachDecision.mode === 'advice' && coachDecision.action !== 'none' && coachDecision.confidence >= 0.5
  const visibleCoachInsights = coachAdviceAvailable
    ? [{
        action: coachDecision.action === 'none' ? 'start' : coachDecision.action,
        confidence: coachDecision.confidence,
        evidence: coachDecision.evidence,
        id: 'coach-policy-selection',
        observation: coachDecision.observation,
        prompt: coachDecision.prompt,
        title: coachDecision.title,
      }]
    : []
  const curriculum = useMemo(() => feedbackTrainingCurriculum(coachEvents), [coachEvents])
  const currentCurriculum = curriculum.find((unit) => unit.status === 'current') ?? curriculum.at(-1)
  const growth = useMemo(() => feedbackTrainingGrowth(summaryEvents), [summaryEvents])
  const strategies = useMemo(() => feedbackTrainingStrategies(strategyEvents), [strategyEvents])
  const dailyCounts = useMemo(() => feedbackTrainingDailyCounts(reviewEvents), [reviewEvents])
  const maxDailyCount = Math.max(1, ...dailyCounts.map((item) => item.count))
  const activeRecord = records.find((record) => record.id === activeTrainingId)
  const selectedRecord = records.find((record) => record.id === selectedRecordId) ?? records[0]
  const selectedMechanism = selectedRecord?.mechanismId ? behaviorMechanismById(selectedRecord.mechanismId) : undefined
  const selectedCompletedVerification = selectedRecord ? feedbackCompletedVerificationEvents(selectedRecord).at(-1) : undefined
  const selectedStrategy = selectedRecord ? strategies.find((strategy) => strategy.id === selectedRecord.id) : undefined
  const selectedVersions = selectedRecord ? feedbackTrainingStageVersions(selectedRecord, revisionStage) : []
  const filteredRecords = useMemo(() => {
    const query = historySearch.trim().toLocaleLowerCase('zh-CN')
    return records.filter((record) => {
      const textMatches = !query || [record.title, record.signal, record.prediction, record.result, record.calibration, record.adjustment, record.verification]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('zh-CN')
        .includes(query)
      return textMatches
        && (historyContext === 'all' || record.context === historyContext)
        && (historyStatus === 'all' || record.status === historyStatus)
    })
  }, [historyContext, historySearch, historyStatus, records])
  const historyPageSize = 12
  const historyPageCount = Math.max(1, Math.ceil(filteredRecords.length / historyPageSize))
  const safeHistoryPage = Math.min(historyPage, historyPageCount)
  const visibleRecords = filteredRecords.slice((safeHistoryPage - 1) * historyPageSize, safeHistoryPage * historyPageSize)
  const dueTrainingRecords = useMemo(
    () => records.filter((record) => isFeedbackTrainingDue(record, now)),
    [now, records],
  )
  const recentEvents = useMemo(() => feedbackTimelineEvents(historyEvents), [historyEvents])
  const latestCheckIns = useMemo(() => latestFeedbackCheckIns(events), [events])
  const inboxItems = useMemo(() => feedbackInbox(inboxEvents, now), [inboxEvents, now])
  const trajectories = useMemo(() => feedbackTrajectories(historyEvents), [historyEvents])
  const platformMetrics = useMemo(() => feedbackPlatformMetrics(reviewEvents), [reviewEvents])
  const notificationDecision = useMemo(() => feedbackInterventionDecision(decisionEvents, settings, now, {
    availability: navigator.onLine ? document.visibilityState === 'visible' ? 'available' : 'busy' : 'offline',
    device: 'web',
  }), [decisionEvents, now, settings])
  const recommendedExperimentTarget = feedbackExperimentRecommendedSampleSize({
    autocorrelation,
    desiredPower,
    expectedMissingRate,
    expectedStandardDeviation: Number(expectedStandardDeviation),
    minimumMeaningfulDifference: Number(minimumMeaningfulDifference),
  })
  const sortedPending = useMemo(() => [...pending].sort((left, right) => {
    const dueDelta = Number(isFeedbackLoopDue(right, now)) - Number(isFeedbackLoopDue(left, now))
    if (dueDelta) return dueDelta
    return Date.parse(left.followUpAt ?? left.createdAt) - Date.parse(right.followUpAt ?? right.createdAt)
  }), [now, pending])

  function resetTraining() {
    evidenceHashGate.invalidate()
    setActiveTrainingId(null)
    setTrainingStep(0)
    setExperimentOpen(false)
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
    setEvidenceReference(undefined)
    setEvidenceHashing(false)
    setDuration('')
    setExperimentCondition('baseline')
    setExperimentRandomized(true)
    setExperimentId('')
    setMetricName('')
    setMechanismId('')
    setMechanismVersion('')
    setMetricValue('')
    setMetricDirection('lower')
    setExperimentTargetPerCondition(3)
    setWashoutHours(0)
    setExperimentAdhered(true)
    setExperimentConfounders('')
    setExperimentDataMissing(false)
    setExperimentMissingReason('')
    setExperimentViewedEarly(false)
    setExperimentStoppedReason('')
    setMinimumMeaningfulDifference('1')
    setExpectedStandardDeviation('1')
    setDesiredPower(0.8)
    setAutocorrelation(0)
    setExpectedMissingRate(0.1)
    setObservationWindowHours(24)
    setStopCondition('出现明确不利效果、负担不可接受或安全风险时停止')
    setSkippedStages([])
    setCalibration('')
    setAdjustment('')
    setDelayDays(1)
    setParentLoopId(undefined)
  }

  function beginTraining(additionalSkipped: FeedbackTrainingOptionalStage[] = []) {
    const normalizedSkipped = [...new Set([...skippedStages, ...additionalSkipped])]
    if (!title.trim() || (!normalizedSkipped.includes('prediction') && !prediction.trim())
      || (!normalizedSkipped.includes('criterion') && !successCriterion.trim())) return
    const loopId = onBeginTraining({
      confidence,
      context,
      autocorrelation,
      experimentCondition: experimentId.trim() ? experimentCondition : undefined,
      experimentId: experimentId.trim() || undefined,
      experimentRandomized: experimentId.trim() ? experimentRandomized : undefined,
      experimentTargetPerCondition: experimentId.trim()
        ? Math.max(experimentTargetPerCondition, recommendedExperimentTarget)
        : undefined,
      expectedMissingRate,
      expectedStandardDeviation: Number(expectedStandardDeviation),
      desiredPower,
      loopId: activeRecord?.predictionEvent ? undefined : activeTrainingId ?? undefined,
      parentLoopId,
      prediction,
      metricName: experimentId.trim() ? metricName.trim() || undefined : undefined,
      mechanismId: mechanismId || undefined,
      mechanismVersion: mechanismVersion || undefined,
      metricDirection,
      minimumMeaningfulDifference: Number(minimumMeaningfulDifference),
      observationWindowHours,
      signal,
      skippedStages: normalizedSkipped,
      successCriterion,
      stopCondition,
      title,
      washoutHours,
    })
    setActiveTrainingId(loopId)
    setSkippedStages(normalizedSkipped)
    setExperimentOpen(false)
    setTrainingStep(2)
  }

  function resumeTraining(record: FeedbackTrainingRecord) {
    evidenceHashGate.invalidate()
    setEvidenceHashing(false)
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
    setEvidenceReference(record.resultEvent?.envelope?.evidenceReferences.find((reference) => reference.kind === 'artifact'))
    setDuration(record.durationMinutes === undefined ? '' : String(record.durationMinutes))
    setExperimentCondition(record.experimentCondition ?? 'baseline')
    setExperimentRandomized(record.experimentRandomized ?? true)
    setExperimentId(record.experimentId ?? '')
    setMetricName(record.metricName ?? '')
    setMechanismId(record.mechanismId ?? '')
    setMechanismVersion(record.mechanismVersion ?? '')
    setMetricValue(record.metricValue === undefined ? '' : String(record.metricValue))
    setMetricDirection(record.metricDirection ?? 'lower')
    setExperimentTargetPerCondition(record.experimentTargetPerCondition ?? 3)
    setWashoutHours(record.washoutHours ?? 0)
    setExperimentAdhered(record.experimentAdhered ?? true)
    setExperimentConfounders(record.experimentConfounders ?? '')
    setExperimentMissingReason(record.experimentMissingReason ?? '')
    setExperimentViewedEarly(record.experimentViewedEarly ?? false)
    setExperimentStoppedReason(record.experimentStoppedReason ?? '')
    setMinimumMeaningfulDifference(record.minimumMeaningfulDifference === undefined ? '1' : String(record.minimumMeaningfulDifference))
    setExpectedStandardDeviation(record.expectedStandardDeviation === undefined ? '1' : String(record.expectedStandardDeviation))
    setDesiredPower(record.desiredPower ?? 0.8)
    setAutocorrelation(record.autocorrelation ?? 0)
    setExpectedMissingRate(record.expectedMissingRate ?? 0.1)
    setObservationWindowHours(record.observationWindowHours ?? 24)
    setStopCondition(record.stopCondition ?? '出现明确不利效果、负担不可接受或安全风险时停止')
    setSkippedStages(record.skippedStages)
    setCalibration(record.calibration ?? '')
    setAdjustment(record.adjustment ?? '')
    setParentLoopId(record.parentLoopId)
    setExperimentOpen(false)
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
    setMechanismId(record.mechanismId ?? '')
    setMechanismVersion(record.mechanismVersion ?? '')
    setParentLoopId(record.id)
    setView('train')
  }

  function useMechanismDraft(draft: BehaviorMechanismTrainingDraft) {
    resetTraining()
    setTitle(draft.title)
    setContext(draft.context)
    setSignal(draft.signal)
    setPrediction(draft.prediction)
    setSuccessCriterion(draft.successCriterion)
    setConfidence(draft.confidence)
    setStopCondition(draft.stopCondition)
    setMechanismId(draft.mechanismId)
    setMechanismVersion(draft.mechanismVersion)
    setView('train')
  }

  function saveTrainingResult() {
    if (!activeTrainingId || !result.trim()) return
    const parsedDuration = duration.trim() ? Number(duration) : undefined
    const parsedMetric = Number(metricValue)
    onRecordTrainingOutcome(
      activeTrainingId,
      activeRecord?.context ?? context,
      outcome,
      result,
      criterionResult,
      completionDegree,
      evidenceSource,
      parsedDuration !== undefined && Number.isFinite(parsedDuration) && parsedDuration >= 0 ? parsedDuration : undefined,
      !experimentDataMissing && metricValue.trim() && Number.isFinite(parsedMetric) ? parsedMetric : undefined,
      experimentId.trim() ? experimentAdhered : undefined,
      experimentId.trim() ? experimentConfounders : undefined,
      experimentId.trim() && experimentDataMissing ? experimentMissingReason : undefined,
      experimentId.trim() ? experimentViewedEarly : undefined,
      experimentId.trim() ? experimentStoppedReason : undefined,
      evidenceReference,
    )
    setTrainingStep(4)
  }

  function saveCalibration() {
    if (!activeTrainingId || !calibration.trim()) return
    onRecordTrainingCalibration(activeTrainingId, activeRecord?.context ?? context, calibration)
    setTrainingStep(5)
  }

  async function captureArtifactEvidence(file?: File) {
    const requestId = evidenceHashGate.begin()
    if (!file) {
      setEvidenceReference(undefined)
      setEvidenceHashing(false)
      return
    }
    setEvidenceHashing(true)
    try {
      const reference = await feedbackArtifactEvidenceReference(file)
      if (evidenceHashGate.isCurrent(requestId)) setEvidenceReference(reference)
    } catch (error) {
      if (evidenceHashGate.isCurrent(requestId)) {
        setEvidenceReference(undefined)
        setReminderMessage(error instanceof Error ? error.message : '无法读取这份证据文件，请重新选择')
      }
    } finally {
      if (evidenceHashGate.isCurrent(requestId)) setEvidenceHashing(false)
    }
  }

  async function exportArchive() {
    if (!events.length || !archivePasswordValid || archiveExportBusy) return
    // 等待真实下载准备完成；失败就地回显，避免重复导出或与清空操作交错。
    setArchiveExportBusy(true)
    setArchiveMessage('')
    try {
      await onExport(archivePassword || undefined)
      setArchiveMessage('反馈归档已导出')
    } catch (error) {
      setArchiveMessage(`反馈归档导出失败：${error instanceof Error ? error.message : '请稍后重试'}`)
    } finally {
      setArchiveExportBusy(false)
    }
  }

  async function importPendingArchive(mode: 'merge' | 'replace') {
    if (!pendingArchiveFile || archiveImportBusy || !archivePasswordValid) return
    // 归档反馈留在当前操作层，避免错误被父面板遮住而无法更正密码。
    setArchiveMessage('')
    setArchiveImportBusy(true)
    try {
      assertFeedbackArchiveFileSize(pendingArchiveFile)
      const result = await onImport(await pendingArchiveFile.text(), mode, archivePassword || undefined)
      setArchiveMessage(mode === 'replace'
        ? `归档替换完成：当前 ${result.availableCount} 条有效记录`
        : `归档合并完成：新增 ${result.importedCount} 条，当前 ${result.availableCount} 条有效记录，跳过 ${result.skippedCount} 条重复、已删除或过期记录`)
      setPendingArchiveFile(null)
    } catch (error) {
      setArchiveMessage(error instanceof Error ? error.message : '反馈归档导入失败')
    } finally {
      setArchiveImportBusy(false)
    }
  }

  function saveAdjustment() {
    if (!activeTrainingId || !adjustment.trim()) return
    onRecordTrainingAdjustment(activeTrainingId, activeRecord?.context ?? context, adjustment, delayDays)
    setSelectedRecordId(activeTrainingId)
    setView('history')
  }

  function recordStageDisposition(stage: FeedbackTrainingOptionalStage, disposition: 'not-applicable' | 'skipped', nextStep?: number) {
    if (activeTrainingId) onRecordTrainingStageDisposition(activeTrainingId, activeRecord?.context ?? context, stage, disposition)
    setSkippedStages((current) => current.includes(stage) ? current : [...current, stage])
    if (nextStep === undefined) {
      resetTraining()
      setView('focus')
    } else setTrainingStep(nextStep)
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
    setPendingDelete(null)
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
      setView('verify')
      return
    }
    resumeTraining(record)
  }

  function exportResearchData() {
    const blob = new Blob([JSON.stringify(feedbackResearchExport(events), null, 2)], { type: 'application/json' })
    downloadBlob(blob, `feedback-research-${new Date().toISOString().slice(0, 10)}.json`)
  }


  const focusQuiet = !notificationDecision.next || notificationDecision.chosenAction === 'none'
  const focusMetrics = (
    <section className="feedback-growth-metrics feedback-focus-metrics" aria-label="当前反馈状态">
      <span><small>进行中的闭环</small><strong>{records.filter((record) => record.status !== 'verified').length}</strong></span>
      <span><small>等待验证</small><strong>{records.filter((record) => record.status === 'pending').length}</strong></span>
      <span><small>最近确认有效</small><strong>{records.filter((record) => feedbackCompletedVerificationEvents(record).at(-1)?.value === 'effective').length}</strong></span>
    </section>
  )
  function quickCaptureButton([value, label]: typeof QUICK_CAPTURE_SIGNALS[number]) {
    return <NativeButton className="feedback-option" data-signal={value} key={value} type="button" onClick={() => {
      const loopId = onCaptureTrainingSignal(context, value)
      setQuickCaptureMessage(`${label}已保存，可稍后补充`)
      setSelectedRecordId(loopId)
    }}>{label}</NativeButton>
  }

  const historyFilters = (
    <div className="feedback-history-toolbar">
      <label><span>搜索反馈训练历史</span><NativeSearchField aria-label="搜索反馈训练历史" placeholder="搜索目标、结果或调整" value={historySearch} onValueChange={(value) => { setHistorySearch(value); setHistoryPage(1) }} /></label>
      <label><span>筛选场景</span><NativeMenu aria-label="筛选场景" value={historyContext} onChange={(event) => { setHistoryContext(event.target.value as typeof historyContext); setHistoryPage(1) }}><option value="all">全部场景</option><option value="work">工作</option><option value="learning">学习</option><option value="life">生活</option></NativeMenu></label>
      <label><span>筛选状态</span><NativeMenu aria-label="筛选状态" value={historyStatus} onChange={(event) => { setHistoryStatus(event.target.value as typeof historyStatus); setHistoryPage(1) }}><option value="all">全部状态</option><option value="recording">进行中</option><option value="calibrating">待校准</option><option value="adjusting">待写调整</option><option value="pending">待验证</option><option value="verified">已验证</option></NativeMenu></label>
    </div>
  )

  const archivePasswordBytes = feedbackArchivePasswordByteLength(archivePassword)
  const archivePasswordValid = !archivePassword || isFeedbackArchivePasswordValid(archivePassword)

  return (
    <>
    {pendingDelete ? <Suspense fallback={null}>
      <ConfirmDialog eyebrow="确认操作" title="删除反馈训练记录" description={`将删除“${pendingDelete.title}”的完整训练记录，此操作会同步到其他设备。`} confirmText="确认删除" danger
        onCancel={() => setPendingDelete(null)} onConfirm={() => deleteTraining(pendingDelete)} />
    </Suspense> : null}
    <DialogPortal>
      <NativeSheet
        className="feedback-center-sheet feedback-training-center-sheet"
        label="反馈训练"
        onClose={onClose}
        overlayClassName={`feedback-center-overlay${pendingArchiveFile ? ' feedback-center-suspended' : ''}`}
        title="反馈训练"
      >
        <NativeSegmentedControl
          className="feedback-center-tabs"
          label="反馈训练区域"
          onChange={setView}
          options={[
            { label: '今日', value: 'focus' },
            { label: '训练', value: 'train' },
            { label: '收件箱', value: 'review' },
            { label: '历史', value: 'history' },
            { label: '更多', value: 'more' },
          ]}
          value={view === 'verify' ? 'review' : view === 'revision' ? 'history' : FEEDBACK_ADVANCED_VIEWS.includes(view) ? 'more' : view}
        />

        {view === 'more' || FEEDBACK_ADVANCED_VIEWS.includes(view) ? (
          <nav className="feedback-advanced-navigation" aria-label="反馈高级功能">
            {([
              ['mechanism', '机制', '匹配透明且可验证的影响方法'],
              ['coach', '教练', '训练课程与证据建议'],
              ['strategy', '策略', '复用已经验证的调整'],
              ['capability', '能力', '查看证据与不确定性'],
              ['settings', '设置', '隐私、提醒和数据管理'],
              ['governance', '治理', '研究边界与协议状态'],
            ] as const).map(([value, label, description]) => (
              <NativeButton aria-label={`${label} ${description}`} aria-pressed={view === value} className="feedback-advanced-navigation-item" key={value} type="button" onClick={() => setView(value)}>
                <span>{label}</span>
              </NativeButton>
            ))}
          </nav>
        ) : null}

        {view === 'focus' ? (
          <div className={`feedback-training-view${focusQuiet ? ' feedback-focus-quiet' : ''}`}>
            <section className="feedback-training-workspace">
              <article className="feedback-training-focus-card">
                <header><span><strong>今天最值得处理的一件事</strong><small>{focusQuiet
                  ? '今天没有必要反馈，可以继续行动'
                  : notificationDecision.next?.title}</small></span></header>
                {focusQuiet
                  ? <p className="feedback-focus-notice">系统保持安静：当前证据不足以证明提醒带来的帮助大于打扰，因此不会主动介入。</p>
                  : <><p>{notificationDecision.candidates.find((candidate) => candidate.action === notificationDecision.chosenAction)?.reason}</p><NativeButton className="native-action-button primary feedback-focus-action" type="button" onClick={() => openInboxItem(notificationDecision.next as FeedbackInboxItem)}>处理这一件事</NativeButton></>}
              </article>
              <aside className="feedback-training-principles">
                <span><span><strong>三秒捕捉</strong>{!focusQuiet ? <small>选择场景后只点一个信号，详细内容稍后补充。</small> : null}</span></span>
                <label><span>场景</span><NativeMenu aria-label="快速捕捉场景" value={context} onChange={(event) => setContext(event.target.value as FeedbackTrainingContext)}><option value="work">工作</option><option value="learning">学习</option><option value="life">生活</option></NativeMenu></label>
                <div className="feedback-option-row" role="group" aria-label="快速捕捉信号">
                  {QUICK_CAPTURE_SIGNALS.filter(([value]) => !focusQuiet || QUIET_CAPTURE_SIGNALS.has(value)).map(quickCaptureButton)}
                </div>
                {quickCaptureMessage ? <small className="feedback-settings-message" role="status">{quickCaptureMessage}</small> : null}
              </aside>
            </section>
            {focusQuiet ? <details className="feedback-focus-more"><summary>更多信号与状态</summary><div className="feedback-option-row" role="group" aria-label="其他捕捉信号">{QUICK_CAPTURE_SIGNALS.filter(([value]) => !QUIET_CAPTURE_SIGNALS.has(value)).map(quickCaptureButton)}</div>{focusMetrics}</details> : focusMetrics}
          </div>
        ) : null}

        {view === 'more' ? <NativeEmptyState className="feedback-more-empty" description="教练、策略、能力、设置和治理属于低频功能；从上方选择需要查看的区域。" icon={<svg aria-hidden="true" className="workspace-design-glyph" width={24} height={24} style={{ '--workspace-glyph': `url("${feedbackEmptyGlyph}")` } as CSSProperties} />} title="更多反馈功能" /> : null}

        {view === 'mechanism' ? (
          <Suspense fallback={<NativeEmptyState description="首次打开时加载机制库界面。" icon={<LibraryBig size={22} />} title="正在加载行为机制库" />}>
            <BehaviorMechanismExplorer onUseDraft={useMechanismDraft} />
          </Suspense>
        ) : null}

        {view === 'train' ? (
          <div className="feedback-training-view" data-training-step={trainingStep} data-experiment-open={experimentOpen || undefined}>
            <section className="feedback-training-workspace">
              <article className="feedback-training-focus-card">
                <div className="feedback-training-steps" aria-label="反馈训练步骤">
                  {TRAINING_STEP_LABELS.map((label, index) => (
                    <NativeButton
                      aria-current={index === trainingStep ? 'step' : undefined}
                      className="feedback-training-step"
                      disabled={index > trainingStep || Boolean(activeRecord?.predictionEvent && index < 2)}
                      key={label}
                      type="button"
                      onClick={() => { setExperimentOpen(false); setTrainingStep(index) }}
                    >
                      <span>{index < trainingStep ? '✓' : index + 1}</span>{label}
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
                    <label><span>捕捉到的信号</span><NativeTextArea aria-label="捕捉到的信号" maxLength={500} placeholder="例如：我发现自己准备直接开始，但还没有写清完成标准" rows={1} value={signal} onChange={(event) => setSignal(event.target.value)} /></label>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button" disabled={!settings.enabled || !title.trim()} type="button" onClick={() => { setSkippedStages((current) => [...new Set([...current, 'signal' as const])]); setTrainingStep(1) }}>信号不适用</NativeButton><NativeButton className="native-action-button primary" disabled={!settings.enabled || !title.trim() || !signal.trim()} type="button" onClick={() => setTrainingStep(1)}>继续写下预测</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 1 ? (
                  <div className="feedback-training-form">
                    <div className="feedback-training-prediction-fields">
                    <span><strong>行动前，你预计会发生什么？</strong><small>写下可观察结果与置信度。</small></span>
                    <label><span>怎样才算达到标准</span><NativeTextArea aria-label="怎样才算达到标准" maxLength={300} placeholder="例如：30 分钟内完成提纲，并明确写出下一步" rows={1} value={successCriterion} onChange={(event) => setSuccessCriterion(event.target.value)} /></label>
                    <label><span>具体预测</span><NativeTextArea aria-label="具体预测" maxLength={500} placeholder="写下可观察、可对照的结果" rows={1} value={prediction} onChange={(event) => setPrediction(event.target.value)} /></label>
                    {/* 数字字段保留机制草稿的 5% 粒度，并以原始值保存预测置信度。 */}
                    <label><span>我有多确定</span><NativeTextField fieldClassName="feedback-percentage-field" style={{ width: `calc(${String(confidence).length}ch + 8px)` }} min={10} max={100} step={5} type="number" trailing="%" value={confidence} onChange={(event) => setConfidence(Math.max(10, Math.min(100, Number(event.target.value) || 10)))} /></label>
                    </div>
                    <details className="feedback-experiment-editor" open={experimentOpen} onToggle={(event) => setExperimentOpen(event.currentTarget.open)}>
                      <summary>个人 N-of-1 对照实验（可选）</summary>
                      <div className="feedback-experiment-content">
                      <p className="feedback-experiment-description">开始前固定指标方向、样本量和洗脱期。</p>
                      <div className="feedback-training-field-row feedback-experiment-fields">
                        <label className="feedback-training-field-grow"><span>实验名称</span><NativeTextField maxLength={120} placeholder="例如：先写完成标准" value={experimentId} onChange={(event) => setExperimentId(event.target.value)} /></label>
                        <label><span>本轮条件</span><NativeMenu disabled={experimentRandomized && settings.researchModeEnabled} value={experimentCondition} onChange={(event) => setExperimentCondition(event.target.value as FeedbackTrainingExperimentCondition)}><option value="baseline">A · 原方法</option><option value="intervention">B · 新调整</option></NativeMenu></label>
                        <label><span>量化指标</span><NativeTextField maxLength={80} placeholder="例如：用时分钟" value={metricName} onChange={(event) => setMetricName(event.target.value)} /></label>
                        <label><span>更好方向</span><NativeMenu value={metricDirection} onChange={(event) => setMetricDirection(event.target.value as 'higher' | 'lower')}><option value="lower">越低越好</option><option value="higher">越高越好</option></NativeMenu></label>
                        <label><span title={`动态建议：${recommendedExperimentTarget}`}>每组预注册样本</span><NativeTextField min={3} max={200} type="number" value={experimentTargetPerCondition} onChange={(event) => setExperimentTargetPerCondition(Math.max(3, Math.min(200, Number(event.target.value) || 3)))} /></label>
                        <label><span>最小有意义变化</span><NativeTextField inputMode="decimal" min={0.0001} type="number" value={minimumMeaningfulDifference} onChange={(event) => setMinimumMeaningfulDifference(event.target.value)} /></label>
                        <label><span>预计标准差</span><NativeTextField inputMode="decimal" min={0.0001} type="number" value={expectedStandardDeviation} onChange={(event) => setExpectedStandardDeviation(event.target.value)} /></label>
                        <label><span>统计把握度</span><NativeMenu value={desiredPower} onChange={(event) => setDesiredPower(Number(event.target.value))}><option value={0.8}>80%</option><option value={0.9}>90%</option><option value={0.95}>95%</option></NativeMenu></label>
                        <label><span>预计自相关</span><NativeTextField inputMode="decimal" max={0.8} min={-0.5} step={0.05} type="number" value={autocorrelation} onChange={(event) => setAutocorrelation(Math.max(-0.5, Math.min(0.8, Number(event.target.value) || 0)))} /></label>
                        <label><span>预计缺失率</span><NativeTextField fieldClassName="feedback-percentage-field" style={{ width: `calc(${String(Math.round(expectedMissingRate * 100)).length}ch + 8px)` }} inputMode="decimal" max={50} min={0} step={5} type="number" trailing="%" value={Math.round(expectedMissingRate * 100)} onChange={(event) => setExpectedMissingRate(Math.max(0, Math.min(0.5, (Number(event.target.value) || 0) / 100)))} /></label>
                        <label><span>观察窗口（小时）</span><NativeTextField max={8760} min={1} type="number" value={observationWindowHours} onChange={(event) => setObservationWindowHours(Math.max(1, Math.min(8760, Number(event.target.value) || 24)))} /></label>
                        <label><span>洗脱间隔（小时）</span><NativeTextField min={0} max={720} type="number" value={washoutHours} onChange={(event) => setWashoutHours(Math.max(0, Math.min(720, Number(event.target.value) || 0)))} /></label>
                        <label className="feedback-training-field-grow"><span>中止条件</span><NativeTextField maxLength={300} value={stopCondition} onChange={(event) => setStopCondition(event.target.value)} /></label>
                      </div>
                      <NativeCheckbox rootClassName="native-toggle feedback-experiment-randomization" checked={experimentRandomized} disabled={!settings.researchModeEnabled} onChange={(event) => setExperimentRandomized(event.target.checked)} label="由系统等概率随机分配条件" />
                      {!settings.researchModeEnabled ? <small className="feedback-experiment-availability">仅研究模式开启时可用</small> : null}
                      <p className="feedback-focus-notice">{settings.researchModeEnabled ? '开始前固定指标方向、样本量和洗脱期；随机分配概率会写入历史。' : '研究模式未开启时只能手动选择条件，结果只作为描述性对照，不宣称因果。'}</p>
                      <div className="feedback-training-actions"><NativeButton className="native-action-button" type="button" onClick={() => setExperimentOpen(false)}>返回预测</NativeButton><NativeButton className="native-action-button primary" disabled={!settings.enabled || !prediction.trim() || !successCriterion.trim()} type="button" onClick={() => beginTraining()}>保存标准与预测</NativeButton></div>
                      </div>
                    </details>
                    <div className="feedback-training-actions feedback-training-prediction-fields"><NativeButton className="native-action-button" disabled={Boolean(activeTrainingId)} type="button" onClick={() => setTrainingStep(0)}>上一步</NativeButton><NativeButton className="native-action-button" disabled={!settings.enabled || !title.trim()} type="button" onClick={() => beginTraining(['criterion', 'prediction'])}>预测不适用，继续行动</NativeButton><NativeButton className="native-action-button primary" disabled={!settings.enabled || !prediction.trim() || !successCriterion.trim()} type="button" onClick={() => beginTraining()}>保存标准与预测</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 2 ? (
                  <div className="feedback-training-form">
                    <span><strong>保持目标，先去行动</strong><small>完成或决定停止时，再回来记录事实。</small></span>
                    <div className="feedback-training-current-target"><span><strong>当前目标</strong><small>{activeRecord?.title ?? title}</small></span><p>预测：{activeRecord?.prediction ?? prediction}</p></div>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button" type="button" onClick={() => setView('focus')}>暂停，稍后继续</NativeButton><NativeButton className="native-action-button" type="button" onClick={() => recordStageDisposition('action', 'not-applicable', 3)}>行动不适用</NativeButton><NativeButton className="native-action-button primary" type="button" onClick={() => setTrainingStep(3)}>行动结束，记录证据</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 3 ? (
                  <div className="feedback-training-form">
                    <span><strong>实际发生了什么？</strong><small>记录可观察事实，不评价自己的人格。</small></span>
                    <NativeSegmentedControl className="feedback-evidence-outcomes" label="是否达到预先标准" value={criterionResult} onChange={(value) => { setCriterionResult(value); setOutcome(value === 'met' ? 'achieved' : value === 'not-met' ? 'missed' : 'partial') }} options={[{ label: '达到', value: 'met' }, { label: '未达到', value: 'not-met' }, { label: '无法判定', value: 'unresolved' }]} />
                    <div className="feedback-training-field-row">
                    <label><span>完成程度（独立记录）</span><NativeTextField fieldClassName="feedback-percentage-field" style={{ width: `calc(${String(completionDegree).length}ch + 8px)` }} min={0} max={100} step={5} type="number" trailing="%" value={completionDegree} onChange={(event) => setCompletionDegree(Math.max(0, Math.min(100, Number(event.target.value) || 0)))} /></label>
                    <label><span>证据来源</span><NativeMenu value={evidenceSource} onChange={(event) => { const value = event.target.value as FeedbackTrainingEvidenceSource; setEvidenceSource(value); if (value !== 'artifact') { evidenceHashGate.invalidate(); setEvidenceHashing(false); setEvidenceReference(undefined) } }}><option value="observation">可观察事实</option><option value="measurement">量化测量</option><option value="artifact">交付物或文件</option><option value="external">外部确认</option><option value="self-report">主观自述</option></NativeMenu></label>
                    </div>
                    {evidenceSource === 'artifact' ? <label><span>选择本机证据文件</span><NativeTextField aria-label="选择本机证据文件" type="file" disabled={evidenceHashing} onChange={(event) => void captureArtifactEvidence(event.target.files?.[0])} /><small>{evidenceHashing ? '正在本机计算摘要…' : evidenceReference ? evidenceReference.label : '只保存 SHA-256 摘要、文件类别和大小，不上传文件，不保存文件名。'}</small></label> : null}
                    <div className="feedback-training-field-row">
                    <label><span>真实结果</span><NativeTextArea aria-label="真实结果事实" maxLength={500} placeholder="例如：用了 42 分钟，提纲完成，下一步仍不够清晰" rows={1} value={result} onChange={(event) => setResult(event.target.value)} /></label>
                    <label className="feedback-training-duration"><span>实际用时（分钟，可选）</span><NativeTextField inputMode="decimal" min={0} type="number" value={duration} onChange={(event) => setDuration(event.target.value)} /></label>
                    </div>
                    {experimentId.trim() ? <><NativeCheckbox rootClassName="native-toggle" checked={experimentDataMissing} onChange={(event) => setExperimentDataMissing(event.target.checked)} label="本轮指标缺失" />{experimentDataMissing ? <label><span>缺失原因</span><NativeTextField maxLength={240} value={experimentMissingReason} onChange={(event) => setExperimentMissingReason(event.target.value)} /></label> : <label className="feedback-training-duration"><span>{metricName.trim() || '实验指标'}（本轮实测值）</span><NativeTextField inputMode="decimal" type="number" value={metricValue} onChange={(event) => setMetricValue(event.target.value)} /></label>}</> : null}
                    {experimentId.trim() ? <><NativeCheckbox rootClassName="native-toggle" checked={experimentAdhered} onChange={(event) => setExperimentAdhered(event.target.checked)} label="本轮按预先设定的方法执行" /><NativeCheckbox rootClassName="native-toggle" checked={experimentViewedEarly} onChange={(event) => setExperimentViewedEarly(event.target.checked)} label="本轮曾提前查看累计结果" /><label><span>混杂因素（可选）</span><NativeTextField maxLength={300} placeholder="例如：睡眠不足、临时中断" value={experimentConfounders} onChange={(event) => setExperimentConfounders(event.target.value)} /></label><label><span>提前停止原因（可选）</span><NativeTextField maxLength={240} value={experimentStoppedReason} onChange={(event) => setExperimentStoppedReason(event.target.value)} /></label></> : null}
                    <div className="feedback-training-actions"><NativeButton className="native-action-button" type="button" onClick={() => setTrainingStep(2)}>上一步</NativeButton><NativeButton className="native-action-button" type="button" onClick={() => recordStageDisposition('evidence', 'not-applicable', 4)}>证据不适用</NativeButton><NativeButton className="native-action-button primary" disabled={!result.trim() || evidenceHashing || (evidenceSource === 'artifact' && !evidenceReference) || Boolean(experimentId.trim() && ((!experimentDataMissing && !metricValue.trim()) || (experimentDataMissing && !experimentMissingReason.trim())))} type="button" onClick={saveTrainingResult}>保存真实结果</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 4 ? (
                  <div className="feedback-training-form">
                    <span><strong>预测和真实结果之间，最重要的差距是什么？</strong><small>系统保留事实对照，原因由你判断。</small></span>
                    <div className="feedback-training-comparison"><span><small>预测 · {activeRecord?.confidence ?? confidence}%</small><strong>{activeRecord?.prediction ?? prediction}</strong></span><span><small>真实结果 · {activeRecord?.outcome ? FEEDBACK_TRAINING_OUTCOME_LABELS[activeRecord.outcome] : FEEDBACK_TRAINING_OUTCOME_LABELS[outcome]}</small><strong>{activeRecord?.result ?? result}</strong></span></div>
                    <label><span>校准发现</span><NativeTextArea aria-label="校准发现" maxLength={500} placeholder="例如：我对完成内容判断较准，但低估了澄清下一步所需的时间" rows={1} value={calibration} onChange={(event) => setCalibration(event.target.value)} /></label>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button" type="button" onClick={() => recordStageDisposition('calibration', 'skipped', 5)}>暂时跳过校准</NativeButton><NativeButton className="native-action-button primary" disabled={!calibration.trim()} type="button" onClick={saveCalibration}>保存校准发现</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 5 ? (
                  <div className="feedback-training-form">
                    <span><strong>把发现迁移成下一次行动</strong><small>只调整一个可控制变量，并在真实场景延迟验证。</small></span>
                    <label><span>下一次调整</span><NativeTextArea aria-label="下一次调整" maxLength={500} placeholder="例如：开始前先写出完成标准，再开始计时" rows={1} value={adjustment} onChange={(event) => setAdjustment(event.target.value)} /></label>
                    <label className="feedback-training-duration"><span>多久后验证</span><NativeMenu value={delayDays} onChange={(event) => setDelayDays(Number(event.target.value))}><option value={1}>明天</option><option value={3}>3 天后</option><option value={7}>7 天后</option><option value={14}>14 天后</option></NativeMenu></label>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button" type="button" onClick={() => recordStageDisposition('adjustment', 'not-applicable')}>本次无需调整</NativeButton><NativeButton className="native-action-button primary" disabled={!adjustment.trim()} type="button" onClick={saveAdjustment}>完成闭环并安排验证</NativeButton></div>
                  </div>
                ) : null}
              </article>

              <aside className="feedback-training-principles">
                <span><span><strong>训练原则</strong><small>每轮只保留真正影响下一次行动的信息。</small></span></span>
                <dl><div><dt>短</dt><dd>一次只回答一个问题</dd></div><div><dt>真</dt><dd>先写事实，再解释原因</dd></div><div><dt>可验</dt><dd>调整必须回到行动中验证</dd></div></dl>
                {activeTrainingId ? <small className="feedback-training-id" role="status">已保存草稿</small> : null}
                {activeRecord ? <NativeButton className="native-action-button feedback-training-current-record" type="button" onClick={() => { setSelectedRecordId(activeRecord.id); setView('history') }}>查看当前记录</NativeButton> : null}
              </aside>
            </section>

            <details className="feedback-center-section feedback-daily-check-ins">
              <summary>日常反馈</summary>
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
            </details>
          </div>
        ) : null}

        {view === 'verify' && selectedRecord ? <VerificationEditor key={`${selectedRecord.id}:${selectedRecord.followUpAt ?? ''}`} record={selectedRecord} onBack={() => setView('focus')} onVerify={(value, note, prompted) => onVerifyTraining(selectedRecord.id, selectedRecord.context, value, note, prompted)} /> : null}

        {view === 'revision' && selectedRecord ? (
          <div className="feedback-revision-view">
            <header className="feedback-section-heading"><strong>版本与修订</strong><p>新增版本，不覆盖当时的原始判断。</p></header>
            <div className="feedback-version-form">
              <label><span>选择修订阶段</span><NativeMenu aria-label="选择修订阶段" value={revisionStage} onChange={(event) => { setRevisionStage(event.target.value as FeedbackTrainingRevisionStage); setRevisionNote('') }}><option value="prediction">行动前预测</option><option value="calibration">校准发现</option><option value="adjustment">迁移调整</option></NativeMenu></label>
              <label><span>修订内容</span><NativeTextArea aria-label="修订内容" maxLength={500} placeholder="补充新的理解；原版本会继续保留" rows={1} value={revisionNote} onChange={(event) => setRevisionNote(event.target.value)} /></label>
            </div>
            <NativeButton className="native-action-button primary" disabled={!revisionNote.trim() || settings.sensitiveMode} type="button" onClick={() => saveRevision(selectedRecord)}>保存新版本</NativeButton>
            <NativeTable className="feedback-evidence-table"><thead><tr><th>版本</th><th>内容</th><th>时间</th></tr></thead><tbody>{selectedVersions.map((version) => <tr key={version.eventId}><td>v{version.version}</td><td>{version.note || (version.contentWithheld ? '内容未保存（敏感模式）' : '未填写内容')}</td><td><time dateTime={version.createdAt} title={formatFeedbackTime(version.createdAt)}>{new Date(version.createdAt).toLocaleDateString()}</time></td></tr>)}</tbody></NativeTable>
            <header className="feedback-section-heading"><strong>证据与数据质量</strong><p>记录来源、是否敏感、是否完整、证据引用和不确定性。</p></header>
            <p className="feedback-focus-notice">敏感模式下不保存正文修订；只保留结构。</p>
            <details className="feedback-evidence-details"><summary>查看证据来源、推断与忽略项</summary><div className="feedback-insight-list">{selectedRecord.events.map((event) => <article data-tone="neutral" key={event.id}><strong>{event.source === 'system' ? '系统推断' : event.phase === 'assessment' ? '用户解释' : '用户事实'} · {event.label}</strong><small>来源 {FEEDBACK_SOURCE_LABELS[event.envelope?.provenance.source ?? event.source]} · 验证 {event.envelope ? VERIFICATION_LABELS[event.envelope.provenance.verificationStatus] : '旧事件未标记'} · 不确定性 {event.envelope?.provenance.uncertainty === undefined ? '未量化' : `${Math.round(event.envelope.provenance.uncertainty * 100)}%`} · 证据引用 {event.envelope?.evidenceReferences.length ?? 0} 条</small></article>)}</div><small>二元效果与校准忽略无法判定、部分有效、缺失指标和主动跳过步骤。</small></details>
            <NativeButton className="native-action-button" type="button" onClick={() => setView('history')}>返回历史</NativeButton>
          </div>
        ) : null}

        {view === 'history' ? (
          <div className="feedback-history-view">
            {records.length ? (
              <div className="feedback-history-layout">
                <section className="feedback-history-list" aria-label="反馈训练历史记录">
                  {historyFilters}
                  {filteredRecords.length ? visibleRecords.map((record) => (
                    <NativeButton aria-pressed={selectedRecord?.id === record.id} className="feedback-training-record-button" key={record.id} title={formatFeedbackTime(record.createdAt)} type="button" onClick={() => setSelectedRecordId(record.id)}>
                      <span><strong>{record.title}</strong><small>{FEEDBACK_TRAINING_CONTEXT_LABELS[record.context]} · {recordStatusLabel(record)}</small></span>
                    </NativeButton>
                  )) : <FeedbackEmptyState description="调整搜索或筛选条件后再试。" title="没有匹配的训练记录" />}
                  {historyPageCount > 1 ? <div className="feedback-history-pagination"><NativeButton className="native-action-button" disabled={safeHistoryPage <= 1} type="button" onClick={() => setHistoryPage((page) => Math.max(1, page - 1))}>上一页</NativeButton><span>{safeHistoryPage} / {historyPageCount}</span><NativeButton className="native-action-button" disabled={safeHistoryPage >= historyPageCount} type="button" onClick={() => setHistoryPage((page) => Math.min(historyPageCount, page + 1))}>下一页</NativeButton></div> : null}
                </section>
                {selectedRecord ? (
                  <article className="feedback-history-detail">
                    <header className="feedback-section-heading"><strong>{selectedRecord.title}</strong><p>{FEEDBACK_TRAINING_CONTEXT_LABELS[selectedRecord.context]} · {recordStatusLabel(selectedRecord)}</p></header>
                    <div className="feedback-history-evidence">
                      {[
                        ['捕捉信号', privateAwareText(selectedRecord.signalEvent, selectedRecord.signal, '未填写信号说明')],
                        ['标准与预测', `${selectedRecord.successCriterion || privateAwareText(selectedRecord.predictionEvent, selectedRecord.prediction, '等待记录行动前预测')} · 信心 ${selectedRecord.confidence}%`],
                        ['真实证据', privateAwareText(selectedRecord.resultEvent, selectedRecord.result, '等待记录真实结果')],
                        ['校准发现', privateAwareText(selectedRecord.calibrationEvent, selectedRecord.calibration, '等待比较预测与真实结果')],
                        ['迁移调整', privateAwareText(selectedRecord.adjustmentEvent, selectedRecord.adjustment, '等待写下一个可控制的调整')],
                        ['延迟验证', selectedCompletedVerification ? `${FEEDBACK_TRAINING_VERIFICATION_LABELS[selectedCompletedVerification.value as FeedbackTrainingVerification]} · 完成 ${feedbackCompletedVerificationEvents(selectedRecord).length} 次验证` : selectedRecord.followUpAt ? `等待 ${formatFeedbackTime(selectedRecord.followUpAt)} 验证` : '等待回到真实行动中验证'],
                      ].map(([label, value], index) => <section className="feedback-evidence-row" key={label}><strong>{index + 1} {label}</strong><p>{value}</p></section>)}
                    </div>
                    <div className="feedback-training-actions">
                      <NativeButton className="native-action-button" type="button" onClick={() => setView('revision')}>查看证据与数据质量</NativeButton>
                      <NativeButton className="native-action-button" type="button" onClick={() => { setRevisionStage('calibration'); setRevisionNote(''); setView('revision') }}>版本与修订</NativeButton>
                      {selectedRecord.adjustment ? <NativeButton className="native-action-button" type="button" onClick={() => repeatTraining(selectedRecord)}>把调整带入下一轮</NativeButton> : null}
                      {selectedRecord.adjustment ? <NativeButton className="native-action-button" type="button" onClick={() => onSetTrainingStrategy(selectedRecord.id, selectedRecord.context, selectedStrategy?.archived ? 'active' : selectedStrategy ? 'archived' : 'active')}>{selectedStrategy?.archived ? '恢复策略' : selectedStrategy ? '归档策略' : '保存为策略'}</NativeButton> : null}
                      {selectedRecord.status === 'pending' ? <NativeButton className="native-action-button" type="button" onClick={() => setView('verify')}>验证这次调整</NativeButton> : null}
                      {selectedRecord.status !== 'pending' && selectedRecord.status !== 'verified' ? <NativeButton className="native-action-button primary" type="button" onClick={() => resumeTraining(selectedRecord)}>继续训练</NativeButton> : null}
                    </div>
                    <details className="feedback-evidence-details"><summary>更多记录信息与操作</summary>
                      <p>{formatFeedbackTime(selectedRecord.createdAt)}{selectedRecord.parentLoopId ? ' · 这次训练承接了上一轮调整' : ''}</p>
                      {selectedRecord.mechanismId ? <p>训练机制 · {selectedMechanism?.label ?? selectedRecord.mechanismId} · 知识包 v{selectedRecord.mechanismVersion || '未记录'}</p> : null}
                      {selectedRecord.skippedStages.length ? <p>主动跳过或不适用：{selectedRecord.skippedStages.map((stage) => TRAINING_STAGE_LABELS[stage] ?? stage).join('、')}</p> : null}
                      <p>原始预测：{privateAwareText(selectedRecord.predictionEvent, selectedRecord.prediction, '等待记录行动前预测')}</p>
                      <p>真实结果：{trainingResultLabel(selectedRecord)}{selectedRecord.durationMinutes === undefined ? '' : ` · ${selectedRecord.durationMinutes} 分钟`}</p>
                      <NativeButton className="native-action-button danger-text" type="button" onClick={() => setPendingDelete(selectedRecord)}>删除记录</NativeButton>
                    </details>
                  </article>
                ) : null}
              </div>
            ) : <>{historyFilters}<FeedbackEmptyState description="完成一次预测、行动、结果、校准和调整后，这里会形成可追踪的证据链。" title="还没有反馈训练历史" /></>}
            {!filteredRecords.length && (historySearch.trim() || historyContext !== 'all' || historyStatus !== 'all') ? <p className="feedback-focus-notice">筛选条件未匹配记录；可以调整搜索词或清除筛选。</p> : null}
            {recentEvents.length || trajectories.length ? <details className="feedback-evidence-details"><summary>完整动态与变化轨迹</summary>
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
                      <small>{formatFeedbackTime(trajectory.updatedAt)} · {trajectory.status === 'verified' ? '已验证' : trajectory.status === 'follow-up' ? '已验证 · 待复验' : trajectory.status === 'closed' ? '已闭环' : '进行中'} · {trajectory.points.length} 个事实节点</small>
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
            </details> : null}
          </div>
        ) : null}

        {view === 'coach' ? (
          <div className="feedback-coach-view">
            <header className="feedback-section-heading"><strong>当前训练重点 · 第{currentCurriculum?.week ?? 1}周</strong><p>{currentCurriculum?.label ?? '建立反馈基线'}</p></header>
            <NativeButton className="native-action-button primary feedback-focus-action" type="button" onClick={() => followCoachAction('start')}>开始今日练习</NativeButton>
            <section className="feedback-growth-metrics feedback-course-overview" aria-label="四周反馈训练课程">{curriculum.map((unit) => <span key={unit.id}><small>第{unit.week}周</small><strong>{COURSE_DISPLAY_LABELS[unit.id] ?? unit.label}</strong></span>)}</section>
            <header className="feedback-section-heading"><strong>证据型教练</strong><p>只在证据足够且建议可验证时显示一个下一步。</p></header>
            <p className="feedback-focus-notice">{!settings.coachEnabled ? '证据型教练已关闭；历史、课程与能力指标仍可正常使用。' : coachAdviceAvailable ? coachDecision.observation : '当前证据不足，教练保持安静。引用与安全检查信息按真实记录显示。'}</p>
            <div className="feedback-training-actions">
              <NativeButton className="native-action-button" type="button" onClick={() => { if (coachDecision.evidence[0]) setSelectedRecordId(coachDecision.evidence[0].id); setView('history') }}>查看引用证据</NativeButton>
              <NativeButton className="native-action-button" type="button" onClick={() => setView('settings')}>调整设置</NativeButton>
            </div>
            <details className="feedback-evidence-details"><summary>训练课程与教练审计详情</summary>
              {curriculum.map((unit) => <section className="feedback-evidence-row" key={unit.id}><strong>第{unit.week}周 · {unit.label}</strong><p>{unit.description} {unit.practice}</p></section>)}
            <section className="feedback-center-section">
              <header><span><Sparkles size={18} /><strong>证据型教练</strong></span><small>只在证据足够且建议可验证时显示一个下一步</small></header>
              <div className="feedback-insight-list"><article data-tone={coachAdviceAvailable ? 'positive' : 'neutral'}><strong>{coachAdviceAvailable ? '建议已完成证据与安全检查' : '当前证据不足，教练保持安静'}</strong><small>引用 {coachDecision.evidence.length} 条可追溯证据，过滤 {coachDecision.audit.rejectedCandidateIds.length} 条不合适的候选建议</small></article></div>
              <div className="feedback-coach-insights">
                {settings.coachEnabled && visibleCoachInsights.length ? visibleCoachInsights.map((insight) => (
                  <article key={insight.id}>
                    <header><span><strong>{insight.title}</strong><small>证据置信度 {Math.round(insight.confidence * 100)}%</small></span><NativeButton className="native-action-button" type="button" onClick={() => followCoachAction(insight.action, insight.evidence[0]?.id)}>{insight.action === 'verify' ? '去验证' : insight.action === 'transfer' ? '打开策略库' : insight.action === 'settings' ? '调整设置' : insight.action === 'continue' ? '继续训练' : '开始练习'}</NativeButton></header>
                    <p>{insight.observation}</p>
                    <blockquote>{insight.prompt}</blockquote>
                    <small>{coachDecision.whyNow}{coachDecision.validateAt ? ` · 建议在 ${formatFeedbackTime(coachDecision.validateAt)} 验证` : ''} · 可在“{coachDecision.disablePath}”停用</small>
                    {insight.evidence.length ? <details><summary>查看引用的 {insight.evidence.length} 条证据</summary><div>{insight.evidence.map((evidence) => <NativeButton className="feedback-coach-evidence" key={evidence.id} type="button" onClick={() => { setSelectedRecordId(evidence.id); setView('history') }}><span><strong>{evidence.label}</strong><small>{evidence.value}</small></span><ArrowRight size={14} /></NativeButton>)}</div></details> : <small>当前样本不足，先把这条建议当作起点而不是结论。</small>}
                  </article>
                )) : <NativeEmptyState description={settings.coachEnabled ? coachDecision.observation : '教练不会分析或推断你的训练模式；历史、课程与能力指标仍可正常使用。'} icon={<ShieldCheck size={22} />} title={settings.coachEnabled ? '当前保持安静' : '证据型教练已关闭'} />}
              </div>
            </section>
            </details>
          </div>
        ) : null}

        {view === 'strategy' ? (
          <div className="feedback-strategy-view">
            <header className="feedback-section-heading"><strong>北极星指标</strong><p>30天内，在新场景再次验证有效的策略比例。</p></header>
            {strategies.length ? strategies.map((strategy) => <section className="feedback-strategy-record" key={strategy.id} data-archived={strategy.archived}>
              <header className="feedback-evidence-row"><strong>{strategy.text}</strong><p>{FEEDBACK_TRAINING_CONTEXT_LABELS[strategy.context]} · {strategy.archived ? '已归档' : strategy.retentionStatus === 'supported' ? '仍有效' : strategy.retentionStatus === 'initial' ? '初步有效，等待长期复验' : strategy.retentionStatus === 'mixed' ? '效果减弱' : strategy.retentionStatus === 'failed' ? '已证伪或待修订' : '等待验证'}</p></header>
              <NativeTable className="feedback-evidence-table"><thead><tr><th>复用</th><th>验证/失败</th><th>迁移验证</th><th>可信区间</th></tr></thead><tbody><tr><td>{strategy.usageCount}次</td><td>{strategy.verificationCount}/{strategy.failureCount}</td><td>{strategy.verifiedTransferCount}次</td><td>{strategy.confidence.sampleCount ? `${Math.round(strategy.confidence.low * 100)}%–${Math.round(strategy.confidence.high * 100)}%` : '样本不足'}</td></tr></tbody></NativeTable>
              <div className="feedback-training-actions"><NativeButton className="native-action-button primary" disabled={strategy.archived} type="button" onClick={() => repeatTraining(strategy.sourceRecord)}>带入新场景</NativeButton><NativeButton className="native-action-button" type="button" onClick={() => onSetTrainingStrategy(strategy.id, strategy.context, strategy.archived ? 'active' : 'archived')}>{strategy.archived ? '恢复' : '归档'}</NativeButton><NativeButton className="native-action-button" type="button" onClick={() => { setSelectedRecordId(strategy.id); setView('history') }}>查看证据</NativeButton></div>
              <details className="feedback-evidence-details"><summary>策略来源与适用场景</summary><p>{strategy.evidence}</p><p>来源：{strategy.sourceRecord.title}</p><p>适用场景：{strategy.applicableContexts.map((item) => FEEDBACK_TRAINING_CONTEXT_LABELS[item]).join('、')}</p></details>
            </section>) : <FeedbackEmptyState description="完成延迟验证并确认调整有效后，策略会逐步沉淀；也可以在历史记录中主动保存。" title="还没有经过验证的个人策略" />}
            <p className="feedback-focus-notice">只有完成真实复用与延迟验证，才计入迁移；当前{strategies.length ? `比例 ${Math.round(growth.northStarRate * 100)}%` : '样本不足'}。</p>
          </div>
        ) : null}

        {view === 'review' ? (
          <div className="feedback-review-view">
            {inboxItems.length ? <>
              <section className="feedback-growth-metrics" aria-label="反馈闭环指标">
                <span><small>收件箱事项</small><strong>{inboxItems.length}</strong></span>
                <span><small>首轮闭环率</small><strong>{platformMetrics.startedCount ? `${Math.round(platformMetrics.closedLoopRate * 100)}%` : '—'}</strong></span>
                <span><small>调整转化率</small><strong>{platformMetrics.outcomeCount ? `${Math.round(platformMetrics.actionableRate * 100)}%` : '—'}</strong></span>
                <span><small>验证改善率</small><strong>{platformMetrics.verifiedCount ? `${Math.round(platformMetrics.verifiedImprovementRate * 100)}%` : '—'}</strong></span>
              </section>
              <header className="feedback-section-heading"><strong>反馈收件箱</strong><p>学习、工作、生活与生成反馈在同一处继续。</p></header>
              <div className="feedback-inbox-list" role="list" aria-label="反馈收件箱事项">
                {inboxItems.slice(0, 30).map((item) => <NativeButton className="feedback-inbox-row feedback-evidence-row" key={item.id} type="button" onClick={() => openInboxItem(item)}>
                  <strong>{item.title}</strong><small>{item.stage === 'assessment' ? '评价结果' : item.due ? `现在可以处理 · ${item.stage === 'verification' ? '去验证' : item.stage === 'outcome' ? '记录结果' : item.stage === 'calibration' ? '完成校准' : item.stage === 'adjustment' ? '写下调整' : '继续训练'}` : `等待到期 · ${formatFeedbackTime(item.dueAt ?? '')}`}</small>
                </NativeButton>)}
              </div>
              <header className="feedback-section-heading"><strong>现在需要验证</strong><p>{dueTrainingRecords.length ? `${dueTrainingRecords.length} 个调整已经到期` : '当前没有到期的训练调整'}</p></header>
              <section className="feedback-center-section" ref={generationPendingRef}>
                <header className="feedback-section-heading"><strong>生成结果待闭环</strong><p>确认真实结果，系统才知道什么真正有用。</p></header>
                {pending.length ? <div className="feedback-generation-actions">
                  {sortedPending[0]?.historyId ? <NativeButton className="native-action-button" type="button" onClick={() => void onOpenHistory(sortedPending[0])}>查看原结果</NativeButton> : null}
                  <details className="feedback-generation-followup"><summary className="native-action-button">记录真实结果</summary>
              {pending.length ? <div className="feedback-pending-list">{sortedPending.slice(0, 12).map((loop) => <article className="feedback-pending-card" key={loop.id}><span><strong>{loopTitle(loop)}</strong><small>{formatFeedbackTime(loop.createdAt)} · {loop.assessment ? feedbackOptionLabel(GENERATION_ASSESSMENT_DEFINITION, loop.assessment.value) : '尚未评价结果'}</small><small className="feedback-follow-up-time"><CalendarClock size={13} />{followUpLabel(loop, now)}</small></span><div className="feedback-pending-actions">{loop.assessment ? <NativeTextArea aria-label={`${loopTitle(loop)}的复盘备注`} className="feedback-reflection-note" maxLength={500} placeholder="可选：后来发生了什么，或下一次怎样调整" rows={2} value={reflectionNotes[loop.id] ?? ''} onChange={(event) => setReflectionNotes((current) => ({ ...current, [loop.id]: event.target.value }))} /> : null}<div className="feedback-pending-toolbar">{loop.historyId ? <NativeButton className="native-action-button" type="button" onClick={() => void onOpenHistory(loop)}><History size={15} /><span>查看原结果</span></NativeButton> : null}<div className="feedback-option-row" role="group" aria-label={`${loopTitle(loop)}的后续结果`}>{(loop.assessment ? REFLECTION_DEFINITION : GENERATION_ASSESSMENT_DEFINITION).options.map((option) => <NativeButton className="feedback-option" data-tone={option.tone ?? 'neutral'} key={option.value} type="button" onClick={() => loop.assessment ? onReflect(loop.id, option.value, reflectionNotes[loop.id]) : onAssess(loop.id, option.value)}>{option.label}</NativeButton>)}</div></div></div></article>)}</div> : <NativeEmptyState description="采用、启发或稍后处理的结果会出现在这里。" icon={<CheckCircle2 size={22} />} title="所有生成事项都已闭环" />}
                  </details>
                </div> : <p className="feedback-secondary-copy">当前没有待确认事项。</p>}
              </section>
            </> : <>
              <FeedbackEmptyState title="所有反馈都已闭环" description="新的真实结果、待调整事项和到期验证会自动汇总到这里。" />
              <FeedbackEmptyState title="验证已经处理完毕" description="完成训练并安排验证后，到期调整会出现在这里。" />
              <FeedbackEmptyState title="所有生成事项都已闭环" description="采用、启发或稍后处理的结果会出现在这里。" />
            </>}
            <details className="feedback-evidence-details"><summary>趋势与洞察</summary>
            <section className="feedback-review-grid">
              <article className="feedback-review-chart">
                <header><span><small>过去 7 天</small><strong>反馈训练节奏</strong></span></header>
                <div className="feedback-review-bars" aria-label="过去七天反馈训练次数">{dailyCounts.map((item) => <span key={item.key}><i style={{ height: `${Math.max(8, item.count / maxDailyCount * 100)}%` }}></i><small>{item.label}</small><strong>{item.count}</strong></span>)}</div>
                <small>只统计主动开始的训练，不计算连续签到。</small>
              </article>
              <article className="feedback-review-chart">
                <header><span><small>经过验证</small><strong>真正有效的调整</strong></span></header>
                <div className="feedback-effective-list">{records.filter((record) => feedbackCompletedVerificationEvents(record).at(-1)?.value === 'effective').slice(0, 4).map((record) => <span key={record.id}><CheckCircle2 size={16} /><span><strong>{record.adjustment}</strong><small>{FEEDBACK_TRAINING_CONTEXT_LABELS[record.context]} · {formatFeedbackTime(feedbackCompletedVerificationEvents(record).at(-1)?.createdAt ?? record.createdAt)}</small></span></span>)}{!records.some((record) => feedbackCompletedVerificationEvents(record).at(-1)?.value === 'effective') ? <p>完成一次延迟验证后，这里会沉淀真正有效的调整。</p> : null}</div>
              </article>
            </section>

            <section className="feedback-center-section">
              <header><span><Sparkles size={18} /><strong>跨记录洞察</strong></span><small>只描述观察到的模式，不替您做决定</small></header>
              <div className="feedback-insight-list">{insights.map((insight) => <article data-tone={insight.tone} key={insight.id}><strong>{insight.title}</strong><small>{insight.detail}</small>{insight.action ? <NativeButton className="feedback-inline-action" type="button" onClick={() => { if (insight.action) onAction({ action: insight.action, context: insight.context, sourceId: `insight:${insight.id}` }) }}><span>{insight.action.label}</span><ArrowRight size={14} /></NativeButton> : null}</article>)}</div>
            </section>
            </details>
          </div>
        ) : null}

        {view === 'capability' ? (
          <div className="feedback-capability-view">
            <section className="feedback-growth-metrics feedback-capability-metrics" aria-label="反馈训练行为指标">
              <span><small>反馈延迟</small><strong>{growth.feedbackLatencyHours === undefined ? '样本不足' : `${growth.feedbackLatencyHours.toFixed(1)} 小时`}</strong></span>
              <span><small>证据完成率</small><strong>{growth.sampleCount ? `${Math.round(growth.resultRate * 100)}%` : '—'}</strong></span>
              <span><small>跨场景迁移</small><strong>{strategies.length ? `${Math.round(growth.northStarRate * 100)}%` : '—'}</strong></span>
            </section>
            <header className="feedback-section-heading"><strong>反馈训练行为指标</strong><p>显示证据、不确定性和最近变化，不展示虚构确定结论。</p></header>
            <NativeTable className="feedback-evidence-table"><thead><tr><th>能力</th><th>样本</th><th>可信区间</th><th>下一次最小训练</th></tr></thead><tbody>
              {capabilities.filter((item) => item.id === 'calibration').map((item) => <tr key={item.id}><td>{item.label}</td><td>{item.sampleCount}</td><td>{item.sampleCount ? `${Math.round(item.low * 100)}%–${Math.round(item.high * 100)}%` : '证据不足'}</td><td>{item.sampleCount ? item.nextTraining : '先写可观察预测'}</td></tr>)}
              <tr><td>调整验证</td><td>{effectInterval.sampleCount}</td><td>{effectInterval.sampleCount ? `${Math.round(effectInterval.low * 100)}%–${Math.round(effectInterval.high * 100)}%` : '证据不足'}</td><td>完成一次延迟验证</td></tr>
            </tbody></NativeTable>
            <header className="feedback-section-heading"><strong>长期保持</strong><p>旧记录或首次验证、7/30/90/180天分别显示。</p></header>
            <header className="feedback-section-heading"><strong>个人N-of-1对照实验</strong><p>A/B样本、区间、缺失、顺序效应与停止条件按真实记录呈现。</p></header>
            {!retention.some((point) => point.sampleCount) ? <FeedbackEmptyState title="还没有长期保持证据" description="完成延迟验证后逐步安排后续保持检查。" /> : <NativeTable className="feedback-evidence-table"><thead><tr><th>时间窗</th><th>样本</th><th>明确有效率</th><th>95%区间</th></tr></thead><tbody>{retention.map((point) => <tr key={point.horizonDays}><td>{point.horizonDays ? `${point.horizonDays}天` : '旧记录或首次验证'}</td><td>{point.sampleCount}</td><td>{point.sampleCount ? `${Math.round(point.value * 100)}%` : '证据不足'}</td><td>{point.sampleCount ? `${Math.round(point.low * 100)}%–${Math.round(point.high * 100)}%` : '—'}</td></tr>)}</tbody></NativeTable>}
            <details className="feedback-evidence-details"><summary>全部能力、个人实验与校准证据</summary>
              <NativeTable className="feedback-evidence-table"><thead><tr><th>能力</th><th>样本与可信区间</th><th>证据质量与最近变化</th><th>下一次最小训练</th></tr></thead><tbody>{capabilities.map((item) => <tr key={item.id}><td>{item.label}</td><td>{item.sampleCount} · {item.status === 'supported' ? `${Math.round(item.low * 100)}%–${Math.round(item.high * 100)}%` : '证据不足'}</td><td>{item.sampleCount ? `${Math.round(item.evidenceQuality * 100)}%` : '—'}{item.recentDelta === undefined ? '' : ` · 近30天 ${item.recentDelta >= 0 ? '+' : ''}${Math.round(item.recentDelta * 100)}点`}</td><td>{item.detail} {item.nextTraining}</td></tr>)}</tbody></NativeTable>
            <section className="feedback-center-section">
              <header><span><GitCompareArrows size={18} /><strong>个人基线与不确定性</strong></span><small>使用 95% 区间；部分有效保持独立类别，不折算成半次成功</small></header>
              <div className="feedback-insight-list">
                <article data-tone="neutral"><strong>明确效果区间</strong><small>{!effectInterval.sampleCount || effectInterval.high - effectInterval.low > 0.3 ? `明确有效/无效 ${effectInterval.sampleCount} 次，部分有效 ${effectInterval.partialCount} 次；区间仍宽，暂不下确定结论` : `${Math.round(effectInterval.value * 100)}%，95% 区间 ${Math.round(effectInterval.low * 100)}%–${Math.round(effectInterval.high * 100)}%；另有 ${effectInterval.partialCount} 次部分有效未折算`}</small></article>
                <article data-tone={personalBaseline.reliable && personalBaseline.delta > 0 ? 'positive' : 'neutral'}><strong>近期相对个人基线</strong><small>{personalBaseline.reliable ? `${personalBaseline.delta >= 0 ? '+' : ''}${Math.round(personalBaseline.delta * 100)} 个百分点；基线 ${Math.round(personalBaseline.baseline.value * 100)}%，近期 ${Math.round(personalBaseline.recent.value * 100)}%` : `前后阶段各需 5 次验证，目前 ${personalBaseline.baseline.sampleCount}/${personalBaseline.recent.sampleCount}`}</small></article>
              </div>
            </section>
            <section className="feedback-center-section">
              <header><span><LineChart size={18} /><strong>N-of-1 对照实验</strong></span><small>研究模式使用等概率随机分配并记录选择概率；差值为 B 减 A</small></header>
              {experiments.length ? <div className="feedback-insight-list">{experiments.map((experiment) => <article data-tone={experiment.conclusion === 'beneficial' ? 'positive' : 'neutral'} key={experiment.id}><strong>{experiment.id} · {experiment.metricName}（{experiment.metricDirection === 'lower' ? '越低越好' : '越高越好'}）</strong><small>{experiment.baselineCount >= experiment.targetPerCondition && experiment.interventionCount >= experiment.targetPerCondition && experiment.delta !== undefined ? `A ${experiment.baselineMean?.toFixed(2)}，B ${experiment.interventionMean?.toFixed(2)}，差值 ${experiment.delta >= 0 ? '+' : ''}${experiment.delta.toFixed(2)}（95% 区间 ${experiment.confidenceLow?.toFixed(2)}–${experiment.confidenceHigh?.toFixed(2)}）；结论：${experiment.conclusion === 'beneficial' ? '新调整方向获支持' : experiment.conclusion === 'harmful' ? '新调整可能更差' : experiment.conclusion === 'inconclusive' ? '区间仍跨过最小有意义变化' : '协议或样本不足'}；建议每组 ${experiment.recommendedTargetPerCondition}，缺失 ${experiment.missingCount} 次（${Math.round(experiment.missingRate * 100)}%），顺序效应 ${experiment.sequenceEffect === undefined ? '待估计' : experiment.sequenceEffect.toFixed(2)}${experiment.shouldStop ? `；已触发停止：${experiment.stopReason}` : ''}${experiment.limitations.length ? `；证据限制：${experiment.limitations.join('、')}` : '；协议检查通过'}` : `继续采样：A ${experiment.baselineCount}/${experiment.targetPerCondition}，B ${experiment.interventionCount}/${experiment.targetPerCondition}；动态建议每组 ${experiment.recommendedTargetPerCondition}`}</small></article>)}</div> : <NativeEmptyState description="在训练预测中展开“个人 N-of-1 对照实验”，开启研究模式后由系统随机分配 A 原方法或 B 新调整。" icon={<GitCompareArrows size={22} />} title="还没有对照实验" />}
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
            </details>
          </div>
        ) : null}

        {view === 'governance' ? (
          <div className="feedback-governance-view">
            <header className="feedback-section-heading"><strong>研究边界与协议状态</strong><p>保留预注册、数据质量和外部审查限制。</p></header>
            <div className="feedback-directory-list">
              <section className="feedback-evidence-row"><strong>{validationProtocols[0]?.label ?? '验证协议登记'}</strong><p>{validationProtocols[0]?.status === 'collecting' ? '采集中' : validationProtocols[0]?.status === 'ready-for-external-review' ? '协议可供外部审查' : '已规划'} · 当前样本{validationProtocols[0]?.sampleCount ?? 0}</p></section>
              <section className="feedback-evidence-row"><strong>长期结果</strong><p>30/90/180天独立报告</p></section>
              <section className="feedback-evidence-row"><strong>决策实验</strong><p>未入组、A/A、Shadow与MRT分臂展示</p></section>
            </div>
            <NativeTable className="feedback-evidence-table"><thead><tr><th>时间窗</th><th>样本</th><th>明确有效</th><th>95%区间</th></tr></thead><tbody>{longitudinal.map((point) => <tr key={point.horizonDays}><td>{point.horizonDays}天</td><td>{point.sampleCount}</td><td>{point.sampleCount ? `${Math.round(point.value * 100)}%` : '证据不足'}</td><td>{point.sampleCount ? `${Math.round(point.low * 100)}%–${Math.round(point.high * 100)}%` : '—'}</td></tr>)}</tbody></NativeTable>
            {decisionStudy.length ? <NativeTable className="feedback-evidence-table"><thead><tr><th>研究分臂</th><th>决策时刻</th><th>实际介入率</th></tr></thead><tbody>{decisionStudy.map((arm) => <tr key={arm.arm}><td>{arm.arm}</td><td>{arm.sampleCount}</td><td>{Math.round(arm.interventionRate * 100)}%</td></tr>)}</tbody></NativeTable> : <FeedbackEmptyState title="决策实验尚无样本" description="先在设置中选择研究设计；实验性介入还需单独明确同意。" />}
            <details className="feedback-evidence-details"><summary>算法边界、数据说明与全部协议</summary>
            <section className="feedback-center-section">
              <header><span><ShieldCheck size={18} /><strong>算法卡与边界</strong></span><NativeButton className="native-action-button" type="button" onClick={exportResearchData}><Download size={15} /><span>导出匿名研究结构</span></NativeButton></header>
              <div className="feedback-insight-list">
                <article data-tone="neutral"><strong>预期用途</strong><small>{FEEDBACK_ALGORITHM_CARD.intendedUse}</small></article>
                <article data-tone="neutral"><strong>禁止用途</strong><small>{FEEDBACK_ALGORITHM_CARD.prohibitedUse.join('、')}</small></article>
                <article data-tone="neutral"><strong>核心结果</strong><small>{FEEDBACK_ALGORITHM_CARD.metrics.join('、')}</small></article>
                <article data-tone="neutral"><strong>版本与回滚</strong><small>事件 {FEEDBACK_ALGORITHM_CARD.versions.event} · 策略 {FEEDBACK_ALGORITHM_CARD.versions.policy} · 教练 {FEEDBACK_ALGORITHM_CARD.versions.coach}。{FEEDBACK_ALGORITHM_CARD.rollback}</small></article>
              </div>
            </section>
            <section className="feedback-center-section">
              <header><span><LockKeyhole size={18} /><strong>数据说明</strong></span><small>推断永远不能覆盖用户事实，研究导出不含正文</small></header>
              <div className="feedback-insight-list">
                <article data-tone="neutral"><strong>收集</strong><small>{FEEDBACK_DATA_STATEMENT.collected.join('、')}</small></article>
                <article data-tone="neutral"><strong>不收集</strong><small>{FEEDBACK_DATA_STATEMENT.excluded.join('、')}</small></article>
                <article data-tone="neutral"><strong>推断与保留</strong><small>{FEEDBACK_DATA_STATEMENT.inferencePolicy} {FEEDBACK_DATA_STATEMENT.retention}</small></article>
              </div>
            </section>
            <section className="feedback-center-section">
              <header><span><GitCompareArrows size={18} /><strong>验证协议登记</strong></span><small>这里公开协议状态，不把尚未完成的外部研究写成结果</small></header>
              <div className="feedback-insight-list">{validationProtocols.map((protocol) => <article data-tone={protocol.status === 'ready-for-external-review' ? 'positive' : 'neutral'} key={protocol.id}><strong>{protocol.label} · {protocol.status === 'collecting' ? '采集中' : protocol.status === 'ready-for-external-review' ? '协议可供外部审查' : '已规划'}</strong><small>{protocol.evidenceRequired} · 当前样本 {protocol.sampleCount ?? 0}{protocol.blockers?.length ? ` · 待满足：${protocol.blockers.join('；')}` : ''}</small></article>)}</div>
            </section>
            <section className="feedback-center-section">
              <header><span><CalendarClock size={18} /><strong>长期结果与决策实验</strong></span><small>30/90/180 天独立报告；未入组、A/A、Shadow 与 MRT 分臂展示</small></header>
              <div className="feedback-insight-list">
                {longitudinal.map((point) => <article data-tone="neutral" key={point.horizonDays}><strong>{point.horizonDays} 天 · {point.sampleCount ? `明确有效 ${Math.round(point.value * 100)}%` : '证据不足'}</strong><small>{point.sampleCount ? `样本 ${point.sampleCount} · 95% 区间 ${Math.round(point.low * 100)}%–${Math.round(point.high * 100)}% · 独立完成 ${Math.round(point.independenceRate * 100)}% · 复发 ${Math.round(point.relapseRate * 100)}% · 跨场景迁移 ${Math.round(point.transferRate * 100)}%` : '样本 0 · 95% 区间 — · 独立完成 — · 复发 — · 跨场景迁移 —'}</small></article>)}
                {decisionStudy.length ? decisionStudy.map((arm) => <article data-tone="neutral" key={arm.arm}><strong>决策实验 · {arm.arm}</strong><small>{arm.sampleCount} 个决策时刻 · 实际介入率 {Math.round(arm.interventionRate * 100)}%</small></article>) : <article data-tone="neutral"><strong>决策实验尚无样本</strong><small>先在设置中选择 Shadow、A/A 或微随机设计；实验性介入还需要单独明确同意。</small></article>}
              </div>
            </section>
            </details>
          </div>
        ) : null}

        {view === 'settings' ? (
          <div className="feedback-settings-view" data-archive-open={archiveOpen || undefined}>
            <section className="feedback-privacy-section">
              <header className="feedback-section-heading"><strong>隐私与节奏</strong><p>本机即时保存并同步结构化信号。</p></header>
              <div className="feedback-settings-checks">
                <NativeCheckbox rootClassName="native-toggle" checked={settings.enabled} onChange={(event) => onSettingsChange({ enabled: event.target.checked })} label="启用反馈层" />
                <NativeCheckbox rootClassName="native-toggle" checked={settings.promptAfterGeneration} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ promptAfterGeneration: event.target.checked })} label="生成后显示轻反馈" />
                <NativeCheckbox rootClassName="native-toggle" checked={settings.captureSystemNotices} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ captureSystemNotices: event.target.checked })} label="保留最近系统回应" />
                <NativeCheckbox rootClassName="native-toggle" checked={settings.coachEnabled} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ coachEnabled: event.target.checked })} label="启用证据型教练" />
                <NativeCheckbox rootClassName="native-toggle" checked={settings.adaptiveInterventionsEnabled} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ adaptiveInterventionsEnabled: event.target.checked })} label="启用最小必要自适应反馈" />
                <NativeCheckbox rootClassName="native-toggle" checked={settings.fadeOutEnabled} disabled={!settings.enabled || !settings.adaptiveInterventionsEnabled} onChange={(event) => onSettingsChange({ fadeOutEnabled: event.target.checked })} label="能力稳定后主动减少反馈" />
              </div>
              <div className="feedback-settings-fields">
                <label><span>教练介入强度</span><NativeMenu value={settings.coachingMode} disabled={!settings.enabled || !settings.coachEnabled} onChange={(event) => onSettingsChange({ coachingMode: event.target.value as FeedbackSettings['coachingMode'] })}><option value="gentle">轻柔 · 仅关键节点</option><option value="balanced">平衡 · 每日一个重点</option><option value="active">积极 · 主动提示模式</option></NativeMenu></label>
                <label><span>安静时段开始</span><NativeMenu value={settings.quietHoursStart} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ quietHoursStart: Number(event.target.value) })}>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}</NativeMenu></label>
                <label><span>安静时段结束</span><NativeMenu value={settings.quietHoursEnd} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ quietHoursEnd: Number(event.target.value) })}>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}</NativeMenu></label>
                <label><span>反馈保留时间</span><NativeMenu value={settings.retentionDays} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ retentionDays: Number(event.target.value) })}><option value={0}>长期保留</option><option value={30}>30 天</option><option value={90}>90 天</option><option value={180}>180 天</option><option value={365}>1 年</option><option value={1095}>3 年</option></NativeMenu></label>
              </div>
              <NativeCheckbox rootClassName="native-toggle" checked={settings.trainingReminders} disabled={!settings.enabled} onChange={(event) => event.target.checked ? void enableReminders() : onSettingsChange({ trainingReminders: false })} label="到期验证系统提醒" />
              {reminderMessage ? <small className="feedback-settings-message">{reminderMessage}</small> : null}
              <NativeCheckbox rootClassName="native-toggle" checked={settings.sensitiveMode} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ sensitiveMode: event.target.checked })} label="今后的敏感训练：仅保存结构，不保存正文" />
              <details className="feedback-advanced-settings feedback-research-settings" open={researchSettingsOpen} onToggle={(event) => setResearchSettingsOpen(event.currentTarget.open)}>
                <summary>研究与实验（高级）</summary>
                <div className="feedback-research-content">
                  <p className="feedback-secondary-copy">展开状态</p>
                  <label><span>自适应决策研究设计</span><NativeMenu value={settings.researchDesign} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ researchDesign: event.target.value as FeedbackSettings['researchDesign'] })}><option value="off">关闭</option><option value="shadow">Shadow · 只记录不介入</option><option value="aa">A/A · 同策略双臂校验</option><option value="micro-randomized">MRT · 逐时刻随机介入</option></NativeMenu></label>
                  <NativeCheckbox rootClassName="native-toggle" checked={settings.researchModeEnabled} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ researchModeEnabled: event.target.checked })} label="允许个人实验随机分配并记录概率" />
                  <NativeCheckbox rootClassName="native-toggle" checked={settings.allowExperimentalInterventions} disabled={!settings.enabled || !['aa', 'micro-randomized'].includes(settings.researchDesign)} onChange={(event) => onSettingsChange({ allowExperimentalInterventions: event.target.checked })} label="我明确同意实验性反馈介入（可随时关闭）" />
                </div>
              </details>
            </section>
            <details className="feedback-data-management feedback-archive-settings" open={archiveOpen} onToggle={(event) => {
              const open = event.currentTarget.open
              setArchiveOpen(open)
              if (open) window.requestAnimationFrame(() => document.querySelector('.feedback-center-sheet > .native-sheet-body')?.scrollTo({ top: 0 }))
            }}>
              <summary>数据管理（高级）</summary>
              <div className="feedback-archive-content">
                <p className="feedback-secondary-copy">反馈归档导入/导出与研究导出。</p>
                <div className="feedback-archive-password"><span>反馈归档密码（可选）</span><NativeTextField aria-label="反馈归档密码" autoComplete="new-password" aria-invalid={!archivePasswordValid} disabled={archiveExportBusy} type="password" value={archivePassword} onChange={(event) => { setArchivePassword(event.target.value); setArchiveMessage('') }} /></div>
                <div className="feedback-training-actions">
                  <NativeButton className="native-action-button" type="button" busy={archiveExportBusy} busyLabel="正在导出反馈归档" onClick={exportArchive} disabled={!events.length || !archivePasswordValid}>导出归档</NativeButton>
                <NativeTextField
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (!file) return
                    setArchiveMessage('')
                    try {
                      assertFeedbackArchiveFileSize(file)
                      setPendingArchiveFile(file)
                    } catch (error) {
                      setArchiveMessage(error instanceof Error ? error.message : '反馈归档文件过大')
                    }
                  }}
                />
                  <NativeButton className="native-action-button" disabled={archiveExportBusy || !archivePasswordValid} type="button" onClick={() => importInputRef.current?.click()}>导入归档</NativeButton>
                  <NativeButton className="native-action-button danger-text" type="button" onClick={onClear} disabled={archiveExportBusy || !events.length}>清空记录</NativeButton>
                </div>
                <header className="feedback-section-heading"><strong>查看判断细节</strong><p>候选动作、收益、打扰、风险、依赖风险与不确定性。</p></header>
                <NativeTable className="feedback-evidence-table"><thead><tr><th>候选动作</th><th>保守净收益</th><th>选择概率</th></tr></thead><tbody>{notificationDecision.candidates.map((candidate) => <tr key={candidate.id}><td>{FEEDBACK_ACTION_LABELS[candidate.action]}</td><td>{candidate.scoreLowerBound.toFixed(2)}</td><td>{Math.round(candidate.probability * 100)}%</td></tr>)}</tbody></NativeTable>
                <p className="feedback-focus-notice">密码不合规则就地提示；导入中停用重复提交。</p>
                {!archivePasswordValid ? <small role="alert">归档密码至少需要 8 个 UTF-8 字节，当前为 {archivePasswordBytes} 字节。</small> : null}
                {archiveMessage && !pendingArchiveFile ? <small className="feedback-settings-message" role="status">{archiveMessage}</small> : null}
                <NativeButton className="native-action-button" type="button" onClick={() => setArchiveOpen(false)}>返回设置</NativeButton>
              </div>
            </details>
            <details className="feedback-evidence-details"><summary>更多反馈设置与说明</summary>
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
              <header><span><CalendarClock size={18} /><strong>系统何时提醒</strong></span><small>只有预计帮助明显大于打扰时才主动提醒</small></header>
              <div className="feedback-insight-list">
                <article data-tone={notificationDecision.chosenAction === 'none' ? 'neutral' : 'positive'}>
                  <strong>{notificationDecision.chosenAction === 'none' ? '当前保持安静' : '当前允许一个最小反馈'}</strong>
                  <small>{notificationDecision.candidates.find((candidate) => candidate.action === notificationDecision.chosenAction)?.reason}</small>
                </article>
              </div>
              <details className="feedback-data-management"><summary>候选动作的完整收益与风险</summary><div className="feedback-insight-list feedback-decision-details">{notificationDecision.candidates.map((candidate) => <article data-tone={candidate.action === notificationDecision.chosenAction ? 'positive' : 'neutral'} key={candidate.id}><strong>{FEEDBACK_ACTION_LABELS[candidate.action]} · 保守净收益 {candidate.scoreLowerBound.toFixed(2)} · 选择概率 {Math.round(candidate.probability * 100)}%</strong><small>收益 {candidate.expectedBenefit.toFixed(2)} − 打扰 {candidate.burden.toFixed(2)} − 风险 {candidate.risk.toFixed(2)} − 依赖风险 {candidate.dependencyRisk.toFixed(2)}；不确定性 {candidate.uncertainty.toFixed(2)}。{candidate.reason}</small></article>)}</div></details>
            </section>
            <section className="feedback-center-section">
              <header><span><MessageCircleQuestion size={18} /><strong>训练系统也接受反馈</strong></span><small>你的评价会成为可追踪事件，用于降低打扰与改进提示方式</small></header>
              <div className="feedback-check-in-grid">
                <article className="feedback-check-in-card"><span className="feedback-check-in-title"><CalendarClock size={18} /><span><strong>最近的验证提醒</strong><small>内容和时机是否适合你？</small></span></span><div className="feedback-option-row" role="group" aria-label="评价验证提醒"><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('reminder', 'helpful', 'on-time')}>有帮助</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('reminder', 'partial', 'right-content-wrong-time')}>内容对，时机不对</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('reminder', 'unhelpful', 'too-frequent')}>太频繁</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('reminder', 'unhelpful', 'not-relevant')}>不相关</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => { onRateTrainingExperience('reminder', 'unhelpful', 'disabled-by-user'); onSettingsChange({ trainingReminders: false }) }}>不再收到此类提醒</NativeButton></div></article>
                <article className="feedback-check-in-card"><span className="feedback-check-in-title"><Sparkles size={18} /><span><strong>最近的教练建议</strong><small>是否帮助你采取下一步？</small></span></span><div className="feedback-option-row" role="group" aria-label="评价教练建议"><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('coach', 'helpful', 'actionable')}>有帮助</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('coach', 'partial', 'too-complex')}>太复杂</NativeButton><NativeButton className="feedback-option" type="button" onClick={() => onRateTrainingExperience('coach', 'unhelpful', 'not-relevant')}>没帮助</NativeButton></div></article>
              </div>
            </section>
              <section className="feedback-capability-explanation"><ShieldCheck size={20} /><span><strong>你拥有并控制全部训练数据</strong><p>单条删除会跨设备清除原文并阻止离线数据复活；导出包含版本与关联关系，但不包含已删除记录。教练观察只引用可追溯证据，不进行人格判断。</p></span></section>
            </details>
          </div>
        ) : null}
      </NativeSheet>
    </DialogPortal>
    {pendingArchiveFile ? (
      <DialogPortal>
        <NativeSheet
          className="feedback-archive-choice-sheet"
          overlayClassName="feedback-center-overlay"
          placement="center"
          footer={(
            <div className="feedback-archive-choice-actions">
              <NativeButton className="native-action-button" disabled={archiveImportBusy} type="button" onClick={() => setPendingArchiveFile(null)}>取消</NativeButton>
              <NativeButton className="native-action-button primary" disabled={archiveImportBusy || !archivePasswordValid} type="button" onClick={() => importPendingArchive('merge')}>安全合并</NativeButton>
              <NativeButton className="native-action-button danger-text" disabled={archiveImportBusy || !archivePasswordValid} type="button" onClick={() => importPendingArchive('replace')}>完全替换</NativeButton>
            </div>
          )}
          label="选择反馈归档导入方式"
          onClose={archiveImportBusy ? undefined : () => setPendingArchiveFile(null)}
          title="如何导入这份反馈归档？"
        >
          <p className="feedback-archive-notice">已选择归档文件。文件名只用于本次选择，不写入反馈事件、同步记录或研究导出。</p>
          <div className="feedback-archive-password">
            <span>反馈归档密码（可选）</span>
            <NativeTextField aria-label="反馈归档密码（可选）" autoComplete="current-password" aria-invalid={!archivePasswordValid} disabled={archiveImportBusy} type="password" value={archivePassword} onChange={(event) => { setArchivePassword(event.target.value); setArchiveMessage('') }} />
          </div>
          <p className="feedback-archive-notice feedback-archive-warning">安全合并保留现有记录；完全替换使用导入记录替换当前反馈归档。</p>
          {!archivePasswordValid ? <p className="feedback-archive-error" role="alert">归档密码至少需要 8 个 UTF-8 字节，当前为 {archivePasswordBytes} 字节。</p> : archiveMessage ? <p className="feedback-archive-error" role="alert">{archiveMessage}</p> : null}
        </NativeSheet>
      </DialogPortal>
    ) : null}
    </>
  )
}