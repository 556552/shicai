import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import moment from 'moment-timezone'
import webPush from 'web-push'
import { ensurePrivateFileMode, writePrivateTextFileAtomic } from '../utils/private-files.mjs'
import { dataDir, WEB_PUSH_TIMEOUT_MS } from './config.mjs'

const WEB_PUSH_CONFIG_PATH = path.join(dataDir, 'web-push.json')
const DEFAULT_VAPID_SUBJECT = 'mailto:notifications@shicai.local'
const NOTIFICATION_ACTION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000
const MAX_PUSH_SUBSCRIPTIONS = Math.max(1, Math.min(2000, Number(process.env.WEB_PUSH_MAX_SUBSCRIPTIONS) || 500))
const PUSH_CONCURRENCY = Math.max(1, Math.min(16, Number(process.env.WEB_PUSH_CONCURRENCY) || 4))
let webPushConfigPromise

function validWebPushConfig(value) {
  return Boolean(
    value
    && typeof value === 'object'
    && typeof value.publicKey === 'string'
    && value.publicKey.length >= 40
    && typeof value.privateKey === 'string'
    && value.privateKey.length >= 20,
  )
}

async function loadWebPushConfig() {
  const environmentConfig = {
    publicKey: `${process.env.WEB_PUSH_VAPID_PUBLIC_KEY ?? ''}`.trim(),
    privateKey: `${process.env.WEB_PUSH_VAPID_PRIVATE_KEY ?? ''}`.trim(),
  }
  if (environmentConfig.publicKey || environmentConfig.privateKey) {
    if (!validWebPushConfig(environmentConfig)) {
      throw new Error('Web Push VAPID 公钥和私钥必须同时配置')
    }
    return environmentConfig
  }
  try {
    const saved = JSON.parse(await readFile(WEB_PUSH_CONFIG_PATH, 'utf8'))
    if (validWebPushConfig(saved)) {
      await ensurePrivateFileMode(WEB_PUSH_CONFIG_PATH)
      return saved
    }
  } catch {
    // 首次启用时生成一对稳定密钥；文件位于持久数据目录并限制为当前用户可读。
  }
  const generated = webPush.generateVAPIDKeys()
  await writePrivateTextFileAtomic(WEB_PUSH_CONFIG_PATH, `${JSON.stringify(generated, null, 2)}\n`)
  return generated
}

async function configuredWebPush() {
  if (!webPushConfigPromise) {
    webPushConfigPromise = loadWebPushConfig().then((config) => {
      webPush.setVapidDetails(
        `${process.env.WEB_PUSH_VAPID_SUBJECT ?? DEFAULT_VAPID_SUBJECT}`.trim() || DEFAULT_VAPID_SUBJECT,
        config.publicKey,
        config.privateKey,
      )
      return config
    }).catch((error) => {
      webPushConfigPromise = undefined
      throw error
    })
  }
  return webPushConfigPromise
}

/** 中文注释：不同提醒域复用同一 VAPID 配置，但各自维护幂等送达账本与节奏策略。 */
export async function sendWebPushNotification(subscription, payload, options) {
  await configuredWebPush()
  return webPush.sendNotification(subscription, payload, { timeout: WEB_PUSH_TIMEOUT_MS, ...options })
}

export async function getWebPushPublicConfig() {
  const config = await configuredWebPush()
  return { available: true, publicKey: config.publicKey }
}

export function webPushEndpointHash(endpoint) {
  return createHash('sha256').update(`${endpoint ?? ''}`).digest('hex')
}

export function normalizeMemoryNotificationTimeZone(value) {
  const timeZone = `${value ?? ''}`.trim()
  return timeZone.length <= 100 && moment.tz.zone(timeZone) ? timeZone : ''
}

export async function registerWebPushSubscription(conn, subscription, userAgent = '', timeZone = '') {
  await configuredWebPush()
  const endpoint = `${subscription.endpoint ?? ''}`.trim()
  const p256dh = `${subscription.keys?.p256dh ?? ''}`.trim()
  const auth = `${subscription.keys?.auth ?? ''}`.trim()
  if (!endpoint || !p256dh || !auth) throw new Error('Web Push 订阅内容不完整')
  let endpointUrl
  try {
    endpointUrl = new URL(endpoint)
  } catch {
    throw new Error('Web Push 订阅地址格式不正确')
  }
  if (endpointUrl.protocol !== 'https:' || endpoint.length > 4096 || p256dh.length > 512 || auth.length > 512) {
    throw new Error('Web Push 订阅地址或密钥不正确')
  }
  const endpointHash = webPushEndpointHash(endpoint)
  await conn.execute(
    `INSERT INTO memory_push_subscriptions
      (endpoint_hash, endpoint, p256dh, auth_secret, expiration_time, user_agent, time_zone, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE
       endpoint = VALUES(endpoint),
       p256dh = VALUES(p256dh),
       auth_secret = VALUES(auth_secret),
       expiration_time = VALUES(expiration_time),
       user_agent = VALUES(user_agent),
       time_zone = VALUES(time_zone),
       enabled = 1,
       failure_count = 0,
       last_error = ''`,
    [
      endpointHash,
      endpoint,
      p256dh,
      auth,
      subscription.expirationTime == null ? null : `${subscription.expirationTime}`,
      `${userAgent ?? ''}`.slice(0, 500),
      normalizeMemoryNotificationTimeZone(timeZone),
    ],
  )
  return endpointHash
}

