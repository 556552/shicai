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
import { normalizeRandomQuotaRules } from './randomQuotaRules.mjs'
import { normalizeCustomFieldFilters } from './customFields.mjs'

const OUTPUT_FORMATS = new Set(['lines', 'comma', 'space', 'tab', 'table', 'template'])
const MAX_GENERATION_RESULT_LENGTH = 5_000_000
const GENERATION_SOURCE_KINDS = new Set(['group', 'category', 'custom', 'smartView'])

function validateRandomRulePayload(payload) {
  const source = objectOrEmpty(payload, '随机规则')
  const count = boundedInteger(source.count, '生成数量', 1, MAX_GENERATION_COUNT, 1)
  const fairness = objectOrEmpty(source.fairness, 'fairness')
  return {
    ...source,
    count,
    allowRepeat: source.allowRepeat !== false,
    seed: optionalString(source.seed, '随机种子', 200) ?? '',
    filters: validateRandomFilters(source.filters),
    quotas: normalizeRandomQuotaRules(source.quotas, count, validateRandomFilters),
    fairness,
  }
}

function validateRandomFilters(value) {
  const filters = objectOrEmpty(value, 'filters')
  return {
    ...filters,
    tags: stringArray(filters.tags, '标签过滤', 100),
    itemTypes: stringArray(filters.itemTypes, '类型过滤', 20),
    groupIds: stringArray(filters.groupIds, '素材库过滤', 5000).map((item) => positiveInteger(item, '素材库 ID')).filter(Boolean),
    ...(filters.itemIds == null ? {} : { itemIds: [...new Set(positiveIntegerArray(filters.itemIds, '指定素材', 50_000))] }),
    customFields: normalizeCustomFieldFilters(filters.customFields),
  }
}

export function validateGenerationSourceOptions(source) {
  const options = {}
  if (source.version !== undefined) {
    if (source.version !== 2) throw new Error('生成范围版本不支持')
    options.version = 2
    options.contentScope = allowedValue(source.contentScope, new Set(['self', 'subtree']), '素材范围', 'self')
  }
  for (const key of ['includeDescendants', 'includeModules']) {
    if (source[key] !== undefined) options[key] = optionalBoolean(source[key], key)
  }
  if (source.itemSelection != null) {
    const selection = plainObject(source.itemSelection, '素材选择')
    const mode = allowedValue(selection.mode, new Set(['all', 'selected']), '素材选择模式', 'all')
    options.itemSelection = mode === 'selected'
      ? { mode, itemIds: [...new Set(positiveIntegerArray(selection.itemIds ?? [], '指定素材', 50_000))] } : { mode }
  }
  if (source.selectionPath != null) {
    const path = plainObject(source.selectionPath, '层级生成路径')
    const next = { categoryId: nullablePositiveInteger(path.categoryId, '分类 ID'), libraryId: positiveInteger(path.libraryId, '来源素材库 ID') }
    if (Object.hasOwn(path, 'libraryCategoryId')) next.libraryCategoryId = nullablePositiveInteger(path.libraryCategoryId, '抽库来源分类 ID')
    if (path.libraryIncludeDescendants !== undefined) next.libraryIncludeDescendants = optionalBoolean(path.libraryIncludeDescendants, '抽库包含子分类')
    if (path.libraryContentMode !== undefined) next.libraryContentMode = allowedValue(path.libraryContentMode, new Set(['direct', 'modules', 'mixed', 'all']), '抽库内容模式', 'modules')
    if (path.moduleId != null) next.moduleId = positiveInteger(path.moduleId, '来源模块 ID')
    if (path.version !== undefined) {
      if (path.version !== 2 || !Array.isArray(path.steps) || !path.steps.length) throw new Error('层级生成路径版本或步骤不正确')
      next.version = 2
      next.steps = path.steps.map((value) => {
        const step = plainObject(value, '生成路径步骤')
        const normalized = { groupId: positiveInteger(step.groupId, '步骤素材库 ID'), parentGroupId: nullablePositiveInteger(step.parentGroupId, '步骤父素材库 ID'),
          selection: allowedValue(step.selection, new Set(['manual', 'random']), '步骤选择方式', 'manual') }
        for (const key of ['candidateIds', 'drawnIds']) if (step[key] !== undefined) {
          const ids = positiveIntegerArray(step[key], key, key === 'drawnIds' ? MAX_GENERATION_COUNT : MAX_ARRAY_LENGTH)
          normalized[key] = key === 'drawnIds' ? ids : [...new Set(ids)]
        }
        for (const key of ['seed', 'poolHash', 'sourceSignature']) if (step[key] !== undefined) normalized[key] = optionalString(step[key], key, 200)
        if (step.count !== undefined) normalized.count = boundedInteger(step.count, '步骤抽取数量', 1, MAX_GENERATION_COUNT, 1)
        if (step.allowRepeat !== undefined) normalized.allowRepeat = optionalBoolean(step.allowRepeat, '步骤允许重复')
        return normalized
      })
      const seen = new Set()
      if (next.steps.some((step, position) => { const duplicate = seen.has(step.groupId); seen.add(step.groupId); return duplicate || step.parentGroupId !== (position ? next.steps[position - 1].groupId : null) })
        || next.steps[0].groupId !== next.libraryId || next.moduleId != null && next.steps.at(-1).groupId !== next.moduleId) throw new Error('生成路径步骤必须是连续且无循环的父子链')
    }
    for (const key of ['libraryCandidateIds', 'moduleCandidateIds', 'libraryDrawnIds', 'moduleDrawnIds']) {
      if (path[key] !== undefined) {
        const ids = positiveIntegerArray(path[key], key, key.includes('Drawn') ? MAX_GENERATION_COUNT : MAX_ARRAY_LENGTH)
        next[key] = key.includes('Drawn') ? ids : [...new Set(ids)]
      }
    }
    for (const prefix of ['library', 'module']) {
      if (path[`${prefix}AllowRepeat`] !== undefined) next[`${prefix}AllowRepeat`] = optionalBoolean(path[`${prefix}AllowRepeat`], '阶段允许重复')
      if (path[`${prefix}PoolHash`] !== undefined) next[`${prefix}PoolHash`] = optionalString(path[`${prefix}PoolHash`], '阶段候选摘要', 200)
      if (path[`${prefix}Selection`] !== undefined) next[`${prefix}Selection`] = allowedValue(path[`${prefix}Selection`], new Set(['random', 'manual']), '阶段选择方式', 'random')
      if (path[`${prefix}Seed`] !== undefined) next[`${prefix}Seed`] = optionalString(path[`${prefix}Seed`], '阶段种子', 200)
      if (path[`${prefix}Count`] !== undefined) next[`${prefix}Count`] = boundedInteger(path[`${prefix}Count`], '阶段抽取数量', 1, MAX_GENERATION_COUNT, 1)
      if (path[`${prefix}Mode`] !== undefined) next[`${prefix}Mode`] = allowedValue(path[`${prefix}Mode`], new Set(['random', 'manual']), '阶段模式', 'random')
    }
    options.selectionPath = next
  }
  return options
}

