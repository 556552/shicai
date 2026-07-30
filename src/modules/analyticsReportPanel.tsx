import {
  BarChart3,
  Brain,
  Database,
  History,
  MousePointerClick,
  Quote,
  RefreshCw,
  Tags,
  TrendingUp,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NativeButton, NativeSegmentedControl } from '../ui/native'
import { useAnalyticsBackend } from './backendHooks'
import type { AnalyticsReport } from './analyticsTypes'
import { subscribeServerChanges } from '../serverEvents'

type AnalyticsRange = '30' | '90' | '180'

type AnalyticsReportPanelProps = {
  busy: boolean
  statusOk: boolean
}

const rangeOptions: Array<{ label: string; value: AnalyticsRange }> = [
  { label: '30 天', value: '30' },
  { label: '90 天', value: '90' },
  { label: '180 天', value: '180' },
]

const numberFormatter = new Intl.NumberFormat('zh-CN')

// 中文注释：统计面板只读取聚合结果，图表绘制保持轻量，避免引入额外图表依赖。
export function AnalyticsReportPanel({ busy, statusOk }: AnalyticsReportPanelProps) {
  const analyticsBackend = useAnalyticsBackend()
  const [rangeDays, setRangeDays] = useState<AnalyticsRange>('90')
  const [report, setReport] = useState<AnalyticsReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const requestIdRef = useRef(0)
  const canLoad = statusOk

  const summary = useMemo(() => {
    if (!report) return null
    const materialAdded = report.materialGrowth.reduce((total, row) => total + row.count, 0)
    const latestGrowth = report.materialGrowth[report.materialGrowth.length - 1]
    const historyCount = report.historyFrequency.trend.reduce((total, row) => total + row.count, 0)
    return {
      materialAdded,
      materialTotal: latestGrowth?.total ?? 0,
      importSuccessRate: report.importSuccess.totals.successRate,
      memoryAccuracy: report.memoryAccuracy.overall.accuracy,
      historyCount,
    }
  }, [report])

  const loadReport = useCallback(async () => {
    if (!canLoad) return
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    setLoading(true)
    setError('')
    try {
      const nextReport = await analyticsBackend.loadAnalyticsReport(Number(rangeDays))
      if (requestIdRef.current === requestId) setReport(nextReport)
    } catch (loadError) {
      if (requestIdRef.current === requestId) {
        setError(loadError instanceof Error ? loadError.message : '统计报表加载失败')
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false)
    }
  }, [analyticsBackend, canLoad, rangeDays])

  useEffect(() => {
    const loadTimer = window.setTimeout(() => {
      if (!canLoad) {
        requestIdRef.current += 1
        setReport(null)
        setError('')
        setLoading(false)
        return
      }
      void loadReport()
    }, 0)
    return () => {
      window.clearTimeout(loadTimer)
    }
  }, [canLoad, loadReport])

  useEffect(() => {
    if (!canLoad) return
    let refreshTimer = 0
    const unsubscribe = subscribeServerChanges(['analytics'], () => {
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => void loadReport(), 150)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(refreshTimer)
    }
  }, [canLoad, loadReport])

  return (
    <section className="system-settings-card analytics-report-panel">
      <div className="system-settings-card-head analytics-report-head">
        <span className="eyebrow">统计报表</span>
        <strong>增长、命中与复习表现</strong>
        <small>
          {report ? `最近 ${report.rangeDays} 天，生成于 ${formatDateTime(report.generatedAt)}` : '按当前素材库数据实时聚合。'}
        </small>
      </div>

      <div className="analytics-report-toolbar">
        <NativeSegmentedControl
          label="统计周期"
          onChange={setRangeDays}
          options={rangeOptions}
          value={rangeDays}
        />
        <NativeButton
          className="native-action-button"
          type="button"
          onClick={loadReport}
          disabled={!canLoad || busy || loading}
        >
          <RefreshCw size={16} />
          <span>{loading ? '刷新中' : '刷新'}</span>
        </NativeButton>
      </div>

      {!statusOk ? (
        <div className="analytics-empty-state">
          <Database size={18} />
          <span>素材库就绪后可查看统计报表。</span>
        </div>
      ) : error ? (
        <div className="analytics-empty-state warning">
          <Database size={18} />
          <span>{error}</span>
        </div>
      ) : report && summary ? (
        <>
          <div className="analytics-summary-grid" aria-label="统计摘要">
            <AnalyticsMetricCard
              icon={<TrendingUp size={18} />}
              label="素材增长"
              value={`+${formatNumber(summary.materialAdded)}`}
              detail={`总量 ${formatNumber(summary.materialTotal)}`}
            />
            <AnalyticsMetricCard
              icon={<Database size={18} />}
              label="导入成功率"
              value={formatRate(summary.importSuccessRate)}
              detail={`${formatNumber(report.importSuccess.totals.savedCount)} / ${formatNumber(report.importSuccess.totals.attemptedCount)}`}
            />
            <AnalyticsMetricCard
              icon={<Brain size={18} />}
              label="复习正确率"
              value={formatRate(summary.memoryAccuracy)}
              detail={`${formatNumber(report.memoryAccuracy.overall.correct)} / ${formatNumber(report.memoryAccuracy.overall.total)}`}
            />
            <AnalyticsMetricCard
              icon={<History size={18} />}
              label="历史生成"
              value={formatNumber(summary.historyCount)}
              detail={`${rangeDays} 天内`}
            />
          </div>

          <div className="analytics-report-grid">
            <ReportSection icon={<TrendingUp size={18} />} title="素材增长趋势">
              <DailyRows
                rows={report.materialGrowth.slice(-14)}
                getCount={(row) => row.count}
                renderLabel={(row) => row.date.slice(5)}
                renderMeta={(row) => `累计 ${formatNumber(row.total)}`}
                renderValue={(row) => `+${formatNumber(row.count)}`}
              />
            </ReportSection>

            <ReportSection icon={<Database size={18} />} title="导入成功率">
              <DailyRows
                rows={report.importSuccess.trend.slice(-10)}
                getCount={(row) => row.attemptedCount}
                renderLabel={(row) => row.date.slice(5)}
                renderMeta={(row) => `${formatNumber(row.sessions)} 次导入`}
                renderValue={(row) => formatRate(row.successRate)}
              />
              <CompactRows
                rows={report.importSuccess.byStatus}
                getCount={(row) => row.sessions}
                renderLabel={(row) => statusLabel(row.status)}
                renderMeta={(row) => `保存 ${formatNumber(row.savedCount)}，失败 ${formatNumber(row.failedCount)}`}
                renderValue={(row) => formatRate(row.successRate)}
              />
            </ReportSection>

            <ReportSection icon={<BarChart3 size={18} />} title="随机命中分布">
              <CompactRows
                rows={report.randomHits}
                getCount={(row) => row.hitCount}
                renderLabel={(row) => row.title || row.valuePreview || `素材 #${row.itemId}`}
                renderMeta={(row) => `${row.groupName} · 权重 ${formatNumber(row.weight)} · 未命中轮次 ${formatNumber(row.missRounds)}`}
                renderValue={(row) => `${formatNumber(row.hitCount)} 次`}
              />
            </ReportSection>

            <ReportSection icon={<Tags size={18} />} title="标签使用排行">
              <CompactRows
                rows={report.tagUsage}
                getCount={(row) => row.totalCount}
                renderLabel={(row) => `#${row.name}`}
                renderMeta={(row) => `${row.groupName || '未分组'} · 素材 ${formatNumber(row.materialCount)} · 语录 ${formatNumber(row.quoteCount)}`}
                renderValue={(row) => formatNumber(row.totalCount)}
                renderAccent={(row) => row.color}
              />
            </ReportSection>

            <ReportSection icon={<Brain size={18} />} title="复习正确率趋势">
              <DailyRows
                rows={report.memoryAccuracy.trend.slice(-14)}
                getCount={(row) => row.total}
                renderLabel={(row) => row.date.slice(5)}
                renderMeta={(row) => `正确 ${formatNumber(row.correct)}，重学 ${formatNumber(row.again)}`}
                renderValue={(row) => formatRate(row.accuracy)}
              />
            </ReportSection>

            <ReportSection icon={<Quote size={18} />} title="最近点击语录">
              <CompactRows
                rows={report.quoteClicks}
                getCount={(row) => row.clickCount}
                renderLabel={(row) => row.valuePreview || `语录 #${row.quoteId}`}
                renderMeta={(row) => `${row.groupName}${row.lastClickedAt ? ` · ${row.lastClickedAt}` : ''} · 累计点击`}
                renderValue={(row) => `${formatNumber(row.lifetimeClickCount ?? row.clickCount)} 次`}
              />
            </ReportSection>

            <ReportSection icon={<History size={18} />} title="历史生成频率">
              <DailyRows
                rows={report.historyFrequency.trend.slice(-10)}
                getCount={(row) => row.count}
                renderLabel={(row) => row.date.slice(5)}
                renderMeta={(row) => `请求 ${formatNumber(row.totalRequested)} 条`}
                renderValue={(row) => `${formatNumber(row.count)} 次`}
              />
              <HourStrip rows={report.historyFrequency.byHour} />
              <CompactRows
                rows={report.historyFrequency.byGroup.slice(0, 8)}
                getCount={(row) => row.count}
                renderLabel={(row) => row.groupName}
                renderMeta={(row) => `请求 ${formatNumber(row.totalRequested)} 条`}
                renderValue={(row) => `${formatNumber(row.count)} 次`}
              />
            </ReportSection>

            <ReportSection icon={<MousePointerClick size={18} />} title="大素材库性能统计">
              <CompactRows
                rows={report.libraryPerformance}
                getCount={(row) => row.performanceScore}
                renderLabel={(row) => row.name}
                renderMeta={(row) =>
                  `${row.archived ? '已归档 · ' : ''}启用 ${formatNumber(row.enabledCount)} / ${formatNumber(row.itemCount)} · 资产 ${formatNumber(row.assetCount)} · 平均 ${formatNumber(row.avgTextLength)} 字`
                }
                renderValue={(row) => `负载 ${formatNumber(row.performanceScore)}`}
              />
            </ReportSection>
          </div>
        </>
      ) : (
        <div className="analytics-empty-state">
          <BarChart3 size={18} />
          <span>{loading ? '正在加载统计报表...' : '暂无统计数据。'}</span>
        </div>
      )}
    </section>
  )
}

