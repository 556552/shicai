import {
  boundedInteger,
  emptyPayload,
  objectOrEmpty,
  optionalString,
  plainObject,
  requiredString,
} from './commandSchemaUtils.mjs'

const WEBHOOK_DELIVERY_STATUSES = new Set(['pending', 'processing', 'retry', 'delivered', 'dead_letter'])

function validateOpenSettingsPayload(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    settings: objectOrEmpty(source.settings, '开放能力配置'),
  }
}

function validateWebhookDeliveryLog(payload) {
  const source = plainObject(payload)
  const status = optionalString(source.status, 'Webhook 投递状态', 20) ?? ''
  if (status && !WEBHOOK_DELIVERY_STATUSES.has(status)) throw new Error('Webhook 投递状态不支持')
  return {
    ...source,
    status,
    limit: boundedInteger(source.limit, 'Webhook 投递日志数量', 1, 200, 50),
  }
}

function validateRetryWebhookDelivery(payload) {
  const source = plainObject(payload)
  const eventId = requiredString(source.eventId, 'Webhook 事件 ID', 36)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) {
    throw new Error('Webhook 事件 ID 不正确')
  }
  return { ...source, eventId }
}

export const WEBHOOK_COMMAND_PAYLOAD_SCHEMAS = {
  load_open_capabilities: emptyPayload,
  load_webhook_deliveries: validateWebhookDeliveryLog,
  retry_webhook_delivery: validateRetryWebhookDelivery,
  save_open_capabilities: validateOpenSettingsPayload,
  test_open_webhook: validateOpenSettingsPayload,
}
