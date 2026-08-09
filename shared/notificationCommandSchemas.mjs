import {
  allowedValue,
  boundedInteger,
  emptyPayload,
  nullablePositiveInteger,
  optionalNumber,
  optionalString,
  plainObject,
  requiredString,
} from './commandSchemaUtils.mjs'

function validateWebPushSubscription(payload) {
  const source = plainObject(payload)
  const subscription = plainObject(source.subscription, 'Web Push 订阅')
  const keys = plainObject(subscription.keys, 'Web Push 密钥')
  return {
    ...source,
    subscription: {
      endpoint: requiredString(subscription.endpoint, 'Web Push 地址', 4096),
      expirationTime: optionalNumber(subscription.expirationTime, 'Web Push 过期时间'),
      keys: {
        p256dh: requiredString(keys.p256dh, 'Web Push p256dh', 512),
        auth: requiredString(keys.auth, 'Web Push auth', 512),
      },
    },
    purpose: allowedValue(source.purpose, new Set(['feedback', 'memory']), '通知用途', 'memory'),
    timeZone: optionalString(source.timeZone, '设备时区', 100) ?? '',
  }
}

function validateWebPushUnsubscribe(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    endpoint: requiredString(source.endpoint, 'Web Push 地址', 4096),
  }
}

function validateSnoozeMemoryReminders(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    minutes: boundedInteger(source.minutes, '稍后提醒分钟数', 5, 1440, 120),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

export const NOTIFICATION_COMMAND_PAYLOAD_SCHEMAS = {
  get_web_push_config: emptyPayload,
  register_web_push_subscription: validateWebPushSubscription,
  snooze_memory_reminders: validateSnoozeMemoryReminders,
  unregister_web_push_subscription: validateWebPushUnsubscribe,
}
