import { createHash, randomBytes } from 'node:crypto'
import { readFile, readdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import {
  PRODUCT_ANALYTICS_EVENTS,
  PRODUCT_ANALYTICS_IMPORT_STEPS,
  PRODUCT_ANALYTICS_OUTCOMES,
} from '../../shared/productAnalyticsCommandSchemas.mjs'
import { appendJsonLog, readJsonLogLines } from './access.mjs'
import {
  PRODUCT_ANALYTICS_MODE,
  PRODUCT_ANALYTICS_REPORT_MAX_BYTES,
  PRODUCT_ANALYTICS_REPORT_MAX_ROWS,
  PRODUCT_ANALYTICS_RETENTION_DAYS,
  logsDir,
  productAnalyticsLogPath,
  productAnalyticsSettingsPath,
} from './config.mjs'
import { writePrivateTextFileAtomic } from '../utils/private-files.mjs'
import { normalizeDatabaseMetrics, summarizeDatabaseMetrics } from './database-metrics-report.mjs'

const DAY_MS = 24 * 60 * 60 * 1000
const IMPORT_STEPS = [...PRODUCT_ANALYTICS_IMPORT_STEPS]
const ADVANCED_FEATURES = Object.freeze([
  { key: 'smart_views', label: '智能集合' },
  { key: 'advanced_random', label: '高级随机规则' },
  { key: 'scene_templates', label: '场景模板' },
  { key: 'config_templates', label: '配置模板' },
  { key: 'document_import', label: '文档导入' },
  { key: 'memory_review', label: '记忆复习' },
  { key: 'automation', label: '自动化任务' },
  { key: 'tag_rules', label: '自动标签规则' },
  { key: 'custom_fields', label: '自定义字段' },
  { key: 'background_library', label: '背景资源库' },
  { key: 'open_api', label: '开放 API / Webhook' },
  { key: 'backup_restore', label: '备份与恢复' },
])

let settingsCache = null
let settingsLoadPromise = null
let settingsWriteQueue = Promise.resolve()

function defaultSettings() {
  return {
    anonymous: true,
    enabled: PRODUCT_ANALYTICS_MODE !== 'disabled',
    identitySalt: randomBytes(24).toString('hex'),
    retentionDays: PRODUCT_ANALYTICS_RETENTION_DAYS,
    version: 1,
  }
}

function normalizeStoredSettings(value = {}, fallback = defaultSettings()) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const retentionDays = Math.floor(Number(source.retentionDays))
  const identitySalt = `${source.identitySalt ?? ''}`.trim()
  return {
    anonymous: source.anonymous === undefined ? fallback.anonymous : Boolean(source.anonymous),
    enabled: PRODUCT_ANALYTICS_MODE === 'disabled'
      ? false
      : source.enabled === undefined ? fallback.enabled : Boolean(source.enabled),
    identitySalt: /^[a-f0-9]{32,128}$/i.test(identitySalt) ? identitySalt : fallback.identitySalt,
    retentionDays: Number.isFinite(retentionDays)
      ? Math.min(730, Math.max(60, retentionDays))
      : fallback.retentionDays,
    version: 1,
  }
}

function publicSettings(settings) {
  return {
    anonymous: settings.anonymous,
    enabled: settings.enabled,
    environmentLocked: PRODUCT_ANALYTICS_MODE === 'disabled',
    retentionDays: settings.retentionDays,
    storage: 'local',
    uploadEnabled: false,
  }
}

export async function loadProductAnalyticsSettings() {
  if (settingsCache) return settingsCache
  if (!settingsLoadPromise) {
    settingsLoadPromise = (async () => {
      const fallback = defaultSettings()
      const stored = await readFile(productAnalyticsSettingsPath, 'utf8')
        .then((content) => JSON.parse(content))
        .catch(() => null)
      settingsCache = normalizeStoredSettings(stored, fallback)
      if (!stored) {
        await writePrivateTextFileAtomic(productAnalyticsSettingsPath, `${JSON.stringify(settingsCache, null, 2)}\n`)
      }
      return settingsCache
    })().finally(() => {
      settingsLoadPromise = null
    })
  }
  return settingsLoadPromise
}

export async function saveProductAnalyticsSettings(patch = {}) {
  settingsWriteQueue = settingsWriteQueue.catch(() => undefined).then(async () => {
    const current = await loadProductAnalyticsSettings()
    settingsCache = normalizeStoredSettings({ ...current, ...patch }, current)
    await writePrivateTextFileAtomic(productAnalyticsSettingsPath, `${JSON.stringify(settingsCache, null, 2)}\n`)
    return publicSettings(settingsCache)
  })
  return settingsWriteQueue
}

