import { formatDisplayDateTime } from './displayDateTime'
import { formatCompetitionNumber as format, formatCompetitionDetail } from './competitionDisplay'
import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import reportNoteAsset from '../assets/system/file-text.svg'
import type { CompetitionOpponent, CompetitionReport } from '../../shared/competition.mjs'
import { downloadTextFileFromBrowser } from '../backend'
import { NativeButton } from '../ui/NativeButton'
import { NativeMenu } from '../ui/NativeMenu'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import { NativeProgressBar } from '../ui/NativeProgressBar'
import { CompetitionWhatIfPanel } from './competitionWhatIfPanel'
import type { CompetitionRun } from './competitionBackend'
import { CompetitionEvolutionIndicator, CompetitionEvolutionSummary, type CompetitionActiveReason } from './competitionEvolutionPanel'
import { describeEvolutionEvent } from '../../shared/competitionEvolution.mjs'
import { COMPETITION_REASON_CATALOG_VERSION, COMPETITION_REASON_COUNT, getCompetitionReason } from '../../shared/competitionReasonCatalog.mjs'

const PAGE_SIZE = 30

const csvCell = (value: string | number) => `"${String(value).replace(/^[=+@-]/, "'$&").replaceAll('"', '""')}"`

function scoreFor(opponent: CompetitionOpponent, key: string) {
  return key === '' ? opponent.total : opponent.sectionScores[key]
}

function differences(opponent: CompetitionOpponent, report: CompetitionReport) {
  if (report.input.totalOnly) return '仅总分，暂无分部对比'
  const stronger = report.input.sections.filter((section) => opponent.sectionScores[section.id] > section.score).map((section) => section.name)
  const weaker = report.input.sections.filter((section) => opponent.sectionScores[section.id] < section.score).map((section) => section.name)
  return `${stronger.length ? `对手较强：${stronger.join('、')}` : '没有高于您的部分'}；${weaker.length ? `您较强：${weaker.join('、')}` : '没有低于您的部分'}`
}

function exportCsv(run: CompetitionRun) {
  const { report } = run
  const headers = ['类型', report.exact ? '名次' : '代表样本内名次', '姓名', '性别', '年龄', '职业', '总分', ...report.input.sections.map((section) => section.name), ...(report.evolution ? ['较上轮分差', '较上轮名次变化', '本轮模拟事件'] : [])]
  const userRank = 1 + report.opponents.filter((opponent) => opponent.total > report.userTotal).length
  const rows = [headers, ['用户输入', userRank, '我', '', '', '', report.userTotal, ...report.input.sections.map((section) => section.score), ...(report.evolution ? [report.evolution.userDelta, report.evolution.userRankDelta, '用户录入成绩'] : [])],
    ...report.opponents.map((opponent) => ['虚拟对手', opponent.rank, opponent.name, opponent.gender, opponent.age, opponent.occupation, opponent.total, ...report.input.sections.map((section) => opponent.sectionScores[section.id]), ...(report.evolution ? [opponent.evolution?.delta ?? '', opponent.evolution?.rankDelta ?? '', opponent.evolution?.events.map((event) => describeEvolutionEvent(event, report.evolution?.eventCatalogVersion)).join('；') ?? ''] : [])])]
  downloadTextFileFromBrowser(`模拟竞争-${run.id}.csv`, `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`, 'text/csv;charset=utf-8')
}

function exportReasonCatalog() {
  const rows = [['情境编号', '持续练习（正向持续）', '复习间隔（负向持续）', '本轮专注（正向临时）', '本轮分心（负向临时）']]
  for (let id = 0; id < COMPETITION_REASON_COUNT; id += 1) rows.push([String(id + 1), ...['practice', 'review_gap', 'focused', 'distracted'].map((code) => getCompetitionReason(code, id) ?? '')])
  downloadTextFileFromBrowser(`模拟竞争原因词库-v${COMPETITION_REASON_CATALOG_VERSION}.csv`, `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`, 'text/csv;charset=utf-8')
}

