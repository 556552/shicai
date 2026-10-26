import {
  allowedValue,
  booleanValue,
  boundedInteger,
  optionalClientRequestId,
  optionalString,
  optionalText,
  plainObject,
  stringArray,
} from './commandSchemaUtils.mjs'

const ACTION_EFFECT_PRESETS = new Set(['float'])
const DEFAULT_ACTION_WORDS = Object.freeze(['点击', '踩', '踩踏', '践踏'])

function scopeFields(source) {
  const scopeType = optionalString(source.scopeType, '计数器作用域类型', 40) || 'global'
  const scopeKey = optionalString(source.scopeKey, '计数器作用域', 120) || 'topbar'
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(scopeType)) throw new Error('计数器作用域类型不正确')
  return { scopeType, scopeKey }
}

function actionWords(value) {
  const words = [...new Set(stringArray(value ?? DEFAULT_ACTION_WORDS, '动作词', 20).map((word) => word.trim()).filter(Boolean))]
  if (!words.length) throw new Error('动作词不能为空')
  if (words.some((word) => word.length > 20)) throw new Error('单个动作词不能超过 20 个字')
  return words
}

function requestId(value) {
  const normalized = optionalClientRequestId(value)
  if (!normalized) throw new Error('请求编号不能为空')
  return normalized
}

export const ACTION_COUNTER_COMMAND_PAYLOAD_SCHEMAS = {
  load_action_counter: (payload) => scopeFields(plainObject(payload)),
  save_action_counter_config: (payload) => {
    const source = plainObject(payload)
    return {
      ...scopeFields(source),
      actionWords: actionWords(source.actionWords),
      animationEnabled: booleanValue(source.animationEnabled, '点击动画', true),
      effectPreset: allowedValue(source.effectPreset, ACTION_EFFECT_PRESETS, '动画样式', 'float'),
      expectedConfigRevision: boundedInteger(source.expectedConfigRevision, '计数器配置版本', 0, Number.MAX_SAFE_INTEGER, 0),
      hapticEnabled: booleanValue(source.hapticEnabled, '触感反馈', false),
      name: optionalString(source.name, '计数器名称', 120),
      note: optionalText(source.note, '计数器备注', 2_000) ?? '',
      requestId: requestId(source.requestId),
    }
  },
  increment_action_counter: (payload) => {
    const source = plainObject(payload)
    return {
      ...scopeFields(source),
      delta: boundedInteger(source.delta, '点击增量', 1, 1_000, 1),
      expectedCounterEpoch: boundedInteger(source.expectedCounterEpoch, '计数器轮次', 1, Number.MAX_SAFE_INTEGER, 1),
      requestId: requestId(source.requestId),
    }
  },
  reset_action_counter: (payload) => {
    const source = plainObject(payload)
    return {
      ...scopeFields(source),
      expectedCounterEpoch: boundedInteger(source.expectedCounterEpoch, '计数器轮次', 1, Number.MAX_SAFE_INTEGER, 1),
      requestId: requestId(source.requestId),
    }
  },
}
