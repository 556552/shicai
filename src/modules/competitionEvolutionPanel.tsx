import { formatCompetitionNumber as format } from './competitionDisplay'
import { useEffect, useId, useRef, type Dispatch, type SetStateAction } from 'react'
import { CircleAlert } from 'lucide-react'
import type { CompetitionOpponent, CompetitionReport } from '../../shared/competition.mjs'
import { describeEvolutionEvent } from '../../shared/competitionEvolution.mjs'
import { COMPETITION_REASON_CATALOG_VERSION, COMPETITION_REASON_COUNT } from '../../shared/competitionReasonCatalog.mjs'
import { NativeButton } from '../ui/NativeButton'
import { NativePopover } from '../ui/NativePopover'
import '../styles/apple-competition-evolution.css'


const signed = (value: number) => `${value > 0 ? '+' : ''}${format(value)}`
const rankChange = (value: number) => value > 0 ? `上升 ${format(value)} 名` : value < 0 ? `下降 ${format(-value)} 名` : '名次持平'

export type CompetitionActiveReason = { id: string; pinned: boolean } | null

export function CompetitionEvolutionSummary({ report }: { report: CompetitionReport }) {
  const evolution = report.evolution
  if (!evolution) return null
  return <section className="competition-card competition-evolution-summary"><header><div><h2>第 {evolution.round} 轮变化反馈</h2><small>距上一轮 {evolution.intervalDays} 个模拟日 · 身份与规则保持一致</small></div></header>
    {/* 摘要保留原有高度；完整统计和解释可通过键盘展开，不丢报告数据。 */}
    <details className="competition-report-details"><summary className="competition-muted">分数变化和名次变化分别计算；原因详情位于榜单的对应对手行。</summary><div className="competition-evolution-details-content">
    <p>竞争模式：{evolution.config.mode === 'growth' ? '共同成长' : '稳定竞争'}。</p>
    <p>我的成绩：{format(evolution.previousUserTotal)} → {format(report.userTotal)}（{signed(evolution.userDelta)} 分）；{report.exact ? '名次变化' : '估算名次变化'}：{rankChange(evolution.userRankDelta)}。</p>
    <div className="competition-evolution-counts"><span>成绩提高 <strong>{format(evolution.summary.improved)}</strong></span><span>成绩下降 <strong>{format(evolution.summary.declined)}</strong></span><span>成绩持平 <strong>{format(evolution.summary.unchanged)}</strong></span><span>发生事件 <strong>{format(evolution.summary.events)}</strong></span><span>显著变化 <strong>{format(evolution.summary.significant)}</strong></span></div>
    <p className="competition-muted">{report.exact ? '' : '以上为固定代表样本的变化统计。'}分数变化和名次变化分别计算；对手的分数也可能因其他人变化而对应不同名次。感叹号提供实际参与计算的模拟因素。</p>
    {evolution.eventCatalogVersion === COMPETITION_REASON_CATALOG_VERSION ? <p className="competition-muted">内置 {format(COMPETITION_REASON_COUNT)} 组原因情境，同一轮无放回抽取；原因按正负方向和持续时间匹配，概率沿用群体规则。</p> : null}
    </div></details>
  </section>
}

/** 中文注释：父表只有一个活动原因；悬停/聚焦读取既有快照，点击固定浮层供触屏和键盘阅读。 */
export function CompetitionEvolutionIndicator({ opponent, report, active, setActive }: {
  opponent: CompetitionOpponent
  report: CompetitionReport
  active: CompetitionActiveReason
  setActive: Dispatch<SetStateAction<CompetitionActiveReason>>
}) {
  const tooltipId = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const evolution = opponent.evolution
  const open = active?.id === opponent.id
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('.competition-change-control')) setActive(null) }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setActive(null)
      window.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape) }
  }, [open, setActive])
  if (!evolution) return null
  const direction = evolution.delta > 0 ? 'up' : evolution.delta < 0 ? 'down' : 'same'
  const summary = `${opponent.name}：${evolution.delta === 0 ? '成绩持平' : `成绩${evolution.delta > 0 ? '提高' : '下降'} ${format(Math.abs(evolution.delta))} 分`}，${rankChange(evolution.rankDelta)}`
  // 悬停或聚焦其他行时不覆盖用户已点击固定的对比浮层。
  const show = () => setActive((current) => current?.pinned || current?.id === opponent.id ? current : { id: opponent.id, pinned: false })
  const hide = () => setActive((current) => current?.id === opponent.id && !current.pinned ? null : current)
  return <span className="competition-change-control" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) hide() }}>
    <span className="competition-change-value" data-direction={direction}>{evolution.delta > 0 ? '↑ ' : evolution.delta < 0 ? '↓ ' : ''}{signed(evolution.delta)}</span>
    <NativePopover className="competition-change-popover" open={open} placement="bottom-end" aria-label={`${opponent.name}的本轮变化详情`} anchor={<NativeButton ref={triggerRef} className="native-icon-button competition-change-button" aria-label={`查看${opponent.name}的进退原因`} title={summary} aria-expanded={open} aria-describedby={open ? tooltipId : undefined} data-significant={evolution.significant || evolution.events.length > 0} onClick={() => setActive((current) => current?.id === opponent.id && current.pinned ? null : { id: opponent.id, pinned: true })}><CircleAlert size={16} /></NativeButton>}>
      <div className="competition-change-detail"><header id={tooltipId}>{opponent.name}的本轮变化</header>
        <p className="competition-change-score">上轮 {format(evolution.previousTotal)} → 本轮 {format(opponent.total)} 分</p><p>{report.exact ? '总分名次' : '代表样本内总分名次'}：{format(evolution.previousRank)} → {format(opponent.rank)}（{rankChange(evolution.rankDelta)}）</p>
        <h3>本轮模拟影响因素</h3>
        {evolution.events.length ? <ul>{evolution.events.map((event) => <li key={`${event.code}:${event.sectionId}`}>{report.input.sections.find((section) => section.id === event.sectionId)?.name}：{describeEvolutionEvent(event, report.evolution?.eventCatalogVersion)}</li>)}</ul> : <p>没有特殊事件，本轮由状态延续、临时影响恢复及普通发挥共同决定。</p>}
        <dl><div><dt>状态延续与恢复</dt><dd>{signed(evolution.components.carry)} 分</dd></div><div><dt>本轮事件实际影响</dt><dd>{signed(evolution.components.event)} 分</dd></div><div><dt>普通发挥与计分调整</dt><dd>{signed(evolution.components.noise)} 分</dd></div></dl>
        <h3>各部分变化</h3><ul>{report.input.sections.map((section) => <li key={section.id}>{section.name}：{format(Number((opponent.sectionScores[section.id] - evolution.sectionDeltas[section.id]).toFixed(3)))} → {format(opponent.sectionScores[section.id])}（{signed(evolution.sectionDeltas[section.id])} 分）</li>)}</ul>
        <small>原因是模型中的模拟设定。各项实际影响已包含限幅与计分取整，其总和对应本轮分差；名次同时受其他人表现影响。</small>
        <NativeButton onClick={() => { setActive(null); window.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true })) }}>关闭变化详情</NativeButton>
      </div>
    </NativePopover>
  </span>
}