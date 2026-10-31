import { createHash } from 'node:crypto'

const DEFAULT_FEEDBACK_SETTINGS = Object.freeze({
  adaptiveInterventionsEnabled: true,
  allowExperimentalInterventions: false,
  captureSystemNotices: true,
  coachEnabled: true,
  coachingMode: 'balanced',
  enabled: true,
  fadeOutEnabled: true,
  promptAfterGeneration: false,
  quietHoursEnd: 8,
  quietHoursStart: 22,
  researchDesign: 'off',
  retentionDays: 0,
  researchModeEnabled: false,
  sensitiveMode: false,
  trainingReminders: false,
})
const FEEDBACK_WATCH_TOKEN_TTL_MS = Math.max(
  5 * 60 * 1000,
  Math.min(7 * 24 * 60 * 60 * 1000, Number(process.env.FEEDBACK_WATCH_TOKEN_TTL_MS) || 12 * 60 * 60 * 1000),
)
const FEEDBACK_WATCH_OUTCOMES = new Set(['achieved', 'missed', 'partial'])
const FEEDBACK_WATCH_SIGNALS = new Set(['blocked', 'deviation', 'external-feedback', 'opportunity', 'surprise', 'uncertain'])
const FEEDBACK_WATCH_VERIFICATIONS = new Set(['effective', 'ineffective', 'partial'])

