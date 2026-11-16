import { createHash } from 'node:crypto'
import { appendJsonLog, readJsonLogLines } from './access.mjs'
import {
  APP_RELEASE_SHA,
  PERFORMANCE_METRICS_ENABLED,
  PERFORMANCE_METRICS_MIN_SAMPLES,
  PERFORMANCE_METRICS_POOR_RATE,
  PERFORMANCE_METRICS_RETENTION_DAYS,
  performanceMetricsLogPath,
} from './config.mjs'
import { httpError } from '../utils/errors.mjs'

const DEFINITIONS = Object.freeze({
  CLS: { unit: 'score', good: 0.1, poor: 0.25, maximum: 10 },
  CODE_HIGHLIGHT: { unit: 'millisecond', good: 80, poor: 300, maximum: 600000 },
  FCP: { unit: 'millisecond', good: 1800, poor: 3000, maximum: 600000 },
  FRAME_DROP: { unit: 'score', good: 0.05, poor: 0.15, maximum: 1 },
  INP: { unit: 'millisecond', good: 200, poor: 500, maximum: 600000 },
  LCP: { unit: 'millisecond', good: 2500, poor: 4000, maximum: 600000 },
  LOAF: { unit: 'millisecond', good: 50, poor: 200, maximum: 600000 },
  LONG_TASK: { unit: 'millisecond', good: 200, poor: 600, maximum: 600000 },
  MARKDOWN_RENDER: { unit: 'millisecond', good: 100, poor: 400, maximum: 600000 },
  MERMAID_RENDER: { unit: 'millisecond', good: 300, poor: 1000, maximum: 600000 },
  TTFB: { unit: 'millisecond', good: 800, poor: 1800, maximum: 600000 },
})
const REASONS = new Set(['hidden', 'pagehide', 'settled'])
const NAVIGATION_TYPES = new Set(['back_forward', 'navigate', 'prerender', 'reload'])
const CONNECTION_TYPES = new Set(['slow-2g', '2g', '3g', '4g'])

function finiteNumber(value, { maximum, minimum = 0 } = {}) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < minimum || (maximum !== undefined && number > maximum)) return null
  return number
}

function compactText(value, maximum, fallback = null) {
  const text = typeof value === 'string' ? value.trim() : ''
  return text ? text.slice(0, maximum) : fallback
}

function bucketViewportDimension(value) {
  const dimension = finiteNumber(value, { maximum: 20000, minimum: 1 })
  return dimension === null ? 0 : Math.round(dimension / 100) * 100
}

export function ratePerformanceMetric(name, value) {
  const definition = DEFINITIONS[name]
  if (!definition) return 'poor'
  if (value <= definition.good) return 'good'
  if (value <= definition.poor) return 'needs-improvement'
  return 'poor'
}

/** Accepts only the privacy-safe V1 contract; IP, user agent, paths and arbitrary fields are never persisted. */
export function normalizePerformancePayload(payload, receivedAt = new Date()) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.version !== 1) {
    throw httpError('性能上报版本无效', 400)
  }
  const rawMetrics = Array.isArray(payload.metrics) ? payload.metrics : []
  if (!rawMetrics.length || rawMetrics.length > Object.keys(DEFINITIONS).length) {
    throw httpError('性能指标数量无效', 400)
  }
  const names = new Set()
  const metrics = rawMetrics.map((metric) => {
    const name = compactText(metric?.name, 20, '')
    const definition = DEFINITIONS[name]
    const value = finiteNumber(metric?.value, { maximum: definition?.maximum })
    if (!definition || value === null || names.has(name)) throw httpError('性能指标内容无效', 400)
    names.add(name)
    const rounded = name === 'CLS' || name === 'FRAME_DROP' ? Math.round(value * 1000) / 1000 : Math.round(value)
    return { name, rating: ratePerformanceMetric(name, rounded), unit: definition.unit, value: rounded }
  })
  const sessionId = compactText(payload.sessionId, 120, '')
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(sessionId)) throw httpError('性能会话标识无效', 400)
  const capturedAtMs = Date.parse(payload.capturedAt)
  if (!Number.isFinite(capturedAtMs) || Math.abs(receivedAt.getTime() - capturedAtMs) > 7 * 24 * 60 * 60 * 1000) {
    throw httpError('性能采集时间无效', 400)
  }
  const context = payload.context && typeof payload.context === 'object' && !Array.isArray(payload.context)
    ? payload.context
    : {}
  const connectionType = compactText(context.effectiveConnectionType, 12)
  const navigationType = compactText(context.navigationType, 20, 'navigate')
  return {
    time: receivedAt.toISOString(),
    capturedAt: new Date(capturedAtMs).toISOString(),
    reason: REASONS.has(payload.reason) ? payload.reason : 'settled',
    sessionHash: createHash('sha256').update(sessionId).digest('hex').slice(0, 16),
    context: {
      devicePixelRatio: finiteNumber(context.devicePixelRatio, { maximum: 10, minimum: 0.1 }) ?? 1,
      effectiveConnectionType: CONNECTION_TYPES.has(connectionType) ? connectionType : null,
      height: bucketViewportDimension(context.height),
      navigationType: NAVIGATION_TYPES.has(navigationType) ? navigationType : 'navigate',
      release: compactText(context.release, 120),
      width: bucketViewportDimension(context.width),
    },
    metrics,
    version: 1,
  }
}

export async function recordPerformancePayload(payload, receivedAt = new Date()) {
  if (!PERFORMANCE_METRICS_ENABLED) throw httpError('性能指标接收未启用', 404)
  const normalized = normalizePerformancePayload(payload, receivedAt)
  // 性能采集是业务数据写入，失败时必须让调用方知道，不能像普通诊断日志一样静默忽略。
  await appendJsonLog(performanceMetricsLogPath, normalized, {
    required: true,
    retentionDays: PERFORMANCE_METRICS_RETENTION_DAYS,
  })
  return { accepted: normalized.metrics.length, capturedAt: normalized.capturedAt }
}