function validateGenerationSourceScope(value) {
  if (value === undefined || value === null) return null
  const source = objectOrEmpty(value, '生成范围')
  const kind = allowedValue(source.kind, GENERATION_SOURCE_KINDS, '生成范围类型', 'group')
  const options = validateGenerationSourceOptions(source)
  if (kind === 'group') {
    return {
      ...options,
      kind,
      categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID'),
      groupId: positiveInteger(source.groupId, '素材库 ID'),
    }
  }
  if (kind === 'category') {
    return { ...options, kind, categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID') }
  }
  if (kind === 'smartView') {
    return { ...options, kind, smartViewId: positiveInteger(source.smartViewId, '智能集合 ID') }
  }
  return {
    ...options,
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

function validateGenerateMaterialNodeSelection(payload) {
  const source = plainObject(payload)
  const scope = plainObject(source.source, '节点生成范围')
  const target = allowedValue(source.target, new Set(['category', 'library', 'module']), '节点类型', 'library')
  let normalizedSource
  if (scope.kind === 'categories') {
    if (target !== 'category') throw new Error('节点类型与生成范围不匹配')
    normalizedSource = { kind: 'categories', categoryIds: [...new Set(positiveIntegerArray(scope.categoryIds ?? [], '指定分类', MAX_ARRAY_LENGTH).map((id) => { if (id === undefined) throw new Error('分类 ID 不可为空'); return id }))] }
  } else if (scope.kind === 'selection') {
    const level = allowedValue(scope.target, new Set(['library', 'module']), '来源层级', 'library')
    if (target !== level) throw new Error('节点类型与生成范围不匹配')
    normalizedSource = { kind: 'selection', target: level, groupIds: [...new Set(positiveIntegerArray(scope.groupIds ?? [], '指定素材库', MAX_ARRAY_LENGTH).map((id) => { if (id === undefined) throw new Error('素材库 ID 不可为空'); return id }))] }
  } else {
    if ((target === 'library' && scope.kind !== 'category') || (target === 'module' && scope.kind !== 'library') || target === 'category') throw new Error('节点类型与生成范围不匹配')
    normalizedSource = scope.kind === 'category' ? {
      kind: 'category', categoryId: nullablePositiveInteger(scope.categoryId, '分类 ID'),
      includeDescendants: booleanValue(scope.includeDescendants, '包含子分类', true),
      contentMode: allowedValue(scope.contentMode, new Set(['direct', 'modules', 'mixed', 'all']), '素材库内容模式', 'modules'),
    } : { kind: 'library', groupId: positiveInteger(scope.groupId, '父素材库 ID') }
  }
  return {
    source: normalizedSource, target,
    ...(source.candidateIds === undefined ? {} : { candidateIds: [...new Set(positiveIntegerArray(source.candidateIds, '指定节点', MAX_ARRAY_LENGTH))] }),
    count: boundedInteger(source.count, '抽取数量', 1, MAX_GENERATION_COUNT, 1),
    seed: optionalString(source.seed, '随机种子', 200) ?? '',
    allowRepeat: booleanValue(source.allowRepeat, '允许重复', false),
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
    resultItemIds: positiveIntegerArray(source.resultItemIds ?? [], '结果素材列表', MAX_GENERATION_COUNT, 0),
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
    ruleSnapshot: source.ruleSnapshot == null ? source.ruleSnapshot : objectOrEmpty(source.ruleSnapshot, '随机规则快照'),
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
  generate_material_node_selection: validateGenerateMaterialNodeSelection,
  load_random_stats: validateRandomStatsPayload,
  save_generation_history: validateSaveGenerationHistory,
  save_preset: validateSavePreset,
  toggle_history_favorite: validateToggleHistoryFavorite,
}
