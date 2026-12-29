import '../styles/apple-learning-source.css'
import '../styles/apple-learning-workspace.css'
import {
  CalendarClock,
  CheckCircle2,
  Copy,
  GraduationCap,
  Pencil,
  Play,
  Search,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import learningBrainAsset from '../assets/learning/recommendation-brain.svg'
import fileTextAsset from '../assets/states/file-text-note.svg'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import {
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeSegmentedControl,
  NativeSelectField,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import { useConfigTemplateBackend, useLearningBackend } from './backendHooks'
import { errorMessage } from './appSupport'
import type { ConfigTemplate } from './configTemplateTypes'
import { LearningMethodEditor } from './learningMethodEditor'
import {
  BUILT_IN_LEARNING_METHODS,
  LEARNING_ERROR_LABELS,
  LEARNING_GOAL_LABELS,
  LEARNING_METHOD_CATEGORY_LABELS,
  learningMethodById,
  learningMethodFromTemplate,
  recommendLearningMethod,
} from './learningMethods'
import { LearningSourceReference } from './learningSourceReference'
import type {
  LearningErrorType,
  LearningGoal,
  LearningMethod,
  LearningOverview,
  LearningSession,
  LearningStartSource,
} from './learningTypes'

type LearningWorkspaceTab = 'today' | 'practice' | 'progress' | 'methods'

export type LearningWorkspaceProps = {
  dueCount: number
  upcomingCount: number
  pendingSource: LearningStartSource | null
  reviewContent: ReactNode
  progressContent: ReactNode
  onBeginDueReview: () => void
  onConsumePendingSource: () => void
}

const tabOptions = [
  { value: 'today', label: '今天' },
  { value: 'practice', label: '练习' },
  { value: 'progress', label: '进展' },
  { value: 'methods', label: '方法' },
] satisfies Array<{ value: LearningWorkspaceTab; label: string }>

const goalOptions = Object.entries(LEARNING_GOAL_LABELS).map(([value, label]) => ({
  value: value as LearningGoal,
  label,
}))
const durationOptions = [
  { value: '5', label: '5分钟' },
  { value: '15', label: '15分钟' },
  { value: '30', label: '30分钟' },
  { value: '60', label: '60分钟' },
]
const confidenceOptions = [
  { value: 1, label: '不确定' },
  { value: 2, label: '有些把握' },
  { value: 3, label: '比较确定' },
  { value: 4, label: '非常确定' },
]
const resultOptions = [
  { value: 0, label: '没完成' },
  { value: 0.5, label: '有些模糊' },
  { value: 0.75, label: '基本完成' },
  { value: 1, label: '掌握' },
]
const METHOD_PREVIEW_LIMIT = 12
const RECOMMENDED_METHOD_LIMIT = 3

function learningErrorLabel(value: string) {
  return LEARNING_ERROR_LABELS[value as Exclude<LearningErrorType, ''>] ?? value
}

function methodEvidenceLabel(method: LearningMethod) {
  if (method.evidence === 'core') return '核心方法'
  if (method.evidence === 'strong') return '效果稳定'
  if (method.evidence === 'conditional') return '条件方法'
  return '辅助方法'
}

function LearningMethodCard({
  method,
  selected,
  onUse,
  actions,
}: {
  method: LearningMethod
  selected: boolean
  onUse: () => void
  actions?: ReactNode
}) {
  return (
    <article className={selected ? 'learning-method-card selected' : 'learning-method-card'}>
      <div className="learning-method-card-head">
        <span>{LEARNING_METHOD_CATEGORY_LABELS[method.category]} · {methodEvidenceLabel(method)}</span>
      </div>
      <strong>{method.name}</strong>
      <p>{method.summary}</p>
      <small>适合：{method.suitableFor}</small>
      <ol>
        {method.steps.slice(0, 4).map((step) => <li key={step.key}>{step.title}</li>)}
      </ol>
      <NativeButton className={selected ? 'native-action-button primary' : 'native-action-button'} type="button" onClick={onUse}>
        <span>{selected ? '已选择' : '使用此方法'}</span>
      </NativeButton>
      {actions ? <div className="learning-method-card-actions">{actions}</div> : null}
    </article>
  )
}

function LearningSessionRunner({
  session,
  methodName,
  busy,
  onAdvance,
  onAbandon,
}: {
  session: LearningSession
  methodName: string
  busy: boolean
  onAdvance: (payload: {
    response: string
    score: number | null
    confidence: number
    usedHint: boolean
    errorType: LearningErrorType
    durationMs: number
  }) => void | Promise<void>
  onAbandon: () => void | Promise<void>
}) {
  const step = session.steps[session.currentStep]
  const [response, setResponse] = useState('')
  const [score, setScore] = useState<number | null>(null)
  const [confidence, setConfidence] = useState(0)
  const [usedHint, setUsedHint] = useState(false)
  const [errorType, setErrorType] = useState<LearningErrorType>('')
  const startedAt = useRef(0)
  const [message, setMessage] = useState('')

  useEffect(() => {
    startedAt.current = Date.now()
  }, [])

  if (!step) {
    return (
      <NativeEmptyState
        icon={<CheckCircle2 size={24} />}
        title="本次学习已经完成"
        description="学习记录已保存，系统会把结果用于后续复习和薄弱项判断。"
      />
    )
  }

  async function submitStep() {
    if (!response.trim() && !step.optional && !['feedback', 'schedule'].includes(step.action)) {
      setMessage('请先完成当前步骤，或写下你的思考')
      return
    }
    setMessage('')
    await onAdvance({
      response: response.trim(),
      score,
      confidence,
      usedHint,
      errorType,
      durationMs: Math.max(0, Date.now() - startedAt.current),
    })
  }

  return (
    <section className="learning-session" aria-label="学习会话">
      <header>
        <div>
          <span className="eyebrow">{methodName}</span>
          <strong>{session.sourceTitle}</strong>
          <small>{session.currentStep + 1} / {session.steps.length} · 预计 {session.durationMinutes} 分钟</small>
        </div>
        <NativeButton className="native-action-button" type="button" title="结束本次学习" onClick={() => void onAbandon()} disabled={busy}>
          <span>结束</span>
        </NativeButton>
      </header>
      <div className="learning-session-progress" aria-hidden="true">
        <i style={{ width: session.currentStep ? undefined : 8, transform: session.currentStep ? `scaleX(${session.currentStep / session.steps.length})` : undefined }} />
      </div>
      <article>
        <span>{step.title}</span>
        <h2>{step.prompt}</h2>
        <NativeTextArea
          value={response}
          onChange={(event) => setResponse(event.target.value)}
          placeholder="写下你的回答、解释、步骤或反思……"
          rows={8}
          disabled={busy}
          aria-label={step.prompt}
          autoFocus
        />
        {session.sourceType !== 'manual' && session.sourceId ? (
          <LearningSourceReference sessionId={session.id} onReveal={() => setUsedHint(true)} />
        ) : null}
      </article>
      <div className="learning-session-feedback">
        <div>
          <small>你有多确定？</small>
          <div className="learning-choice-row" role="group" aria-label="你有多确定？">
            {confidenceOptions.map((option) => (
              <NativeButton
                className={confidence === option.value ? 'native-action-button active' : 'native-action-button'}
                type="button"
                aria-pressed={confidence === option.value}
                disabled={busy}
                onClick={() => setConfidence(option.value)}
                key={option.value}
              >
                {option.label}
              </NativeButton>
            ))}
          </div>
        </div>
        <div>
          <small>这一步完成得怎么样？</small>
          <div className="learning-choice-row" role="group" aria-label="这一步完成得怎么样？">
            {resultOptions.map((option) => (
              <NativeButton
                className={score === option.value ? 'native-action-button active' : 'native-action-button'}
                type="button"
                aria-pressed={score === option.value}
                disabled={busy}
                onClick={() => setScore(option.value)}
                key={option.value}
              >
                {option.label}
              </NativeButton>
            ))}
          </div>
        </div>
        <div>
          <small>提示使用情况 · 点击下方按钮切换</small>
          <div className="learning-choice-row">
            <NativeButton
              className="native-action-button active"
              type="button"
              aria-pressed={usedHint}
              disabled={busy}
              onClick={() => setUsedHint((current) => !current)}
            >
              {usedHint ? '已使用提示' : '独立完成'}
            </NativeButton>
          </div>
        </div>
        {score !== null && score < 0.75 ? (
          <NativeSelectField<LearningErrorType>
            label="主要困难"
            value={errorType}
            onChange={setErrorType}
            options={[
              { value: '', label: '暂不分类' },
              ...Object.entries(LEARNING_ERROR_LABELS).map(([value, label]) => ({
                value: value as LearningErrorType,
                label,
              })),
            ]}
          />
        ) : null}
      </div>
      {message ? <p className="learning-inline-message" role="alert">{message}</p> : null}
      <footer>
        <NativeButton className="native-action-button primary" type="button" onClick={() => void submitStep()} disabled={busy}>
          <span>{session.currentStep + 1 >= session.steps.length ? '完成学习' : '继续'}</span>
        </NativeButton>
      </footer>
    </section>
  )
}

export function LearningWorkspace({
  dueCount,
  upcomingCount,
  pendingSource,
  reviewContent,
  progressContent,
  onBeginDueReview,
  onConsumePendingSource,
}: LearningWorkspaceProps) {
  const backend = useLearningBackend()
  const templateBackend = useConfigTemplateBackend()
  const [tab, setTab] = useState<LearningWorkspaceTab>('today')
  const [overview, setOverview] = useState<LearningOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadRequest, setLoadRequest] = useState({ overview: true, templates: true })
  const [loadFailures, setLoadFailures] = useState({ overview: '', templates: '' })
  const [selectedMethodId, setSelectedMethodId] = useState('active-recall')
  const [customTemplates, setCustomTemplates] = useState<ConfigTemplate[]>([])
  const [methodEditor, setMethodEditor] = useState<{ template: ConfigTemplate | null } | null>(null)
  const [methodQuery, setMethodQuery] = useState('')
  const [methodPickerQuery, setMethodPickerQuery] = useState('')
  const [expandedMethodCategories, setExpandedMethodCategories] = useState<Set<string>>(() => new Set())
  const [pendingDeleteTemplateId, setPendingDeleteTemplateId] = useState<number | null>(null)
  const [source, setSource] = useState<LearningStartSource>({
    sourceType: 'manual',
    sourceId: null,
    sourceTitle: '',
  })
  const availableMethods = useMemo(() => {
    const methods = new Map(BUILT_IN_LEARNING_METHODS.map((method) => [method.id, method]))
    customTemplates
      .map(learningMethodFromTemplate)
      .filter((method): method is LearningMethod => Boolean(method))
      .forEach((method) => methods.set(method.id, method))
    return [...methods.values()]
  }, [customTemplates])
  const customTemplateByMethodId = useMemo(() => new Map(customTemplates.flatMap((template) => {
    const method = learningMethodFromTemplate(template)
    return method ? [[method.id, template] as const] : []
  })), [customTemplates])
  const selectedMethod = availableMethods.find((method) => method.id === selectedMethodId)
    ?? learningMethodById(selectedMethodId)
  const consumedSource = useRef<LearningStartSource | null>(null)
  const [goal, setGoal] = useState<LearningGoal>(selectedMethod.defaultGoal)
  const [duration, setDuration] = useState(`${selectedMethod.defaultMinutes}`)
  // 自定义方法可配置任意合法时长，当前值需要在控件中可见并保持选中。
  const availableDurationOptions = useMemo(() => durationOptions.some((option) => option.value === duration)
    ? durationOptions
    : [...durationOptions, { value: duration, label: `${duration}分钟` }].sort((left, right) => Number(left.value) - Number(right.value)), [duration])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [messageKind, setMessageKind] = useState<'notice' | 'completion'>('notice')
  const recommendation = useMemo(() => recommendLearningMethod({
    goal,
    sourceType: source.sourceType,
    sourceTitle: source.sourceTitle,
    hasWeakErrors: Boolean(overview?.stats.weakErrors.length),
  }), [goal, overview?.stats.weakErrors.length, source.sourceTitle, source.sourceType])
  const recommendedMethod = availableMethods.find((method) => method.id === recommendation.methodId)
    ?? learningMethodById(recommendation.methodId)
  const recommendedMethods = useMemo(
    () => {
      const alternatives = availableMethods.filter((method) => method.id !== recommendedMethod.id)
      // 优先展示同类方法，避免相邻推荐偏离本次学习目标。
      return [recommendedMethod,
        ...alternatives.filter((method) => method.category === recommendedMethod.category),
        ...alternatives.filter((method) => method.category !== recommendedMethod.category),
      ].slice(0, RECOMMENDED_METHOD_LIMIT)
    },
    [availableMethods, recommendedMethod],
  )
  const methodPickerGroups = useMemo(() => {
    const query = methodPickerQuery.trim().toLocaleLowerCase()
    return Object.entries(LEARNING_METHOD_CATEGORY_LABELS).map(([category, label]) => ({
      category,
      label,
      methods: availableMethods.filter((method) => method.category === category && method.id !== selectedMethod.id && method.id !== recommendedMethod.id && (!query
        || `${method.name} ${method.summary} ${method.suitableFor}`.toLocaleLowerCase().includes(query))),
    })).filter((group) => group.methods.length)
  }, [availableMethods, methodPickerQuery, recommendedMethod.id, selectedMethod.id])
  const methodPickerMatchCount = methodPickerGroups.reduce((sum, group) => sum + group.methods.length, 0)

  useEffect(() => {
    let active = true
    // 成功数据到达即展示，不等待另一来源超时；重试也不覆盖已加载的学习进度。
    void Promise.allSettled([
      loadRequest.overview ? backend.loadOverview().then((result) => {
        if (active) setOverview(result)
      }) : Promise.resolve(),
      loadRequest.templates ? templateBackend.loadConfigTemplates().then((templates) => {
        if (active) setCustomTemplates(templates.filter((template) => template.templateType === 'learning'))
      }) : Promise.resolve(),
    ])
      .then(([result, templates]) => {
        if (!active) return
        setLoadFailures({
          overview: result.status === 'rejected' ? `学习记录加载失败：${result.reason instanceof Error ? result.reason.message : String(result.reason)}` : '',
          templates: templates.status === 'rejected' ? `学习方法加载失败：${templates.reason instanceof Error ? templates.reason.message : String(templates.reason)}` : '',
        })
        setLoading(false)
      })
    return () => { active = false }
  }, [backend, loadRequest, templateBackend])

  useEffect(() => {
    if (consumedSource.current === pendingSource) return
    consumedSource.current = pendingSource
    if (!pendingSource) return
    const pendingRecommendation = recommendLearningMethod({
      goal,
      sourceType: pendingSource.sourceType,
      sourceTitle: pendingSource.sourceTitle,
      hasWeakErrors: Boolean(overview?.stats.weakErrors.length),
    })
    const method = availableMethods.find((item) => item.id === pendingRecommendation.methodId)
      ?? learningMethodById(pendingRecommendation.methodId)
    // A selected material is external input that replaces the local practice draft.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSource(pendingSource)
    setSelectedMethodId(method.id)
    setGoal(method.defaultGoal)
    setDuration(`${method.defaultMinutes}`)
    setTab('practice')
    onConsumePendingSource()
  }, [availableMethods, goal, onConsumePendingSource, overview?.stats.weakErrors.length, pendingSource])

  function chooseMethod(method: LearningMethod) {
    setSelectedMethodId(method.id)
    setGoal(method.defaultGoal)
    setDuration(`${method.defaultMinutes}`)
    setTab('practice')
  }

  function saveCustomMethod(input: {
    name: string
    description: string
    config: Record<string, unknown>
  }) {
    return runAction(async () => {
      const result = await templateBackend.saveConfigTemplate('learning', input.name, input.description || null, input.config, null)
      const learningTemplates = result.templates.filter((template) => template.templateType === 'learning')
      const savedTemplate = [...learningTemplates].reverse().find((template) => template.name === input.name)
      const savedMethod = savedTemplate ? learningMethodFromTemplate(savedTemplate) : null
      setCustomTemplates(learningTemplates)
      setMethodEditor(null)
      setMethodQuery(input.name)
      if (savedMethod) {
        setSelectedMethodId(savedMethod.id)
        setExpandedMethodCategories((current) => new Set(current).add(savedMethod.category))
      }
      setTab('methods')
      setMessage('自定义学习方法已保存并定位')
    })
  }

  function copyCustomMethod(template: ConfigTemplate) {
    void runAction(async () => {
      const result = await templateBackend.copyConfigTemplate(template.id)
      setCustomTemplates(result.templates.filter((item) => item.templateType === 'learning'))
      setMessage('学习方法副本已创建')
    })
  }

  function deleteCustomMethod(template: ConfigTemplate) {
    if (pendingDeleteTemplateId !== template.id) {
      setPendingDeleteTemplateId(template.id)
      return
    }
    void runAction(async () => {
      const result = await templateBackend.deleteConfigTemplate(template.id)
      setCustomTemplates(result.templates.filter((item) => item.templateType === 'learning'))
      setPendingDeleteTemplateId(null)
      setMessage('自定义学习方法已删除')
    })
  }

  async function runAction(action: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    setMessageKind('notice')
    try {
      await action()
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  function startSession() {
    const sourceTitle = source.sourceTitle.trim()
    if (!sourceTitle) {
      setMessageKind('notice')
      setMessage('请填写本次要学习的内容')
      return
    }
    void runAction(async () => {
      const result = await backend.startSession({
        ...source,
        sourceTitle,
        methodId: selectedMethod.id,
        methodVersion: selectedMethod.version,
        goal,
        durationMinutes: Number(duration),
        steps: selectedMethod.steps,
      })
      setOverview(result.overview)
    })
  }

  function beginScheduledReview(review: LearningSession) {
    void runAction(async () => {
      const result = await backend.startSession({
        reviewSessionId: review.id,
        sourceType: review.sourceType,
        sourceId: review.sourceId,
        sourceTitle: review.sourceTitle,
        methodId: review.methodId,
        methodVersion: review.methodVersion,
        goal: review.goal,
        durationMinutes: review.durationMinutes,
        steps: review.steps,
      })
      setOverview(result.overview)
      setTab('practice')
    })
  }

  function advanceSession(input: {
    response: string
    score: number | null
    confidence: number
    usedHint: boolean
    errorType: LearningErrorType
    durationMs: number
  }) {
    const session = overview?.activeSession
    const step = session?.steps[session.currentStep ?? 0]
    if (!session || !step) return
    const nextStep = session.currentStep + 1
    void runAction(async () => {
      const result = await backend.advanceSession({
        sessionId: session.id,
        stepKey: step.key,
        actionType: step.action,
        response: input.response,
        score: input.score,
        confidence: input.confidence,
        usedHint: input.usedHint,
        errorType: input.errorType,
        durationMs: input.durationMs,
        feedback: {},
        nextStep,
        completed: nextStep >= session.steps.length,
      })
      setOverview(result.overview)
      if (!result.overview.activeSession) {
        setMessageKind('completion')
        setMessage(result.session.reviewIntervalDays
          ? `本次学习已完成，系统将在 ${result.session.reviewIntervalDays} 天后安排复习`
          : '本次学习已完成，记录已经保存')
        setTab('today')
      }
    })
  }

  function abandonSession() {
    const session = overview?.activeSession
    if (!session) return
    void runAction(async () => {
      const result = await backend.abandonSession(session.id)
      setOverview(result.overview)
      setMessage('本次学习已结束，已完成的步骤仍然保留')
    })
  }

  const methodsByCategory = useMemo(() => {
    const query = methodQuery.trim().toLocaleLowerCase()
    return Object.entries(LEARNING_METHOD_CATEGORY_LABELS).map(([category, label]) => ({
      category,
      label,
      methods: availableMethods.filter((method) => method.category === category && (!query
        || `${method.name} ${method.summary} ${method.suitableFor}`.toLocaleLowerCase().includes(query))),
    }))
  }, [availableMethods, methodQuery])
  const matchingMethodCount = methodsByCategory.reduce((sum, group) => sum + group.methods.length, 0)

  function toggleMethodCategory(category: string) {
    setExpandedMethodCategories((current) => {
      const next = new Set(current)
      if (next.has(category)) next.delete(category)
      else next.add(category)
      return next
    })
  }
  const activeSession = overview?.activeSession ?? null
  const dueLearningReviews = overview?.dueReviews ?? []
  const totalUpcomingReviews = upcomingCount + (overview?.upcomingReviewCount ?? 0)
  const stats = overview?.stats
  const totalTodayItems = dueCount + dueLearningReviews.length + (activeSession ? 1 : 0)
  const loadError = Object.values(loadFailures).filter(Boolean).join('；')
  const overviewStatusTitle = loading ? '正在加载学习记录…' : '学习记录暂不可用'
  const overviewStatusDescription = loading
    ? '读取完成后将显示学习进度与到期复习。'
    : '请重试加载，已保存的学习记录会在读取成功后显示。'
  const overviewStatus = <NativeEmptyState role="status" title={overviewStatusTitle} description={overviewStatusDescription} />

  return (
    <div className="learning-workspace">
      <NativeSegmentedControl<LearningWorkspaceTab>
        className="learning-workspace-tabs"
        label="学习中心"
        value={tab}
        onChange={setTab}
        options={tabOptions}
      />
      {loadError ? <div className="learning-notice" role="alert">
        <p>{loadError}</p>
        <NativeButton
          className="native-action-button"
          busy={loading}
          busyLabel="正在加载"
          disabled={busy}
          onClick={() => {
            setLoading(true)
            setLoadRequest({ overview: Boolean(loadFailures.overview), templates: Boolean(loadFailures.templates) })
          }}
        >重试加载</NativeButton>
      </div> : null}
      {message ? <div className={`learning-notice${messageKind === 'completion' ? ' learning-completion-notice' : ''}`} role="status">
        {messageKind === 'completion' ? <NativeAssetIcon asset={fileTextAsset} size={14} /> : null}
        {message}
      </div> : null}

      {tab === 'today' ? (
        <div className="learning-today">
          <section className="learning-today-hero">
            <div>
              <span className="eyebrow">今天</span>
              <h2>{!overview ? overviewStatusTitle : activeSession ? '继续上次的进度' : totalTodayItems ? '保持今天的学习节奏' : '开始一次有目标的学习'}</h2>
              <p>
                {!overview ? overviewStatusDescription : activeSession
                  ? `${activeSession.sourceTitle} · ${activeSession.currentStep + 1}/${activeSession.steps.length}`
                  : totalTodayItems || totalUpcomingReviews || stats?.completedSessions
                    ? `到期 ${dueLearningReviews.length + dueCount} 项 · 未来复习 ${totalUpcomingReviews} 项 · 本周完成 ${stats?.completedSessions ?? 0} 次`
                    : '还没有学习记录。从一次练习开始，或从素材详情选择开始学习。'}
              </p>
            </div>
            <NativeButton
              className="native-action-button primary learning-primary-action"
              type="button"
              disabled={busy || !overview}
              onClick={() => {
                if (activeSession) setTab('practice')
                else if (dueLearningReviews[0]) beginScheduledReview(dueLearningReviews[0])
                else if (dueCount) onBeginDueReview()
                else setTab('practice')
              }}
            >
              <span>
                {activeSession
                  ? '继续学习'
                  : dueLearningReviews.length
                    ? `复习：${dueLearningReviews[0].sourceTitle}`
                    : dueCount
                      ? `开始复习 ${dueCount} 项`
                      : '去练习'}
              </span>
            </NativeButton>
          </section>

          {stats && (stats.todayMinutes || stats.completedSessions) ? (
          <section className="learning-today-summary" aria-label="今日学习概览">
            <article><span><small>今日实际用时</small><strong>{stats.todayMinutes}<em> 分钟</em></strong></span></article>
            <article><span><small>近七日练习得分</small><strong>{stats.averageScore}<em>%</em></strong></span></article>
            <article><span><small>提示使用</small><strong>{stats.hintRate}<em>%</em></strong></span></article>
          </section>
          ) : null}

          {dueLearningReviews.length ? (
            <section className="learning-scheduled-reviews" aria-label="到期学习复习">
              <header>
                <div><CalendarClock size={20} /><span><strong>学习复习</strong><small>根据上次表现安排在接近遗忘时重新练习</small></span></div>
                <small>{dueLearningReviews.length} 项到期</small>
              </header>
              <div>
                {dueLearningReviews.map((review) => (
                  <article key={review.id}>
                    <span>
                      <strong>{review.sourceTitle}</strong>
                      <small>{availableMethods.find((method) => method.id === review.methodId)?.name ?? review.methodId} · 上次间隔 {review.reviewIntervalDays ?? 1} 天</small>
                    </span>
                    <NativeButton className="native-action-button" type="button" disabled={busy} onClick={() => beginScheduledReview(review)}>
                      <Play size={15} fill="currentColor" />
                      <span>开始复习</span>
                    </NativeButton>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {reviewContent}
        </div>
      ) : null}

      {tab === 'practice' ? (
        !overview ? overviewStatus : activeSession ? (
          <LearningSessionRunner
            key={`${activeSession.id}:${activeSession.currentStep}`}
            session={activeSession}
            methodName={availableMethods.find((method) => method.id === activeSession.methodId)?.name ?? activeSession.methodId}
            busy={busy}
            onAdvance={advanceSession}
            onAbandon={abandonSession}
          />
        ) : (
          <div className="learning-practice">
            <section className="learning-practice-builder">
              <header>
                <div>
                  <h2>设置练习</h2>
                </div>
              </header>
              <label className="learning-source-field">
                <span>本次学习内容</span>
                <NativeTextField
                  value={source.sourceTitle}
                  onChange={(event) => {
                    setSource((current) => ({ ...current, sourceTitle: event.target.value }))
                    if (message === '请填写本次要学习的内容') setMessage('')
                  }}
                  placeholder="例如：牛顿第二定律、英语虚拟语气、项目复盘"
                  aria-invalid={message === '请填写本次要学习的内容'}
                  aria-describedby={message === '请填写本次要学习的内容' ? 'learning-source-error' : undefined}
                />
                {message === '请填写本次要学习的内容' ? (
                  <small id="learning-source-error" className="learning-field-error" role="alert">请填写本次要学习的内容</small>
                ) : null}
              </label>
              <div className="learning-builder-grid">
                <div className="learning-method-picker">
                  <label className="learning-method-search-field">
                    <span>学习方法</span>
                  <NativeTextField
                    aria-label="筛选学习方法"
                    value={methodPickerQuery}
                    onChange={(event) => setMethodPickerQuery(event.target.value)}
                    placeholder="搜索名称、用途或场景"
                  />
                  </label>
                  <label className="learning-selected-method">
                    <span>已选方法</span>
                  <NativeMenu
                    aria-label="选择学习方法"
                    value={selectedMethod.id}
                    onChange={(event) => {
                      const method = availableMethods.find((item) => item.id === event.target.value) ?? learningMethodById(event.target.value)
                      chooseMethod(method)
                      setMethodPickerQuery('')
                    }}
                  >
                    <optgroup label="当前与推荐">
                      <option value={selectedMethod.id}>{selectedMethod.name}</option>
                      {recommendedMethod.id !== selectedMethod.id ? <option value={recommendedMethod.id}>推荐：{recommendedMethod.name}</option> : null}
                    </optgroup>
                    {methodPickerQuery.trim() ? methodPickerGroups.map((group) => (
                      <optgroup label={group.label} key={group.category}>
                        {group.methods.map((method) => <option value={method.id} key={method.id}>{method.name}</option>)}
                      </optgroup>
                    )) : null}
                  </NativeMenu>
                  <small>{methodPickerQuery.trim() ? `匹配 ${methodPickerMatchCount} 种方法` : '先选推荐方法，或搜索全部方法'}</small>
                  </label>
                </div>
                <NativeSelectField<LearningGoal>
                  className="learning-goal-picker"
                  label="学习目标"
                  value={goal}
                  onChange={setGoal}
                  options={goalOptions}
                />
              </div>
              <div className="learning-duration">
                <small>可用时间</small>
                <NativeSegmentedControl<string>
                  label="可用学习时间"
                  value={duration}
                  onChange={setDuration}
                  options={availableDurationOptions}
                />
              </div>
              <div className="learning-method-preview">
                <NativeAssetIcon asset={learningBrainAsset} size={20} />
                <span>
                  <strong>{selectedMethod.name}</strong>
                  <span className="learning-method-rationale">
                    <small>{selectedMethod.summary}</small>
                    <small>
                      {selectedMethod.id === recommendedMethod.id ? `推荐理由：${recommendation.reason}` : `系统当前推荐 ${recommendedMethod.name}：${recommendation.reason}`}
                    </small>
                  </span>
                </span>
                <ol>
                  {selectedMethod.steps.map((step) => <li key={step.key}>{step.title}</li>)}
                </ol>
              </div>
              <NativeButton
                className="native-action-button primary"
                type="button"
                onClick={startSession}
                disabled={busy || !source.sourceTitle.trim()}
                title={!source.sourceTitle.trim() ? '请先填写本次要学习的内容' : undefined}
              >
                <span>开始学习</span>
                {!source.sourceTitle.trim() ? <small aria-hidden="true">（请先填写学习内容）</small> : null}
              </NativeButton>
            </section>
            <section className="learning-recommended">
              <header><div><strong>为你推荐：{recommendedMethod.name}</strong></div></header>
              <div className="learning-method-grid compact">
                {recommendedMethods.map((method) => (
                  <LearningMethodCard
                    method={method}
                    selected={method.id === selectedMethod.id}
                    onUse={() => chooseMethod(method)}
                    key={method.id}
                  />
                ))}
              </div>
            </section>
          </div>
        )
      ) : null}

      {tab === 'progress' ? (
        <div className="learning-progress">
          {!overview ? overviewStatus : stats?.completedSessions ? (
          <section className="learning-progress-hero">
            <div><TrendingUp size={22} /><span><small>近七日练习得分</small><strong>{stats.averageScore}<em>%</em></strong></span></div>
            <div><Target size={22} /><span><small>信心偏差</small><strong>{stats.confidenceGap}<em>%</em></strong></span></div>
            <div><CheckCircle2 size={22} /><span><small>完成学习会话</small><strong>{stats.completedSessions}</strong></span></div>
          </section>
          ) : (
            <NativeEmptyState
              icon={<GraduationCap size={22} />}
              title="还没有学习记录"
              description="完成一次练习后，这里会显示近七日表现和信心偏差。"
            />
          )}
          {stats?.weakErrors.length ? (
            <section className="learning-weak-errors">
              <header><strong>近期薄弱点</strong><small>根据学习过程中的错误分类汇总</small></header>
              <div>{stats.weakErrors.map((item) => <span key={item.errorType}>{learningErrorLabel(item.errorType)} <b>{item.count}</b></span>)}</div>
            </section>
          ) : null}
          {(overview?.skillStates ?? []).length ? (
            <section className="learning-skill-states">
              <header>
                <strong>学习者状态</strong>
                <small>练习得分按步骤统计；记得率与遗忘率来自复习反馈，无反馈时显示“—”。</small>
              </header>
              <div>
                {(overview?.skillStates ?? []).slice(0, 12).map((state) => (
                  <article key={`${state.sourceType}:${state.sourceId ?? state.sourceTitle}`}>
                    <span>
                      <strong>{state.sourceTitle}</strong>
                      <small>{state.attemptCount} 步练习记录 · {state.masteryScore === null
                        ? '掌握程度待评估'
                        : `最近得分 ${state.masteryScore}%`} · 信心偏差 {state.confidenceGap}% · 提示使用 {state.hintRate}%{state.dominantError ? ` · 主要困难：${learningErrorLabel(state.dominantError)}` : ''}</small>
                    </span>
                    {/* 同一条建议不重复显示；不同的后续建议仍完整保留。 */}
                    {state.recommendation && state.recommendation !== state.sourceTitle ? <p>{state.recommendation}</p> : null}
                  </article>
                ))}
              </div>
            </section>
          ) : null}
          {progressContent}
        </div>
      ) : null}
      {tab !== 'progress' ? (
        <div className="learning-progress learning-progress-contract" aria-hidden="true" inert>
          {progressContent}
        </div>
      ) : null}

      {tab === 'methods' ? (
        <div className="learning-method-library">
          <header>
            <div>
              <h2>学习方法</h2>
            </div>
            <NativeButton className="native-action-button primary" type="button" onClick={() => setMethodEditor({ template: null })}>
              <span>创建方法</span>
            </NativeButton>
          </header>
          {methodEditor ? (
            <LearningMethodEditor
              key={methodEditor.template?.id ?? 'new'}
              template={methodEditor.template}
              busy={busy}
              onCancel={() => setMethodEditor(null)}
              onSave={saveCustomMethod}
            />
          ) : null}
          <div className="learning-method-toolbar">
            <label className="learning-method-search-field">
              <span>搜索名称、用途或适用场景</span>
            <NativeTextField
              aria-label="搜索学习方法"
              fieldClassName="learning-method-search"
              value={methodQuery}
              onChange={(event) => setMethodQuery(event.target.value)}
              placeholder=""
            />
            </label>
            <small>{methodQuery.trim() ? `找到 ${matchingMethodCount} 种方法` : `共 ${availableMethods.length} 种方法`}</small>
          </div>
          {!matchingMethodCount ? (
            <NativeEmptyState
              icon={<Search size={22} />}
              title="没有找到相关方法"
              description="尝试搜索“记忆、阅读、编程、同伴、专注”等更宽泛的关键词。"
            />
          ) : null}
          {methodsByCategory.filter((group) => group.methods.length).map((group) => {
            const expanded = Boolean(methodQuery.trim()) || expandedMethodCategories.has(group.category)
            const visibleMethods = expanded ? group.methods : group.methods.slice(0, METHOD_PREVIEW_LIMIT)
            return (
              <section key={group.category}>
                <div className="learning-method-section-title"><strong>{group.label}</strong><small>{group.methods.length} 种方法</small></div>
                <div className="learning-method-grid">
                  {visibleMethods.map((method) => {
                    const template = customTemplateByMethodId.get(method.id)
                    return (
                      <LearningMethodCard
                        method={method}
                        selected={method.id === selectedMethod.id}
                        onUse={() => chooseMethod(method)}
                        actions={template ? (
                          <>
                            <NativeButton className="native-icon-action" type="button" title="编辑方法" onClick={() => setMethodEditor({ template })}><Pencil size={15} /></NativeButton>
                            <NativeButton className="native-icon-action" type="button" title="复制方法" onClick={() => copyCustomMethod(template)}><Copy size={15} /></NativeButton>
                            <NativeButton className="native-icon-action danger" type="button" title={pendingDeleteTemplateId === template.id ? '确认删除方法' : '删除方法'} onClick={() => deleteCustomMethod(template)}>
                              <Trash2 size={15} />
                              {pendingDeleteTemplateId === template.id ? <span>确认</span> : null}
                            </NativeButton>
                          </>
                        ) : undefined}
                        key={method.id}
                      />
                    )
                  })}
                </div>
                {!methodQuery.trim() && group.methods.length > METHOD_PREVIEW_LIMIT ? (
                  <NativeButton className="native-action-button learning-method-expand" type="button" onClick={() => toggleMethodCategory(group.category)}>
                    {expanded ? '收起本分类' : `查看全部 ${group.methods.length} 种`}
                  </NativeButton>
                ) : null}
              </section>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}