export async function clearProductAnalyticsData() {
  const baseName = path.basename(productAnalyticsLogPath)
  const files = await readdir(logsDir).catch(() => [])
  const targets = files
    .filter((name) => name === baseName || name.startsWith(`${baseName}.`))
    .map((name) => path.join(logsDir, name))
  await Promise.all(targets.map((target) => unlink(target).catch(() => undefined)))
  return { cleared: targets.length, message: '本地产品行为统计已清空' }
}

function requestHeader(req, name) {
  const value = req?.headers?.[name]
  return `${Array.isArray(value) ? value[0] : value ?? ''}`.trim()
}

function safeIdentity(value, fallback) {
  return /^[A-Za-z0-9._:-]{8,120}$/.test(value) ? value : fallback
}

function storedIdentity(value, settings, prefix) {
  if (!settings.anonymous) return `${prefix}_${value}`.slice(0, 140)
  const digest = createHash('sha256').update(`${settings.identitySalt}:${value}`).digest('hex').slice(0, 24)
  return `anon_${digest}`
}

function eventIdentity(req, settings) {
  const clientId = safeIdentity(
    requestHeader(req, 'x-analytics-id'),
    safeIdentity(requestHeader(req, 'x-client-id'), 'unknown-client'),
  )
  const sessionId = safeIdentity(requestHeader(req, 'x-session-id'), clientId)
  return {
    actorId: storedIdentity(clientId, settings, 'local'),
    sessionId: storedIdentity(sessionId, settings, 'session'),
  }
}

function compactToken(value, maximum = 80) {
  const text = `${value ?? ''}`.trim()
  return /^[A-Za-z0-9._:-]+$/.test(text) ? text.slice(0, maximum) : ''
}

function finiteDuration(value) {
  const duration = Math.round(Number(value))
  return Number.isFinite(duration) ? Math.min(3_600_000, Math.max(0, duration)) : null
}

function featureForCommand(command, payload = {}, result = {}) {
  if (/smart_view/.test(command)) return 'smart_views'
  if (/automation/.test(command)) return 'automation'
  if (/auto_tag_rule/.test(command)) return 'tag_rules'
  if (/field_schema|items_with_fields/.test(command)) return 'custom_fields'
  if (/background/.test(command)) return 'background_library'
  if (/webhook|open_capabilities|api_token/.test(command)) return 'open_api'
  if (/backup|restore/.test(command)) return 'backup_restore'
  if (/memory_review|memory_timeline|memory_weights|memory_leeches/.test(command)) return 'memory_review'
  if (/import_session|import_item|fetch_web_document/.test(command)) return 'document_import'
  if (/config_template/.test(command)) {
    const scene = payload.templateType === 'scene' || /场景模板/.test(`${result?.message ?? ''}`)
    return scene ? 'scene_templates' : 'config_templates'
  }
  if (command === 'generate_random_selection') {
    const rule = payload?.rule && typeof payload.rule === 'object' ? payload.rule : {}
    const fairness = rule?.fairness && typeof rule.fairness === 'object' ? rule.fairness : {}
    const filters = rule?.filters && typeof rule.filters === 'object' ? rule.filters : {}
    if (
      (rule.weightMode && rule.weightMode !== 'item')
      || (fairness.mode && fairness.mode !== 'off')
      || Object.keys(filters).length
    ) return 'advanced_random'
  }
  return null
}

function commandCorrelationId(command, payload = {}, result = {}) {
  if (command === 'save_generation_history') return compactToken(result?.historyId)
  if (/import_session/.test(command)) return compactToken(result?.id ?? payload?.sessionId)
  return ''
}

export function normalizeExplicitEvent(payload = {}) {
  const event = `${payload.event ?? ''}`.trim()
  if (!PRODUCT_ANALYTICS_EVENTS.has(event)) throw new Error('产品行为事件类型不支持')
  const context = payload.context && typeof payload.context === 'object' && !Array.isArray(payload.context)
    ? payload.context
    : {}
  const step = `${context.step ?? ''}`.trim()
  const outcome = `${context.outcome ?? ''}`.trim()
  return {
    event,
    context: {
      ...(compactToken(context.correlationId) ? { correlationId: compactToken(context.correlationId) } : {}),
      ...(compactToken(context.errorKind, 40) ? { errorKind: compactToken(context.errorKind, 40) } : {}),
      ...(compactToken(context.featureKey) ? { featureKey: compactToken(context.featureKey) } : {}),
      ...(PRODUCT_ANALYTICS_OUTCOMES.has(outcome) ? { outcome } : {}),
      ...(PRODUCT_ANALYTICS_IMPORT_STEPS.has(step) ? { step } : {}),
    },
  }
}

