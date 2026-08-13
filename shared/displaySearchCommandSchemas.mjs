import {
  allowedValue,
  boundedInteger,
  emptyPayload,
  limitedSearchText,
  objectArray,
  objectOrEmpty,
  optionalNumber,
  plainObject,
  requiredString,
  stringArray,
} from './commandSchemaUtils.mjs'

const DISPLAY_EVENT_TYPES = new Set(['copy', 'feedback', 'expand', 'low_quality'])
const GLOBAL_SEARCH_MODES = new Set(['auto', 'lexical', 'semantic', 'hybrid'])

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

function validateGlobalSearch(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    query: limitedSearchText(source.query, '全局搜索内容'),
    limit: boundedInteger(source.limit, '搜索数量', 1, 50, 8),
    mode: allowedValue(source.mode, GLOBAL_SEARCH_MODES, '搜索模式', 'auto'),
  }
}

export const DISPLAY_SEARCH_COMMAND_PAYLOAD_SCHEMAS = {
  global_search: validateGlobalSearch,
  load_search_index_status: emptyPayload,
  rebuild_search_index: emptyPayload,
  record_display_observation: validateDisplayObservation,
}
