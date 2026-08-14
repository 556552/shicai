import moment from 'moment-timezone'
import { createHash } from 'node:crypto'
import {
  normalizeMemoryNotificationTimeZone,
  sendWebPushNotification,
} from './memory-notifications.mjs'

const MODE_BUDGET = Object.freeze({ active: 3, balanced: 2, gentle: 1 })
const MAX_DELIVERY_ATTEMPTS = 5
const DELIVERY_RETENTION_DAYS = Math.max(30, Math.min(730, Number(process.env.FEEDBACK_NOTIFICATION_LOG_DAYS) || 180))
const MAX_FEEDBACK_EVENT_ROWS = Math.max(1000, Math.min(20000, Number(process.env.FEEDBACK_NOTIFICATION_EVENT_ROWS) || 5000))
const MAX_PUSH_SUBSCRIPTIONS = Math.max(1, Math.min(2000, Number(process.env.WEB_PUSH_MAX_SUBSCRIPTIONS) || 500))
const PUSH_CONCURRENCY = Math.max(1, Math.min(16, Number(process.env.WEB_PUSH_CONCURRENCY) || 4))

function boundedNumber(value, fallback, minimum, maximum) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(minimum, Math.min(maximum, parsed)) : fallback
}

/** 中文注释：服务端决策参数集中配置，便于不同部署做保守调整而无需修改代码。 */
export function feedbackNotificationPolicyConfig(source = process.env) {
  return Object.freeze({
    expectedBenefit: boundedNumber(source.FEEDBACK_EXPECTED_BENEFIT, 0.82, 0, 1),
    expectedBurden: boundedNumber(source.FEEDBACK_EXPECTED_BURDEN, 0.18, 0, 1),
    frictionLimit: Math.round(boundedNumber(source.FEEDBACK_FRICTION_LIMIT, 2, 1, 12)),
    opportunityWindowMinutes: Math.round(boundedNumber(source.FEEDBACK_OPPORTUNITY_WINDOW_MINUTES, 60, 1, 1_440)),
    researchInterventionProbability: boundedNumber(source.FEEDBACK_RESEARCH_INTERVENTION_PROBABILITY, 0.5, 0, 1),
  })
}

const DEFAULT_NOTIFICATION_POLICY = feedbackNotificationPolicyConfig()

function parseObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  try {
    const parsed = JSON.parse(value ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function dateText(value) {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 19).replace('T', ' ') : null
}

function inQuietHours(hour, start, end) {
  if (start === end) return false
  return start > end ? hour >= start || hour < end : hour >= start && hour < end
}

/** 中文注释：个性化只依据用户对提醒本身的显式评价，绝不推断人格或敏感状态。 */
export function feedbackReminderProfile(events, policy = DEFAULT_NOTIFICATION_POLICY) {
  const ratings = events.filter((event) => {
    const meta = parseObject(event.meta_json ?? event.meta)
    return meta.trainingExperience === true && meta.experienceTarget === 'reminder'
  }).sort((left, right) => Date.parse(left.created_at ?? left.createdAt ?? '')
    - Date.parse(right.created_at ?? right.createdAt ?? '')).slice(-12)
  const reasons = ratings.map((event) => parseObject(event.meta_json ?? event.meta).reason)
  const friction = ratings.filter((event) => event.value !== 'helpful').length
  const trainingByLoop = new Map()
  events.forEach((event) => {
    const loopId = `${event.loop_uid ?? event.loopId ?? ''}`
    const meta = parseObject(event.meta_json ?? event.meta)
    if (!loopId || meta.training !== true) return
    trainingByLoop.set(loopId, [...(trainingByLoop.get(loopId) ?? []), { ...event, meta }])
  })
  const recentVerifications = [...trainingByLoop.values()].flatMap((loopEvents) => {
    const ordered = loopEvents.sort((left, right) => Date.parse(left.created_at ?? left.createdAt ?? '')
      - Date.parse(right.created_at ?? right.createdAt ?? ''))
    const adjustment = [...ordered].reverse().find((event) => event.meta.trainingStage === 'adjustment')
    const verification = [...ordered].reverse().find((event) => event.meta.trainingStage === 'verification')
    return adjustment && verification
      && Date.parse(verification.created_at ?? verification.createdAt ?? '') >= Date.parse(adjustment.created_at ?? adjustment.createdAt ?? '')
      ? [verification]
      : []
  })
    .sort((left, right) => Date.parse(left.created_at ?? left.createdAt ?? '')
      - Date.parse(right.created_at ?? right.createdAt ?? '')).slice(-6)
  return {
    budgetPenalty: friction >= policy.frictionLimit ? 1 : 0,
    fadeOutEligible: recentVerifications.length >= 6
      && recentVerifications.filter((event) => event.value === 'effective').length / recentVerifications.length >= 0.75,
    frictionCount: friction,
    preferredEndHour: reasons.filter((reason) => reason === 'too-late').length >= 2 ? 18 : 22,
    preferredStartHour: reasons.filter((reason) => reason === 'too-early').length >= 2 ? 10 : 8,
    sampleCount: ratings.length,
  }
}

export function feedbackReminderCandidates(events, now = new Date()) {
  const deletedLoops = new Set(events.filter((event) => {
    const meta = parseObject(event.meta_json ?? event.meta)
    return (event.loop_uid ?? event.loopId) && meta.deleted === true
  }).map((event) => `${event.loop_uid ?? event.loopId}`))
  const groups = new Map()
  for (const event of events) {
    const loopId = `${event.loop_uid ?? event.loopId ?? ''}`
    const meta = parseObject(event.meta_json ?? event.meta)
    if (!loopId || deletedLoops.has(loopId) || meta.training !== true) continue
    const current = groups.get(loopId) ?? []
    current.push({ ...event, meta })
    groups.set(loopId, current)
  }
  return [...groups.entries()].flatMap(([loopId, rawEvents]) => {
    const ordered = [...rawEvents].sort((left, right) => Date.parse(left.created_at ?? left.createdAt)
      - Date.parse(right.created_at ?? right.createdAt))
    const stage = (name) => [...ordered].reverse().find((event) => event.meta.trainingStage === name)
    const adjustment = stage('adjustment')
    const verification = stage('verification')
    const verificationAfterAdjustment = verification && adjustment
      && Date.parse(verification.created_at ?? verification.createdAt) >= Date.parse(adjustment.created_at ?? adjustment.createdAt)
    if (!adjustment || (verificationAfterAdjustment && !verification.meta.nextFollowUpAt)) return []
    const dueAt = `${verificationAfterAdjustment ? verification.meta.nextFollowUpAt : adjustment.meta.followUpAt ?? ''}`
    if (!Number.isFinite(Date.parse(dueAt)) || Date.parse(dueAt) > now.getTime()) return []
    const prediction = stage('prediction')
    const signal = stage('signal')
    return [{
      context: `${prediction?.context ?? signal?.context ?? 'work'}`,
      dueAt,
      loopId,
      title: `${prediction?.meta.goal ?? signal?.meta.goal ?? '一个调整等待验证'}`.slice(0, 80),
    }]
  }).sort((left, right) => Date.parse(left.dueAt) - Date.parse(right.dueAt))
}

async function mapWithConcurrency(values, concurrency, mapper) {
  const results = new Array(values.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (cursor < values.length) {
      const index = cursor
      cursor += 1
      results[index] = await mapper(values[index], index)
    }
  }))
  return results
}

export function feedbackReminderDispatchState(settings, options = {}) {
  const date = options.date ?? new Date()
  const policy = options.policy ?? DEFAULT_NOTIFICATION_POLICY
  if (!settings.enabled || !settings.trainingReminders) return { ready: false, reason: 'disabled' }
  if (!options.dueCount) return { ready: false, reason: 'nothing_due' }
  const zone = normalizeMemoryNotificationTimeZone(options.timeZone) || null
  const local = zone ? moment(date).tz(zone) : moment(date)
  const hour = local.hours()
  if (inQuietHours(hour, Number(settings.quietHoursStart), Number(settings.quietHoursEnd))) {
    return { ready: false, reason: 'quiet_hours' }
  }
  const profile = options.profile ?? { budgetPenalty: 0, fadeOutEligible: false, frictionCount: 0, preferredEndHour: 22, preferredStartHour: 8 }
  if (profile.frictionCount >= policy.frictionLimit) return { ready: false, reason: 'friction' }
  if (settings.fadeOutEnabled && profile.fadeOutEligible) return { ready: false, reason: 'fade_out' }
  if (hour < profile.preferredStartHour || hour >= profile.preferredEndHour) {
    return { ready: false, reason: 'personal_window' }
  }
  const baseBudget = MODE_BUDGET[settings.coachingMode] ?? MODE_BUDGET.balanced
  const budget = Math.max(1, baseBudget - profile.budgetPenalty)
  if (Number(options.deliveredToday) >= budget) return { ready: false, reason: 'daily_budget', budget }
  return { ready: true, reason: 'ready', budget, dateKey: local.format('YYYY-MM-DD') }
}

