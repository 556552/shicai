const MAX_GENERATION_COUNT = 10_000
const MAX_TEXT_LENGTH = 200_000
const MAX_ARRAY_LENGTH = 5_000
const DISPLAY_EVENT_TYPES = new Set(['copy', 'feedback', 'expand', 'low_quality'])
const IMPORT_SESSION_STATUSES = new Set(['pending', 'preparing', 'queued', 'running', 'paused', 'completed', 'failed', 'cancelled', 'rolled_back'])

function plainObject(value, label = 'payload') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} 必须是对象`)
  }
  return value
}

function optionalString(value, label, maxLength = MAX_TEXT_LENGTH) {
  if (value === undefined || value === null) return undefined
  const text = `${value}`.trim()
  if (text.length > maxLength) throw new Error(`${label} 过长`)
  return text
}

function requiredString(value, label, maxLength = MAX_TEXT_LENGTH) {
  const text = optionalString(value, label, maxLength)
  if (!text) throw new Error(`${label} 不能为空`)
  return text
}

function optionalNumber(value, label, fallback = undefined) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${label} 必须是数字`)
  return number
}

function positiveInteger(value, label, fallback = undefined) {
  const number = optionalNumber(value, label, fallback)
  if (number === undefined) return undefined
  const integer = Math.floor(number)
  if (integer <= 0) throw new Error(`${label} 必须大于 0`)
  return integer
}

function boundedInteger(value, label, min, max, fallback = min) {
  const number = optionalNumber(value, label, fallback)
  const integer = Math.floor(number)
  if (integer < min || integer > max) throw new Error(`${label} 必须在 ${min}-${max} 之间`)
  return integer
}

function stringArray(value, label, limit = 100) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} 必须是数组`)
  if (value.length > limit) throw new Error(`${label} 数量过多`)
  return value.map((item) => optionalString(item, label, 120)).filter(Boolean)
}

function objectArray(value, label, limit = MAX_ARRAY_LENGTH) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} 必须是数组`)
  if (value.length > limit) throw new Error(`${label} 数量过多`)
  return value.map((item) => plainObject(item, label))
}

function objectOrEmpty(value, label) {
  if (value === undefined || value === null) return {}
  return plainObject(value, label)
}

function allowedValue(value, allowed, label, fallback) {
  const text = optionalString(value, label, 80) ?? fallback
  if (!allowed.has(text)) throw new Error(`${label} 不支持`)
  return text
}

function validateRandomRulePayload(payload) {
  const source = objectOrEmpty(payload, '随机规则')
  const filters = objectOrEmpty(source.filters, 'filters')
  const fairness = objectOrEmpty(source.fairness, 'fairness')
  return {
    ...source,
    count: boundedInteger(source.count, '生成数量', 1, MAX_GENERATION_COUNT, 1),
    allowRepeat: source.allowRepeat !== false,
    seed: optionalString(source.seed, '随机种子', 200) ?? '',
    filters: {
      ...filters,
      tags: stringArray(filters.tags, '标签过滤', 100),
      itemTypes: stringArray(filters.itemTypes, '类型过滤', 20),
      groupIds: stringArray(filters.groupIds, '素材库过滤', 200).map((item) => positiveInteger(item, '素材库 ID')).filter(Boolean),
    },
    fairness,
  }
}

function validateGenerateRandomSelection(payload) {
  const source = plainObject(payload)
  const previous = objectOrEmpty(source.previous, '历史随机状态')
  return {
    ...source,
    groupId: source.groupId === undefined || source.groupId === null
      ? null
      : positiveInteger(source.groupId, '素材库 ID'),
    groupIds: stringArray(source.groupIds, '素材库列表', 200).map((item) => positiveInteger(item, '素材库 ID')).filter(Boolean),
    recentHistoryLimit: source.recentHistoryLimit === undefined
      ? undefined
      : boundedInteger(source.recentHistoryLimit, '近期排除数量', 0, 50, 0),
    rule: validateRandomRulePayload(source.rule),
    previous: {
      ...previous,
      selectedItemIds: stringArray(previous.selectedItemIds, '历史素材', MAX_ARRAY_LENGTH),
      selectedUniqueKeys: stringArray(previous.selectedUniqueKeys, '历史唯一键', MAX_ARRAY_LENGTH),
    },
  }
}

