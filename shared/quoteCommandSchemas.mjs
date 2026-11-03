import {
  MAX_ARRAY_LENGTH,
  MAX_TAG_NAME_LENGTH,
  allowedValue,
  booleanValue,
  limitedSearchText,
  normalizedWeightValue,
  nullablePositiveInteger,
  objectOrEmpty,
  objectArray,
  optionalClientRequestId,
  optionalString,
  optionalText,
  plainObject,
  positiveInteger,
  positiveIntegerArray,
  requiredString,
  requiredText,
  stringArray,
  validateIdPayload,
  validateLimitOffset,
  validateOfflineMutationMetadata,
} from './commandSchemaUtils.mjs'

const QUOTE_SORT_MODES = new Set(['updated_desc', 'created_desc', 'weight_desc', 'weight_asc', 'pinned_first'])
const QUOTE_STATUS_FILTERS = new Set(['all', 'enabled', 'disabled', 'pinned'])
const QUOTE_SPOTLIGHT_MODES = new Set(['daily', 'random', 'fixed'])
const QUOTE_SPOTLIGHT_VISIBILITIES = new Set(['auto', 'compact', 'hidden'])
const QUOTE_EXPORT_FORMATS = new Set(['text', 'json'])
const QUOTE_TAG_PATTERN = /^[A-Za-z0-9_\-\u4e00-\u9fa5]{1,32}$/

function validateQuoteTags(value, label) {
  return [...new Set(stringArray(value, label, 100).map((tag) => {
    const normalized = tag.replace(/^#+/, '').trim().toLowerCase()
    if (normalized.length > MAX_TAG_NAME_LENGTH || !QUOTE_TAG_PATTERN.test(normalized)) {
      throw new Error(`${label}格式不正确`)
    }
    return normalized
  }))]
}

function validateQuoteItems(value) {
  return objectArray(value, '结构化语录', MAX_ARRAY_LENGTH).map((item, index) => ({
    value: requiredText(item.value, `语录 ${index + 1} 内容`),
    tags: validateQuoteTags(item.tags, `语录 ${index + 1} 标签`),
    enabled: booleanValue(item.enabled, `语录 ${index + 1} 启用状态`, true),
    weight: normalizedWeightValue(item.weight, `语录 ${index + 1} 权重`),
    pinned: booleanValue(item.pinned, `语录 ${index + 1} 置顶状态`, false),
  }))
}

function validateQuoteGroup(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    name: requiredString(source.name, '语录库名称', 80),
    materialGroupId: nullablePositiveInteger(source.materialGroupId, '当前素材库 ID'),
  }
}

function validateQuoteGroupWithId(payload) {
  const source = validateIdPayload(payload, 'id', '语录库 ID')
  return {
    ...source,
    name: source.name === undefined ? undefined : requiredString(source.name, '语录库名称', 80),
    materialGroupId: nullablePositiveInteger(source.materialGroupId, '当前素材库 ID'),
  }
}

function validateRenameQuoteGroup(payload) {
  const source = validateQuoteGroupWithId(payload)
  return {
    ...source,
    name: requiredString(source.name, '语录库名称', 80),
  }
}

function validateAddQuotes(payload) {
  const source = plainObject(payload)
  const rawText = optionalText(source.rawText, '语录内容') ?? ''
  const items = source.items === undefined ? [] : validateQuoteItems(source.items)
  if (!rawText.trim() && !items.length) throw new Error('语录内容不能为空')
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '语录库 ID'),
    rawText,
    items,
    autoDeduplicate: booleanValue(source.autoDeduplicate, '自动去重', true),
    materialGroupId: nullablePositiveInteger(source.materialGroupId, '当前素材库 ID'),
    requestId: optionalClientRequestId(source.requestId),
  }
}

function validateQuoteIdPayload(payload) {
  const source = validateIdPayload(payload, 'id', '语录 ID')
  return {
    ...source,
    materialGroupId: nullablePositiveInteger(source.materialGroupId, '当前素材库 ID'),
  }
}

function validateDeleteQuote(payload) {
  const source = validateQuoteIdPayload(payload)
  return {
    ...source,
    ...validateOfflineMutationMetadata(source),
  }
}

function validateExportQuoteGroup(payload) {
  const source = validateIdPayload(payload, 'groupId', '语录库 ID')
  return {
    ...source,
    format: allowedValue(source.format, QUOTE_EXPORT_FORMATS, '语录导出格式', 'text'),
  }
}

function validateUpdateQuote(payload) {
  const source = validateQuoteIdPayload(payload)
  return {
    ...source,
    value: requiredText(source.value, '语录内容'),
    enabled: booleanValue(source.enabled, '启用状态', true),
    weight: normalizedWeightValue(source.weight),
    pinned: booleanValue(source.pinned, '置顶状态', false),
    ...(source.tags === undefined ? {} : { tags: validateQuoteTags(source.tags, '语录标签') }),
    ...validateOfflineMutationMetadata(source),
  }
}

function validateQuotePage(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '语录库 ID'),
    searchTerm: limitedSearchText(source.searchTerm),
    statusFilter: allowedValue(source.statusFilter, QUOTE_STATUS_FILTERS, '语录状态', 'all'),
    tagFilter: optionalString(source.tagFilter, '语录标签', MAX_TAG_NAME_LENGTH) ?? '',
    sortMode: allowedValue(source.sortMode, QUOTE_SORT_MODES, '语录排序', 'created_desc'),
    ...validateLimitOffset(source, { defaultLimit: 120, maxLimit: 2_000 }),
  }
}

function validatePickQuoteSpotlight(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '语录库 ID'),
    mode: allowedValue(source.mode, QUOTE_SPOTLIGHT_MODES, '语录展示方式', 'daily'),
    dayKey: optionalString(source.dayKey, '语录日期', 10) ?? '',
    recentIds: positiveIntegerArray(source.recentIds ?? [], '最近语录列表', 20, 0),
    fixedQuoteId: nullablePositiveInteger(source.fixedQuoteId, '固定语录 ID'),
  }
}

function validateQuoteSpotlightPreference(payload) {
  const source = plainObject(payload)
  const preference = objectOrEmpty(source.preference, '语录展示偏好')
  return {
    ...source,
    preference: {
      mode: allowedValue(preference.mode, QUOTE_SPOTLIGHT_MODES, '语录展示方式', 'daily'),
      visibility: allowedValue(preference.visibility, QUOTE_SPOTLIGHT_VISIBILITIES, '语录显示密度', 'auto'),
      selectedGroupId: nullablePositiveInteger(preference.selectedGroupId, '语录库 ID'),
      fixedQuoteId: nullablePositiveInteger(preference.fixedQuoteId, '固定语录 ID'),
      updatedAt: optionalString(preference.updatedAt, '偏好更新时间', 40) ?? '',
    },
  }
}

export const QUOTE_COMMAND_PAYLOAD_SCHEMAS = {
  add_quotes: validateAddQuotes,
  create_quote_group: validateQuoteGroup,
  delete_quote: validateDeleteQuote,
  delete_quote_group: validateQuoteGroupWithId,
  export_quote_group: validateExportQuoteGroup,
  load_quote_page: validateQuotePage,
  pick_quote_spotlight: validatePickQuoteSpotlight,
  record_quote_click: (payload) => validateIdPayload(payload, 'id', '语录 ID'),
  rename_quote_group: validateRenameQuoteGroup,
  save_quote_spotlight_preference: validateQuoteSpotlightPreference,
  update_quote: validateUpdateQuote,
}