async function recordAttempt(conn, endpointHash, candidate, attempt) {
  await conn.execute(
    `INSERT INTO feedback_notification_deliveries
      (endpoint_hash, delivery_key, loop_uid, status, attempt_count, last_attempt_at, next_attempt_at, last_error)
     VALUES (?, ?, ?, 'pending', ?, CURRENT_TIMESTAMP, NULL, '')
     ON DUPLICATE KEY UPDATE status = 'pending', attempt_count = VALUES(attempt_count),
       last_attempt_at = CURRENT_TIMESTAMP, next_attempt_at = NULL, last_error = ''`,
    [endpointHash, `verification:${candidate.loopId}:${candidate.dueAt}`, candidate.loopId, attempt],
  )
}

export function feedbackNotificationOpportunityId(candidate, date = new Date(), policy = DEFAULT_NOTIFICATION_POLICY) {
  const windowMs = Math.max(1, policy.opportunityWindowMinutes) * 60 * 1_000
  return `${candidate.loopId}:web-push:${Math.floor(date.getTime() / windowMs)}`
}

async function recordPolicyDecision(conn, candidate, date, action = 'verify', researchDesign = 'off', researchArm = null, policy = DEFAULT_NOTIFICATION_POLICY, opportunityId = feedbackNotificationOpportunityId(candidate, date, policy)) {
  const eventId = `feedback-policy:${createHash('sha256').update(`${action}:${candidate.loopId}:${candidate.dueAt}:${opportunityId}`).digest('hex').slice(0, 40)}`
  const probability = researchDesign === 'micro-randomized' ? policy.researchInterventionProbability : 1
  const decisionReason = researchDesign === 'shadow' ? 'shadow'
    : action === 'none' ? 'randomized-holdout' : researchArm === 'aa-b' ? 'aa-control' : 'due-verification'
  const candidates = [
    { action: 'verify', burden: policy.expectedBurden, dependencyRisk: 0, expectedBenefit: policy.expectedBenefit, probability, reason: '到期调整等待验证', risk: 0.04, scoreLowerBound: policy.expectedBenefit - policy.expectedBurden - 0.04 },
    { action: 'none', burden: 0, dependencyRisk: 0, expectedBenefit: 0, probability: researchDesign === 'shadow' ? 1 : researchDesign === 'micro-randomized' ? 1 - probability : 0, reason: '保持安静', risk: 0, scoreLowerBound: 0 },
  ]
  const envelope = {
    actor: 'system',
    consentScope: researchDesign === 'off' || researchDesign === 'shadow' ? 'sync' : 'research-opt-in',
    decision: {
      candidates,
      chosenAction: action,
      decisionReason,
      expectedBenefit: action === 'verify' ? policy.expectedBenefit : 0,
      expectedBurden: action === 'verify' ? policy.expectedBurden : 0,
      opportunityId,
      policyVersion: 'feedback-policy-v3',
      ...(researchArm ? { researchArm } : {}),
    },
    evidenceReferences: [],
    occurredAt: date.toISOString(),
    provenance: { source: 'system', uncertainty: 0.2, verificationStatus: 'unverified' },
    recordedAt: date.toISOString(),
    retentionPolicy: 'account-setting',
    schemaVersion: 2,
    sensitivity: 'normal',
    storageScope: 'account',
  }
  await conn.execute(
    `INSERT IGNORE INTO feedback_events
      (event_uid, context, phase, source, loop_uid, label, value, note, meta_json, created_at)
     VALUES (?, ?, 'action', 'system', ?, '反馈策略 · 最小必要干预', ?, NULL, ?, ?)`,
    [
      eventId,
      candidate.context,
      candidate.loopId,
      action,
      JSON.stringify({
        __envelopeV2: envelope,
        actionProbabilitiesJson: JSON.stringify(Object.fromEntries(candidates.map((item) => [item.action, item.probability]))),
        candidateLedgerJson: JSON.stringify(candidates),
        candidateActions: 'verify,none',
        decisionReason,
        expectedBenefit: envelope.decision.expectedBenefit,
        expectedBurden: envelope.decision.expectedBurden,
        opportunityId,
        policyVersion: 'feedback-policy-v3',
        researchArm,
        schemaVersion: 2,
        training: true,
        trainingStage: 'decision',
      }),
      dateText(date),
    ],
  )
}