function AnalyticsMetricCard({ detail, icon, label, value }: {
  detail: string
  icon: ReactNode
  label: string
  value: string
}) {
  return (
    <span className="analytics-metric-card">
      {icon}
      <small>{label}</small>
      <strong>{value}</strong>
      <em>{detail}</em>
    </span>
  )
}

function ReportSection({ children, icon, title }: {
  children: ReactNode
  icon: ReactNode
  title: string
}) {
  return (
    <section className="analytics-report-section">
      <div className="analytics-report-section-head">
        {icon}
        <strong>{title}</strong>
      </div>
      {children}
    </section>
  )
}

function DailyRows<T>({ getCount, renderAccent, renderLabel, renderMeta, renderValue, rows }: {
  getCount: (row: T) => number
  renderAccent?: (row: T) => string | null
  renderLabel: (row: T) => string
  renderMeta: (row: T) => string
  renderValue: (row: T) => string
  rows: T[]
}) {
  return (
    <CompactRows
      rows={rows}
      getCount={getCount}
      renderAccent={renderAccent}
      renderLabel={renderLabel}
      renderMeta={renderMeta}
      renderValue={renderValue}
      dense
    />
  )
}

function CompactRows<T>({ dense = false, getCount, renderAccent, renderLabel, renderMeta, renderValue, rows }: {
  dense?: boolean
  getCount: (row: T) => number
  renderAccent?: (row: T) => string | null
  renderLabel: (row: T) => string
  renderMeta: (row: T) => string
  renderValue: (row: T) => string
  rows: T[]
}) {
  const max = rows.reduce((value, row) => Math.max(value, getCount(row)), 0)
  if (!rows.length) return <EmptyRows />
  return (
    <div className={dense ? 'analytics-rank-list dense' : 'analytics-rank-list'}>
      {rows.map((row, index) => {
        const accent = renderAccent?.(row) || ''
        return (
          <div className="analytics-rank-row" key={`${renderLabel(row)}-${index}`}>
            <span className="analytics-rank-main">
              <span
                className="analytics-rank-accent"
                style={accent ? { backgroundColor: accent } : undefined}
                aria-hidden="true"
              />
              <span>
                <strong>{renderLabel(row)}</strong>
                <small>{renderMeta(row)}</small>
              </span>
            </span>
            <span className="analytics-rank-value">{renderValue(row)}</span>
            <span className="analytics-bar-track" aria-hidden="true">
              <span className="analytics-bar-fill" style={{ width: `${barWidth(getCount(row), max)}%` }} />
            </span>
          </div>
        )
      })}
    </div>
  )
}

