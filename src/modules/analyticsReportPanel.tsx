import {
  Activity,
  BarChart3,
  Brain,
  ClipboardCopy,
  Database,
  FileInput,
  Gauge,
  History,
  LockKeyhole,
  MousePointerClick,
  Quote,
  RefreshCw,
  Share2,
  Sparkles,
  Tags,
  TrendingUp,
  UserRoundCheck,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NativeButton, NativeSegmentedControl, NativeCheckbox } from '../ui/native'
import { runUiAction } from '../ui/asyncAction'
import { useAnalyticsBackend } from './backendHooks'
import type { AnalyticsReport, ProductAnalyticsReport, ProductAnalyticsSettings } from './analyticsTypes'
import { subscribeServerChanges } from '../serverEvents'
import { createLatestSerialRequest } from './latestSerialRequest'

type AnalyticsRange = '30' | '90' | '180'
type AnalyticsRetention = '90' | '180' | '365'

type AnalyticsReportPanelProps = {
  busy: boolean
  statusOk: boolean
}

const rangeOptions: Array<{ label: string; value: AnalyticsRange }> = [
  { label: '30 天', value: '30' },
  { label: '90 天', value: '90' },
  { label: '180 天', value: '180' },
]
const retentionOptions: Array<{ label: string; value: AnalyticsRetention }> = [
  { label: '90 天', value: '90' },
  { label: '180 天', value: '180' },
  { label: '365 天', value: '365' },
]

const numberFormatter = new Intl.NumberFormat('zh-CN')

const DEFAULT_PRODUCT_ANALYTICS_SETTINGS: ProductAnalyticsSettings = {
  anonymous: true,
  enabled: false,
  environmentLocked: false,
  retentionDays: 180,
  storage: 'local',
  uploadEnabled: false,
}

function createEmptyProductAnalytics(settings: ProductAnalyticsSettings = DEFAULT_PRODUCT_ANALYTICS_SETTINGS): ProductAnalyticsReport {
  return {
    activeActors: 0,
    eventCount: 0,
    settings,
    onboarding: {
      completed: 0,
      completionRate: 0,
      launched: 0,
      medianMinutesToGenerate: null,
    },
    importFunnel: {
      completed: 0,
      flows: 0,
      stages: [],
    },
    advancedFeatures: [],
    sceneTemplates: {
      adopterCount: 0,
      adoptionRate: 0,
      applicationCount: 0,
      byScene: [],
    },
    retention: [],
    postGeneration: {
      generations: 0,
      linkedGenerations: 0,
      actions: [],
    },
    reliability: {
      requestCount: 0,
      clientErrorCount: 0,
      errorCount: 0,
      errorRate: 0,
      p50Ms: null,
      p75Ms: null,
      p95Ms: null,
      durationBuckets: [],
      byCommand: [],
    },
  }
}

function normalizeAnalyticsReport(value: AnalyticsReport): AnalyticsReport {
  const report = value as AnalyticsReport & { productAnalytics?: ProductAnalyticsReport }
  return report.productAnalytics ? value : { ...value, productAnalytics: createEmptyProductAnalytics() }
}

