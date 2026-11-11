import { formatDisplayDateTime } from './displayDateTime'
import { formatCompetitionNumber as trendNumber } from './competitionDisplay'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { analyzeCompetitionTrend, type CompetitionTrendPage } from '../../shared/competitionTrend.mjs'
import { NativeButton } from '../ui/NativeButton'
import { NativeMenu } from '../ui/NativeMenu'
import trendNoteGlyph from '../assets/system/file-text.svg'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import { NativeTextField } from '../ui/NativeTextField'
import { loadCompetitionTrend, type CompetitionRun } from './competitionBackend'
import { CompetitionTrendChart, CompetitionTrendStatistics } from './competitionTrendVisuals'
import { useServerChangeRefresh } from './useServerChangeRefresh'
import '../styles/apple-competition-trend.css'

const CHANGE_RESOURCES = ['competition'] as const


/** 中文注释：查询只追踪同一虚拟编号；翻页合并轮次摘要，不在浏览器拉取整份五千人历史报告。 */
export function CompetitionTrendPanel({ run, initialOpponentId, onOpenRun }: { run: CompetitionRun; initialOpponentId?: string; onOpenRun: (id: number) => void }) {
  const [opponentId, setOpponentId] = useState(initialOpponentId ?? '')
  const [sectionId, setSectionId] = useState('')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [state, setState] = useState<{ key: string; page: CompetitionTrendPage } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const key = `${run.id}:${opponentId}`
  const page = state?.key === key ? state.page : null
  const load = useCallback((beforeRound?: number) => {
    const request = ++sequence.current
    return loadCompetitionTrend({ runId: run.id, ...(opponentId ? { opponentId } : {}), limit: 30, ...(beforeRound ? { beforeRound } : {}) }).then((value) => {
      if (request !== sequence.current) return
      setError('')
      setState((current) => ({ key, page: beforeRound && current?.key === key ? { ...value, rounds: [...new Map([...current.page.rounds, ...value.rounds].map((round) => [round.round, round])).values()].sort((left, right) => left.round - right.round) } : value }))
    }).catch((cause) => {
      if (request === sequence.current) setError(cause instanceof Error ? cause.message : '趋势读取失败，请重试。')
    }).finally(() => {
      if (request === sequence.current) setLoading(false)
    })
  }, [run.id, opponentId, key])
  useEffect(() => { void load(); return () => { sequence.current += 1 } }, [load])
  const refresh = (beforeRound?: number) => { setLoading(true); setError(''); return load(beforeRound) }
  useServerChangeRefresh({ enabled: true, resources: CHANGE_RESOURCES, onRefresh: () => refresh() })
  const analysis = useMemo(() => analyzeCompetitionTrend(page?.rounds ?? [], sectionId, page?.baseline), [page, sectionId])
  const opponent = useMemo(() => run.report.opponents.find((person) => person.id === opponentId), [run.report.opponents, opponentId])
  const candidates = useMemo(() => {
    const matches = run.report.opponents.filter((person) => !search || person.name.includes(search) || person.id.includes(search)).slice(0, 30)
    if (opponent && !matches.some((person) => person.id === opponent.id)) matches.unshift(opponent)
    return matches
  }, [run.report.opponents, search, opponent])
  const selectedSection = run.report.input.sections.find((section) => section.id === sectionId)
  const scoreLines = [{ key: 'user' as const, label: '我', values: analysis.points.map((point) => point.userScore) }, ...(opponent ? [{ key: 'opponent' as const, label: opponent.name, values: analysis.points.map((point) => point.opponentScore) }] : [])]
  const userRankLine = { key: 'user' as const, label: run.report.exact ? '我' : '我的人群估算名次', values: analysis.points.map((point) => point.userRank) }
  const opponentRankLine = opponent ? { key: 'opponent' as const, label: `${opponent.name}${run.report.exact ? '' : '（样本内）'}`, values: analysis.points.map((point) => point.opponentRank) } : null

  return <div className="competition-trend" aria-busy={loading}>
    <section className="competition-card competition-trend-analysis"><header><div><h2>多轮趋势分析</h2><p>同轮成绩修正只保留当时最新版本，每轮统计一次。</p></div><NativeButton disabled={loading} onClick={() => refresh()}>刷新趋势</NativeButton></header>
      <div className="competition-trend-tools">
        {/* 标签独立于菜单显示，沿用原生选择与动态候选，不把设计样例写入业务数据。 */}
        <label className="competition-field"><span>趋势成绩部分</span><NativeMenu value={sectionId} onChange={(event) => setSectionId(event.target.value)}><option value="">总分</option>{!run.report.input.totalOnly ? run.report.input.sections.map((section) => <option value={section.id} key={section.id}>{section.name}</option>) : null}</NativeMenu></label>
        <label className="competition-field"><span>追踪固定对手</span><NativeMenu value={opponentId} disabled={loading} onChange={(event) => { sequence.current += 1; setLoading(true); setError(''); setOpponentId(event.target.value) }}><option value="">只看我的趋势</option>{candidates.map((person) => <option value={person.id} key={person.id}>{person.name} · {person.id}</option>)}</NativeMenu></label>
        <form className="competition-trend-search" onSubmit={(event) => { event.preventDefault(); setSearch(query.trim()) }}><label className="competition-field"><span>姓名或虚拟编号</span><NativeTextField value={query} onChange={(event) => setQuery(event.target.value)} /></label><NativeButton type="submit">查找对手</NativeButton></form>
      </div><small className="competition-muted">候选最多显示30人，可按完整姓名或编号查找其他对手；排名始终为总分名次。</small>
      {opponent ? <p>固定追踪：<strong>{opponent.name}</strong> · {opponent.gender} · {opponent.age} 岁 · {opponent.occupation} · {opponent.id}</p> : null}
      {error ? <p className="competition-error" role="alert">{error}<NativeButton disabled={loading} onClick={() => refresh()}>重试读取趋势</NativeButton></p> : null}
      {loading ? <p role="status">正在读取轮次趋势…</p> : null}
      {page ? <>
        {/* 补充口径集中在原有说明行中展开，单轮提示不再挤动图表。 */}
        <details className="competition-trend-guidance"><summary className="competition-assumption competition-trend-note" title="展开趋势说明"><NativeAssetIcon asset={trendNoteGlyph} size={14} />已显示 {page.rounds.length} / {page.totalRounds} 个可读轮次，累计变化与最早可读轮次比较。</summary>
          <p className="competition-muted">截至当前报告「{run.report.input.title}」，当前范围：第 {page.rounds[0]?.round}–{page.rounds[page.rounds.length - 1]?.round} 轮。均值和波动指标只统计展示范围；累计变化与最早可读的第 {page.baseline?.round ?? '—'} 轮比较。分部选择只切换成绩分析。</p>
          {page.totalRounds < 2 ? <p className="competition-muted">目前只有一轮成绩。录入下一轮后，可观察连续变化和波动。</p> : null}
        </details>
        {!page.baselineAvailable ? <p className="competition-muted">首轮报告已不可读，累计变化采用最早仍可读取的轮次作为基准。</p> : null}
        {page.latestRunId && page.latestRunId !== run.id ? <p className="competition-muted">本群体还有较新的报告。<NativeButton onClick={() => onOpenRun(page.latestRunId!)}>打开最新报告</NativeButton></p> : null}
        <div className="competition-trend-charts"><CompetitionTrendChart title={`${selectedSection?.name ?? '总分'}成绩曲线`} points={analysis.points} lines={scoreLines} /><CompetitionTrendChart title={run.report.exact ? '总分排名曲线' : '我的总分估算排名曲线'} points={analysis.points} lines={[userRankLine, ...(run.report.exact && opponentRankLine ? [opponentRankLine] : [])]} rank />{!run.report.exact && opponentRankLine ? <CompetitionTrendChart title="固定对手样本内排名曲线" points={analysis.points} lines={[opponentRankLine]} rank /> : null}</div>
        {!run.report.exact ? <p className="competition-muted">大榜中，我的名次是完整人群估算值；对手名次属于固定代表样本，采用独立曲线，二者不能直接相减比较。</p> : null}
        <details className="competition-trend-records" open><summary>逐轮数据（{page.rounds.length}轮）</summary><div className="competition-table-scroll"><table className="competition-table"><caption className="visually-hidden">每轮最新有效报告；缺失轮次留空，不插值或跨空缺连线</caption><thead><tr><th scope="col">轮次</th><th scope="col">考试</th><th scope="col">我的得分</th><th scope="col">我的{run.report.exact ? '' : '估算'}总分名次</th>{opponent ? <><th scope="col">{opponent.name}得分</th><th scope="col">对手{run.report.exact ? '' : '样本内'}总分名次</th></> : null}<th scope="col">报告</th></tr></thead><tbody>{analysis.points.map((point) => <tr key={point.runId}><th scope="row">第 {point.round} 轮</th><td><details className="competition-trend-record-meta"><summary title="展开报告时间" aria-label={`查看报告时间：${point.title}`}>{point.title}</summary><small><time dateTime={point.createdAt}>{formatDisplayDateTime(point.createdAt)}</time></small></details></td><td>{trendNumber(point.userScore)} / {trendNumber(point.maxScore)}</td><td>{run.report.exact ? '' : '约'}{trendNumber(point.userRank)}{!run.report.exact ? <small className="competition-cell-change">区间 {point.userRankInterval.map(trendNumber).join('–')}</small> : null}</td>{opponent ? <><td>{point.opponentScore === null ? '暂无记录' : trendNumber(point.opponentScore)}</td><td>{point.opponentRank === null ? '暂无记录' : trendNumber(point.opponentRank)}</td></> : null}<td><NativeButton onClick={() => onOpenRun(point.runId)}>打开报告</NativeButton></td></tr>)}</tbody></table></div></details>
        {page.hasMore && page.nextBeforeRound !== null ? <NativeButton disabled={loading} onClick={() => refresh(page.nextBeforeRound!)}>加载更早轮次</NativeButton> : null}
      </> : null}
    </section>
    <CompetitionTrendStatistics title="我的累计进步与稳定性" stats={analysis.user} rankLabel={run.report.exact ? '总分名次变化' : '估算总分名次变化'} />
    {opponent ? <CompetitionTrendStatistics title={`${opponent.name}的累计进步与稳定性`} stats={analysis.opponent} rankLabel={run.report.exact ? '总分名次变化' : '样本内总分名次变化'} /> : null}
  </div>
}