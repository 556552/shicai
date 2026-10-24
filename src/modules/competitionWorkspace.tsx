import { useCallback, useEffect, useRef, useState } from 'react'
import { Play, RefreshCw, Trash2 } from 'lucide-react'
import { COMPETITION_EXACT_LIMIT, DEFAULT_COMPETITION_INPUT, normalizeCompetitionInput, type CompetitionInput } from '../../shared/competition.mjs'
import { subscribeServerChanges } from '../serverEvents'
import { NativeButton } from '../ui/NativeButton'
import { NativeSegmentedControl } from '../ui/NativeSegmentedControl'
import { randomId } from './appSupport'
import { createCompetitionRun, deleteCompetitionRun, getCompetitionRun, listCompetitionRuns, type CompetitionRun, type CompetitionRunPage } from './competitionBackend'
import { CompetitionInputPanel } from './competitionInputPanel'
import { CompetitionReportPanel } from './competitionReportPanel'
import { useServerChangeRefresh } from './useServerChangeRefresh'
import { WorkspacePageOverview } from './workspaceIdentity'
import '../styles/apple-competition.css'

type CompetitionTab = 'input' | 'report' | 'history'
const CHANGE_RESOURCES = ['competition'] as const
const TABS = [{ value: 'input', label: '录入与配置' }, { value: 'report', label: '竞争报告' }, { value: 'history', label: '模拟历史' }] satisfies Array<{ value: CompetitionTab; label: string }>
const message = (error: unknown) => error instanceof Error ? error.message : '请求未完成，请稍后重试。'
const number = (value: number) => new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 }).format(value)

/** 中文注释：正式报告由后端创建并保存；页面只持有编辑草稿，避免预览或重试悄悄更换对手。 */
export function CompetitionWorkspace() {
  const [input, setInput] = useState<CompetitionInput>(() => normalizeCompetitionInput({ ...DEFAULT_COMPETITION_INPUT, seed: randomId() }))
  const [run, setRun] = useState<CompetitionRun | null>(null)
  const [tab, setTab] = useState<CompetitionTab>('input')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState<CompetitionRunPage>({ items: [], hasMore: false })
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [deleteId, setDeleteId] = useState<number | null>(null)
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
  useEffect(() => {
    if (!selectedRunId) return
    return subscribeServerChanges(CHANGE_RESOURCES, (event) => {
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
  }, [selectedRunId])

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
      setRun(result)
      setTab('report')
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
      setRun(result)
      setTab('report')
    } catch (cause) {
      if (mounted.current && sequence === actionSequence.current) setError(message(cause))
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

  return <section className="competition-page" aria-busy={busy}>
    <WorkspacePageOverview module="competition" eyebrow="模拟竞争器" title="模拟排行榜" description="用独立人群分布模拟竞争，比较总分、各部分表现与下一步目标。" />
    <div className="competition-toolbar"><NativeSegmentedControl label="模拟竞争视图" value={tab} options={TABS} onChange={setTab} />{tab === 'report' && run ? <NativeButton disabled={busy} onClick={() => { setInput(normalizeCompetitionInput(run.report.input)); pendingRequest.current = null; setTab('input') }}>复用这份配置比较成绩</NativeButton> : null}</div>
    {error ? <div className="competition-error" role="alert">{error}</div> : null}

    {tab === 'input' ? <form onSubmit={(event) => { event.preventDefault(); void createRun() }}>
      <CompetitionInputPanel input={input} disabled={busy} onChange={setInput} />
      <div className="competition-submit-row"><NativeButton type="submit" variant="primary" busy={busy} busyLabel="正在生成并保存" leadingIcon={<Play size={16} />}>生成排行榜并保存</NativeButton><NativeButton disabled={busy} leadingIcon={<RefreshCw size={16} />} onClick={() => { setInput((current) => ({ ...current, seed: randomId() })); pendingRequest.current = null }}>换一批对手</NativeButton><small>更换种子后，点击生成才会创建新记录。</small></div>
      <p className="competition-assumption">所有个人资料均为虚构。班级、学校、市级、省级、全国是独立模拟场景；预设不是实际地区常模。姓名、性别、年龄、职业不参与成绩计算。</p>
    </form> : null}

    {tab === 'report' ? run ? <CompetitionReportPanel key={run.id} run={run} /> : <div className="competition-empty"><h2>先生成一份竞争报告</h2><p>输入成绩并选择人群，或从历史打开已经保存的报告。</p><NativeButton onClick={() => setTab('input')}>录入成绩</NativeButton><NativeButton onClick={() => setTab('history')}>查看历史</NativeButton></div> : null}

    {tab === 'history' ? <section className="competition-card"><header><div><h2>已保存的模拟</h2><p>历史保留当时的成绩、人群配置、种子和结果。</p></div><NativeButton busy={historyLoading} disabled={busy} leadingIcon={<RefreshCw size={15} />} onClick={() => { setHistoryLoading(true); return loadHistory() }}>刷新</NativeButton></header>
      {historyError ? <p role="alert" className="competition-error">{historyError}</p> : null}
      {!history.items.length && !historyLoading && !historyError ? <p className="competition-muted">还没有模拟记录。生成排行榜后会自动保存。</p> : null}
      <ul className="competition-history-list">{history.items.map((item) => <li key={item.id}>
        <NativeButton className="competition-history-open" disabled={busy} onClick={() => openRun(item.id)}><strong>{item.title}</strong><span>{number(item.userTotal)} / {number(item.maxTotal)} 分 · {number(item.populationSize)} 人 · {item.exact ? '' : '估算约'}第 {number(item.userRank)} 名</span><small>{item.createdAt}</small></NativeButton>
        {deleteId === item.id ? <div className="competition-actions"><span>删除此记录？</span><NativeButton variant="danger" disabled={busy} onClick={() => removeRun(item.id)}>确认删除</NativeButton><NativeButton disabled={busy} onClick={() => setDeleteId(null)}>取消</NativeButton></div> : <NativeButton className="native-icon-button" aria-label={`删除模拟记录：${item.title}`} disabled={busy} onClick={() => setDeleteId(item.id)}><Trash2 size={16} /></NativeButton>}
      </li>)}</ul>
      {historyLoading ? <p role="status">正在载入模拟记录…</p> : null}
      {history.hasMore ? <NativeButton disabled={historyLoading || busy} onClick={() => { setHistoryLoading(true); return loadHistory(history.items.at(-1)?.id) }}>加载更早记录</NativeButton> : null}
    </section> : null}
  </section>
}

export function CompetitionInspector() {
  return <div className="competition-inspector"><h2>如何读懂模拟竞争</h2><p>您的输入成绩与独立生成的虚拟人群比较；提高自己的成绩不会抬高对手分数。</p><h3>保持同一批对手</h3><p>保留种子、分部结构和人群配置，只修改自己的得分，再生成报告即可比较进步。</p><h3>完整榜与估算榜</h3><p>最多完整生成 {number(COMPETITION_EXACT_LIMIT - 1)} 名对手；更大场景使用代表样本估算。样本中的第一名不是整个地区的第一名。</p><h3>分部差距</h3><p>重点看总分接近的对手在哪些部分更强，再用真实练习验证。一次分部成绩不能确定长期能力或具体知识缺口。</p><h3>个人资料</h3><p>姓名、性别、年龄、职业仅为虚拟展示。修改姓名库不会改变对手成绩。</p></div>
}