/** 中文注释：每个决策时刻只分配一次；同一时刻可复现，下一时刻允许重新随机。 */
export function feedbackResearchAssignment(candidate, date = new Date(), options = {}) {
  const policy = options.policy ?? DEFAULT_NOTIFICATION_POLICY
  const opportunityId = options.opportunityId ?? feedbackNotificationOpportunityId(candidate, date, policy)
  const probability = boundedNumber(options.probability, policy.researchInterventionProbability, 0, 1)
  let hash = 2_166_136_261
  for (const character of `training:${opportunityId}:verification`) {
    hash ^= character.charCodeAt(0)
    hash = Math.imul(hash, 16_777_619)
  }
  return (hash >>> 0) / 2 ** 32 < probability ? 'verify' : 'none'
}

export async function dispatchFeedbackWebPush(withConnection, date = new Date()) {
  const { preferenceRows, eventRows, subscriptions } = await withConnection(async (conn) => {
    const [[preferences], [events], [subscriptionRows]] = await Promise.all([
      conn.query(
        `SELECT enabled, training_reminders, quiet_hours_start, quiet_hours_end, coaching_mode, sensitive_mode,
           adaptive_interventions_enabled, fade_out_enabled, research_mode_enabled,
           allow_experimental_interventions, research_design
         FROM feedback_preferences WHERE id = 1 LIMIT 1`,
      ),
      conn.query(
        `SELECT event_uid, context, loop_uid, value, meta_json, created_at
         FROM feedback_events ORDER BY id DESC LIMIT ${MAX_FEEDBACK_EVENT_ROWS}`,
      ),
      conn.query(
        `SELECT endpoint_hash, endpoint, p256dh, auth_secret, expiration_time, time_zone
         FROM memory_push_subscriptions WHERE enabled = 1 ORDER BY updated_at DESC LIMIT ${MAX_PUSH_SUBSCRIPTIONS}`,
      ),
    ])
    await conn.execute(
      'DELETE FROM feedback_notification_deliveries WHERE updated_at < ?',
      [dateText(date.getTime() - DELIVERY_RETENTION_DAYS * 24 * 60 * 60 * 1_000)],
    )
    return { preferenceRows: preferences, eventRows: events, subscriptions: subscriptionRows }
  })
  const row = preferenceRows[0]
  const settings = {
    adaptiveInterventionsEnabled: row ? Number(row.adaptive_interventions_enabled ?? 1) !== 0 : true,
    coachingMode: row?.coaching_mode ?? 'balanced',
    enabled: row ? Number(row.enabled) !== 0 : true,
    fadeOutEnabled: row ? Number(row.fade_out_enabled ?? 1) !== 0 : true,
    quietHoursEnd: Number(row?.quiet_hours_end ?? 8),
    quietHoursStart: Number(row?.quiet_hours_start ?? 22),
    researchModeEnabled: row ? Number(row.research_mode_enabled ?? 0) !== 0 : false,
    allowExperimentalInterventions: row ? Number(row.allow_experimental_interventions ?? 0) !== 0 : false,
    researchDesign: ['aa', 'micro-randomized', 'off', 'shadow'].includes(row?.research_design) ? row.research_design : 'off',
    sensitiveMode: row ? Number(row.sensitive_mode) !== 0 : false,
    trainingReminders: row ? Number(row.training_reminders) !== 0 : false,
  }
  const policy = DEFAULT_NOTIFICATION_POLICY
  const candidates = feedbackReminderCandidates(eventRows, date)
  const profile = feedbackReminderProfile(eventRows, policy)
  if (!settings.enabled || !settings.adaptiveInterventionsEnabled || !settings.trainingReminders || !candidates.length || !subscriptions.length) {
    return { delivered: 0, failed: 0, dueCount: candidates.length, skipped: subscriptions.length }
  }
  const researchCandidate = candidates[0]
  const requestedDesign = settings.researchDesign !== 'off'
    ? settings.researchDesign : settings.researchModeEnabled ? 'micro-randomized' : 'off'
  const researchDesign = requestedDesign === 'shadow' || settings.allowExperimentalInterventions ? requestedDesign : 'off'
  const opportunityId = feedbackNotificationOpportunityId(researchCandidate, date, policy)
  const assignment = feedbackResearchAssignment(researchCandidate, date, {
    opportunityId,
    policy,
    probability: researchDesign === 'aa' ? 0.5 : policy.researchInterventionProbability,
  })
  const researchArm = researchDesign === 'aa' ? (assignment === 'verify' ? 'aa-a' : 'aa-b')
    : researchDesign === 'micro-randomized' ? (assignment === 'verify' ? 'intervention' : 'holdout')
      : researchDesign === 'shadow' ? 'shadow' : null
  if (researchDesign === 'shadow' || (researchDesign === 'micro-randomized' && assignment === 'none')) {
    await withConnection((conn) => recordPolicyDecision(conn, researchCandidate, date, 'none', researchDesign, researchArm, policy, opportunityId))
    return { delivered: 0, failed: 0, dueCount: candidates.length, skipped: subscriptions.length }
  }
  let delivered = 0
  let failed = 0
  let skipped = 0
  const activeSubscriptions = []
  const expiredEndpointHashes = []
  for (const subscription of subscriptions) {
    const expiresAt = Number(subscription.expiration_time)
    if (Number.isFinite(expiresAt) && expiresAt > 0 && expiresAt <= date.getTime()) {
      expiredEndpointHashes.push(subscription.endpoint_hash)
      skipped += 1
      continue
    }
    activeSubscriptions.push(subscription)
  }
  if (expiredEndpointHashes.length) {
    await withConnection((conn) => conn.execute(
      `UPDATE memory_push_subscriptions SET enabled = 0, last_error = ?
       WHERE endpoint_hash IN (${expiredEndpointHashes.map(() => '?').join(',')})`,
      ['Web Push 订阅已过期', ...expiredEndpointHashes],
    ))
  }
  if (!activeSubscriptions.length) return { delivered, failed, dueCount: candidates.length, skipped }
  const endpointHashes = activeSubscriptions.map((subscription) => subscription.endpoint_hash)
  const deliveryKeys = candidates.map((candidate) => `verification:${candidate.loopId}:${candidate.dueAt}`)
  const [dailyRows, existingDeliveryRows] = await withConnection(async (conn) => {
    const [dailyResult, deliveryResult] = await Promise.all([
      conn.query(
        `SELECT endpoint_hash, COUNT(*) AS count FROM feedback_notification_deliveries
         WHERE endpoint_hash IN (${endpointHashes.map(() => '?').join(',')})
           AND status = 'delivered' AND delivered_at >= ?
         GROUP BY endpoint_hash`,
        [...endpointHashes, dateText(date.getTime() - 24 * 60 * 60 * 1_000)],
      ),
      conn.query(
        `SELECT endpoint_hash, delivery_key, status, attempt_count, next_attempt_at
         FROM feedback_notification_deliveries
         WHERE endpoint_hash IN (${endpointHashes.map(() => '?').join(',')})
           AND delivery_key IN (${deliveryKeys.map(() => '?').join(',')})`,
        [...endpointHashes, ...deliveryKeys],
      ),
    ])
    return [dailyResult[0], deliveryResult[0]]
  })
  const deliveredToday = new Map(dailyRows.map((row) => [row.endpoint_hash, Number(row.count ?? 0)]))
  const deliveryByKey = new Map(existingDeliveryRows.map((row) => [`${row.endpoint_hash}:${row.delivery_key}`, row]))
  const outbound = []
  await withConnection(async (conn) => {
    for (const subscription of activeSubscriptions) {
      const state = feedbackReminderDispatchState(settings, {
        date,
        deliveredToday: deliveredToday.get(subscription.endpoint_hash) ?? 0,
        dueCount: candidates.length,
        profile,
        policy,
        timeZone: subscription.time_zone,
      })
      if (!state.ready) {
        skipped += 1
        continue
      }
      let selected = null
      let existing = null
      for (const candidate of candidates) {
        const deliveryKey = `verification:${candidate.loopId}:${candidate.dueAt}`
        const delivery = deliveryByKey.get(`${subscription.endpoint_hash}:${deliveryKey}`)
        if (delivery?.status === 'delivered' || Number(delivery?.attempt_count ?? 0) >= MAX_DELIVERY_ATTEMPTS) continue
        if (delivery?.next_attempt_at && Date.parse(delivery.next_attempt_at) > date.getTime()) continue
        selected = candidate
        existing = delivery
        break
      }
      if (!selected) {
        skipped += 1
        continue
      }
      const attempt = Number(existing?.attempt_count ?? 0) + 1
      const deliveryKey = `verification:${selected.loopId}:${selected.dueAt}`
      await recordAttempt(conn, subscription.endpoint_hash, selected, attempt)
      const payload = JSON.stringify({
        badge: 'pwa-192.png',
        body: settings.sensitiveMode ? '一个调整已经可以验证' : `“${selected.title}”产生了什么变化？`,
        deliveryKey,
        icon: 'pwa-192.png',
        kind: 'feedback-verification',
        title: '蓍蔡反馈训练',
        url: `./?feedback=1&loopId=${encodeURIComponent(selected.loopId)}`,
      })
      outbound.push({ attempt, deliveryKey, payload, selected, subscription })
    }
  })
  const outcomes = await mapWithConcurrency(outbound, PUSH_CONCURRENCY, async (entry) => {
    try {
      await sendWebPushNotification({
        endpoint: entry.subscription.endpoint,
        keys: { p256dh: entry.subscription.p256dh, auth: entry.subscription.auth_secret },
      }, entry.payload, { TTL: 12 * 60 * 60, urgency: 'normal' })
      return { ...entry, ok: true }
    } catch (error) {
      return { ...entry, error, ok: false }
    }
  })
  let policyDecisionRecorded = false
  await withConnection(async (conn) => {
    for (const outcome of outcomes) {
      const { attempt, deliveryKey, error, selected, subscription } = outcome
      if (outcome.ok) {
        delivered += 1
        if (!policyDecisionRecorded) {
          await recordPolicyDecision(conn, selected, date, 'verify', researchDesign, researchArm, policy, opportunityId)
          policyDecisionRecorded = true
        }
        await conn.execute(
          `UPDATE feedback_notification_deliveries
           SET status = 'delivered', delivered_at = CURRENT_TIMESTAMP, next_attempt_at = NULL, last_error = ''
           WHERE endpoint_hash = ? AND delivery_key = ?`,
          [subscription.endpoint_hash, deliveryKey],
        )
      } else {
        failed += 1
        const statusCode = Number(error?.statusCode ?? 0)
        const expired = statusCode === 404 || statusCode === 410
        const retryMinutes = Math.min(360, 5 * 3 ** Math.max(0, attempt - 1))
        await conn.execute(
          `UPDATE feedback_notification_deliveries
           SET status = 'failed', next_attempt_at = ?, last_error = ?
           WHERE endpoint_hash = ? AND delivery_key = ?`,
          [dateText(date.getTime() + retryMinutes * 60 * 1_000), `${error?.message ?? 'Web Push 发送失败'}`.slice(0, 500), subscription.endpoint_hash, deliveryKey],
        )
        if (expired) await conn.execute(
          'UPDATE memory_push_subscriptions SET enabled = 0, last_error = ? WHERE endpoint_hash = ?',
          ['Web Push 订阅已失效', subscription.endpoint_hash],
        )
      }
    }
  })
  return { delivered, failed, dueCount: candidates.length, skipped }
}
