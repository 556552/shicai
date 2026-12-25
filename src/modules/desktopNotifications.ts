import { isTauriRuntime } from '../backend'
import type { AppSettings } from './appSupport'
import type { MemoryData, WebPushConfig, WebPushSubscriptionPayload } from './memoryTypes'

const DESKTOP_MEMORY_NOTIFICATION_ID = 29_001
const DESKTOP_MEMORY_SNOOZE_ID = 29_002
const DESKTOP_FEEDBACK_NOTIFICATION_ID = 29_003
const DESKTOP_MEMORY_ACTION_TYPE = 'memory-review-actions'
export const DESKTOP_OPEN_MEMORY_EVENT = 'shicai:open-memory'
let desktopActionListenerReady = false
let desktopReminderSettings: AppSettings | null = null

export async function requestSystemNotificationPermission() {
  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted, requestPermission } = await import('@tauri-apps/plugin-notification')
      if (await isPermissionGranted()) return true
      return await requestPermission() === 'granted'
    } catch {
      return false
    }
  }
  if (!('Notification' in window)) return false
  const permission =
    Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission
  return permission === 'granted'
}

export async function showSystemNotification(title: string, body: string) {
  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted, sendNotification } = await import('@tauri-apps/plugin-notification')
      if (!await isPermissionGranted()) return false
      sendNotification({ title, body })
      return true
    } catch {
      return false
    }
  }
  if (!('Notification' in window) || Notification.permission !== 'granted') return false
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration?.active) {
      await registration.showNotification(title, { body, data: { url: window.location.href } })
      return true
    }
  } catch {
    // 未注册或受限环境继续尝试页面通知。
  }
  try {
    new Notification(title, { body })
    return true
  } catch {
    return false
  }
}

function feedbackQuietAdjustedDate(date: Date, quietHoursStart: number, quietHoursEnd: number) {
  if (quietHoursStart === quietHoursEnd) return date
  const hour = date.getHours()
  const insideQuiet = quietHoursStart > quietHoursEnd
    ? hour >= quietHoursStart || hour < quietHoursEnd
    : hour >= quietHoursStart && hour < quietHoursEnd
  if (!insideQuiet) return date
  const adjusted = new Date(date)
  adjusted.setHours(quietHoursEnd, 0, 0, 0)
  if (quietHoursStart > quietHoursEnd && hour >= quietHoursStart) adjusted.setDate(adjusted.getDate() + 1)
  return adjusted
}

/** 中文注释：桌面端登记真实系统日程；浏览器端由应用可见时的轻量检查补充提醒。 */
export async function syncFeedbackTrainingNotification(options: {
  count: number
  dueAt?: string
  enabled: boolean
  quietHoursEnd: number
  quietHoursStart: number
}) {
  if (!isTauriRuntime()) return false
  try {
    const { cancel, isPermissionGranted, Schedule, sendNotification } = await import('@tauri-apps/plugin-notification')
    await cancel([DESKTOP_FEEDBACK_NOTIFICATION_ID])
    if (!options.enabled || !options.dueAt || !await isPermissionGranted()) return false
    const parsed = new Date(options.dueAt)
    if (!Number.isFinite(parsed.getTime())) return false
    const scheduled = feedbackQuietAdjustedDate(
      new Date(Math.max(Date.now() + 5_000, parsed.getTime())),
      options.quietHoursStart,
      options.quietHoursEnd,
    )
    sendNotification({
      id: DESKTOP_FEEDBACK_NOTIFICATION_ID,
      title: '蓍蔡反馈训练',
      body: options.count > 1 ? `${options.count} 个调整等待回到真实行动中验证` : '一个调整已经可以验证',
      schedule: Schedule.at(scheduled),
      extra: { kind: 'feedback-training-reminder' },
    })
    return true
  } catch {
    return false
  }
}

