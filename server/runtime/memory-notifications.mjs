import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import moment from 'moment-timezone'
import webPush from 'web-push'
import { ensurePrivateFileMode, writePrivateTextFileAtomic } from '../utils/private-files.mjs'
import { dataDir } from './config.mjs'

const WEB_PUSH_CONFIG_PATH = path.join(dataDir, 'web-push.json')
const DEFAULT_VAPID_SUBJECT = 'mailto:notifications@shicai.local'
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

export async function getWebPushPublicConfig() {
  const config = await configuredWebPush()
  return { available: true, publicKey: config.publicKey }
}

export function webPushEndpointHash(endpoint) {
  return createHash('sha256').update(`${endpoint ?? ''}`).digest('hex')
}

export async function registerWebPushSubscription(conn, subscription, userAgent = '') {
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
      (endpoint_hash, endpoint, p256dh, auth_secret, expiration_time, user_agent, enabled)
     VALUES (?, ?, ?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE
       endpoint = VALUES(endpoint),
       p256dh = VALUES(p256dh),
       auth_secret = VALUES(auth_secret),
       expiration_time = VALUES(expiration_time),
       user_agent = VALUES(user_agent),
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

export function memoryReminderIsQuiet(settings, date = new Date()) {
  if (!settings.memoryQuietHoursEnabled) return false
  const zone = moment.tz.zone(settings.memoryTimeZone) ? settings.memoryTimeZone : null
  const now = zone ? moment(date).tz(zone) : moment(date)
  const current = now.hours() * 60 + now.minutes()
  const start = clockMinutes(settings.memoryQuietStart, '22:00')
  const end = clockMinutes(settings.memoryQuietEnd, '08:00')
  if (start === end) return false
  return start < end ? current >= start && current < end : current >= start || current < end
}

export function memoryReminderDispatchState(settings, dueCount, date = new Date()) {
  if (!settings.memoryEnabled) return { ready: false, reason: 'disabled' }
  if (!settings.memoryWebPushEnabled) return { ready: false, reason: 'channel_disabled' }
  if (Number(dueCount) <= 0) return { ready: false, reason: 'nothing_due' }
  const zone = moment.tz.zone(settings.memoryTimeZone) ? settings.memoryTimeZone : null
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
  if (memoryReminderIsQuiet(settings, date)) return { ready: false, reason: 'quiet_hours' }
  return {
    ready: true,
    reason: useExpiredSnooze ? 'snooze_due' : 'daily_due',
    deliveryKey: useExpiredSnooze
      ? `snooze:${snoozedUntil.toISOString()}`
      : `daily:${dateKey}`,
  }
}

export async function dispatchMemoryWebPush(conn, settings, dueCount, date = new Date()) {
  const state = memoryReminderDispatchState(settings, dueCount, date)
  if (!state.ready) return { ...state, delivered: 0, failed: 0 }
  const [rows] = await conn.query(
    `SELECT endpoint_hash, endpoint, p256dh, auth_secret
     FROM memory_push_subscriptions
     WHERE enabled = 1
       AND COALESCE(last_delivery_key, '') <> ?
     ORDER BY updated_at DESC`,
    [state.deliveryKey],
  )
  if (!rows.length) return { ...state, delivered: 0, failed: 0 }
  await configuredWebPush()
  const payload = JSON.stringify({
    title: '蓍蔡复习提醒',
    body: `有 ${dueCount} 条复习到期`,
    dueCount,
    deliveryKey: state.deliveryKey,
    icon: 'pwa-192.png',
    badge: 'pwa-192.png',
    url: './?workspace=memory',
    snoozeMinutes: settings.memorySnoozeMinutes,
  })
  let delivered = 0
  let failed = 0
  for (const row of rows) {
    try {
      await webPush.sendNotification({
        endpoint: row.endpoint,
        keys: { p256dh: row.p256dh, auth: row.auth_secret },
      }, payload, { TTL: 12 * 60 * 60, urgency: 'normal' })
      delivered += 1
      await conn.execute(
        `UPDATE memory_push_subscriptions
         SET last_delivery_key = ?, last_success_at = CURRENT_TIMESTAMP,
             failure_count = 0, last_error = ''
         WHERE endpoint_hash = ?`,
        [state.deliveryKey, row.endpoint_hash],
      )
    } catch (error) {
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
  return { ...state, delivered, failed }
}
