import { formatDisplayDateTime } from './displayDateTime'
import { formatCompetitionNumber as number } from './competitionDisplay'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Play, RefreshCw } from 'lucide-react'
import { COMPETITION_EXACT_LIMIT, DEFAULT_COMPETITION_INPUT, normalizeCompetitionInput, type CompetitionInput } from '../../shared/competition.mjs'
import { subscribeServerChanges } from '../serverEvents'
import { NativeButton } from '../ui/NativeButton'
import { NativeEmptyState } from '../ui/NativeEmptyState'
import { DesignStateIcon } from '../ui/DesignStateIcon'
import { NativeSegmentedControl } from '../ui/NativeSegmentedControl'
import { randomId } from './appSupport'
import { advanceCompetitionRound, compareCompetitionRun, createCompetitionRun, deleteCompetitionRun, getCompetitionRun, listCompetitionRuns, loadCompetitionCohort, type CompetitionCohortState, type CompetitionRun, type CompetitionRunPage } from './competitionBackend'
import { CompetitionInputPanel } from './competitionInputPanel'
import { CompetitionReportPanel } from './competitionReportPanel'
import { CompetitionRoundForm, type CompetitionRoundDraft } from './competitionRoundForm'
import { CompetitionTrendPanel } from './competitionTrendPanel'
import { useServerChangeRefresh } from './useServerChangeRefresh'
import { WorkspacePageOverview } from './workspaceIdentity'
import '../styles/apple-competition.css'

type CompetitionTab = 'input' | 'report' | 'trend' | 'history'
const CHANGE_RESOURCES = ['competition'] as const
const TABS = [{ value: 'input', label: '录入与配置' }, { value: 'report', label: '竞争报告' }, { value: 'trend', label: '多轮趋势' }, { value: 'history', label: '模拟历史' }] satisfies Array<{ value: CompetitionTab; label: string }>
const message = (error: unknown) => error instanceof Error ? error.message : '请求未完成，请稍后重试。'