function applicationServerKey(value: string) {
  const padding = '='.repeat((4 - value.length % 4) % 4)
  const binary = window.atob((value + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

export async function subscribeBrowserWebPush(publicKey: string): Promise<WebPushSubscriptionPayload> {
  if (
    isTauriRuntime()
    || !window.isSecureContext
    || !('serviceWorker' in navigator)
    || !('PushManager' in window)
  ) {
    throw new Error('当前环境不支持 Web Push，请使用 HTTPS 或已安装的桌面应用')
  }
  const permission = Notification.permission === 'default'
    ? await Notification.requestPermission()
    : Notification.permission
  if (permission !== 'granted') throw new Error('系统通知未授权')
  const registration = await navigator.serviceWorker.ready
  const existing = await registration.pushManager.getSubscription()
  const subscription = existing ?? await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: applicationServerKey(publicKey),
  })
  const serialized = subscription.toJSON()
  if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys.auth) {
    throw new Error('浏览器返回的 Web Push 订阅不完整')
  }
  return {
    endpoint: serialized.endpoint,
    expirationTime: serialized.expirationTime,
    keys: {
      p256dh: serialized.keys.p256dh,
      auth: serialized.keys.auth,
    },
  }
}

export async function unsubscribeBrowserWebPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration) return null
  const subscription = await registration.pushManager.getSubscription()
  if (!subscription) return null
  const endpoint = subscription.endpoint
  await subscription.unsubscribe()
  return endpoint
}

export async function enableMemoryNotifications(options: {
  browserMode: boolean
  memory?: MemoryData
  settings?: AppSettings
  getWebPushConfig: () => Promise<WebPushConfig>
  registerWebPushSubscription: (subscription: WebPushSubscriptionPayload, timeZone: string) => Promise<unknown>
  persistSettings: (partial: Partial<AppSettings>) => Promise<unknown>
}) {
  if (!await requestSystemNotificationPermission()) return '系统通知未授权或不可用'
  if (options.browserMode) {
    const config = await options.getWebPushConfig()
    if (!config.available || !config.publicKey) throw new Error('服务端 Web Push 尚不可用')
    const subscription = await subscribeBrowserWebPush(config.publicKey)
    await options.registerWebPushSubscription(
      subscription,
      Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    )
    await options.persistSettings({ memoryWebPushEnabled: true })
    return '已开启 Web Push，浏览器关闭后仍可接收复习提醒'
  }
  await options.persistSettings({ memoryDesktopNotificationsEnabled: true })
  if (options.settings && options.memory) {
    await syncDesktopMemoryNotifications({
      ...options.settings,
      memoryDesktopNotificationsEnabled: true,
    }, options.memory)
  }
  return '已开启桌面本地通知，并登记下一次系统提醒'
}

function timeParts(value: string, fallback: string) {
  const source = /^\d{2}:\d{2}$/.test(value) ? value : fallback
  const [hours, minutes] = source.split(':').map(Number)
  return {
    hours: Math.min(23, Math.max(0, hours)),
    minutes: Math.min(59, Math.max(0, minutes)),
  }
}

function minutesOfDay(date: Date) {
  return date.getHours() * 60 + date.getMinutes()
}

function quietAdjustedDate(date: Date, settings: AppSettings) {
  if (!settings.memoryQuietHoursEnabled) return date
  const startParts = timeParts(settings.memoryQuietStart, '22:00')
  const endParts = timeParts(settings.memoryQuietEnd, '08:00')
  const start = startParts.hours * 60 + startParts.minutes
  const end = endParts.hours * 60 + endParts.minutes
  const current = minutesOfDay(date)
  if (start === end) return date
  const quiet = start < end ? current >= start && current < end : current >= start || current < end
  if (!quiet) return date
  const adjusted = new Date(date)
  if (start > end && current >= start) adjusted.setDate(adjusted.getDate() + 1)
  adjusted.setHours(endParts.hours, endParts.minutes, 0, 0)
  return adjusted
}

export function memoryReminderAllowedNow(settings: AppSettings, now = new Date()) {
  const snoozedUntil = settings.memoryReminderSnoozedUntil
    ? new Date(settings.memoryReminderSnoozedUntil)
    : null
  if (snoozedUntil && Number.isFinite(snoozedUntil.getTime()) && snoozedUntil > now) return false
  return quietAdjustedDate(now, settings).getTime() === now.getTime()
}

