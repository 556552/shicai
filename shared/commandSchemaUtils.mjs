export const MAX_GENERATION_COUNT = 10_000
export const MAX_TEXT_LENGTH = 8 * 1024 * 1024
export const MAX_SOURCE_ARTIFACT_JSON_LENGTH = 96 * 1024 * 1024
export const MAX_ARRAY_LENGTH = 5_000
export const MAX_RANDOM_WEIGHT = 1_000_000
export const MAX_TAG_NAME_LENGTH = 32, MAX_TAG_GROUP_LENGTH = 64, MAX_CLIENT_REQUEST_ID_LENGTH = 80
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024, MAX_THUMBNAIL_BYTES = 1024 * 1024
export const MAX_IMAGE_BASE64_LENGTH = Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 256, MAX_THUMBNAIL_BASE64_LENGTH = Math.ceil(MAX_THUMBNAIL_BYTES * 4 / 3) + 256
export const MAX_COMPLEX_MATERIAL_ITEMS = 2_500, MAX_IMAGE_UPLOADS_PER_REQUEST = 120, MAX_IMAGES_PER_MATERIAL = 2000

export function plainObject(value, label = 'payload') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} 必须是对象`)
  return value
}

export function emptyPayload(payload) {
  const source = plainObject(payload)
  const keys = Object.keys(source)
  if (keys.length) throw new Error(`命令不需要参数：${keys.join(', ')}`)
  return {}
}

export function optionalString(value, label, maxLength = MAX_TEXT_LENGTH) {
  if (value === undefined || value === null) return undefined
  const text = `${value}`.trim()
  if (text.length > maxLength) throw new Error(`${label} 过长`)
  return text
}

export function requiredString(value, label, maxLength = MAX_TEXT_LENGTH) {
  const text = optionalString(value, label, maxLength)
  if (!text) throw new Error(`${label} 不能为空`)
  return text
}

export function optionalClientRequestId(value, label = '请求编号') {
  const requestId = optionalString(value, label, MAX_CLIENT_REQUEST_ID_LENGTH)
  if (!requestId) return undefined
  if (!/^[A-Za-z0-9._:-]{8,80}$/.test(requestId)) throw new Error(`${label} 不正确`)
  return requestId
}

export function optionalText(value, label, maxLength = MAX_TEXT_LENGTH) {
  if (value === undefined || value === null) return undefined
  const text = `${value}`
  if (text.length > maxLength) throw new Error(`${label} 过长`)
  return text
}

export function requiredText(value, label, maxLength = MAX_TEXT_LENGTH) {
  const text = optionalText(value, label, maxLength)
  if (!text?.trim()) throw new Error(`${label} 不能为空`)
  return text
}

export function optionalNumber(value, label, fallback = undefined) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${label} 必须是数字`)
  return number
}

export function booleanValue(value, label, fallback = undefined) {
  if (value === undefined || value === null || value === '') {
    if (fallback === undefined) throw new Error(`${label} 必须是布尔值`)
    return fallback
  }
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1' || value === 'true') return true
  if (value === 0 || value === '0' || value === 'false') return false
  throw new Error(`${label} 必须是布尔值`)
}

export function optionalBoolean(value, label) {
  return value === undefined || value === null || value === '' ? undefined : booleanValue(value, label)
}

export function normalizedWeightValue(value, label = '权重', fallback = 1) {
  const number = optionalNumber(value, label, fallback)
  if (!Number.isFinite(number) || number < 0) return 0
  return Math.round(Math.min(number, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

export function positiveInteger(value, label, fallback = undefined) {
  const number = optionalNumber(value, label, fallback)
  if (number === undefined) return undefined
  const integer = Math.floor(number)
  if (integer <= 0) throw new Error(`${label} 必须大于 0`)
  return integer
}

export function boundedInteger(value, label, min, max, fallback = min) {
  const number = optionalNumber(value, label, fallback)
  const integer = Math.floor(number)
  if (integer < min || integer > max) throw new Error(`${label} 必须在 ${min}-${max} 之间`)
  return integer
}

export function stringArray(value, label, limit = 100) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} 必须是数组`)
  if (value.length > limit) throw new Error(`${label} 数量过多`)
  return value.map((item) => optionalString(item, label, 120)).filter(Boolean)
}

export function objectArray(value, label, limit = MAX_ARRAY_LENGTH) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} 必须是数组`)
  if (value.length > limit) throw new Error(`${label} 数量过多`)
  return value.map((item) => plainObject(item, label))
}

export function positiveIntegerArray(value, label, limit = MAX_ARRAY_LENGTH, min = 0) {
  if (!Array.isArray(value)) throw new Error(`${label} 必须是数组`)
  if (value.length < min) throw new Error(`${label} 不能为空`)
  if (value.length > limit) throw new Error(`${label} 数量过多`)
  return value.map((item) => positiveInteger(item, label))
}

export function objectOrEmpty(value, label) {
  if (value === undefined || value === null) return {}
  return plainObject(value, label)
}

export function allowedValue(value, allowed, label, fallback) {
  const text = optionalString(value, label, 80) ?? fallback
  if (!allowed.has(text)) throw new Error(`${label} 不支持`)
  return text
}

export function optionalPositiveInteger(value, label) {
  return value === undefined || value === null || value === '' ? undefined : positiveInteger(value, label)
}

export function nullablePositiveInteger(value, label) {
  return value === undefined || value === null || value === '' ? null : positiveInteger(value, label)
}

export function nullableImportItemId(value, label) {
  return value === undefined || value === null || value === '' || Number(value) <= 0 ? null : positiveInteger(value, label)
}

export function limitedSearchText(value, label = '搜索内容') {
  return optionalString(value, label, 500) ?? ''
}

export function validateLimitOffset(source, { defaultLimit = 80, maxLimit = 500, maxOffset = Number.MAX_SAFE_INTEGER } = {}) {
  return {
    limit: source.limit === undefined ? defaultLimit : boundedInteger(source.limit, '分页数量', 1, maxLimit, defaultLimit),
    offset: source.offset === undefined ? 0 : boundedInteger(source.offset, '分页偏移', 0, maxOffset, 0),
    cursor: optionalString(source.cursor, '分页游标', 2000),
  }
}

export function validateIdPayload(payload, field = 'id', label = 'ID') {
  const source = plainObject(payload)
  return { ...source, [field]: positiveInteger(source[field], label) }
}

export function validateGroupIdPayload(payload) {
  const source = plainObject(payload)
  return { ...source, groupId: nullablePositiveInteger(source.groupId, '素材库 ID') }
}

export function validateOfflineMutationMetadata(source) {
  return {
    ...(source.expectedRevision === undefined ? {} : { expectedRevision: positiveInteger(source.expectedRevision, '数据版本') }),
    ...(source.requestId === undefined ? {} : { requestId: optionalClientRequestId(source.requestId) }),
  }
}
