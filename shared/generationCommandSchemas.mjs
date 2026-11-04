import {
  MAX_ARRAY_LENGTH,
  MAX_GENERATION_COUNT,
  allowedValue,
  booleanValue,
  boundedInteger,
  nullablePositiveInteger,
  objectOrEmpty,
  optionalBoolean,
  optionalString,
  optionalText,
  plainObject,
  positiveInteger,
  positiveIntegerArray,
  requiredString,
  requiredText,
  stringArray,
  validateGroupIdPayload,
  validateIdPayload,
  validateOfflineMutationMetadata,
} from './commandSchemaUtils.mjs'
import { validateEphemeralRandomCandidates } from './randomCommandSchemas.mjs'
import { normalizeCustomFieldFilters } from './customFields.mjs'

const OUTPUT_FORMATS = new Set(['lines', 'comma', 'space', 'tab', 'table', 'template'])
const MAX_GENERATION_RESULT_LENGTH = 5_000_000
const GENERATION_SOURCE_KINDS = new Set(['group', 'category', 'custom', 'smartView'])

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
      groupIds: stringArray(filters.groupIds, '素材库过滤', 5000).map((item) => positiveInteger(item, '素材库 ID')).filter(Boolean),
      customFields: normalizeCustomFieldFilters(filters.customFields),
    },
    fairness,
  }
}

function validateGenerationSourceScope(value) {
  if (value === undefined || value === null) return null
  const source = objectOrEmpty(value, '生成范围')
  const kind = allowedValue(source.kind, GENERATION_SOURCE_KINDS, '生成范围类型', 'group')
  if (kind === 'group') {
    return {
      kind,
      categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID'),
      groupId: positiveInteger(source.groupId, '素材库 ID'),
    }
  }
  if (kind === 'category') {
    return { kind, categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID') }
  }
  if (kind === 'smartView') {
    return { kind, smartViewId: positiveInteger(source.smartViewId, '智能集合 ID') }
  }
  return {
    kind,
    groupIds: [...new Set(positiveIntegerArray(source.groupIds ?? [], '自定义素材库列表', 5000))],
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
    groupIds: stringArray(source.groupIds, '素材库列表', 5000).map((item) => positiveInteger(item, '素材库 ID')).filter(Boolean),
    source: validateGenerationSourceScope(source.source),
    recentHistoryLimit: source.recentHistoryLimit === undefined
      ? undefined
      : boundedInteger(source.recentHistoryLimit, '近期排除数量', 0, 50, 0),
    candidates: validateEphemeralRandomCandidates(source.candidates),
    includeResultAssets: optionalBoolean(source.includeResultAssets, '包含结果附件'),
    compact: booleanValue(source.compact, '紧凑随机响应', false),
    rule: validateRandomRulePayload(source.rule),
    previous: {
      ...previous,
      selectedItemIds: stringArray(previous.selectedItemIds, '历史素材', MAX_ARRAY_LENGTH),
      selectedUniqueKeys: stringArray(previous.selectedUniqueKeys, '历史唯一键', MAX_ARRAY_LENGTH),
    },
  }
}

function validateSaveGenerationHistory(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    sourceLabel: optionalString(source.sourceLabel, '历史来源', 120),
    resultName: optionalString(source.resultName, '结果名称', 120),
    resultSet: optionalBoolean(source.resultSet, '结果集状态'),
    favorite: optionalBoolean(source.favorite, '收藏状态'),
    countRequested: boundedInteger(source.countRequested, '生成数量', 1, MAX_GENERATION_COUNT, 1),
    allowRepeat: booleanValue(source.allowRepeat, '允许重复', true),
    outputFormat: allowedValue(source.outputFormat, OUTPUT_FORMATS, '输出格式', 'lines'),
    includeIndex: booleanValue(source.includeIndex, '包含序号', false),
    result: requiredText(source.result, '生成结果', MAX_GENERATION_RESULT_LENGTH),
    resultItemIds: positiveIntegerArray(source.resultItemIds ?? [], '结果素材列表', MAX_ARRAY_LENGTH, 0),
    resultMeta: source.resultMeta == null ? source.resultMeta : objectOrEmpty(source.resultMeta, '结果媒体元信息'),
    ruleSnapshot: source.ruleSnapshot == null ? source.ruleSnapshot : objectOrEmpty(source.ruleSnapshot, '随机规则快照'),
  }
}

function validateSavePreset(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    name: requiredString(source.name, '预设名称', 80),
    countRequested: boundedInteger(source.countRequested ?? source.count, '生成数量', 1, MAX_GENERATION_COUNT, 1),
    allowRepeat: booleanValue(source.allowRepeat, '允许重复', true),
    outputFormat: allowedValue(source.outputFormat, OUTPUT_FORMATS, '输出格式', 'lines'),
    outputTemplate: optionalText(source.outputTemplate, '输出模板', 5000) ?? '',
    includeIndex: booleanValue(source.includeIndex, '包含序号', false),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    sourceScope: validateGenerationSourceScope(source.sourceScope),
  }
}

function validateHistoryMutation(payload) {
  const source = validateIdPayload(payload, 'id', '历史 ID')
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validatePresetMutation(payload) {
  const source = validateIdPayload(payload, 'id', '预设 ID')
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateToggleHistoryFavorite(payload) {
  const source = validateHistoryMutation(payload)
  return {
    ...source,
    favorite: booleanValue(source.favorite, '收藏状态', false),
    ...validateOfflineMutationMetadata(source),
  }
}

function validateRandomStatsPayload(payload) {
  const source = validateGroupIdPayload(payload)
  // 中文注释：候选公平统计与展示页分开读取；上限覆盖常规五万项候选池，禁止无界 ID 请求。
  if (source.itemIds === undefined) return source
  const itemIds = positiveIntegerArray(source.itemIds, '素材 ID', 50_000)
  if (source.itemIds.some((value) => !['number', 'string'].includes(typeof value) || !Number.isSafeInteger(Number(value)))) {
    throw new Error('素材 ID 必须是安全整数')
  }
  return { ...source, itemIds: [...new Set(itemIds)] }
}

export const GENERATION_COMMAND_PAYLOAD_SCHEMAS = {
  clear_random_stats: validateGroupIdPayload,
  delete_history: validateHistoryMutation,
  delete_preset: validatePresetMutation,
  generate_random_selection: validateGenerateRandomSelection,
  load_random_stats: validateRandomStatsPayload,
  save_generation_history: validateSaveGenerationHistory,
  save_preset: validateSavePreset,
  toggle_history_favorite: validateToggleHistoryFavorite,
}