export function CompetitionReportPanel({ run, onTrackOpponent }: { run: CompetitionRun; onTrackOpponent?: (id: string) => void }) {
  const { report } = run
  const [sortKey, setSortKey] = useState('')
  const [range, setRange] = useState('all')
  const [page, setPage] = useState(0)
  const [changeFilter, setChangeFilter] = useState('all')
  const [activeReason, setActiveReason] = useState<CompetitionActiveReason>(null)
  const userScore = sortKey === '' ? report.userTotal : report.input.sections.find((section) => section.id === sortKey)?.score ?? 0
  const allSorted = useMemo(() => [...report.opponents].sort((left, right) => scoreFor(right, sortKey) - scoreFor(left, sortKey) || left.id.localeCompare(right.id)), [report, sortKey])
  const ranks = useMemo(() => {
    const result = new Map<string, number>()
    let rank = 1
    for (let index = 0; index < allSorted.length; index += 1) {
      const score = scoreFor(allSorted[index], sortKey)
      if (!index || score !== scoreFor(allSorted[index - 1], sortKey)) rank = index + 1 + Number(userScore > score)
      result.set(allSorted[index].id, rank)
    }
    return result
  }, [allSorted, sortKey, userScore])
  const filtered = useMemo(() => allSorted.filter((opponent) => changeFilter === 'all' || (changeFilter === 'events' ? Boolean(opponent.evolution?.events.length) : changeFilter === 'up' ? (opponent.evolution?.delta ?? 0) > 0 : changeFilter === 'down' ? (opponent.evolution?.delta ?? 0) < 0 : opponent.evolution?.delta === 0)), [allSorted, changeFilter])
  const visiblePool = useMemo(() => range === 'near'
    ? [...filtered].sort((left, right) => Math.abs(scoreFor(left, sortKey) - userScore) - Math.abs(scoreFor(right, sortKey) - userScore) || (ranks.get(left.id) ?? 0) - (ranks.get(right.id) ?? 0)).slice(0, 60).sort((left, right) => (ranks.get(left.id) ?? 0) - (ranks.get(right.id) ?? 0))
    : filtered, [filtered, range, ranks, sortKey, userScore])
  const lastPage = Math.max(0, Math.ceil(visiblePool.length / PAGE_SIZE) - 1)
  const currentPage = Math.min(page, lastPage)
  const rows = visiblePool.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const sampleUserRank = 1 + allSorted.filter((opponent) => scoreFor(opponent, sortKey) > userScore).length

  return <div className="competition-report">
    <section className="competition-card competition-report-summary">
      <header><div><h2>{report.input.title}</h2><p title={formatDisplayDateTime(run.createdAt)}>{report.exact ? '完整模拟' : '估算排名'} · {format(report.populationSize)} 人 · 已保存<time className="visually-hidden" dateTime={run.createdAt}> · {formatDisplayDateTime(run.createdAt)}</time></p></div><div className="competition-actions">
        <NativeButton onClick={() => exportCsv(run)}>CSV</NativeButton>
        <NativeButton onClick={() => downloadTextFileFromBrowser(`模拟竞争-${run.id}.json`, JSON.stringify(run, null, 2), 'application/json;charset=utf-8')}>完整报告 JSON</NativeButton>
        {report.evolution?.eventCatalogVersion === COMPETITION_REASON_CATALOG_VERSION ? <NativeButton onClick={exportReasonCatalog}>原因词库（{format(COMPETITION_REASON_COUNT)} 组）</NativeButton> : null}
      </div></header>
      <div className="competition-metrics-scroll" role="region" aria-label="竞争报告四项指标，可横向滚动" tabIndex={0}><div className="competition-metrics">
        <div><small>我的总分</small><strong>{format(report.userTotal)} <span>/ {format(report.maxTotal)}</span></strong></div>
        <div><small>{report.exact ? '模拟名次' : '估算名次'}</small><strong><span>{report.exact ? '第' : '约第'} </span>{format(report.userRank)}<span> 名</span></strong><small>{report.exact ? `同分对手 ${format(report.ties)} 人` : `抽样区间 ${format(report.rankInterval[0])}–${format(report.rankInterval[1])}`}</small></div>
        <div><small>{report.exact ? '超过对手比例' : '估计超过对手比例'}</small><strong>{formatCompetitionDetail(report.percentile)}<span>%</span></strong><small>严格低于您的对手，不含同分</small></div>
        <div><small>{report.exact ? '对手平均 / 中位数' : '样本平均 / 中位数'}</small><strong>{formatCompetitionDetail(report.meanTotal)} <span>/</span> {formatCompetitionDetail(report.medianTotal)}</strong></div>
      </div></div>
      {report.exact && !report.input.totalOnly ? <p className="competition-report-note"><NativeAssetIcon asset={reportNoteAsset} size={14} /><span>全部对手资料与成绩均为算法生成。当前为假设人群，尚未用真实地区样本校准。已完整生成 {format(report.sampleSize)} 名对手。</span></p> : <details className="competition-report-assumptions">
        <summary className="competition-report-note" title={report.exact ? '展开完整报告说明' : '展开完整抽样说明'}><NativeAssetIcon asset={reportNoteAsset} size={14} /><span>全部对手资料与成绩均为算法生成。当前为假设人群，尚未用真实地区样本校准。{report.exact ? `已完整生成 ${format(report.sampleSize)} 名对手。` : `使用 ${format(report.sampleSize)} 名代表对手估算。`}</span><ChevronDown size={14} aria-hidden="true" /></summary>
        {!report.exact ? <p className="competition-muted">使用 {format(report.sampleSize)} 名代表对手估算；区间只反映模型内抽样不确定性。下表名次是样本内名次，不能作为完整地区名次。</p> : null}
        {report.input.totalOnly ? <p className="competition-muted">本次只有总分，不生成分部强弱或知识点诊断。</p> : null}
      </details>}
    </section>

    <CompetitionEvolutionSummary report={report} />

    {!report.input.totalOnly ? <section className="competition-card"><header><div><h2>分部表现与差距</h2><p>对比基准为本次模拟对手；同档对手指总分相近的样本，结论限于本次分部表现。</p></div></header><div className="competition-diagnostics">{report.sections.map((section) => <article key={section.id}>
      <header><h3>{section.name}</h3><strong>{format(section.score)} / {format(section.maxScore)}</strong></header>
      <NativeProgressBar aria-label={`${section.name}得分`} value={section.maxScore > 0 ? section.score / section.maxScore : 0} />
      <dl><div><dt>{report.exact ? '分部名次' : '分部估算名次'}</dt><dd>{report.exact ? '' : '约'}第 {format(section.rank)} 名{!report.exact ? <small className="competition-rank-interval">区间 {format(section.rankInterval[0])}–{format(section.rankInterval[1])}</small> : null}</dd></div><div><dt>{report.exact ? '群体均分' : '样本均分'}</dt><dd>{format(section.mean)}</dd></div><div><dt>{report.exact ? '同档均分' : '同档样本均分'}</dt><dd>{format(section.peerMean)}</dd></div><div><dt>与同档均分差距</dt><dd>{section.gapToPeers > 0 ? `低 ${format(section.gapToPeers)} 分` : section.gapToPeers < 0 ? `高 ${format(-section.gapToPeers)} 分` : '持平'}</dd></div></dl>
    </article>)}</div>{/* 保留完整建议，默认折叠以让诊断指标保持相同阅读节奏。 */}<details className="competition-report-details">
      <summary className="competition-muted">分部差距不能直接推断具体错题或知识点。建议下一轮围绕偏低部分完成专项练习，再用实际成绩验证。</summary>
      {report.sections.map((section) => <p key={section.id}><strong>{section.name}：</strong>{section.suggestion.replace(/(均值 )([0-9.]+)( 分)/, (_, before: string, value: string, after: string) => `${before}${format(Number(value))}${after}`)}</p>)}
    </details></section> : null}

    <section className="competition-card">
      <header><div><h2>{report.exact ? '模拟对手排行榜' : '代表对手样本'}</h2><p>点击姓名查看个人资料与分部强弱；用户成绩固定显示，名次采用同分并列。</p></div></header>
      <div className="competition-table-tools">
        <label className="competition-field"><span>按得分排序</span><NativeMenu value={sortKey} onChange={(event) => { setSortKey(event.target.value); setPage(0); setActiveReason(null) }}><option value="">总分</option>{!report.input.totalOnly ? report.input.sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>) : null}</NativeMenu></label>
        <label className="competition-field"><span>查看范围</span><NativeMenu value={range} onChange={(event) => { setRange(event.target.value); setPage(0); setActiveReason(null) }}><option value="all">{report.exact ? '全部对手' : '全部代表样本'}</option><option value="near">与我接近的对手</option></NativeMenu></label>
        {report.evolution ? <label className="competition-field"><span>查看变化</span><NativeMenu value={changeFilter} onChange={(event) => { setChangeFilter(event.target.value); setPage(0); setActiveReason(null) }}><option value="all">全部变化</option><option value="up">成绩提高</option><option value="down">成绩下降</option><option value="same">成绩持平</option><option value="events">发生模拟事件</option></NativeMenu></label> : null}
      </div>
      <div className="competition-table-scroll"><table className="competition-table"><caption className="visually-hidden">{report.exact ? '完整模拟榜单' : '代表样本榜单（非完整地区榜单）'}</caption><thead><tr><th scope="col">{report.exact ? '名次' : '样本名次'}</th><th scope="col">人员</th><th scope="col">总分</th>{!report.input.totalOnly ? report.input.sections.map((section) => <th scope="col" key={section.id}>{section.name}<small>/{format(section.maxScore)}</small></th>) : null}<th scope="col">与我分差</th>{report.evolution ? <th scope="col">较上轮 / 原因</th> : null}</tr></thead><tbody>
        <tr className="competition-user-row"><td>{format(sampleUserRank)}</td><th scope="row">我 <small>输入成绩</small></th><td>{format(report.userTotal)}</td>{!report.input.totalOnly ? report.input.sections.map((section) => <td key={section.id}>{format(section.score)}</td>) : null}<td>—</td>{report.evolution ? <td>{report.evolution.userDelta > 0 ? '+' : ''}{format(report.evolution.userDelta)} 分</td> : null}</tr>
        {rows.map((opponent) => <tr key={opponent.id}><td>{format(ranks.get(opponent.id) ?? opponent.rank)}</td><td><details className="competition-person"><summary>{opponent.name}<small>{opponent.gender} · {opponent.age} 岁 · {opponent.occupation}</small></summary><p>{differences(opponent, report)}</p><small>虚拟编号：{opponent.id}</small>{onTrackOpponent ? <NativeButton onClick={() => onTrackOpponent(opponent.id)}>追踪这位对手</NativeButton> : null}</details></td><td>{format(opponent.total)}</td>{!report.input.totalOnly ? report.input.sections.map((section) => <td key={section.id} data-comparison={opponent.sectionScores[section.id] > section.score ? 'stronger' : opponent.sectionScores[section.id] < section.score ? 'weaker' : 'equal'}>{format(opponent.sectionScores[section.id])}{opponent.evolution ? <small className="competition-cell-change">{opponent.evolution.sectionDeltas[section.id] > 0 ? '+' : ''}{format(opponent.evolution.sectionDeltas[section.id])}</small> : null}</td>) : null}<td>{opponent.total > report.userTotal ? '+' : ''}{format(Number((opponent.total - report.userTotal).toFixed(3)))}</td>{report.evolution ? <td><CompetitionEvolutionIndicator opponent={opponent} report={report} active={activeReason} setActive={setActiveReason} /></td> : null}</tr>)}
      </tbody></table></div>
      <div className="competition-pagination"><small>第 {currentPage + 1} / {lastPage + 1} 页 · {format(visiblePool.length)} 名{report.exact ? '对手' : '代表对手'}</small><NativeButton aria-label="上一页对手" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</NativeButton><NativeButton aria-label="下一页对手" disabled={currentPage >= lastPage} onClick={() => setPage(currentPage + 1)}>下一页</NativeButton></div>
    </section>
    <CompetitionWhatIfPanel report={report} />
    <p className="competition-muted">模型：{report.modelVersion} · 种子：{report.input.seed}。报告保存完整输入与配置，后续修改表单不会改变这份记录。</p>
  </div>
}