function HourStrip({ rows }: { rows: Array<{ hour: number; count: number }> }) {
  const max = rows.reduce((value, row) => Math.max(value, row.count), 0)
  if (!rows.length) return null
  return (
    <div className="analytics-hour-strip" aria-label="按小时生成频率">
      {rows.map((row) => (
        <span key={row.hour}>
          <i style={{ height: `${Math.max(12, barWidth(row.count, max))}%` }} />
          <small>{`${row.hour}`.padStart(2, '0')}</small>
        </span>
      ))}
    </div>
  )
}

function EmptyRows() {
  return <div className="analytics-empty-rows">暂无数据</div>
}

function barWidth(value: number, max: number) {
  if (!max) return 0
  return Math.max(4, Math.min(100, Math.round((value / max) * 100)))
}

function formatNumber(value: number) {
  return numberFormatter.format(Math.round(Number.isFinite(value) ? value : 0))
}

function formatRate(value: number) {
  return `${(Number.isFinite(value) ? value : 0).toFixed(1).replace(/\.0$/, '')}%`
}

function formatDateTime(value: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

function statusLabel(status: string | null) {
  const labels: Record<string, string> = {
    cancelled: '已取消',
    completed: '已完成',
    failed: '失败',
    paused: '已暂停',
    pending: '排队中',
    rolled_back: '已回滚',
    running: '运行中',
    staging: '暂存中',
  }
  return status ? labels[status] ?? status : '未知状态'
}