export async function unregisterWebPushSubscription(conn, endpoint) {
  const [result] = await conn.execute(
    'UPDATE memory_push_subscriptions SET enabled = 0 WHERE endpoint_hash = ?',
    [webPushEndpointHash(endpoint)],
  )
  return Number(result.affectedRows ?? 0) > 0
}

function clockMinutes(value, fallback) {
  const text = /^\d{2}:\d{2}$/.test(`${value ?? ''}`) ? `${value}` : fallback
  const [hours, minutes] = text.split(':').map(Number)
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : clockMinutes(fallback, '00:00')
}

export function memoryReminderIsQuiet(settings, date = new Date(), timeZone = '') {
  if (!settings.memoryQuietHoursEnabled) return false
  const zone = normalizeMemoryNotificationTimeZone(timeZone) || null
  const now = zone ? moment(date).tz(zone) : moment(date)
  const current = now.hours() * 60 + now.minutes()
  const start = clockMinutes(settings.memoryQuietStart, '22:00')
  const end = clockMinutes(settings.memoryQuietEnd, '08:00')
  if (start === end) return false
  return start < end ? current >= start && current < end : current >= start || current < end
}

export function memoryReminderDispatchState(settings, dueCount, date = new Date(), timeZone = '') {
  if (!settings.memoryEnabled) return { ready: false, reason: 'disabled' }
  if (!settings.memoryWebPushEnabled) return { ready: false, reason: 'channel_disabled' }
  if (Number(dueCount) <= 0) return { ready: false, reason: 'nothing_due' }
  const zone = normalizeMemoryNotificationTimeZone(timeZone) || null
  const now = zone ? moment(date).tz(zone) : moment(date)
  const dateKey = now.format('YYYY-MM-DD')
  const currentMinutes = now.hours() * 60 + now.minutes()
  const notifyMinutes = clockMinutes(settings.memoryNotifyTime, '19:00')
  const snoozedUntil = settings.memoryReminderSnoozedUntil
    ? moment(settings.memoryReminderSnoozedUntil)
    : null
  if (snoozedUntil?.isValid() && snoozedUntil.isAfter(moment(date))) {
    return { ready: false, reason: 'snoozed', nextAt: snoozedUntil.toISOString() }
  }
  const useExpiredSnooze = Boolean(
    snoozedUntil?.isValid()
    && (zone ? snoozedUntil.clone().tz(zone) : snoozedUntil).format('YYYY-MM-DD') === dateKey,
  )
  if (!useExpiredSnooze && currentMinutes < notifyMinutes) {
    return { ready: false, reason: 'before_notify_time' }
  }
  if (memoryReminderIsQuiet(settings, date, timeZone)) return { ready: false, reason: 'quiet_hours' }
  return {
    ready: true,
    reason: useExpiredSnooze ? 'snooze_due' : 'daily_due',
    deliveryKey: useExpiredSnooze
      ? `snooze:${snoozedUntil.toISOString()}`
      : `daily:${dateKey}`,
  }
}

function notificationActionToken(config, claim) {
  const encoded = Buffer.from(JSON.stringify(claim)).toString('base64url')
  const signature = createHmac('sha256', config.privateKey).update(encoded).digest('base64url')
  return `${encoded}.${signature}`
}

function notificationActionError(message) {
  const error = new Error(message)
  error.statusCode = 403
  return error
}

function notificationActionClaim(config, token, date = new Date()) {
  const [encoded, signature, extra] = `${token ?? ''}`.split('.')
  if (!encoded || !signature || extra || encoded.length > 1600 || signature.length > 100) {
    throw notificationActionError('通知操作凭证不正确')
  }
  const expected = createHmac('sha256', config.privateKey).update(encoded).digest()
  const supplied = Buffer.from(signature, 'base64url')
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw notificationActionError('通知操作凭证不正确')
  }
  let claim
  try {
    claim = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    throw notificationActionError('通知操作凭证不正确')
  }
  if (
    claim?.version !== 1
    || claim.action !== 'snooze'
    || !/^[a-f0-9]{64}$/.test(`${claim.subscription ?? ''}`)
    || !Number.isFinite(Number(claim.expiresAt))
    || Number(claim.expiresAt) < date.getTime()
  ) {
    throw notificationActionError('通知操作凭证已失效')
  }
  return claim
}

