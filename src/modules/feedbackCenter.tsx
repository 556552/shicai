import {
  Activity,
  ArrowRight,
  Brain,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  CircleDot,
  Download,
  HeartPulse,
  History,
  LineChart,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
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
  type FeedbackTrainingOutcome,
  type FeedbackTrainingRecord,
  type FeedbackTrainingStatus,
  type FeedbackTrainingVerification,
} from './feedbackTraining'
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

type FeedbackCenterView = 'capability' | 'history' | 'review' | 'settings' | 'train'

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
  onExport: () => void
  onOpenHistory: (loop: FeedbackLoop) => void | Promise<void>
  onRecordTrainingAdjustment: (loopId: string, context: FeedbackTrainingContext, note: string, delayDays: number) => void
  onRecordTrainingCalibration: (loopId: string, context: FeedbackTrainingContext, note: string) => void
  onRecordTrainingOutcome: (
    loopId: string,
    context: FeedbackTrainingContext,
    value: FeedbackTrainingOutcome,
    note: string,
    durationMinutes?: number,
  ) => void
  onReflect: (loopId: string, value: string, note?: string) => void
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

const TRAINING_STEP_LABELS = ['预测', '行动', '结果', '校准', '调整'] as const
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
  onExport,
  onOpenHistory,
  onRecordTrainingAdjustment,
  onRecordTrainingCalibration,
  onRecordTrainingOutcome,
  onReflect,
  onSettingsChange,
  onVerifyTraining,
  pending,
  settings,
}: FeedbackCenterProps) {
  const [view, setView] = useState<FeedbackCenterView>('train')
  const [activeTrainingId, setActiveTrainingId] = useState<string | null>(null)
  const [trainingStep, setTrainingStep] = useState(0)
  const [title, setTitle] = useState('')
  const [context, setContext] = useState<FeedbackTrainingContext>('work')
  const [prediction, setPrediction] = useState('')
  const [confidence, setConfidence] = useState(70)
  const [result, setResult] = useState('')
  const [outcome, setOutcome] = useState<FeedbackTrainingOutcome>('partial')
  const [duration, setDuration] = useState('')
  const [calibration, setCalibration] = useState('')
  const [adjustment, setAdjustment] = useState('')
  const [delayDays, setDelayDays] = useState(1)
  const [parentLoopId, setParentLoopId] = useState<string | undefined>()
  const [historySearch, setHistorySearch] = useState('')
  const [historyContext, setHistoryContext] = useState<'all' | FeedbackTrainingContext>('all')
  const [historyStatus, setHistoryStatus] = useState<'all' | FeedbackTrainingStatus>('all')
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null)
  const [reflectionNotes, setReflectionNotes] = useState<Record<string, string>>({})

  const records = useMemo(() => feedbackTrainingRecords(events), [events])
  const trainingSummary = useMemo(() => feedbackTrainingSummary(events), [events])
  const capabilities = useMemo(() => feedbackTrainingCapabilities(events), [events])
  const dailyCounts = useMemo(() => feedbackTrainingDailyCounts(events), [events])
  const maxDailyCount = Math.max(1, ...dailyCounts.map((item) => item.count))
  const activeRecord = records.find((record) => record.id === activeTrainingId)
  const selectedRecord = records.find((record) => record.id === selectedRecordId) ?? records[0]
  const filteredRecords = records.filter((record) => {
    const query = historySearch.trim().toLocaleLowerCase('zh-CN')
    const textMatches = !query || [record.title, record.prediction, record.result, record.calibration, record.adjustment, record.verification]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase('zh-CN')
      .includes(query)
    return textMatches
      && (historyContext === 'all' || record.context === historyContext)
      && (historyStatus === 'all' || record.status === historyStatus)
  })
  const dueTrainingRecords = records.filter((record) => isFeedbackTrainingDue(record))
  const recentEvents = activeFeedbackEvents(events)
    .filter((event) => event.meta?.training !== true && event.value !== 'history-linked')
    .slice(-16)
    .reverse()
  const latestCheckIns = latestFeedbackCheckIns(events)
  const now = new Date()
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
    setPrediction('')
    setConfidence(70)
    setResult('')
    setOutcome('partial')
    setDuration('')
    setCalibration('')
    setAdjustment('')
    setDelayDays(1)
    setParentLoopId(undefined)
  }

  function beginTraining() {
    if (!title.trim() || !prediction.trim()) return
    const loopId = onBeginTraining({ confidence, context, parentLoopId, prediction, title })
    setActiveTrainingId(loopId)
    setTrainingStep(1)
  }

  function resumeTraining(record: FeedbackTrainingRecord) {
    setActiveTrainingId(record.id)
    setTitle(record.title)
    setContext(record.context)
    setPrediction(record.prediction)
    setConfidence(record.confidence)
    setResult(record.result ?? '')
    setOutcome(record.outcome ?? 'partial')
    setDuration(record.durationMinutes === undefined ? '' : String(record.durationMinutes))
    setCalibration(record.calibration ?? '')
    setAdjustment(record.adjustment ?? '')
    setParentLoopId(record.parentLoopId)
    setTrainingStep(feedbackTrainingNextStage(record))
    setView('train')
  }

  function repeatTraining(record: FeedbackTrainingRecord) {
    resetTraining()
    setTitle(record.title)
    setContext(record.context)
    setPrediction(record.adjustment ? `应用“${record.adjustment}”后，我预计：` : '')
    setParentLoopId(record.id)
    setView('train')
  }

  function saveTrainingResult() {
    if (!activeTrainingId || !result.trim()) return
    const parsedDuration = Number(duration)
    onRecordTrainingOutcome(
      activeTrainingId,
      activeRecord?.context ?? context,
      outcome,
      result,
      Number.isFinite(parsedDuration) && parsedDuration >= 0 ? parsedDuration : undefined,
    )
    setTrainingStep(3)
  }

  function saveCalibration() {
    if (!activeTrainingId || !calibration.trim()) return
    onRecordTrainingCalibration(activeTrainingId, activeRecord?.context ?? context, calibration)
    setTrainingStep(4)
  }

  function saveAdjustment() {
    if (!activeTrainingId || !adjustment.trim()) return
    onRecordTrainingAdjustment(activeTrainingId, activeRecord?.context ?? context, adjustment, delayDays)
    setSelectedRecordId(activeTrainingId)
    setView('history')
  }

  function deleteTraining(record: FeedbackTrainingRecord) {
    if (!window.confirm(`确认删除“${record.title}”的完整反馈训练记录？此操作会同步到其他设备。`)) return
    onDeleteTraining(record.id)
    if (activeTrainingId === record.id) resetTraining()
  }

  const summaryItems = [
    ['今日训练', trainingSummary.todayCount],
    ['待验证', trainingSummary.pendingCount],
    ['7 日训练', trainingSummary.sevenDayCount],
    ['有效调整', `${Math.round(trainingSummary.effectiveRate * 100)}%`],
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
            <NativeButton className="native-action-button" type="button" onClick={onExport} disabled={!events.length}>
              <Download size={16} /><span>导出反馈</span>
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
            { label: '历史', value: 'history' },
            { label: '回顾', value: 'review' },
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
                      disabled={index > trainingStep}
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
                    <span><strong>行动前，你预计会发生什么？</strong><small>先记录预测，行动后才有可以校准的基线。</small></span>
                    <div className="feedback-training-field-row">
                      <label><span>场景</span><NativeMenu value={context} onChange={(event) => setContext(event.target.value as FeedbackTrainingContext)}><option value="work">工作</option><option value="learning">学习</option><option value="life">生活</option></NativeMenu></label>
                      <label className="feedback-training-field-grow"><span>这次行动</span><NativeTextField maxLength={160} placeholder="例如：30 分钟完成报告提纲" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
                    </div>
                    <label><span>具体预测</span><NativeTextArea maxLength={500} placeholder="写下可观察、可对照的结果" rows={3} value={prediction} onChange={(event) => setPrediction(event.target.value)} /></label>
                    <label><span className="feedback-training-range-label"><span>我有多确定</span><strong>{confidence}%</strong></span><NativeTextField className="feedback-training-range" type="range" min={10} max={100} step={10} value={confidence} onChange={(event) => setConfidence(Number(event.target.value))} /></label>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button primary" disabled={!settings.enabled || !title.trim() || !prediction.trim()} type="button" onClick={beginTraining}><Target size={16} /><span>保存预测并开始行动</span></NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 1 ? (
                  <div className="feedback-training-form">
                    <span><strong>保持目标，先去行动</strong><small>系统不会连续打断；完成或决定停止时，再回来记录事实。</small></span>
                    <div className="feedback-training-current-target"><CircleDot size={18} /><span><small>当前目标</small><strong>{activeRecord?.title ?? title}</strong><p>{activeRecord?.prediction ?? prediction}</p></span></div>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button primary" type="button" onClick={() => setTrainingStep(2)}><CheckCircle2 size={16} /><span>行动结束，记录结果</span></NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 2 ? (
                  <div className="feedback-training-form">
                    <span><strong>实际发生了什么？</strong><small>记录可观察事实，不评价自己的人格。</small></span>
                    <NativeSegmentedControl label="真实结果" value={outcome} onChange={setOutcome} options={Object.entries(FEEDBACK_TRAINING_OUTCOME_LABELS).map(([value, label]) => ({ label, value: value as FeedbackTrainingOutcome }))} />
                    <NativeTextArea aria-label="真实结果事实" maxLength={500} placeholder="例如：用了 42 分钟，提纲完成，下一步仍不够清晰" rows={3} value={result} onChange={(event) => setResult(event.target.value)} />
                    <label className="feedback-training-duration"><span>实际用时（分钟，可选）</span><NativeTextField inputMode="decimal" min={0} type="number" value={duration} onChange={(event) => setDuration(event.target.value)} /></label>
                    <div className="feedback-training-actions"><NativeButton className="native-action-button" type="button" onClick={() => setTrainingStep(1)}>上一步</NativeButton><NativeButton className="native-action-button primary" disabled={!result.trim()} type="button" onClick={saveTrainingResult}>保存结果并校准</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 3 ? (
                  <div className="feedback-training-form">
                    <span><strong>预测和真实结果之间，最重要的差距是什么？</strong><small>系统保留事实对照，原因由你判断。</small></span>
                    <div className="feedback-training-comparison"><span><small>预测 · {activeRecord?.confidence ?? confidence}%</small><strong>{activeRecord?.prediction ?? prediction}</strong></span><ArrowRight size={18} /><span><small>真实结果 · {activeRecord?.outcome ? FEEDBACK_TRAINING_OUTCOME_LABELS[activeRecord.outcome] : FEEDBACK_TRAINING_OUTCOME_LABELS[outcome]}</small><strong>{activeRecord?.result ?? result}</strong></span></div>
                    <NativeTextArea aria-label="校准发现" maxLength={500} placeholder="例如：我对完成内容判断较准，但低估了澄清下一步所需的时间" rows={3} value={calibration} onChange={(event) => setCalibration(event.target.value)} />
                    <div className="feedback-training-actions"><NativeButton className="native-action-button primary" disabled={!calibration.trim()} type="button" onClick={saveCalibration}>保存校准发现</NativeButton></div>
                  </div>
                ) : null}

                {trainingStep === 4 ? (
                  <div className="feedback-training-form">
                    <span><strong>下一次只调整一件事</strong><small>调整越少，下一轮反馈越能说明问题。</small></span>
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
              <NativeSearchField aria-label="搜索反馈训练历史" placeholder="搜索目标、结果或调整" value={historySearch} onValueChange={setHistorySearch} />
              <NativeMenu aria-label="筛选场景" value={historyContext} onChange={(event) => setHistoryContext(event.target.value as typeof historyContext)}><option value="all">全部场景</option><option value="work">工作</option><option value="learning">学习</option><option value="life">生活</option></NativeMenu>
              <NativeMenu aria-label="筛选状态" value={historyStatus} onChange={(event) => setHistoryStatus(event.target.value as typeof historyStatus)}><option value="all">全部状态</option><option value="recording">进行中</option><option value="calibrating">待校准</option><option value="adjusting">待写调整</option><option value="pending">待验证</option><option value="verified">已验证</option></NativeMenu>
            </div>
            {records.length ? (
              <div className="feedback-history-layout">
                <section className="feedback-history-list" aria-label="反馈训练历史记录">
                  <header><span><strong>训练记录</strong><small>{filteredRecords.length} 条符合条件</small></span></header>
                  {filteredRecords.length ? filteredRecords.map((record) => (
                    <NativeButton aria-pressed={selectedRecord?.id === record.id} className="feedback-training-record-button" key={record.id} type="button" onClick={() => setSelectedRecordId(record.id)}>
                      <span><strong>{record.title}</strong><small>{formatFeedbackTime(record.createdAt)} · {FEEDBACK_TRAINING_CONTEXT_LABELS[record.context]}</small><small>信心 {record.confidence}% → {trainingResultLabel(record)}</small></span>
                      <i data-tone={recordStatusTone(record)}>{TRAINING_STATUS_LABELS[record.status]}</i>
                    </NativeButton>
                  )) : <NativeEmptyState description="调整搜索或筛选条件后再试。" icon={<History size={22} />} title="没有匹配的训练记录" />}
                </section>

                {selectedRecord ? (
                  <article className="feedback-history-detail">
                    <header>
                      <span><small>{formatFeedbackTime(selectedRecord.createdAt)} · {FEEDBACK_TRAINING_CONTEXT_LABELS[selectedRecord.context]}</small><strong>{selectedRecord.title}</strong></span>
                      <div><span className="feedback-training-status" data-tone={recordStatusTone(selectedRecord)}>{TRAINING_STATUS_LABELS[selectedRecord.status]}</span><NativeButton className="native-action-button danger-text" type="button" onClick={() => deleteTraining(selectedRecord)}><Trash2 size={14} /><span>删除</span></NativeButton></div>
                    </header>
                    <div className="feedback-history-events">
                      <span><i>1</i><span><small>行动前预测 · 信心 {selectedRecord.confidence}%</small><strong>{selectedRecord.prediction}</strong></span></span>
                      <span><i>2</i><span><small>真实结果 · {trainingResultLabel(selectedRecord)}{selectedRecord.durationMinutes === undefined ? '' : ` · ${selectedRecord.durationMinutes} 分钟`}</small><strong>{selectedRecord.result ?? '等待记录真实结果'}</strong></span></span>
                      <span><i>3</i><span><small>校准发现</small><strong>{selectedRecord.calibration ?? '等待比较预测与真实结果'}</strong></span></span>
                      <span><i>4</i><span><small>下一次调整</small><strong>{selectedRecord.adjustment ?? '等待写下一个可控制的调整'}</strong></span></span>
                      <span data-complete={Boolean(selectedRecord.verificationEvent)}><i>5</i><span><small>延迟验证{selectedRecord.followUpAt ? ` · ${formatFeedbackTime(selectedRecord.followUpAt)}` : ''}</small><strong>{selectedRecord.verificationEvent ? `${FEEDBACK_TRAINING_VERIFICATION_LABELS[selectedRecord.verificationValue ?? 'skipped']} · ${selectedRecord.verification ?? '已完成验证'}` : '等待回到真实行动中验证'}</strong></span></span>
                    </div>
                    {selectedRecord.parentLoopId ? <p className="feedback-training-lineage"><RotateCcw size={15} />这次训练承接了上一轮调整</p> : null}
                    {selectedRecord.status === 'pending' ? <VerificationEditor record={selectedRecord} onVerify={(value, note) => onVerifyTraining(selectedRecord.id, selectedRecord.context, value, note)} /> : null}
                    <div className="feedback-training-actions">
                      {selectedRecord.status !== 'pending' && selectedRecord.status !== 'verified' ? <NativeButton className="native-action-button primary" type="button" onClick={() => resumeTraining(selectedRecord)}>继续训练</NativeButton> : null}
                      {selectedRecord.adjustment ? <NativeButton className="native-action-button" type="button" onClick={() => repeatTraining(selectedRecord)}><RotateCcw size={15} /><span>把调整带入下一轮</span></NativeButton> : null}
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
          </div>
        ) : null}

        {view === 'review' ? (
          <div className="feedback-review-view">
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

            <section className="feedback-center-section">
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
            <section className="feedback-capability-grid">
              {capabilities.map((capability) => <article key={capability.id}><span><strong>{capability.label}</strong><small>{capability.sampleCount ? `${capability.sampleCount} 次证据` : '等待数据'}</small></span><strong>{Math.round(capability.value * 100)}%</strong><NativeProgressBar aria-label={`${capability.label} ${Math.round(capability.value * 100)}%`} value={capability.value} /><p>{capability.detail}</p></article>)}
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
                <label><span>反馈保留时间</span><NativeMenu value={settings.retentionDays} disabled={!settings.enabled} onChange={(event) => onSettingsChange({ retentionDays: Number(event.target.value) })}><option value={30}>30 天</option><option value={90}>90 天</option><option value={180}>180 天</option><option value={365}>365 天</option></NativeMenu></label>
              </div>
            </section>
            <section className="feedback-capability-explanation"><ShieldCheck size={20} /><span><strong>删除会跨设备生效</strong><p>单条训练删除后，服务端清除该闭环原文并保留不含内容的删除标记，防止离线设备把旧记录重新同步回来。导出文件不会包含已删除记录。</p></span></section>
          </div>
        ) : null}
      </NativeSheet>
    </DialogPortal>
  )
}