function validateDisplayObservation(payload) {
  const source = plainObject(payload)
  const qualityScore = optionalNumber(source.qualityScore, '展示评分', 0)
  if (qualityScore < 0 || qualityScore > 100) throw new Error('展示评分必须在 0-100 之间')
  return {
    ...source,
    eventType: allowedValue(source.eventType, DISPLAY_EVENT_TYPES, '展示事件类型', 'feedback'),
    itemKey: requiredString(source.itemKey, '展示项', 200),
    kind: requiredString(source.kind, '展示类型', 80),
    preferredMode: requiredString(source.preferredMode, '展示模式', 80),
    qualityScore,
    riskFlags: stringArray(source.riskFlags, '展示风险', 100),
    rules: objectArray(source.rules, '展示规则', 200),
    diagnostics: objectOrEmpty(source.diagnostics, '展示诊断'),
  }
}

function validateCreateImportSession(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    sessionKey: requiredString(source.sessionKey, '导入会话', 120),
    targetGroupId: positiveInteger(source.targetGroupId, '目标素材库'),
    status: allowedValue(source.status, IMPORT_SESSION_STATUSES, '导入状态', 'pending'),
    sourceType: requiredString(source.sourceType ?? 'document', '导入来源', 24),
    sourceFileName: requiredString(source.sourceFileName, '导入文件名', 240),
    sourceFileSize: boundedInteger(source.sourceFileSize, '导入文件大小', 0, Number.MAX_SAFE_INTEGER, 0),
    totalCount: boundedInteger(source.totalCount, '导入条数', 0, MAX_ARRAY_LENGTH, 0),
    estimatedBytes: boundedInteger(source.estimatedBytes, '预计空间', 0, Number.MAX_SAFE_INTEGER, 0),
    config: objectOrEmpty(source.config, '导入配置'),
    targetPolicy: objectOrEmpty(source.targetPolicy, '导入目标策略'),
    checkpoint: objectOrEmpty(source.checkpoint, '导入断点'),
  }
}

function validateUpdateImportSession(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    sessionId: positiveInteger(source.sessionId, '导入会话 ID'),
    status: source.status === undefined
      ? undefined
      : allowedValue(source.status, IMPORT_SESSION_STATUSES, '导入状态', 'pending'),
    preparedCount: source.preparedCount === undefined ? undefined : boundedInteger(source.preparedCount, '准备数量', 0, MAX_ARRAY_LENGTH, 0),
    uploadedCount: source.uploadedCount === undefined ? undefined : boundedInteger(source.uploadedCount, '上传数量', 0, MAX_ARRAY_LENGTH, 0),
    savedCount: source.savedCount === undefined ? undefined : boundedInteger(source.savedCount, '保存数量', 0, MAX_ARRAY_LENGTH, 0),
    skippedCount: source.skippedCount === undefined ? undefined : boundedInteger(source.skippedCount, '跳过数量', 0, MAX_ARRAY_LENGTH, 0),
    failedCount: source.failedCount === undefined ? undefined : boundedInteger(source.failedCount, '失败数量', 0, MAX_ARRAY_LENGTH, 0),
    checkpoint: source.checkpoint === undefined ? undefined : objectOrEmpty(source.checkpoint, '导入断点'),
    errorMessage: optionalString(source.errorMessage, '导入错误', 2000),
  }
}

const COMMAND_PAYLOAD_SCHEMAS = {
  create_import_session: validateCreateImportSession,
  generate_random_selection: validateGenerateRandomSelection,
  record_display_observation: validateDisplayObservation,
  update_import_session: validateUpdateImportSession,
}

export function validateCommandPayload(command, payload = {}) {
  const source = payload === undefined || payload === null ? {} : payload
  const validator = COMMAND_PAYLOAD_SCHEMAS[command]
  return validator ? validator(source) : plainObject(source)
}

export function commandHasSharedSchema(command) {
  return Boolean(COMMAND_PAYLOAD_SCHEMAS[command])
}