function localDateAt(dateKey: string, time: string) {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const parts = timeParts(time, '19:00')
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    parts.hours,
    parts.minutes,
    0,
    0,
  )
  return Number.isFinite(date.getTime()) ? date : null
}

function nextDesktopReminder(settings: AppSettings, memory: MemoryData, now = new Date()) {
  const snoozedUntil = settings.memoryReminderSnoozedUntil
    ? new Date(settings.memoryReminderSnoozedUntil)
    : null
  if (
    snoozedUntil
    && Number.isFinite(snoozedUntil.getTime())
    && snoozedUntil.getTime() > now.getTime()
    && memory.summary.dueCount > 0
  ) {
    return {
      date: quietAdjustedDate(snoozedUntil, settings),
      count: memory.summary.dueCount,
    }
  }
  for (const day of memory.dayCounts) {
    if (day.count <= 0) continue
    const date = localDateAt(day.date, settings.memoryNotifyTime)
    if (!date) continue
    const adjusted = quietAdjustedDate(date, settings)
    if (adjusted.getTime() > now.getTime()) return { date: adjusted, count: day.count }
  }
  return null
}

async function registerDesktopMemoryActions() {
  if (desktopActionListenerReady) return
  const { onAction, registerActionTypes, Schedule, sendNotification } = await import('@tauri-apps/plugin-notification')
  await registerActionTypes([{
    id: DESKTOP_MEMORY_ACTION_TYPE,
    actions: [
      { id: 'open-memory', title: '开始复习', foreground: true },
      { id: 'snooze-memory', title: '稍后提醒' },
    ],
  }])
  await onAction((event) => {
    const source = event as unknown as Record<string, unknown>
    const actionIdValue = source.actionId ?? source.action_id
    const actionId = typeof actionIdValue === 'string' ? actionIdValue : ''
    if (actionId === 'open-memory') {
      window.dispatchEvent(new Event(DESKTOP_OPEN_MEMORY_EVENT))
      return
    }
    if (actionId !== 'snooze-memory' || !desktopReminderSettings) return
    const minutes = desktopReminderSettings.memorySnoozeMinutes || 120
    const date = quietAdjustedDate(new Date(Date.now() + minutes * 60_000), desktopReminderSettings)
    sendNotification({
      id: DESKTOP_MEMORY_SNOOZE_ID,
      title: '蓍蔡复习提醒',
      body: '稍后提醒时间已到，可以继续今天的复习',
      schedule: Schedule.at(date),
      actionTypeId: DESKTOP_MEMORY_ACTION_TYPE,
      extra: { kind: 'memory-reminder' },
    })
  })
  desktopActionListenerReady = true
}

export async function syncDesktopMemoryNotifications(settings: AppSettings, memory: MemoryData) {
  if (!isTauriRuntime()) return false
  desktopReminderSettings = settings
  try {
    const {
      cancel,
      isPermissionGranted,
      Schedule,
      sendNotification,
    } = await import('@tauri-apps/plugin-notification')
    await cancel([DESKTOP_MEMORY_NOTIFICATION_ID, DESKTOP_MEMORY_SNOOZE_ID])
    if (!settings.memoryEnabled || !settings.memoryDesktopNotificationsEnabled) return false
    if (!await isPermissionGranted()) return false
    await registerDesktopMemoryActions()
    const reminder = nextDesktopReminder(settings, memory)
    if (!reminder) return false
    sendNotification({
      id: DESKTOP_MEMORY_NOTIFICATION_ID,
      title: '蓍蔡复习提醒',
      body: `有 ${reminder.count} 条复习将在今天到期`,
      schedule: Schedule.at(reminder.date),
      actionTypeId: DESKTOP_MEMORY_ACTION_TYPE,
      extra: { kind: 'memory-reminder', dueCount: reminder.count },
    })
    return true
  } catch {
    return false
  }
}