function parseJsonObject(value) {
  try {
    const parsed = JSON.parse(value ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function feedbackDateTime(value) {
  const text = `${value ?? ''}`.trim()
  if (!text) return null
  const parsed = Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null
}

function databaseDateTime(value) {
  return new Date(value).toISOString().slice(0, 23).replace('T', ' ')
}

function feedbackRetentionCutoff(clearedAt, retentionDays, now = Date.now()) {
  const retentionCutoff = Number(retentionDays) > 0
    ? now - Number(retentionDays) * 24 * 60 * 60 * 1_000
    : Number.NEGATIVE_INFINITY
  return Math.max(Number.isFinite(clearedAt) ? clearedAt : Number.NEGATIVE_INFINITY, retentionCutoff)
}

async function lockFeedbackPreferences(conn) {
  // 中文注释：事件追加、清空与保留策略共用哨兵锁，离线写入不能穿透已提交的清空操作。
  await conn.query('INSERT INTO feedback_preferences (id, retention_days, prompt_after_generation) VALUES (1, 0, 0) ON DUPLICATE KEY UPDATE id = VALUES(id)')
  const [rows] = await conn.query(
    'SELECT retention_days, events_cleared_at FROM feedback_preferences WHERE id = 1 FOR UPDATE',
  )
  return rows[0] ?? {}
}

function feedbackEventFromRow(row) {
  const storedMeta = parseJsonObject(row.meta_json)
  const envelope = storedMeta.__envelopeV2
  delete storedMeta.__envelopeV2
  return {
    context: `${row.context ?? 'system'}`,
    createdAt: feedbackDateTime(row.created_at),
    envelope: envelope && typeof envelope === 'object' && !Array.isArray(envelope) ? envelope : undefined,
    id: `${row.event_uid ?? ''}`,
    label: `${row.label ?? ''}`,
    loopId: row.loop_uid ?? undefined,
    meta: storedMeta,
    note: row.note ?? undefined,
    phase: `${row.phase ?? 'outcome'}`,
    reason: row.reason ?? undefined,
    source: `${row.source ?? 'explicit'}`,
    value: `${row.value ?? ''}`,
  }
}

export function feedbackSettingsFromRow(row) {
  if (!row) return { ...DEFAULT_FEEDBACK_SETTINGS }
  return {
    adaptiveInterventionsEnabled: Number(row.adaptive_interventions_enabled ?? 1) !== 0,
    allowExperimentalInterventions: Number(row.allow_experimental_interventions ?? 0) !== 0,
    captureSystemNotices: Number(row.capture_system_notices) !== 0,
    coachEnabled: Number(row.coach_enabled) !== 0,
    coachingMode: ['active', 'balanced', 'gentle'].includes(row.coaching_mode)
      ? row.coaching_mode
      : DEFAULT_FEEDBACK_SETTINGS.coachingMode,
    enabled: Number(row.enabled) !== 0,
    fadeOutEnabled: Number(row.fade_out_enabled ?? 1) !== 0,
    promptAfterGeneration: Number(row.prompt_after_generation) !== 0,
    quietHoursEnd: Number(row.quiet_hours_end ?? DEFAULT_FEEDBACK_SETTINGS.quietHoursEnd),
    quietHoursStart: Number(row.quiet_hours_start ?? DEFAULT_FEEDBACK_SETTINGS.quietHoursStart),
    researchDesign: ['aa', 'micro-randomized', 'off', 'shadow'].includes(row.research_design)
      ? row.research_design : DEFAULT_FEEDBACK_SETTINGS.researchDesign,
    retentionDays: Number(row.retention_days ?? DEFAULT_FEEDBACK_SETTINGS.retentionDays),
    researchModeEnabled: Number(row.research_mode_enabled ?? 0) !== 0,
    sensitiveMode: Number(row.sensitive_mode) !== 0,
    trainingReminders: Number(row.training_reminders) !== 0,
  }
}

async function persistFeedbackSettings(conn, value) {
  const settings = { ...DEFAULT_FEEDBACK_SETTINGS, ...value }
  await conn.execute(
    `INSERT INTO feedback_preferences
      (id, enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
       training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days,
       adaptive_interventions_enabled, fade_out_enabled, research_mode_enabled,
       allow_experimental_interventions, research_design)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       prompt_after_generation = VALUES(prompt_after_generation),
       capture_system_notices = VALUES(capture_system_notices),
       coach_enabled = VALUES(coach_enabled),
       coaching_mode = VALUES(coaching_mode),
       training_reminders = VALUES(training_reminders),
       quiet_hours_start = VALUES(quiet_hours_start),
       quiet_hours_end = VALUES(quiet_hours_end),
       sensitive_mode = VALUES(sensitive_mode),
       retention_days = VALUES(retention_days),
       adaptive_interventions_enabled = VALUES(adaptive_interventions_enabled),
       fade_out_enabled = VALUES(fade_out_enabled),
       research_mode_enabled = VALUES(research_mode_enabled),
       allow_experimental_interventions = VALUES(allow_experimental_interventions),
       research_design = VALUES(research_design)`,
    [
      settings.enabled ? 1 : 0,
      settings.promptAfterGeneration ? 1 : 0,
      settings.captureSystemNotices ? 1 : 0,
      settings.coachEnabled ? 1 : 0,
      settings.coachingMode,
      settings.trainingReminders ? 1 : 0,
      settings.quietHoursStart,
      settings.quietHoursEnd,
      settings.sensitiveMode ? 1 : 0,
      settings.retentionDays,
      settings.adaptiveInterventionsEnabled ? 1 : 0,
      settings.fadeOutEnabled ? 1 : 0,
      settings.researchModeEnabled ? 1 : 0,
      settings.allowExperimentalInterventions ? 1 : 0,
      settings.researchDesign,
    ],
  )
  return settings
}

async function loadFeedbackState(conn, options = {}) {
  const [preferenceRows] = await conn.query(
    `SELECT enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
       training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days, events_cleared_at,
       adaptive_interventions_enabled, fade_out_enabled, research_mode_enabled,
       allow_experimental_interventions, research_design
     FROM feedback_preferences
     WHERE id = 1
     LIMIT 1`,
  )
  // 中文注释：MySQL 把 CURSOR 当保留字，AS cursor 会直接 500；SQLite 能过，所以单测罩不住。
  const [cursorRows] = await conn.query('SELECT COALESCE(MAX(id), 0) AS event_cursor FROM feedback_events')
  const currentCursor = Number(cursorRows[0]?.event_cursor ?? 0)
  const afterId = Math.max(0, Number(options.afterId) || 0)
  // 替换归档后自增 ID 仍续增；游标对应行消失时必须替换客户端快照。
  const [cursorMatches] = afterId > 0 && afterId <= currentCursor
    ? await conn.execute('SELECT id FROM feedback_events WHERE id = ? LIMIT 1', [afterId]) : [[]]
  const incremental = afterId > 0 && cursorMatches.length > 0
  const reset = afterId > 0 && !incremental
  const [eventRows] = incremental
    ? await conn.execute(
        `SELECT id, event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at
         FROM feedback_events
         WHERE id > ?
         ORDER BY id ASC
         LIMIT 20000`,
        [afterId],
      )
    : await conn.query(
        `SELECT id, event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at
         FROM feedback_events
         ORDER BY id DESC
         LIMIT 20000`,
      )
  const orderedRows = incremental ? eventRows : eventRows.reverse()
  const settings = feedbackSettingsFromRow(preferenceRows[0])
  const cutoff = feedbackRetentionCutoff(Number.NaN, settings.retentionDays)
  const pageCursor = Number(orderedRows.at(-1)?.id ?? currentCursor)
  return {
    clearedAt: feedbackDateTime(preferenceRows[0]?.events_cleared_at),
    cursor: incremental && pageCursor < currentCursor ? pageCursor : currentCursor,
    events: orderedRows.map(feedbackEventFromRow)
      .filter((event) => Date.parse(event.createdAt) > cutoff),
    hasMore: incremental && pageCursor < currentCursor,
    reset,
    settings,
    settingsConfigured: Boolean(preferenceRows[0]),
    version: 1,
  }
}

async function loadFeedbackArchivePage(conn, options = {}) {
  const afterId = Math.max(0, Number(options.afterId) || 0)
  const limit = Math.max(1, Math.min(5_000, Number(options.limit) || 2_000))
  let snapshotMaxId = Number(options.snapshotMaxId)
  if (!Number.isSafeInteger(snapshotMaxId) || snapshotMaxId < 0) {
    const [snapshotRows] = await conn.query('SELECT MAX(id) AS max_id FROM feedback_events')
    snapshotMaxId = Number(snapshotRows[0]?.max_id ?? 0)
  }
  const [[countRow], [preferenceRows], [eventRows]] = await Promise.all([
    conn.execute('SELECT COUNT(*) AS total FROM feedback_events WHERE id <= ?', [snapshotMaxId]),
    conn.query(
      `SELECT enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
         training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days,
         adaptive_interventions_enabled, fade_out_enabled, research_mode_enabled,
         allow_experimental_interventions, research_design
       FROM feedback_preferences WHERE id = 1 LIMIT 1`,
    ),
    conn.execute(
      `SELECT id, event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at
       FROM feedback_events WHERE id > ? AND id <= ? ORDER BY id ASC LIMIT ?`,
      [afterId, snapshotMaxId, limit + 1],
    ),
  ])
  const hasMore = eventRows.length > limit
  const rows = hasMore ? eventRows.slice(0, limit) : eventRows
  const total = Number(countRow[0]?.total ?? 0)
  if (options.snapshotTotalEventCount !== undefined && total !== Number(options.snapshotTotalEventCount)) {
    throw new Error('反馈归档快照已发生变化，请重新导出')
  }
  return {
    cursor: Number(rows.at(-1)?.id ?? afterId),
    events: rows.map(feedbackEventFromRow),
    hasMore,
    snapshotMaxId,
    settings: feedbackSettingsFromRow(preferenceRows[0]),
    total,
  }
}

async function applyFeedbackArchive(conn, archive, mode) {
  if (mode === 'replace') {
    await conn.query('DELETE FROM feedback_events')
    await conn.query('UPDATE feedback_preferences SET events_cleared_at = NULL WHERE id = 1')
  }
  if (archive.settings) await persistFeedbackSettings(conn, archive.settings)
  const [rows] = await conn.query('SELECT retention_days, events_cleared_at FROM feedback_preferences WHERE id = 1 LIMIT 1')
  const clearedAt = mode === 'replace'
    ? Number.NaN
    : Date.parse(feedbackDateTime(rows[0]?.events_cleared_at) ?? '')
  return appendFeedbackEvents(conn, archive.events, {
    clearedAt,
    retentionDays: Number(rows[0]?.retention_days ?? 0),
  })
}

function feedbackTrainingRecords(events) {
  const grouped = new Map()
  for (const event of events) {
    if (!event.loopId || event.meta?.training !== true) continue
    const current = grouped.get(event.loopId) ?? []
    current.push(event)
    grouped.set(event.loopId, current)
  }
  return new Map([...grouped.entries()].map(([id, rawEvents]) => {
    const events = [...rawEvents].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
    const stage = (name) => [...events].reverse().find((event) => event.meta?.trainingStage === name)
    const predictions = events.filter((event) => event.meta?.trainingStage === 'prediction')
    const signal = stage('signal')
    const prediction = stage('prediction')
    const firstPrediction = predictions[0]
    const context = firstPrediction?.context ?? signal?.context ?? 'work'
    const verifications = events.filter((event) => event.meta?.trainingStage === 'verification')
    const adjustment = stage('adjustment')
    const verification = verifications.at(-1)
    const activeVerification = verification
      && (!adjustment || Date.parse(verification.createdAt) >= Date.parse(adjustment.createdAt)) ? verification : undefined
    return [id, {
      adjustment,
      context,
      events,
      id,
      outcomeMarker: stage('result_marker'),
      prediction,
      result: stage('result'),
      signal,
      title: prediction?.meta?.goal || firstPrediction?.meta?.goal || signal?.meta?.goal || '待续接的反馈信号',
      activeVerification,
      verification,
      verifications,
    }]
  }))
}

async function hydrateMissingWatchLoops(conn, state, actions) {
  const visibleLoops = new Set(state.events.map((event) => event.loopId).filter(Boolean))
  const missingLoops = [...new Set(actions.map((action) => action.loopId)
    .filter((loopId) => loopId && !visibleLoops.has(loopId)))]
  if (!missingLoops.length) return
  const [rows] = await conn.query(
    `SELECT id, event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at
     FROM feedback_events WHERE loop_uid IN (${missingLoops.map(() => '?').join(',')})
     ORDER BY id ASC LIMIT 20000`,
    missingLoops,
  )
  const knownIds = new Set(state.events.map((event) => event.id))
  for (const row of rows) {
    const event = feedbackEventFromRow(row)
    if (!knownIds.has(event.id)) state.events.push(event)
  }
}

function watchProjection(state, now = new Date()) {
  const records = [...feedbackTrainingRecords(state.events).values()]
  const sensitiveMode = Boolean(state.settings.sensitiveMode)
  const pendingVerification = records.flatMap((record) => {
    const dueAt = record.activeVerification?.meta?.nextFollowUpAt ?? record.adjustment?.meta?.followUpAt
    if (!record.adjustment || (record.activeVerification && !record.activeVerification.meta?.nextFollowUpAt) || !Number.isFinite(Date.parse(dueAt ?? ''))) return []
    return [{ record, dueAt, due: Date.parse(dueAt) <= now.getTime() }]
  }).sort((left, right) => Date.parse(left.dueAt) - Date.parse(right.dueAt))
  const verificationPrompts = pendingVerification.filter((item) => item.due).map(({ record, dueAt }) => ({
    id: record.id,
    kind: 'verification',
    context: record.context,
    title: sensitiveMode ? '私密训练' : `${record.title}`.slice(0, 80),
    detail: sensitiveMode ? '一个调整等待验证' : `${record.adjustment.note ?? ''}`.slice(0, 180),
    dueAt,
  }))
  const outcomePrompts = records.filter((record) =>
    record.prediction && !record.outcomeMarker && !record.result).sort((left, right) =>
    Date.parse(left.prediction.createdAt) - Date.parse(right.prediction.createdAt)).map((record) => ({
    id: record.id,
    kind: 'outcome',
    context: record.context,
    title: sensitiveMode ? '私密训练' : `${record.title}`.slice(0, 80),
    detail: sensitiveMode ? '标记真实结果' : `${record.prediction.note ?? ''}`.slice(0, 180),
  }))
  const prompts = [...verificationPrompts, ...outcomePrompts].slice(0, 6)
  const nextReminder = pendingVerification[0]
  return {
    prompts,
    dueCount: verificationPrompts.length,
    upcomingCount: pendingVerification.filter((item) => !item.due).length,
    pendingCount: verificationPrompts.length + outcomePrompts.length,
    quietHoursEnd: state.settings.quietHoursEnd,
    quietHoursStart: state.settings.quietHoursStart,
    reminderPrompt: nextReminder ? {
      id: nextReminder.record.id,
      kind: 'verification',
      context: nextReminder.record.context,
      title: sensitiveMode ? '私密训练' : `${nextReminder.record.title}`.slice(0, 80),
      detail: sensitiveMode ? '一个调整等待验证' : `${nextReminder.record.adjustment.note ?? ''}`.slice(0, 180),
      dueAt: nextReminder.dueAt,
    } : null,
    sensitiveMode,
    updatedAt: now.toISOString(),
  }
}

function watchEvent(action, state) {
  const records = feedbackTrainingRecords(state.events)
  const record = records.get(action.loopId)
  const privateMode = Boolean(state.settings.sensitiveMode)
  const base = {
    context: action.context,
    createdAt: action.occurredAt,
    envelope: {
      actor: 'user',
      consentScope: 'sync',
      deviceId: 'apple-watch',
      evidenceReferences: [],
      occurredAt: action.occurredAt,
      provenance: { detail: 'Apple Watch quick capture', source: 'user', verificationStatus: 'user-confirmed' },
      recordedAt: new Date().toISOString(),
      retentionPolicy: 'account-setting',
      schemaVersion: 2,
      sensitivity: privateMode ? 'sensitive' : 'personal',
      storageScope: 'account',
    },
    id: action.id,
    loopId: action.loopId,
    source: 'explicit',
  }
  if (action.kind === 'signal') {
    if (!FEEDBACK_WATCH_SIGNALS.has(action.value)) return { message: '这条手表信号无法识别', terminal: true }
    const labels = { blocked: '卡住了', deviation: '出现偏差', 'external-feedback': '外部反馈', opportunity: '发现机会', surprise: '意外结果', uncertain: '不确定' }
    return { event: {
      ...base,
      label: '反馈训练 · 捕捉信号',
      meta: {
        contentWithheld: privateMode,
        goal: privateMode ? '私密训练' : `手表捕捉 · ${labels[action.value]}`,
        schemaVersion: 2,
        signalType: action.value,
        training: true,
        trainingStage: 'signal',
        watch: true,
      },
      note: privateMode ? undefined : action.note ?? labels[action.value],
      phase: 'intent',
      value: 'captured',
    } }
  }
  if (action.kind === 'outcome') {
    if (!FEEDBACK_WATCH_OUTCOMES.has(action.value)) return { message: '这条结果标记无法识别', terminal: true }
    if (!record?.prediction || record.result || record.outcomeMarker) {
      return { message: '这条训练已在其他设备记录结果', terminal: true }
    }
    return { event: {
      ...base,
      context: record.context,
      label: '反馈训练 · 手表结果标记',
      meta: {
        contentWithheld: privateMode,
        criterionResult: action.value === 'achieved' ? 'met' : action.value === 'missed' ? 'not-met' : 'unresolved',
        quickMarker: true,
        schemaVersion: 2,
        training: true,
        trainingStage: 'result_marker',
        watch: true,
      },
      note: privateMode ? undefined : action.note,
      phase: 'outcome',
      value: action.value,
    } }
  }
  if (!FEEDBACK_WATCH_VERIFICATIONS.has(action.value)) return { message: '这条验证结果无法识别', terminal: true }
  const verificationDueAt = record?.activeVerification?.meta?.nextFollowUpAt ?? record?.adjustment?.meta?.followUpAt
  if (!record?.adjustment || (record.activeVerification && !record.activeVerification.meta?.nextFollowUpAt)) {
    return { message: '这条训练已在其他设备完成验证', terminal: true }
  }
  // 中文注释：Watch 也必须等待预定观察窗口，避免把提前点击写成长期保持证据。
  if (!verificationDueAt || Date.parse(verificationDueAt) > Date.parse(action.occurredAt)) {
    return { message: '还没有到验证时间', terminal: true }
  }
  const initialHorizon = Math.max(1, Math.round(
    (Date.parse(record.adjustment.meta?.followUpAt ?? '') - Date.parse(record.adjustment.createdAt)) / (24 * 60 * 60 * 1_000),
  ) || 1)
  const scheduledHorizon = Number(record.activeVerification?.meta?.nextVerificationHorizonDays)
  // 中文注释：再次验证记录本次到期周期；否则会反复停留在上一个周期。
  const currentHorizon = Number.isFinite(scheduledHorizon) && scheduledHorizon > 0
    ? scheduledHorizon
    : Number(record.activeVerification?.meta?.verificationHorizonDays ?? initialHorizon)
  const nextHorizon = action.value === 'effective' || action.value === 'partial'
    ? [7, 30, 90, 180].find((days) => days > currentHorizon)
    : undefined
  const nextFollowUpAt = nextHorizon
    ? new Date(Math.max(Date.parse(action.occurredAt) + 24 * 60 * 60 * 1_000, Date.parse(record.adjustment.createdAt) + nextHorizon * 24 * 60 * 60 * 1_000)).toISOString()
    : null
  return { event: {
    ...base,
    context: record.context,
    label: '反馈训练 · 延迟验证',
    meta: {
      contentWithheld: privateMode,
      countsTowardRetention: true,
      nextFollowUpAt,
      nextVerificationHorizonDays: nextHorizon ?? null,
      prompted: true,
      schemaVersion: 2,
      scheduledFor: verificationDueAt,
      training: true,
      trainingStage: 'verification',
      verificationHorizonDays: currentHorizon,
      watch: true,
    },
    note: privateMode ? undefined : action.note,
    phase: 'reflection',
    value: action.value,
  } }
}

async function appendFeedbackEvents(conn, events, policy = {}) {
  const cutoff = feedbackRetentionCutoff(policy.clearedAt, policy.retentionDays)
  const eligibleEvents = events.filter((event) =>
    (!event.envelope || (event.envelope.storageScope === 'account' && event.envelope.retentionPolicy === 'account-setting'))
    && (event.meta?.deleted === true || Date.parse(event.createdAt) > cutoff))
  if (!eligibleEvents.length) return 0
  const [existingRows] = await conn.query(
    `SELECT event_uid FROM feedback_events
     WHERE event_uid IN (${eligibleEvents.map(() => '?').join(',')})`,
    eligibleEvents.map((event) => event.id),
  )
  const existingIds = new Set(existingRows.map((row) => `${row.event_uid}`))
  const loopIds = [...new Set(eligibleEvents.map((event) => event.loopId).filter(Boolean))]
  const [deletedRows] = loopIds.length
    ? await conn.query(
        `SELECT DISTINCT loop_uid FROM feedback_events
         WHERE value = 'training-deleted' AND loop_uid IN (${loopIds.map(() => '?').join(',')})`,
        loopIds,
      )
    : [[]]
  const deletedLoops = new Set(deletedRows.map((row) => `${row.loop_uid}`))
  const latestDeletionByLoop = new Map()
  for (const event of eligibleEvents) {
    if (event.loopId && event.meta?.deleted === true && !existingIds.has(event.id)) {
      latestDeletionByLoop.set(event.loopId, event)
    }
  }
  const pendingDeletionLoops = [...latestDeletionByLoop.keys()]
  if (pendingDeletionLoops.length) {
    // 中文注释：墓碑批量清除远端原文，并阻止离线设备稍后把已删除闭环重新同步回来。
    await conn.query(
      `DELETE FROM feedback_events WHERE loop_uid IN (${pendingDeletionLoops.map(() => '?').join(',')})`,
      pendingDeletionLoops,
    )
  }
  const eventsToInsert = eligibleEvents.filter((event) => {
    if (existingIds.has(event.id)) return false
    if (event.loopId && event.meta?.deleted === true) {
      return latestDeletionByLoop.get(event.loopId)?.id === event.id
    }
    return !event.loopId || (!deletedLoops.has(event.loopId) && !latestDeletionByLoop.has(event.loopId))
  })
  if (!eventsToInsert.length) return 0
  await conn.query(
    `INSERT INTO feedback_events
      (event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at)
     VALUES ${eventsToInsert.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}
     ON DUPLICATE KEY UPDATE event_uid = VALUES(event_uid)`,
    eventsToInsert.flatMap((event) => [
        event.id,
        event.context,
        event.phase,
        event.source,
        event.loopId ?? null,
        event.label,
        event.value,
        event.reason ?? null,
        event.note ?? null,
        JSON.stringify({ ...(event.meta ?? {}), ...(event.envelope ? { __envelopeV2: event.envelope } : {}) }),
        databaseDateTime(event.createdAt),
      ]),
  )
  return eventsToInsert.length
}

export function createFeedbackRepository(ctx) {
  const { withConfiguredConn } = ctx
  const updateAutomationTask = 'updateAutomationTask' in ctx
    ? ctx.updateAutomationTask
    : async () => undefined
  const requestAccessToken = ctx.requestAccessToken ?? (() => '')
  const signedFeedbackWatchSession = ctx.signedFeedbackWatchSession ?? (() => null)
  const issueFeedbackWatchAccessToken = ctx.issueFeedbackWatchAccessToken ?? ((deviceId, ttlMs) => {
    const token = ctx.issueAccessToken(null, {
      allowedCommands: ['sync_feedback_watch_actions'],
      scope: 'feedback-watch',
      ttlMs,
      writable: true,
    })
    const now = Date.now()
    return {
      claims: {
        deviceId,
        exp: now + ttlMs,
        iat: now,
        jti: createHash('sha256').update(token).digest('hex').slice(0, 32),
      },
      token,
    }
  })

  return {
    async append_feedback_events(payload) {
      return withConfiguredConn(async (conn) => {
        if (!payload.events.length) return { savedCount: 0 }
        await conn.beginTransaction()
        try {
          const preferences = await lockFeedbackPreferences(conn)
          const savedCount = await appendFeedbackEvents(conn, payload.events, {
            clearedAt: Date.parse(feedbackDateTime(preferences.events_cleared_at) ?? ''),
            retentionDays: Number(preferences.retention_days ?? 0),
          })
          await conn.commit()
          return { savedCount }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async issue_feedback_watch_token(payload = {}) {
      const deviceId = payload.deviceId || 'legacy-watch'
      const deviceName = payload.deviceName || 'Apple Watch'
      const issued = issueFeedbackWatchAccessToken(deviceId, FEEDBACK_WATCH_TOKEN_TTL_MS)
      await withConfiguredConn(async (conn) => {
        await conn.execute(
          `INSERT INTO feedback_watch_devices
            (device_uid, device_name, session_uid, token_hash, issued_at, expires_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL)
           ON DUPLICATE KEY UPDATE
             device_name = VALUES(device_name), session_uid = VALUES(session_uid),
             token_hash = VALUES(token_hash), issued_at = VALUES(issued_at),
             expires_at = VALUES(expires_at), revoked_at = NULL`,
          [
            deviceId,
            deviceName,
            `watch-${issued.claims.jti}`,
            createHash('sha256').update(issued.token).digest('hex'),
            databaseDateTime(new Date(issued.claims.iat).toISOString()),
            databaseDateTime(new Date(issued.claims.exp).toISOString()),
          ],
        )
      })
      return {
        deviceId,
        token: issued.token,
        expiresAt: new Date(Date.now() + FEEDBACK_WATCH_TOKEN_TTL_MS).toISOString(),
      }
    },

    async clear_feedback_events() {
      return withConfiguredConn(async (conn) => {
        const clearedAt = new Date().toISOString()
        await conn.beginTransaction()
        try {
          await conn.execute(
            `INSERT INTO feedback_preferences (id, events_cleared_at)
             VALUES (1, ?)
             ON DUPLICATE KEY UPDATE events_cleared_at = VALUES(events_cleared_at)`,
            [databaseDateTime(clearedAt)],
          )
          const [result] = await conn.query('DELETE FROM feedback_events')
          await conn.commit()
          return { clearedAt, deletedCount: Number(result.affectedRows ?? 0) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async export_feedback_archive(payload) {
      return withConfiguredConn(async (conn) => {
        // 未携带分页参数的旧客户端仍获得原有 v1 一次性响应，避免静默截断为首个分块。
        if (!payload?.paginated) {
          const state = await loadFeedbackState(conn)
          return {
            archive: {
              exportedAt: new Date().toISOString(),
              events: state.events,
              settings: state.settings,
              version: 1,
            },
            eventCount: state.events.length,
          }
        }
        await conn.beginTransaction()
        try {
          const page = await loadFeedbackArchivePage(conn, payload)
          await conn.commit()
          return {
            archive: {
              exportedAt: new Date().toISOString(),
              events: page.events,
              settings: page.settings,
              version: 2,
            },
            cursor: page.cursor,
            eventCount: page.events.length,
            hasMore: page.hasMore,
            snapshotMaxId: page.snapshotMaxId,
            totalEventCount: page.total,
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async import_feedback_archive(payload) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          await lockFeedbackPreferences(conn)
          let archives = [payload.archive]
          if (payload.transferId) {
            await conn.execute(
              'DELETE FROM feedback_archive_import_chunks WHERE created_at < ?',
              [databaseDateTime(Date.now() - 24 * 60 * 60 * 1_000)],
            )
            await conn.execute(
              `INSERT INTO feedback_archive_import_chunks
                 (transfer_uid, chunk_index, import_mode, archive_json, is_final)
               VALUES (?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE import_mode = VALUES(import_mode), archive_json = VALUES(archive_json),
                 is_final = VALUES(is_final), created_at = CURRENT_TIMESTAMP`,
              [payload.transferId, payload.chunkIndex, payload.mode, JSON.stringify(payload.archive), payload.finalChunk ? 1 : 0],
            )
            if (!payload.finalChunk) {
              await conn.commit()
              return { importedCount: 0, mode: payload.mode, skippedCount: 0, staged: true }
            }
            const [chunkRows] = await conn.execute(
              `SELECT chunk_index, import_mode, archive_json, is_final
               FROM feedback_archive_import_chunks WHERE transfer_uid = ? ORDER BY chunk_index ASC FOR UPDATE`,
              [payload.transferId],
            )
            const complete = chunkRows.length === payload.chunkIndex + 1
              && chunkRows.every((row, index) => Number(row.chunk_index) === index && row.import_mode === payload.mode)
              && chunkRows.filter((row) => Number(row.is_final) === 1).length === 1
              && Number(chunkRows.at(-1)?.is_final) === 1
            if (!complete) throw new Error('反馈归档分块不完整，请重新导入')
            archives = chunkRows.map((row) => JSON.parse(row.archive_json))
          }
          let savedCount = 0
          for (const [index, archive] of archives.entries()) {
            savedCount += await applyFeedbackArchive(conn, archive, index === 0 ? payload.mode : 'merge')
          }
          const state = await loadFeedbackState(conn)
          await conn.commit()
          const eventCount = archives.reduce((total, archive) => total + archive.events.length, 0)
          return {
            importedCount: savedCount,
            mode: payload.mode,
            skippedCount: Math.max(0, eventCount - savedCount),
            state,
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async load_feedback_state(payload) {
      return withConfiguredConn((conn) => loadFeedbackState(conn, payload))
    },

    async save_feedback_settings(payload) {
      const result = await withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          await lockFeedbackPreferences(conn)
          const settings = await persistFeedbackSettings(conn, payload.settings)
          if (settings.retentionDays > 0) {
            const cutoff = new Date(Date.now() - settings.retentionDays * 24 * 60 * 60 * 1_000)
              .toISOString().slice(0, 19).replace('T', ' ')
            // 中文注释：删除墓碑不受展示保留期影响，防止长期离线设备重新创建已删除训练。
            await conn.execute(
              "DELETE FROM feedback_events WHERE created_at < ? AND value <> 'training-deleted'",
              [cutoff],
            )
          }
          await conn.commit()
          return { settings }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
      await updateAutomationTask('feedback_reminder', {
        enabled: result.settings.enabled && result.settings.trainingReminders,
      })
      return result
    },

    async sync_feedback_watch_actions(payload, req) {
      return withConfiguredConn(async (conn) => {
        const rawToken = requestAccessToken(req)
        const signedSession = signedFeedbackWatchSession(rawToken)
        if (signedSession) {
          const [devices] = await conn.execute(
            `SELECT device_uid FROM feedback_watch_devices
             WHERE device_uid = ? AND session_uid = ? AND token_hash = ?
               AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3) LIMIT 1`,
            [
              signedSession.deviceId,
              signedSession.id,
              createHash('sha256').update(rawToken).digest('hex'),
            ],
          )
          if (!devices.length) {
            const error = new Error('Apple Watch 独立连接已撤销或过期')
            error.statusCode = 401
            throw error
          }
          const diagnostics = payload.diagnostics ?? {}
          await conn.execute(
            `UPDATE feedback_watch_devices SET
               last_seen_at = CURRENT_TIMESTAMP(3), last_transport = ?,
               last_pending_count = ?, last_retry_count = ?, oldest_pending_at = ?,
               sync_count = sync_count + 1
             WHERE device_uid = ?`,
            [
              diagnostics.transport ?? 'direct',
              diagnostics.pendingCount ?? payload.actions.length,
              diagnostics.retryCount ?? 0,
              diagnostics.oldestPendingAt ? databaseDateTime(diagnostics.oldestPendingAt) : null,
              signedSession.deviceId,
            ],
          )
        }
        if (!payload.actions.length) {
          const state = await loadFeedbackState(conn)
          return {
            acknowledgedActionIds: [],
            terminalActionIds: [],
            terminalErrors: [],
            projection: watchProjection(state),
            state,
          }
        }
        await conn.beginTransaction()
        try {
          // 中文注释：同一批动作在一份状态快照上按时间顺序归并，避免逐条加载造成乱序和多次往返。
          // 首次使用时先建立哨兵行，否则 MySQL 的等值 FOR UPDATE 查询不会锁住一条不存在的记录。
          await lockFeedbackPreferences(conn)
          const state = await loadFeedbackState(conn)
          await hydrateMissingWatchLoops(conn, state, payload.actions)
          const clearedAt = Date.parse(state.clearedAt ?? '')
          const acknowledgedActionIds = []
          const terminalErrors = []
          const sortedActions = [...payload.actions].sort((left, right) =>
            Date.parse(left.occurredAt) - Date.parse(right.occurredAt))
          for (const action of sortedActions) {
            if (state.events.some((event) => event.id === action.id)) {
              acknowledgedActionIds.push(action.id)
              continue
            }
            if (Number.isFinite(clearedAt) && Date.parse(action.occurredAt) <= clearedAt) {
              terminalErrors.push({ id: action.id, message: '这条离线记录早于最近一次清空操作，已停止重试' })
              continue
            }
            const converted = watchEvent(action, state)
            if (!converted.event) {
              terminalErrors.push({ id: action.id, message: converted.message })
              continue
            }
            state.events.push(converted.event)
            acknowledgedActionIds.push(action.id)
          }
          const events = state.events.filter((event) => acknowledgedActionIds.includes(event.id))
          await appendFeedbackEvents(conn, events, {
            clearedAt,
            retentionDays: state.settings.retentionDays,
          })
          const updated = await loadFeedbackState(conn)
          await conn.commit()
          return {
            acknowledgedActionIds,
            terminalActionIds: terminalErrors.map((error) => error.id),
            terminalErrors,
            projection: watchProjection(updated),
            state: updated,
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }
}