// 中文注释：自动命令统计可在队列饱和时丢弃，显式关键事件仍可要求可靠写入。
export function productAnalyticsLogOptions(settings, options = {}) {
  return {
    required: options.required === true,
    retentionDays: settings.retentionDays,
  }
}

async function appendProductEvent(event, req, settings, options = {}) {
  const entry = {
    ...eventIdentity(req, settings),
    ...event,
    time: new Date().toISOString(),
    version: 1,
  }
  await appendJsonLog(productAnalyticsLogPath, entry, productAnalyticsLogOptions(settings, options))
  return entry
}

export async function recordProductAnalyticsEvent(payload, req) {
  const settings = await loadProductAnalyticsSettings()
  if (!settings.enabled) return { accepted: false, reason: 'disabled' }
  const normalized = normalizeExplicitEvent(payload)
  const entry = await appendProductEvent(normalized, req, settings, { required: true })
  return { accepted: true, capturedAt: entry.time }
}

export async function recordProductAnalyticsCommand({
  command,
  database,
  durationMs,
  outcome,
  payload,
  req,
  result,
}) {
  if (['clear_product_analytics', 'load_analytics_report', 'record_product_event', 'save_product_analytics_settings'].includes(command)) return
  const settings = await loadProductAnalyticsSettings()
  if (!settings.enabled) return
  const normalizedCommand = compactToken(command)
  if (!normalizedCommand) return
  const featureKey = featureForCommand(normalizedCommand, payload, result)
  const correlationId = commandCorrelationId(normalizedCommand, payload, result)
  const databaseMetrics = req ? normalizeDatabaseMetrics(database) : null
  await appendProductEvent({
    command: normalizedCommand,
    context: {
      ...(correlationId ? { correlationId } : {}),
      ...(featureKey ? { featureKey } : {}),
      ...(normalizedCommand === 'save_generation_history' && payload?.resultSet ? { resultSet: true } : {}),
    },
    durationMs: finiteDuration(durationMs),
    ...(databaseMetrics ? { database: databaseMetrics } : {}),
    event: 'command',
    outcome: outcome === 'error' ? 'error' : 'ok',
  }, req, settings)
}

function parsedProductEvent(line) {
  try {
    const entry = JSON.parse(line)
    if (
      !entry
      || entry.version !== 1
      || !Number.isFinite(Date.parse(entry.time))
      || typeof entry.actorId !== 'string'
      || typeof entry.sessionId !== 'string'
    ) return null
    return entry
  } catch {
    return null
  }
}

async function readProductEvents(retentionDays, now = new Date()) {
  const cutoff = now.getTime() - retentionDays * DAY_MS
  const lines = await readJsonLogLines(productAnalyticsLogPath, {
    maxBytes: PRODUCT_ANALYTICS_REPORT_MAX_BYTES,
    maxLines: PRODUCT_ANALYTICS_REPORT_MAX_ROWS,
    retentionDays,
  })
  return lines
    .map(parsedProductEvent)
    .filter((entry) => entry && Date.parse(entry.time) >= cutoff)
}

function percent(numerator, denominator) {
  return denominator > 0 ? Math.round((numerator / denominator) * 10_000) / 100 : 0
}

function percentile(values, fraction) {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  return percentileFromSorted(sorted, fraction)
}

function percentileFromSorted(sorted, fraction) {
  if (!sorted.length) return null
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]
}

function eventCorrelation(entry) {
  return compactToken(entry?.context?.correlationId)
}

function onboardingSummary(entries) {
  const launches = new Map()
  const generations = new Map()
  for (const entry of entries) {
    if (entry.event === 'command' && entry.outcome === 'ok' && entry.command === 'access_status') {
      const current = launches.get(entry.actorId)
      if (!current || entry.time < current) launches.set(entry.actorId, entry.time)
    }
    if (
      entry.event === 'command'
      && entry.outcome === 'ok'
      && entry.command === 'save_generation_history'
      && !entry.context?.resultSet
    ) {
      const current = generations.get(entry.actorId)
      if (!current || entry.time < current) generations.set(entry.actorId, entry.time)
    }
  }
  const completedActors = [...launches].filter(([actorId, launchedAt]) =>
    generations.has(actorId) && generations.get(actorId) >= launchedAt)
  const completionTimes = completedActors.map(([actorId, launchedAt]) =>
    Math.max(0, Date.parse(generations.get(actorId)) - Date.parse(launchedAt)))
  return {
    completed: completedActors.length,
    completionRate: percent(completedActors.length, launches.size),
    launched: launches.size,
    medianMinutesToGenerate: completionTimes.length
      ? Math.round((percentile(completionTimes, 0.5) / 60_000) * 10) / 10
      : null,
  }
}

