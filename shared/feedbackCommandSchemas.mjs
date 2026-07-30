import {
  allowedValue,
  booleanValue,
  boundedInteger,
  objectArray,
  objectOrEmpty,
  optionalString,
  plainObject,
  requiredString,
} from './commandSchemaUtils.mjs'

const FEEDBACK_CONTEXTS = new Set(['generation', 'learning', 'life', 'system', 'work'])
const FEEDBACK_PHASES = new Set(['action', 'assessment', 'intent', 'outcome', 'reflection'])
const FEEDBACK_SOURCES = new Set(['explicit', 'system'])
const FEEDBACK_RETENTION_DAYS = new Set([30, 90, 180, 365])
const MAX_FEEDBACK_EVENTS_PER_SYNC = 200
const MAX_FEEDBACK_META_FIELDS = 24

function feedbackMeta(value) {
  const source = objectOrEmpty(value, '反馈上下文')
  const entries = Object.entries(source)
  if (entries.length > MAX_FEEDBACK_META_FIELDS) throw new Error('反馈上下文字段过多')
  return Object.fromEntries(entries.map(([rawKey, rawValue]) => {
    const key = requiredString(rawKey, '反馈上下文字段', 80)
    if (rawValue === null || typeof rawValue === 'boolean' || typeof rawValue === 'number') {
      return [key, rawValue]
    }
    if (typeof rawValue === 'string') return [key, optionalString(rawValue, '反馈上下文内容', 500) ?? '']
    throw new Error('反馈上下文只允许文本、数字、布尔值或空值')
  }))
}

function feedbackEvent(value) {
  const source = plainObject(value, '反馈事件')
  const createdAt = requiredString(source.createdAt, '反馈时间', 40)
  if (!Number.isFinite(Date.parse(createdAt))) throw new Error('反馈时间不正确')
  return {
    context: allowedValue(source.context, FEEDBACK_CONTEXTS, '反馈场景', 'system'),
    createdAt,
    id: requiredString(source.id, '反馈事件 ID', 120),
    label: requiredString(source.label, '反馈说明', 240),
    loopId: optionalString(source.loopId, '反馈闭环 ID', 120),
    meta: feedbackMeta(source.meta),
    note: optionalString(source.note, '反馈备注', 500),
    phase: allowedValue(source.phase, FEEDBACK_PHASES, '反馈阶段', 'outcome'),
    reason: optionalString(source.reason, '反馈原因', 120),
    source: allowedValue(source.source, FEEDBACK_SOURCES, '反馈来源', 'explicit'),
    value: optionalString(source.value, '反馈值', 120) ?? '',
  }
}

function feedbackSettings(value) {
  const source = plainObject(value, '反馈设置')
  const retentionDays = boundedInteger(source.retentionDays, '反馈保留天数', 30, 365, 180)
  if (!FEEDBACK_RETENTION_DAYS.has(retentionDays)) throw new Error('反馈保留天数不支持')
  return {
    captureSystemNotices: booleanValue(source.captureSystemNotices, '保留系统回应', true),
    enabled: booleanValue(source.enabled, '启用反馈层', true),
    promptAfterGeneration: booleanValue(source.promptAfterGeneration, '生成后提示反馈', true),
    retentionDays,
  }
}

export const FEEDBACK_COMMAND_PAYLOAD_SCHEMAS = {
  append_feedback_events: (payload) => {
    const source = plainObject(payload)
    return {
      events: objectArray(source.events, '反馈事件', MAX_FEEDBACK_EVENTS_PER_SYNC).map(feedbackEvent),
    }
  },
  clear_feedback_events: () => ({}),
  load_feedback_state: () => ({}),
  save_feedback_settings: (payload) => {
    const source = plainObject(payload)
    return { settings: feedbackSettings(source.settings) }
  },
}