export async function applyMemoryNotificationAction(conn, payload, date = new Date()) {
  const config = await configuredWebPush()
  const claim = notificationActionClaim(config, payload?.token, date)
  const [rows] = await conn.execute(
    'SELECT endpoint_hash FROM memory_push_subscriptions WHERE endpoint_hash = ? AND enabled = 1 LIMIT 1',
    [claim.subscription],
  )
  if (!rows.length) throw notificationActionError('通知订阅已失效')
  const minutes = Math.max(5, Math.min(1440, Math.floor(Number(claim.minutes) || 120)))
  const snoozedUntil = new Date(date.getTime() + minutes * 60 * 1000).toISOString()
  await conn.execute(
    `INSERT INTO app_settings (setting_key, setting_value)
     VALUES ('memory_reminder_snoozed_until', ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [snoozedUntil],
  )
  return { message: `已稍后 ${minutes} 分钟提醒`, snoozedUntil }
}

export async function dispatchMemoryWebPush(withConnection, settings, dueCount, date = new Date()) {
  if (!settings.memoryEnabled) return { ready: false, reason: 'disabled', delivered: 0, failed: 0 }
  if (!settings.memoryWebPushEnabled) return { ready: false, reason: 'channel_disabled', delivered: 0, failed: 0 }
  if (Number(dueCount) <= 0) return { ready: false, reason: 'nothing_due', delivered: 0, failed: 0 }
  const rows = await withConnection(async (conn) => {
    const [subscriptions] = await conn.query(
      `SELECT endpoint_hash, endpoint, p256dh, auth_secret, expiration_time, time_zone, last_delivery_key
       FROM memory_push_subscriptions
       WHERE enabled = 1
       ORDER BY updated_at DESC
       LIMIT ${MAX_PUSH_SUBSCRIPTIONS}`,
    )
    return subscriptions
  })
  if (!rows.length) return { ready: false, reason: 'no_subscriptions', delivered: 0, failed: 0 }
  const config = await configuredWebPush()
  let delivered = 0
  let failed = 0
  let ready = 0
  const outbound = []
  const expiredEndpointHashes = []
  for (const row of rows) {
    const expirationTime = Number(row.expiration_time)
    if (Number.isFinite(expirationTime) && expirationTime > 0 && expirationTime <= date.getTime()) {
      expiredEndpointHashes.push(row.endpoint_hash)
      continue
    }
    const state = memoryReminderDispatchState(settings, dueCount, date, row.time_zone)
    if (!state.ready) continue
    if (`${row.last_delivery_key ?? ''}` === state.deliveryKey) continue
    ready += 1
    const actionToken = notificationActionToken(config, {
      version: 1,
      action: 'snooze',
      subscription: row.endpoint_hash,
      deliveryKey: state.deliveryKey,
      minutes: settings.memorySnoozeMinutes,
      expiresAt: date.getTime() + NOTIFICATION_ACTION_TOKEN_TTL_MS,
    })
    const payload = JSON.stringify({
      title: '蓍蔡复习提醒',
      body: `有 ${dueCount} 条复习到期`,
      dueCount,
      deliveryKey: state.deliveryKey,
      icon: 'pwa-192.png',
      badge: 'pwa-192.png',
      url: './?workspace=memory',
      snoozeMinutes: settings.memorySnoozeMinutes,
      actionToken,
    })
    outbound.push({ payload, row, state })
  }
  if (expiredEndpointHashes.length) {
    await withConnection((conn) => conn.execute(
      `UPDATE memory_push_subscriptions SET enabled = 0, last_error = ?
       WHERE endpoint_hash IN (${expiredEndpointHashes.map(() => '?').join(',')})`,
      ['Web Push 订阅已过期', ...expiredEndpointHashes],
    ))
  }
  const outcomes = new Array(outbound.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(PUSH_CONCURRENCY, outbound.length) }, async () => {
    while (cursor < outbound.length) {
      const index = cursor
      cursor += 1
      const entry = outbound[index]
      try {
        await sendWebPushNotification({
          endpoint: entry.row.endpoint,
          keys: { p256dh: entry.row.p256dh, auth: entry.row.auth_secret },
        }, entry.payload, { TTL: 12 * 60 * 60, urgency: 'normal' })
        outcomes[index] = { ...entry, ok: true }
      } catch (error) {
        outcomes[index] = { ...entry, error, ok: false }
      }
    }
  }))
  await withConnection(async (conn) => {
    for (const outcome of outcomes) {
      const { error, row, state } = outcome
      if (outcome.ok) {
        delivered += 1
        await conn.execute(
          `UPDATE memory_push_subscriptions
           SET last_delivery_key = ?, last_success_at = CURRENT_TIMESTAMP,
               failure_count = 0, last_error = ''
           WHERE endpoint_hash = ?`,
          [state.deliveryKey, row.endpoint_hash],
        )
      } else {
        failed += 1
        const statusCode = Number(error?.statusCode ?? 0)
        const expired = statusCode === 404 || statusCode === 410
        await conn.execute(
          `UPDATE memory_push_subscriptions
           SET failure_count = failure_count + 1,
               enabled = CASE WHEN ? = 1 OR failure_count >= 4 THEN 0 ELSE enabled END,
               last_error = ?
           WHERE endpoint_hash = ?`,
          [expired ? 1 : 0, `${error?.message ?? 'Web Push 发送失败'}`.slice(0, 500), row.endpoint_hash],
        )
      }
    }
  })
  return {
    ready: ready > 0,
    reason: ready > 0 ? 'ready' : 'not_due',
    delivered,
    failed,
  }
}