function importFunnelSummary(entries) {
  const flows = new Map()
  for (const entry of entries) {
    if (!['import_opened', 'import_stage', 'import_closed'].includes(entry.event)) continue
    const flowId = eventCorrelation(entry) || entry.sessionId
    const current = flows.get(flowId) ?? { completed: false, maxStep: 0 }
    const step = entry.event === 'import_opened' ? 'opened' : entry.context?.step
    const stepIndex = IMPORT_STEPS.indexOf(step)
    if (stepIndex >= 0) current.maxStep = Math.max(current.maxStep, stepIndex)
    if (step === 'completed' || entry.context?.outcome === 'completed') current.completed = true
    flows.set(flowId, current)
  }
  const flowValues = [...flows.values()]
  const stages = IMPORT_STEPS.map((step, index) => {
    const reached = flowValues.filter((flow) => flow.maxStep >= index).length
    const nextReached = index === IMPORT_STEPS.length - 1
      ? reached
      : flowValues.filter((flow) => flow.maxStep > index).length
    return {
      abandoned: index === IMPORT_STEPS.length - 1 ? 0 : Math.max(0, reached - nextReached),
      dropOffRate: index === IMPORT_STEPS.length - 1 ? 0 : percent(Math.max(0, reached - nextReached), reached),
      reached,
      step,
    }
  })
  return {
    completed: flowValues.filter((flow) => flow.completed).length,
    flows: flows.size,
    stages,
  }
}

function featureUsageSummary(entries) {
  const grouped = new Map(ADVANCED_FEATURES.map((feature) => [feature.key, {
    ...feature,
    actors: new Set(),
    events: 0,
  }]))
  for (const entry of entries) {
    const key = entry.event === 'scene_template_applied'
      ? 'scene_templates'
      : compactToken(entry?.context?.featureKey)
    const feature = grouped.get(key)
    if (!feature || entry.outcome === 'error') continue
    feature.actors.add(entry.actorId)
    feature.events += 1
  }
  return [...grouped.values()].map((feature) => ({
    actorCount: feature.actors.size,
    eventCount: feature.events,
    key: feature.key,
    label: feature.label,
    unused: feature.events === 0,
  }))
}

function sceneAdoptionSummary(entries, activeActors) {
  const applications = entries.filter((entry) =>
    entry.event === 'scene_template_applied'
    || (
      entry.event === 'command'
      && entry.outcome === 'ok'
      && entry.context?.featureKey === 'scene_templates'
      && entry.command === 'apply_config_template'
    ))
  const adopters = new Set(applications.map((entry) => entry.actorId))
  const byScene = new Map()
  for (const entry of applications) {
    const key = compactToken(entry?.context?.featureKey)
    if (!key || key === 'scene_templates') continue
    byScene.set(key, (byScene.get(key) ?? 0) + 1)
  }
  return {
    adopterCount: adopters.size,
    adoptionRate: percent(adopters.size, activeActors),
    applicationCount: applications.length,
    byScene: [...byScene.entries()]
      .map(([sceneId, count]) => ({ count, sceneId }))
      .sort((left, right) => right.count - left.count || left.sceneId.localeCompare(right.sceneId))
      .slice(0, 12),
  }
}

function postGenerationSummary(entries) {
  const generations = entries.filter((entry) =>
    entry.event === 'command'
    && entry.outcome === 'ok'
    && entry.command === 'save_generation_history'
    && !entry.context?.resultSet)
  const generationIds = new Set(generations.map(eventCorrelation).filter(Boolean))
  const actions = [
    ['copy', 'generation_copied'],
    ['share', 'generation_shared'],
    ['review', 'generation_reviewed'],
  ].map(([action, event]) => {
    const actionEvents = entries.filter((entry) => entry.event === event)
    const converted = new Set(actionEvents.map(eventCorrelation).filter((id) => generationIds.has(id)))
    return {
      action,
      actionCount: actionEvents.length,
      conversionRate: percent(converted.size, generationIds.size),
      convertedGenerations: converted.size,
    }
  })
  return { actions, generations: generations.length, linkedGenerations: generationIds.size }
}

function utcDay(value) {
  return new Date(value).toISOString().slice(0, 10)
}

function dayDifference(left, right) {
  return Math.round((Date.parse(`${right}T00:00:00.000Z`) - Date.parse(`${left}T00:00:00.000Z`)) / DAY_MS)
}

