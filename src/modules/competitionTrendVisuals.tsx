import { formatCompetitionNumber, formatCompetitionSummary as trendNumber } from './competitionDisplay'
import type { TrendPoint, TrendStatistics } from '../../shared/competitionTrend.mjs'

const signed = (value: number) => `${value > 0 ? '+' : ''}${formatCompetitionNumber(value)}`
const trendRankChange = (value: number) => value > 0 ? `上升 ${trendNumber(value)} 名` : value < 0 ? `下降 ${trendNumber(-value)} 名` : '名次持平'
type TrendLine = { key: 'user' | 'opponent'; label: string; values: Array<number | null> }

/** 中文注释：原生 SVG 只描绘已保存的轮次，删除空缺和缺失人物之间不连线。表格提供完整可读数据。 */
export function CompetitionTrendChart({ title, points, lines, rank = false }: { title: string; points: TrendPoint[]; lines: TrendLine[]; rank?: boolean }) {
  const values = lines.flatMap((line) => line.values.filter((value): value is number => value !== null))
  if (!points.length || !values.length) return null
  const low = rank ? 1 : 0
  const high = rank ? Math.max(2, ...values) : Math.max(1, ...points.map((point) => point.maxScore))
  // 中文注释：大榜名次为刻度留出文字宽度；普通三位数范围仍沿用设计稿的 36px 左边距。
  const axisLeft = Math.max(36, trendNumber(high).length * 8 + 12)
  const firstRound = points[0].round
  const lastRound = points[points.length - 1].round
  const x = (round: number) => firstRound === lastRound ? (axisLeft + 502) / 2 : axisLeft + (round - firstRound) / (lastRound - firstRound) * (502 - axisLeft)
  const y = (value: number) => 12 + (rank ? value - low : high - value) / (high - low) * 150
  const ticks = [...new Set(Array.from({ length: rank ? 4 : 5 }, (_, index) => {
    const value = low + (high - low) * index / (rank ? 3 : 4)
    return rank ? Math.round(value) : value
  }))]
  // 中文注释：多轮只显示均匀分布的轮次标签，避免长历史挤在一起；缺失轮次仍不连线。
  const rounds = points.filter((_, index) => index % Math.max(1, Math.ceil((points.length - 1) / 5)) === 0 || index === points.length - 1)
  return <figure className="competition-trend-chart"><figcaption><h3>{title}</h3><span>{rank ? '名次 · 越小越好，向上改善' : `得分 · 分（0–${trendNumber(high)}）`}</span></figcaption>
    <svg viewBox="0 0 514 190" role="img" aria-label={title}>
      {ticks.map((value) => <g key={value}><line x1={axisLeft} x2="502" y1={y(value)} y2={y(value)} className="competition-trend-grid" /><text x={axisLeft - 6} y={y(value) + 4} textAnchor="end">{trendNumber(value)}</text></g>)}
      {rounds.map((point, index) => <text key={point.runId} x={x(point.round)} y="186" textAnchor={index === 0 && rounds.length > 1 ? 'start' : index === rounds.length - 1 && rounds.length > 1 ? 'end' : 'middle'}>第 {point.round} 轮</text>)}
      {lines.map((line) => {
        const segments: string[][] = []
        let lastRound: number | null = null
        line.values.forEach((value, index) => {
          if (value === null) { lastRound = null; return }
          if (lastRound === null || points[index].round !== lastRound + 1) segments.push([])
          segments[segments.length - 1].push(`${x(points[index].round)},${y(value)}`)
          lastRound = points[index].round
        })
        return <g key={line.key} data-series={line.key}>{segments.map((segment, index) => <polyline key={index} points={segment.join(' ')} />)}{line.values.map((value, index) => value === null ? null : <circle key={points[index].runId} cx={x(points[index].round)} cy={y(value)} r="3"><title>{line.label} · 第 {points[index].round} 轮：{formatCompetitionNumber(value)}{rank ? ' 名' : ' 分'}</title></circle>)}</g>
      })}
    </svg>
    <div className="competition-trend-legend">{lines.map((line) => <span key={line.key} data-series={line.key}>{line.label}</span>)}</div>
  </figure>
}

export function CompetitionTrendStatistics({ title, stats, rankLabel = '总分名次变化' }: { title: string; stats: TrendStatistics | null; rankLabel?: string }) {
  if (!stats) return null
  return <section className="competition-card competition-trend-statistics"><header><div><h2>{title}</h2><p>累计变化：第 {stats.baselineRound} → {stats.latestRound} 轮；波动统计：当前展示的 {stats.count} 轮。</p></div></header>
    <div className="competition-metrics">
      <div><small>较第 {stats.baselineRound} 轮净变化</small><strong>{signed(stats.netChange)} 分</strong></div><div><small>{rankLabel}</small><strong>{trendRankChange(stats.rankGain)}</strong></div>
      <div><small>平均得分</small><strong>{trendNumber(stats.mean)} 分</strong></div><div><small>波动标准差 σ</small><strong>{stats.scoreStdDev === null ? '至少需要两轮' : `${trendNumber(stats.scoreStdDev)} 分`}</strong></div>
      <div><small>最高 / 最低得分</small><strong>{formatCompetitionNumber(stats.best)} / {formatCompetitionNumber(stats.worst)}</strong><small>波动范围 {formatCompetitionNumber(stats.range)} 分</small></div>
      <div><small>相邻轮平均绝对变化</small><strong>{stats.averageAbsoluteChange === null ? '暂无相邻轮' : `${trendNumber(stats.averageAbsoluteChange)} 分`}</strong><small>{stats.adjacentIntervals} 段：提高 {stats.improvedIntervals}、下降 {stats.declinedIntervals}、持平 {stats.unchangedIntervals}</small></div>
    </div>
    <p className="competition-muted">标准差描述这些成绩的波动，包含成长变化，不用于判断能力或预测未来；相邻变化跳过缺失轮次。</p>
  </section>
}