/** 中文注释：正式报告由后端创建并保存；页面只持有编辑草稿，避免预览或重试悄悄更换对手。 */
export function CompetitionWorkspace() {
  const pageRef = useRef<HTMLElement | null>(null)
  const [input, setInput] = useState<CompetitionInput>(() => normalizeCompetitionInput({ ...DEFAULT_COMPETITION_INPUT, seed: randomId() }))
  const [run, setRun] = useState<CompetitionRun | null>(null)
  const [tab, setTab] = useState<CompetitionTab>('input')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState<CompetitionRunPage>({ items: [], hasMore: false })
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const [roundAction, setRoundAction] = useState<'advance' | 'compare' | null>(null)
  const [trackedOpponentId, setTrackedOpponentId] = useState<string | null>(null)
  const [cohortState, setCohortState] = useState<{ runId: number; value: CompetitionCohortState } | null>(null)
  const [cohortFailure, setCohortFailure] = useState<{ runId: number; message: string } | null>(null)
  const cohortSequence = useRef(0)
  const mounted = useRef(false)
  const historySequence = useRef(0)
  const actionSequence = useRef(0)
  const pendingRequest = useRef<{ signature: string; id: string } | null>(null)

  const loadHistory = useCallback(async (beforeId?: number) => {
    const sequence = ++historySequence.current
    try {
      const result = await listCompetitionRuns({ limit: 20, ...(beforeId ? { beforeId } : {}) })
      if (!mounted.current || sequence !== historySequence.current) return
      setHistoryError('')
      setHistory((current) => ({ items: beforeId ? [...current.items, ...result.items.filter((item) => !current.items.some((existing) => existing.id === item.id))] : result.items, hasMore: result.hasMore }))
    } catch (cause) {
      if (mounted.current && sequence === historySequence.current) setHistoryError(message(cause))
    } finally {
      if (mounted.current && sequence === historySequence.current) setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    const sequence = ++historySequence.current
    void listCompetitionRuns({ limit: 20 }).then((result) => {
      if (mounted.current && sequence === historySequence.current) setHistory(result)
    }).catch((cause) => {
      if (mounted.current && sequence === historySequence.current) setHistoryError(message(cause))
    }).finally(() => {
      if (mounted.current && sequence === historySequence.current) setHistoryLoading(false)
    })
    return () => { mounted.current = false; historySequence.current += 1; actionSequence.current += 1 }
  }, [])
  useServerChangeRefresh({ enabled: true, resources: CHANGE_RESOURCES, onRefresh: () => loadHistory() })
  const selectedRunId = run?.id
  const cohort = cohortState && cohortState.runId === selectedRunId ? cohortState.value : null
  const staleRound = Boolean(cohort && cohort.latestRunId !== selectedRunId)
  const cohortError = cohortFailure && cohortFailure.runId === selectedRunId ? cohortFailure.message : ''
  const refreshCohort = useCallback(async () => {
    if (!selectedRunId) return
    const sequence = ++cohortSequence.current
    try {
      const value = await loadCompetitionCohort(selectedRunId)
      if (mounted.current && sequence === cohortSequence.current) { setCohortState({ runId: selectedRunId, value }); setCohortFailure(null) }
    } catch (cause) {
      if (mounted.current && sequence === cohortSequence.current) setCohortFailure({ runId: selectedRunId, message: message(cause) })
    }
  }, [selectedRunId])
  useEffect(() => {
    if (!selectedRunId) return
    const sequence = ++cohortSequence.current
    void loadCompetitionCohort(selectedRunId).then((value) => {
      if (mounted.current && sequence === cohortSequence.current) { setCohortState({ runId: selectedRunId, value }); setCohortFailure(null) }
    }).catch((cause) => {
      if (mounted.current && sequence === cohortSequence.current) setCohortFailure({ runId: selectedRunId, message: message(cause) })
    })
    return () => { cohortSequence.current += 1 }
  }, [selectedRunId])
  useEffect(() => {
    if (!selectedRunId) return
    let refreshTimer = 0
    const unsubscribe = subscribeServerChanges(CHANGE_RESOURCES, (event) => {
      // 合并短时间内的失效事件，同时立即使正在途中的旧结果失效。
      cohortSequence.current += 1
      if (!refreshTimer) refreshTimer = window.setTimeout(() => { refreshTimer = 0; void refreshCohort() }, 100)
      if (event.reason === 'event' && event.command !== 'delete_competition_run' && !event.command.startsWith('restore_')) return
      const sequence = actionSequence.current
      void getCompetitionRun(selectedRunId).then((result) => {
        if (mounted.current && actionSequence.current === sequence) setRun((current) => current?.id === selectedRunId ? result : current)
      }).catch((cause) => {
        // 中文注释：只在服务端明确删除时移除当前报告，暂时断网不能被误判为数据丢失。
        if (mounted.current && actionSequence.current === sequence && message(cause).includes('模拟记录不存在或已删除')) {
          setRun((current) => current?.id === selectedRunId ? null : current)
          setError('这份模拟记录已在其他设备删除，请重新选择记录。')
        }
      })
    })
    return () => { unsubscribe(); window.clearTimeout(refreshTimer) }
  }, [selectedRunId, refreshCohort])

  // 显式打开报告从摘要开始；普通后台刷新不改变用户的阅读位置。
  function showReport(result: CompetitionRun) {
    setRun(result)
    setTab('report')
    pageRef.current?.scrollTo({ top: 0 })
  }

  async function createRun() {
    const sequence = ++actionSequence.current
    setError('')
    setBusy(true)
    try {
      const normalized = normalizeCompetitionInput(input)
      const signature = JSON.stringify(normalized)
      // 中文注释：同一输入失败后继续复用请求 ID，覆盖“服务端已保存但响应丢失”的重试窗口。
      if (pendingRequest.current?.signature !== signature) pendingRequest.current = { signature, id: randomId() }
      const result = await createCompetitionRun(normalized, pendingRequest.current.id)
      if (!mounted.current || sequence !== actionSequence.current) return
      pendingRequest.current = null
      setInput(result.report.input)
      showReport(result)
      setRoundAction(null)
      setTrackedOpponentId(null)
      void loadHistory()
    } catch (cause) {
      if (mounted.current && sequence === actionSequence.current) setError(message(cause))
    } finally {
      if (mounted.current && sequence === actionSequence.current) setBusy(false)
    }
  }

  async function openRun(id: number) {
    const sequence = ++actionSequence.current
    setBusy(true)
    setError('')
    try {
      const result = await getCompetitionRun(id)
      if (!mounted.current || sequence !== actionSequence.current) return
      showReport(result)
      setRoundAction(null)
      setTrackedOpponentId(null)
    } catch (cause) {
      if (mounted.current && sequence === actionSequence.current) setError(message(cause))
    } finally {
      if (mounted.current && sequence === actionSequence.current) setBusy(false)
    }
  }

  async function saveRound(draft: CompetitionRoundDraft) {
    if (!run || !roundAction) return
    const sequence = ++actionSequence.current
    setBusy(true)
    setError('')
    try {
      const normalized = normalizeCompetitionInput(draft.input)
      const signature = JSON.stringify({ mode: roundAction, sourceId: run.id, ...draft, input: normalized })
      if (pendingRequest.current?.signature !== signature) pendingRequest.current = { signature, id: randomId() }
      const result = roundAction === 'advance'
        ? await advanceCompetitionRound({ previousRunId: run.id, requestId: pendingRequest.current.id, input: normalized, intervalDays: draft.intervalDays, config: draft.config })
        : await compareCompetitionRun({ sourceRunId: run.id, requestId: pendingRequest.current.id, input: normalized })
      if (!mounted.current || sequence !== actionSequence.current) return
      pendingRequest.current = null
      showReport(result)
      setRoundAction(null)
      setTrackedOpponentId(null)
      void loadHistory()
    } catch (cause) {
      if (mounted.current && sequence === actionSequence.current) { setError(message(cause)); void refreshCohort() }
    } finally {
      if (mounted.current && sequence === actionSequence.current) setBusy(false)
    }
  }

  async function removeRun(id: number) {
    const sequence = ++actionSequence.current
    setBusy(true)
    setError('')
    try {
      await deleteCompetitionRun(id)
      if (!mounted.current || sequence !== actionSequence.current) return
      setDeleteId(null)
      if (run?.id === id) setRun(null)
      await loadHistory()
    } catch (cause) {
      if (mounted.current && sequence === actionSequence.current) setError(message(cause))
    } finally {
      if (mounted.current && sequence === actionSequence.current) setBusy(false)
    }
  }

  return <section className="competition-page" ref={pageRef} aria-busy={busy}>
    <WorkspacePageOverview module="competition" eyebrow="模拟竞争器" title="模拟排行榜" description="用独立人群分布模拟竞争，比较总分、各部分表现与下一步目标。" />
    <div className="competition-toolbar"><NativeSegmentedControl label="模拟竞争视图" value={tab} options={TABS} onChange={setTab} />{tab === 'report' && run ? <NativeButton disabled={busy} onClick={() => { setInput(normalizeCompetitionInput(run.report.input)); pendingRequest.current = null; setRoundAction(null); setTab('input') }}>创建新的模拟</NativeButton> : null}</div>
    {error ? <div className="competition-error" role="alert">{error}</div> : null}

    {tab === 'input' ? <form onSubmit={(event) => { event.preventDefault(); void createRun() }}>
      <CompetitionInputPanel input={input} disabled={busy} onChange={setInput} />
      <div className="competition-submit-row"><NativeButton type="submit" variant="primary" busy={busy} busyLabel="正在生成并保存" leadingIcon={<Play size={16} />}>生成排行榜并保存</NativeButton><NativeButton disabled={busy} leadingIcon={<RefreshCw size={16} />} onClick={() => { setInput((current) => ({ ...current, seed: randomId() })); pendingRequest.current = null }}>换一批对手</NativeButton><small>更换种子后，点击生成才会创建新记录。</small></div>
      <p className="competition-assumption">所有个人资料均为虚构。班级、学校、市级、省级、全国是独立模拟场景；预设不是实际地区常模。姓名、性别、年龄、职业不参与成绩计算。</p>
    </form> : null}

    {tab === 'report' ? run ? <>
      <div className="competition-round-actions">
        <NativeButton variant="primary" disabled={busy || !cohort || staleRound || Boolean(cohortError)} onClick={() => { setRoundAction('advance'); setError('') }}>录入下一轮成绩</NativeButton>
        <NativeButton disabled={busy || !cohort || staleRound || Boolean(cohortError)} onClick={() => { setRoundAction('compare'); setError('') }}>固定对手重新比较</NativeButton>
        <NativeButton disabled={busy} onClick={() => { setTrackedOpponentId(null); setTab('trend') }}>查看多轮趋势</NativeButton>
        <small title={run.report.evolution ? undefined : '首轮暂无上一轮变化。录入下一轮成绩后，同一批对手会更新，并提供本轮模拟原因。'}>{run.report.evolution ? `正在查看第 ${run.report.evolution.round} 轮` : '首轮基线'}</small>
      </div>
      {staleRound && cohort ? <div className="competition-assumption competition-round-notice" role="status"><span>本群体已有第 {cohort.round} 轮最新记录，当前历史报告保持原样。</span><NativeButton disabled={busy} onClick={() => openRun(cohort.latestRunId)}>查看最新一轮</NativeButton></div> : null}
      {cohortError ? <p className="competition-error" role="alert">{cohortError}<NativeButton disabled={busy} onClick={refreshCohort}>重试读取群体状态</NativeButton></p> : null}
      {roundAction && cohort && !staleRound && !cohortError ? <CompetitionRoundForm key={`${run.id}:${roundAction}`} source={run} mode={roundAction} config={cohort.config ?? run.report.evolution?.config ?? null} busy={busy} onSave={saveRound} onCancel={() => { setRoundAction(null); setError('') }} /> : null}
      <CompetitionReportPanel key={run.id} run={run} onTrackOpponent={(id) => { setTrackedOpponentId(id); setTab('trend') }} />
    </> : <NativeEmptyState icon={<DesignStateIcon name="file" />} title={<span role="heading" aria-level={2}>先生成一份竞争报告</span>} description="输入成绩并选择人群，或从历史打开已经保存的报告。" action={<><NativeButton variant="primary" onClick={() => setTab('input')}>录入成绩</NativeButton><NativeButton onClick={() => setTab('history')}>查看历史</NativeButton></>} /> : null}

    {tab === 'trend' ? run ? <CompetitionTrendPanel key={`${run.id}:${trackedOpponentId ?? ''}`} run={run} initialOpponentId={trackedOpponentId ?? undefined} onOpenRun={(id) => { void openRun(id) }} /> : <NativeEmptyState icon={<DesignStateIcon name="file" />} title={<span role="heading" aria-level={2}>先选择一份报告查看趋势</span>} description="从模拟历史打开同一群体的报告，或先录入首轮成绩。" action={<><NativeButton variant="primary" onClick={() => setTab('history')}>查看历史</NativeButton><NativeButton onClick={() => setTab('input')}>录入成绩</NativeButton></>} /> : null}

    {tab === 'history' ? <section className="competition-card"><header><div><h2>已保存的模拟</h2><p>历史保留当时的成绩、人群配置、种子和结果。</p></div><NativeButton busy={historyLoading} disabled={busy} onClick={() => { setHistoryLoading(true); return loadHistory() }}>刷新</NativeButton></header>
      {historyError ? <div role="alert" className="competition-error"><span>{historyError}</span><NativeButton busy={historyLoading} disabled={busy} onClick={() => { setHistoryLoading(true); return loadHistory() }}>重试读取模拟记录</NativeButton></div> : null}
      {!history.items.length && !historyLoading && !historyError ? <NativeEmptyState icon={<DesignStateIcon name="file" />} title={<span role="heading" aria-level={2}>还没有模拟记录</span>} description="录入成绩并生成排行榜后，会自动保存到这里。" action={<NativeButton variant="primary" onClick={() => setTab('input')}>录入成绩</NativeButton>} /> : null}
      {history.items.length ? <ul className="competition-history-list">{history.items.map((item) => <li key={item.id}>
        <NativeButton className="competition-history-open" disabled={busy} onClick={() => openRun(item.id)}><strong>{item.title}</strong><span>{number(item.userTotal)} / {number(item.maxTotal)} 分 · {number(item.populationSize)} 人 · {item.exact ? '' : '估算约'}第 {number(item.userRank)} 名<time dateTime={item.createdAt}>{formatDisplayDateTime(item.createdAt)}</time></span></NativeButton>
        {deleteId === item.id ? <div className="competition-actions"><span>删除此记录？</span><NativeButton variant="danger-filled" disabled={busy} onClick={() => removeRun(item.id)}>确认删除</NativeButton><NativeButton disabled={busy} onClick={() => setDeleteId(null)}>取消</NativeButton></div> : <NativeButton className="native-action-button danger-text competition-history-delete" aria-label={`删除模拟记录：${item.title}`} disabled={busy} onClick={() => setDeleteId(item.id)}>删除</NativeButton>}
      </li>)}</ul> : null}
      {historyLoading ? <p role="status">正在载入模拟记录…</p> : null}
      {history.hasMore ? <NativeButton disabled={historyLoading || busy} onClick={() => { setHistoryLoading(true); return loadHistory(history.items.at(-1)?.id) }}>加载更早记录</NativeButton> : null}
    </section> : null}
  </section>
}

export function CompetitionInspector() {
  return <div className="competition-inspector"><h2>如何读懂模拟竞争</h2><p>您的输入成绩与独立生成的虚拟人群比较；提高自己的成绩不会抬高对手分数。</p><h3>连续考试与成绩修正</h3><p>“录入下一轮成绩”推进同一批对手的状态并生成模拟事件；“固定对手重新比较”只修正自己的成绩，不推进轮次。刷新或悬停都不会重新抽取结果。</p><h3>完整榜与估算榜</h3><p>最多完整生成 {number(COMPETITION_EXACT_LIMIT - 1)} 名对手；更大场景使用代表样本估算。样本中的第一名不是整个地区的第一名。</p><h3>分部差距</h3><p>重点看总分接近的对手在哪些部分更强，再用真实练习验证。一次分部成绩不能确定长期能力或具体知识缺口。</p><h3>个人资料</h3><p>姓名、性别、年龄、职业仅为虚拟展示。修改姓名库不会改变对手成绩。</p></div>
}