// 中文注释：统计面板只读取聚合结果，图表绘制保持轻量，避免引入额外图表依赖。
export function AnalyticsReportPanel({ busy, statusOk }: AnalyticsReportPanelProps) {
  const analyticsBackend = useAnalyticsBackend()
  const [rangeDays, setRangeDays] = useState<AnalyticsRange>('90')
  const [report, setReport] = useState<AnalyticsReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [privacyBusy, setPrivacyBusy] = useState(false)
  const [error, setError] = useState('')
  const requestIdRef = useRef(0)
  const requestQueue = useMemo(() => createLatestSerialRequest<AnalyticsReport>(), [])
  const mountedRef = useRef(false)
  const canLoad = statusOk

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      requestIdRef.current += 1
      requestQueue.invalidate()
    }
  }, [requestQueue])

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
    if (!canLoad || !mountedRef.current) return
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    setLoading(true)
    setError('')
    const result = await requestQueue.run(() => analyticsBackend.loadAnalyticsReport(Number(rangeDays)))
    if (!mountedRef.current || requestIdRef.current !== requestId || !result) return
    if (result.ok) setReport(normalizeAnalyticsReport(result.value))
    else setError(result.error instanceof Error ? result.error.message : '统计报表加载失败')
    setLoading(false)
  }, [analyticsBackend, canLoad, rangeDays, requestQueue])

  const savePrivacySettings = useCallback(async (patch: Partial<{
    anonymous: boolean
    enabled: boolean
    retentionDays: number
  }>) => {
    const current = report?.productAnalytics.settings
    if (!current || privacyBusy) return
    setPrivacyBusy(true)
    setError('')
    try {
      const result = await analyticsBackend.saveProductAnalyticsSettings({
        anonymous: patch.anonymous ?? current.anonymous,
        enabled: patch.enabled ?? current.enabled,
        retentionDays: patch.retentionDays ?? current.retentionDays,
      })
      setReport((previous) => previous ? {
        ...previous,
        productAnalytics: {
          ...previous.productAnalytics,
          settings: result.settings,
        },
      } : previous)
      await loadReport()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '统计隐私设置保存失败')
    } finally {
      setPrivacyBusy(false)
    }
  }, [analyticsBackend, loadReport, privacyBusy, report])

  const clearBehaviorData = useCallback(async () => {
    if (privacyBusy || !window.confirm('确认清空本机保存的产品行为统计？此操作不可撤销。')) return
    setPrivacyBusy(true)
    setError('')
    try {
      await analyticsBackend.clearProductAnalytics()
      await loadReport()
    } catch (clearError) {
      setError(clearError instanceof Error ? clearError.message : '产品行为统计清空失败')
    } finally {
      setPrivacyBusy(false)
    }
  }, [analyticsBackend, loadReport, privacyBusy])

  useEffect(() => {
    const loadTimer = window.setTimeout(() => {
      if (!canLoad) {
        requestIdRef.current += 1
        requestQueue.invalidate()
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
  }, [canLoad, loadReport, requestQueue])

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
          onClick={() => runUiAction(loadReport)}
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
          <section className="analytics-privacy-box" aria-label="产品行为统计隐私设置">
            <span className="analytics-privacy-copy">
              <LockKeyhole size={18} />
              <span>
                <strong>本地隐私统计</strong>
                <small>事件只写入当前部署的数据目录；无远程上传通道，不记录素材正文、文件名、网址、IP 或错误内容。</small>
              </span>
            </span>
            <div className="analytics-privacy-controls">
              <NativeCheckbox
                rootClassName="native-toggle"
                label="允许产品行为统计"
                  checked={report.productAnalytics.settings.enabled}
                  disabled={privacyBusy || report.productAnalytics.settings.environmentLocked}
                  onChange={(event) => void savePrivacySettings({ enabled: event.target.checked })}
              />
              <NativeCheckbox
                rootClassName="native-toggle"
                label="匿名化设备与会话标识"
                  checked={report.productAnalytics.settings.anonymous}
                  disabled={privacyBusy || !report.productAnalytics.settings.enabled}
                  onChange={(event) => void savePrivacySettings({ anonymous: event.target.checked })}
              />
              <NativeSegmentedControl
                label="本地保留时间"
                onChange={(value) => void savePrivacySettings({ retentionDays: Number(value) })}
                options={retentionOptions.map((option) => ({
                  ...option,
                  disabled: privacyBusy || !report.productAnalytics.settings.enabled,
                }))}
                value={String(report.productAnalytics.settings.retentionDays) as AnalyticsRetention}
              />
              <NativeButton
                className="native-action-button danger-text"
                type="button"
                disabled={privacyBusy || report.productAnalytics.eventCount === 0}
                onClick={() => void clearBehaviorData()}
              >
                清空行为数据
              </NativeButton>
            </div>
            {report.productAnalytics.settings.environmentLocked ? (
              <small className="analytics-privacy-managed">服务器已通过 PRODUCT_ANALYTICS_MODE=disabled 强制关闭统计。</small>
            ) : null}
          </section>

          {report.productAnalytics.settings.enabled ? (
            <>
              <div className="analytics-summary-grid product-analytics-summary" aria-label="产品行为摘要">
                <AnalyticsMetricCard
                  icon={<UserRoundCheck size={18} />}
                  label="首启生成完成率"
                  value={formatRate(report.productAnalytics.onboarding.completionRate)}
                  detail={`${formatNumber(report.productAnalytics.onboarding.completed)} / ${formatNumber(report.productAnalytics.onboarding.launched)} 个匿名设备`}
                />
                <AnalyticsMetricCard
                  icon={<History size={18} />}
                  label="7 日留存"
                  value={formatRate(retentionRate(report, 7))}
                  detail={retentionDetail(report, 7)}
                />
                <AnalyticsMetricCard
                  icon={<History size={18} />}
                  label="30 日留存"
                  value={formatRate(retentionRate(report, 30))}
                  detail={retentionDetail(report, 30)}
                />
                <AnalyticsMetricCard
                  icon={<Activity size={18} />}
                  label="请求错误率"
                  value={formatRate(report.productAnalytics.reliability.errorRate)}
                  detail={`服务端 ${formatNumber(report.productAnalytics.reliability.errorCount)} / ${formatNumber(report.productAnalytics.reliability.requestCount)} · 客户端 ${formatNumber(report.productAnalytics.reliability.clientErrorCount)}`}
                />
              </div>

              <div className="analytics-report-grid product-analytics-grid">
                <ReportSection icon={<UserRoundCheck size={18} />} title="首次启动 → 第一次生成">
                  <CompactRows
                    rows={[
                      { label: '首次启动', count: report.productAnalytics.onboarding.launched },
                      { label: '完成第一次生成', count: report.productAnalytics.onboarding.completed },
                    ]}
                    getCount={(row) => row.count}
                    renderLabel={(row) => row.label}
                    renderMeta={(row) => row.label === '首次启动'
                      ? '按匿名设备去重'
                      : `中位耗时 ${formatDurationMinutes(report.productAnalytics.onboarding.medianMinutesToGenerate)}`}
                    renderValue={(row) => formatNumber(row.count)}
                  />
                </ReportSection>

                <ReportSection icon={<FileInput size={18} />} title="导入漏斗与放弃步骤">
                  <CompactRows
                    rows={report.productAnalytics.importFunnel.stages}
                    getCount={(row) => row.reached}
                    renderLabel={(row) => importStepLabel(row.step)}
                    renderMeta={(row) => row.abandoned
                      ? `此步后放弃 ${formatNumber(row.abandoned)} 次`
                      : '当前未观察到下一步流失'}
                    renderValue={(row) => row.dropOffRate ? `流失 ${formatRate(row.dropOffRate)}` : formatNumber(row.reached)}
                  />
                </ReportSection>

                <ReportSection icon={<Sparkles size={18} />} title="高级功能采用">
                  <CompactRows
                    rows={[...report.productAnalytics.advancedFeatures].sort((left, right) =>
                      Number(right.unused) - Number(left.unused) || right.eventCount - left.eventCount)}
                    getCount={(row) => row.eventCount}
                    renderLabel={(row) => row.label}
                    renderMeta={(row) => row.unused
                      ? '当前统计周期无人使用'
                      : `${formatNumber(row.actorCount)} 个匿名设备使用`}
                    renderValue={(row) => row.unused ? '未采用' : `${formatNumber(row.eventCount)} 次`}
                  />
                </ReportSection>

                <ReportSection icon={<Sparkles size={18} />} title="场景模板采用率">
                  <div className="analytics-inline-metrics">
                    <span><small>采用率</small><strong>{formatRate(report.productAnalytics.sceneTemplates.adoptionRate)}</strong></span>
                    <span><small>采用设备</small><strong>{formatNumber(report.productAnalytics.sceneTemplates.adopterCount)}</strong></span>
                    <span><small>应用次数</small><strong>{formatNumber(report.productAnalytics.sceneTemplates.applicationCount)}</strong></span>
                  </div>
                  <CompactRows
                    rows={report.productAnalytics.sceneTemplates.byScene}
                    getCount={(row) => row.count}
                    renderLabel={(row) => row.sceneId}
                    renderMeta={() => '内置或自定义场景标识'}
                    renderValue={(row) => `${formatNumber(row.count)} 次`}
                  />
                </ReportSection>

                <ReportSection icon={<Share2 size={18} />} title="生成后复制、分享、复习">
                  <CompactRows
                    rows={report.productAnalytics.postGeneration.actions}
                    getCount={(row) => row.convertedGenerations}
                    renderLabel={(row) => generationActionLabel(row.action)}
                    renderMeta={(row) => `${formatNumber(row.actionCount)} 次操作 · ${formatNumber(row.convertedGenerations)} 个生成结果`}
                    renderValue={(row) => formatRate(row.conversionRate)}
                  />
                </ReportSection>

                <ReportSection icon={<Gauge size={18} />} title="错误率与性能分布">
                  <div className="analytics-inline-metrics">
                    <span><small>P50</small><strong>{formatMilliseconds(report.productAnalytics.reliability.p50Ms)}</strong></span>
                    <span><small>P75</small><strong>{formatMilliseconds(report.productAnalytics.reliability.p75Ms)}</strong></span>
                    <span><small>P95</small><strong>{formatMilliseconds(report.productAnalytics.reliability.p95Ms)}</strong></span>
                  </div>
                  <CompactRows
                    rows={report.productAnalytics.reliability.durationBuckets}
                    getCount={(row) => row.count}
                    renderLabel={(row) => row.bucket}
                    renderMeta={() => '服务端命令耗时'}
                    renderValue={(row) => `${formatNumber(row.count)} 次`}
                  />
                  <CompactRows
                    rows={report.productAnalytics.reliability.byCommand}
                    getCount={(row) => row.count}
                    renderLabel={(row) => row.command}
                    renderMeta={(row) => `错误 ${formatNumber(row.errorCount)} · P75 ${formatMilliseconds(row.p75Ms)}`}
                    renderValue={(row) => formatRate(row.errorRate)}
                  />
                </ReportSection>
              </div>
            </>
          ) : (
            <div className="analytics-empty-state">
              <LockKeyhole size={18} />
              <span>产品行为统计已关闭；素材与生成结果报表仍可在下方查看。</span>
            </div>
          )}

          <div className="analytics-report-divider">
            <ClipboardCopy size={16} />
            <span>业务数据报表</span>
          </div>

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

function retentionRate(report: AnalyticsReport, day: number) {
  return report.productAnalytics.retention.find((entry) => entry.day === day)?.rate ?? 0
}

function retentionDetail(report: AnalyticsReport, day: number) {
  const retention = report.productAnalytics.retention.find((entry) => entry.day === day)
  if (!retention?.cohortSize) return '尚无成熟 cohort'
  return `${formatNumber(retention.retained)} / ${formatNumber(retention.cohortSize)} 个匿名设备`
}

function formatDurationMinutes(value: number | null) {
  if (value === null) return '暂无'
  if (value < 1) return '< 1 分钟'
  if (value < 60) return `${value.toFixed(value < 10 ? 1 : 0)} 分钟`
  return `${(value / 60).toFixed(1)} 小时`
}

function formatMilliseconds(value: number | null) {
  if (value === null) return '暂无'
  return value < 1000 ? `${formatNumber(value)} ms` : `${(value / 1000).toFixed(1)} s`
}

function importStepLabel(step: string) {
  const labels: Record<string, string> = {
    completed: '完成导入',
    opened: '打开导入',
    parsing: '解析文档',
    preview: '查看拆分预览',
    queued: '进入后台队列',
    reading: '选择并读取来源',
    saving: '确认保存',
  }
  return labels[step] ?? step
}

function generationActionLabel(action: string) {
  const labels: Record<string, string> = {
    copy: '复制生成结果',
    review: '进入并完成复习',
    share: '分享生成结果',
  }
  return labels[action] ?? action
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