function retentionSummary(entries, now) {
  const activeDays = new Map()
  for (const entry of entries) {
    if (!(entry.event === 'command' && entry.outcome === 'ok' && entry.command === 'access_status')) continue
    const days = activeDays.get(entry.actorId) ?? new Set()
    days.add(utcDay(entry.time))
    activeDays.set(entry.actorId, days)
  }
  const today = utcDay(now)
  const firstDays = [...activeDays].map(([actorId, days]) => ({
    actorId,
    days,
    firstDay: [...days].sort()[0],
  }))
  const summarize = (targetDay) => {
    const eligible = firstDays.filter((cohort) => dayDifference(cohort.firstDay, today) >= targetDay)
    const retained = eligible.filter((cohort) =>
      [...cohort.days].some((day) => dayDifference(cohort.firstDay, day) === targetDay))
    return {
      cohortSize: eligible.length,
      day: targetDay,
      rate: percent(retained.length, eligible.length),
      retained: retained.length,
    }
  }
  return [summarize(7), summarize(30)]
}

function durationBucket(duration) {
  if (duration < 100) return '<100 ms'
  if (duration < 300) return '100–299 ms'
  if (duration < 1000) return '300–999 ms'
  if (duration < 3000) return '1–2.9 s'
  return '≥3 s'
}

function reliabilitySummary(entries) {
  const commands = entries.filter((entry) => entry.event === 'command')
  const clientErrorCount = entries.filter((entry) => entry.event === 'client_error').length
  const durations = commands.map((entry) => Number(entry.durationMs)).filter(Number.isFinite)
  const errorCount = commands.filter((entry) => entry.outcome === 'error').length
  const bucketCounts = new Map(['<100 ms', '100–299 ms', '300–999 ms', '1–2.9 s', '≥3 s'].map((bucket) => [bucket, 0]))
  for (const duration of durations) bucketCounts.set(durationBucket(duration), bucketCounts.get(durationBucket(duration)) + 1)
  const buckets = [...bucketCounts].map(([bucket, count]) => ({ bucket, count }))
  const grouped = new Map()
  for (const entry of commands) {
    const values = grouped.get(entry.command) ?? []
    values.push(entry)
    grouped.set(entry.command, values)
  }
  const byCommand = [...grouped].map(([command, values]) => {
    const commandDurations = values.map((entry) => Number(entry.durationMs)).filter(Number.isFinite)
    const errors = values.filter((entry) => entry.outcome === 'error').length
    return {
      command,
      count: values.length,
      errorCount: errors,
      errorRate: percent(errors, values.length),
      p75Ms: percentile(commandDurations, 0.75),
    }
  }).sort((left, right) => right.errorCount - left.errorCount || right.count - left.count).slice(0, 12)
  return {
    byCommand,
    clientErrorCount,
    durationBuckets: buckets,
    database: summarizeDatabaseMetrics(commands),
    errorCount,
    errorRate: percent(errorCount, commands.length),
    ...reliabilityPercentiles(durations),
    requestCount: commands.length,
  }
}

function reliabilityPercentiles(durations) {
  const sorted = [...durations].sort((left, right) => left - right)
  return {
    p50Ms: percentileFromSorted(sorted, 0.5),
    p75Ms: percentileFromSorted(sorted, 0.75),
    p95Ms: percentileFromSorted(sorted, 0.95),
  }
}

export function summarizeProductAnalyticsEvents(events, {
  now = new Date(),
  rangeDays = 90,
  settings = publicSettings(normalizeStoredSettings()),
} = {}) {
  const cutoff = now.getTime() - rangeDays * DAY_MS
  const entries = events.filter((entry) => Date.parse(entry.time) >= cutoff && Date.parse(entry.time) <= now.getTime())
  const activeActors = new Set(entries.map((entry) => entry.actorId)).size
  return {
    activeActors,
    advancedFeatures: featureUsageSummary(entries),
    eventCount: entries.length,
    importFunnel: importFunnelSummary(entries),
    onboarding: onboardingSummary(events),
    postGeneration: postGenerationSummary(entries),
    reliability: reliabilitySummary(entries),
    retention: retentionSummary(events, now),
    sceneTemplates: sceneAdoptionSummary(entries, activeActors),
    settings,
  }
}

export async function loadProductBehaviorReport(rangeDays, now = new Date()) {
  const settings = await loadProductAnalyticsSettings()
  // 关闭采集后仍读取已有条目数量，便于用户继续执行“清空本地数据”。
  const events = await readProductEvents(settings.retentionDays, now)
  return summarizeProductAnalyticsEvents(events, {
    now,
    rangeDays,
    settings: publicSettings(settings),
  })
}
