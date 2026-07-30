import assert from 'node:assert/strict'
import test from 'node:test'
import {
  memoryReminderDispatchState,
  memoryReminderIsQuiet,
  normalizeMemoryNotificationTimeZone,
} from './memory-notifications.mjs'

const settings = {
  memoryEnabled: true,
  memoryWebPushEnabled: true,
  memoryNotifyTime: '19:00',
  memoryQuietHoursEnabled: false,
  memoryQuietStart: '22:00',
  memoryQuietEnd: '08:00',
  memoryReminderSnoozedUntil: null,
}

test('Web Push 按每个订阅的设备时区判断提醒时间', () => {
  const now = new Date('2026-07-30T11:30:00.000Z')
  assert.equal(memoryReminderDispatchState(settings, 3, now, 'Asia/Shanghai').ready, true)
  assert.equal(memoryReminderDispatchState(settings, 3, now, 'America/New_York').reason, 'before_notify_time')
})

test('跨午夜安静时段在开始后和结束前都禁止提醒', () => {
  const quietSettings = { ...settings, memoryQuietHoursEnabled: true }
  assert.equal(memoryReminderIsQuiet(quietSettings, new Date('2026-07-30T15:00:00.000Z'), 'Asia/Shanghai'), true)
  assert.equal(memoryReminderIsQuiet(quietSettings, new Date('2026-07-30T23:00:00.000Z'), 'Asia/Shanghai'), true)
  assert.equal(memoryReminderIsQuiet(quietSettings, new Date('2026-07-31T01:00:00.000Z'), 'Asia/Shanghai'), false)
})

test('稍后提醒到期前不发送，到期后使用独立投递键', () => {
  const now = new Date('2026-07-30T12:00:00.000Z')
  const snoozedUntil = new Date(now.getTime() + 30 * 60 * 1000).toISOString()
  const waiting = memoryReminderDispatchState({ ...settings, memoryReminderSnoozedUntil: snoozedUntil }, 2, now, 'Asia/Shanghai')
  assert.equal(waiting.reason, 'snoozed')
  const due = memoryReminderDispatchState(
    { ...settings, memoryReminderSnoozedUntil: snoozedUntil },
    2,
    new Date(now.getTime() + 31 * 60 * 1000),
    'Asia/Shanghai',
  )
  assert.equal(due.ready, true)
  assert.equal(due.deliveryKey, `snooze:${snoozedUntil}`)
})

test('无效设备时区安全回退到服务端本地时区', () => {
  assert.equal(normalizeMemoryNotificationTimeZone('Asia/Shanghai'), 'Asia/Shanghai')
  assert.equal(normalizeMemoryNotificationTimeZone('../../etc/passwd'), '')
})
