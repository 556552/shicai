import type { TrendPoint, TrendStatistics } from '../../shared/competitionTrend.mjs'

const trendNumber = (value: number) => new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 }).format(value)
const signed = (value: number) => `${value > 0 ? '+' : ''}${trendNumber(value)}`
const trendRankChange = (value: number) => value > 0 ? `上升 ${trendNumber(value)} 名` : value < 0 ? `下降 ${trendNumber(-value)} 名` : '名次持平'
type TrendLine = { key: 'user' | 'opponent'; label: string; values: Array<number | null> }

/** 中文注释：原生 SVG 只描绘已保存的轮次，删除空缺和缺失人物之间不连线。表格提供完整可读数据。 */
export function CompetitionTrendChart({ title, points, lines, rank = false }: { title: string; points: TrendPoint[]; lines: TrendLine[]; rank?: boolean }) {
  const values = lines.flatMap((line) => line.values.filter((value): value is number => value !== null))
  if (!points.length || !values.length) return null
  const low = rank ? Math.max(1, Math.min(...values) - 1) : 0
  const high = rank ? Math.max(low + 1, Math.max(...values) + 1) : Math.max(1, ...points.map((point) => point.maxScore))
  const firstRound = points[0].round
  const lastRound = points[points.length - 1].round
  const x = (round: number) => firstRound === lastRound ? 269 : 84 + (round - firstRound) / (lastRound - firstRound) * 370
  const y = (value: number) => 20 + (rank ? value - low : high - value) / (high - low) * 140
  return <figure className="competition-trend-chart"><figcaption><h3>{title}</h3><span>{rank ? '名次越靠上越靠前；纵轴按展示范围缩放' : '纵轴为实际得分，满分范围固定'}</span></figcaption>
    <svg viewBox="0 0 480 195" role="img" aria-label={title}>
      <line x1="84" x2="454" y1="20" y2="20" className="competition-trend-grid" /><line x1="84" x2="454" y1="160" y2="160" className="competition-trend-grid" />
      <text x="78" y="24" textAnchor="end">{trendNumber(rank ? low : high)}</text><text x="78" y="164" textAnchor="end">{trendNumber(rank ? high : low)}</text>
      <text x="84" y="185">第 {firstRound} 轮</text>{firstRound !== lastRound ? <text x="454" y="185" textAnchor="end">第 {lastRound} 轮</text> : null}
      {lines.map((line) => {
        const segments: string[][] = []
        let lastRound: number | null = null
        line.values.forEach((value, index) => {
          if (value === null) { lastRound = null; return }
          if (lastRound === null || points[index].round !== lastRound + 1) segments.push([])
          segments[segments.length - 1].push(`${x(points[index].round)},${y(value)}`)
          lastRound = points[index].round
        })
        return <g key={line.key} data-series={line.key}>{segments.map((segment, index) => <polyline key={index} points={segment.join(' ')} />)}{line.values.map((value, index) => value === null ? null : <circle key={points[index].runId} cx={x(points[index].round)} cy={y(value)} r="3"><title>{line.label} · 第 {points[index].round} 轮：{trendNumber(value)}{rank ? ' 名' : ' 分'}</title></circle>)}</g>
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
      <div><small>最高 / 最低得分</small><strong>{trendNumber(stats.best)} / {trendNumber(stats.worst)}</strong><small>波动范围 {trendNumber(stats.range)} 分</small></div>
      <div><small>相邻轮平均绝对变化</small><strong>{stats.averageAbsoluteChange === null ? '暂无相邻轮' : `${trendNumber(stats.averageAbsoluteChange)} 分`}</strong><small>{stats.adjacentIntervals} 段：提高 {stats.improvedIntervals}、下降 {stats.declinedIntervals}、持平 {stats.unchangedIntervals}</small></div>
    </div>
    <p className="competition-muted">标准差描述这些成绩的波动，包含成长变化，不用于判断能力或预测未来；相邻变化跳过缺失轮次。</p>
  </section>
}