function percentile(values, fraction = 0.75) {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]
}

function summarizeMetricValues(values) {
  const p75 = percentile(values.map((metric) => metric.value))
  const poorCount = values.filter((metric) => metric.rating === 'poor').length
  return {
    count: values.length,
    p75,
    poorCount,
    poorRate: values.length ? Math.round((poorCount / values.length) * 1000) / 1000 : 0,
    rating: p75 === null ? 'good' : ratePerformanceMetric(values[0]?.name, p75),
    unit: values[0]?.unit ?? 'millisecond',
  }
}

function summarizeEntries(entries) {
  const metricGroups = new Map()
  for (const entry of entries) {
    const sessionKey = JSON.stringify([entry.context.release, entry.sessionHash])
    const capturedAt = Date.parse(entry.capturedAt) || 0
    for (const metric of entry.metrics) {
      const values = metricGroups.get(metric.name) ?? new Map()
      // 一次页面会话周期性上报累计指标，只保留最后一次采集，避免长会话放大权重。
      if (!values.has(sessionKey) || values.get(sessionKey).capturedAt <= capturedAt) {
        values.set(sessionKey, { metric, capturedAt })
      }
      metricGroups.set(metric.name, values)
    }
  }
  return Object.fromEntries([...metricGroups.entries()].map(([name, values]) => [name, summarizeMetricValues([...values.values()].map((value) => value.metric))]))
}

function releaseTrend(entries) {
  const groups = new Map()
  for (const entry of entries) {
    const release = entry.context.release || 'unversioned'
    const values = groups.get(release) ?? []
    values.push(entry)
    groups.set(release, values)
  }
  return [...groups.entries()]
    .map(([release, values]) => ({
      release,
      latestAt: values.map((entry) => entry.capturedAt).sort().at(-1) ?? null,
      sampleCount: values.length,
      sessionCount: new Set(values.map((entry) => entry.sessionHash)).size,
      metrics: summarizeEntries(values),
    }))
    .sort((left, right) => `${right.latestAt}`.localeCompare(`${left.latestAt}`))
    .slice(0, 6)
}

function dailyTrend(entries) {
  const groups = new Map()
  for (const entry of entries) {
    const day = entry.capturedAt.slice(0, 10)
    const values = groups.get(day) ?? []
    values.push(entry)
    groups.set(day, values)
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([day, values]) => ({ day, sampleCount: values.length, metrics: summarizeEntries(values) }))
}

export function summarizePerformanceEntries(entries, {
  enabled = PERFORMANCE_METRICS_ENABLED,
  minimumSamples = PERFORMANCE_METRICS_MIN_SAMPLES,
  poorRateThreshold = PERFORMANCE_METRICS_POOR_RATE,
  release = null,
} = {}) {
  // 告警只归属正在运行的版本；历史版本仍保留在趋势中，不因部署而删除。
  const currentEntries = release ? entries.filter((entry) => entry.context.release === release) : entries
  const metrics = summarizeEntries(currentEntries)
  const alerts = Object.entries(metrics)
    .filter(([, summary]) => summary.count >= minimumSamples && (summary.rating === 'poor' || summary.poorRate >= poorRateThreshold))
    .map(([name, summary]) => ({
      code: `web_vital_${name.toLowerCase()}`,
      level: summary.rating === 'poor' ? 'warning' : 'info',
      message: `${name} P75 ${name === 'FRAME_DROP' ? `${Math.round(summary.p75 * 100)}%` : `${summary.p75}${summary.unit === 'score' ? '' : ' ms'}`}，差评比例 ${Math.round(summary.poorRate * 100)}%`,
      metric: name,
    }))
  return {
    enabled,
    ok: alerts.length === 0,
    release,
    minimumSamples,
    historicalSampleCount: entries.length,
    sampleCount: currentEntries.length,
    sessionCount: new Set(currentEntries.map((entry) => entry.sessionHash)).size,
    latestAt: currentEntries.map((entry) => entry.capturedAt).sort().at(-1) ?? null,
    retentionDays: PERFORMANCE_METRICS_RETENTION_DAYS,
    metrics,
    releases: releaseTrend(entries),
    days: dailyTrend(entries),
    alerts,
    ...(!currentEntries.length
      ? { message: enabled ? `${release ? '当前版本' : ''}尚未收到真实用户性能数据` : '性能指标接收未启用' }
      : !Object.values(metrics).some((metric) => metric.count >= minimumSamples)
        ? { message: `独立会话样本不足，单项指标至少需要 ${minimumSamples} 个会话后判断告警` }
        : {}),
  }
}

export async function performanceStatus(now = new Date()) {
  if (!PERFORMANCE_METRICS_ENABLED) return summarizePerformanceEntries([], { enabled: false })
  const cutoff = now.getTime() - PERFORMANCE_METRICS_RETENTION_DAYS * 24 * 60 * 60 * 1000
  const entries = await readJsonLogLines(performanceMetricsLogPath, {
    maxLines: 10_000,
    retentionDays: PERFORMANCE_METRICS_RETENTION_DAYS,
  })
    .then((lines) => lines
      .flatMap((line) => {
        try {
          const entry = JSON.parse(line)
          return Date.parse(entry?.capturedAt) >= cutoff && Array.isArray(entry?.metrics) ? [entry] : []
        } catch {
          return []
        }
      }))
    .catch(() => [])
  return summarizePerformanceEntries(entries, { release: APP_RELEASE_SHA && APP_RELEASE_SHA !== 'development' ? APP_RELEASE_SHA : null })
}
