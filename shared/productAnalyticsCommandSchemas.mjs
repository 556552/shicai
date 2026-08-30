import {
  allowedValue,
  booleanValue,
  boundedInteger,
  emptyPayload,
  objectOrEmpty,
  optionalString,
  plainObject,
} from './commandSchemaUtils.mjs'

export const PRODUCT_ANALYTICS_EVENTS = new Set([
  'client_error',
  'generation_copied',
  'generation_reviewed',
  'generation_shared',
  'import_closed',
  'import_opened',
  'import_stage',
  'scene_template_applied',
  'workflow_installed',
  'workflow_launcher_opened',
  'workflow_undo',
])
export const PRODUCT_ANALYTICS_IMPORT_STEPS = new Set(['opened', 'reading', 'parsing', 'preview', 'saving', 'queued', 'completed'])
export const PRODUCT_ANALYTICS_OUTCOMES = new Set(['abandoned', 'completed', 'copied_fallback', 'error', 'ok', 'shared'])

function validateAnalyticsReport(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    days: boundedInteger(source.days, '统计天数', 7, 365, 90),
  }
}

function validateProductAnalyticsEvent(payload) {
  const source = plainObject(payload)
  const context = objectOrEmpty(source.context, '产品行为事件上下文')
  return {
    ...source,
    event: allowedValue(source.event, PRODUCT_ANALYTICS_EVENTS, '产品行为事件类型', 'client_error'),
    context: {
      correlationId: optionalString(context.correlationId, '关联编号', 80) ?? '',
      errorKind: optionalString(context.errorKind, '错误类型', 40) ?? '',
      featureKey: optionalString(context.featureKey, '功能标识', 80) ?? '',
      outcome: context.outcome
        ? allowedValue(context.outcome, PRODUCT_ANALYTICS_OUTCOMES, '行为结果', 'ok')
        : '',
      step: context.step
        ? allowedValue(context.step, PRODUCT_ANALYTICS_IMPORT_STEPS, '导入步骤', 'opened')
        : '',
    },
  }
}

function validateProductAnalyticsSettings(payload) {
  const source = plainObject(payload)
  const settings = objectOrEmpty(source.settings, '产品行为统计设置')
  return {
    ...source,
    settings: {
      anonymous: booleanValue(settings.anonymous, '匿名化统计', true),
      enabled: booleanValue(settings.enabled, '产品行为统计', true),
      retentionDays: boundedInteger(settings.retentionDays, '统计保留天数', 60, 730, 365),
    },
  }
}

export const PRODUCT_ANALYTICS_COMMAND_PAYLOAD_SCHEMAS = {
  clear_product_analytics: emptyPayload,
  load_analytics_report: validateAnalyticsReport,
  record_product_event: validateProductAnalyticsEvent,
  save_product_analytics_settings: validateProductAnalyticsSettings,
}
