import {
  allowedValue,
  boundedInteger,
  limitedSearchText,
  nullablePositiveInteger,
  objectOrEmpty,
  optionalString,
  plainObject,
  stringArray,
  validateGroupIdPayload,
  validateIdPayload,
  validateLimitOffset,
} from './commandSchemaUtils.mjs'
import { validateCustomFieldQuery } from './customFieldCommandSchemas.mjs'

const APP_DATA_RESOURCES = new Set(['history', 'materials', 'memory', 'quotes', 'settings', 'tags'])
const MATERIAL_STATUS_FILTERS = new Set(['all', 'enabled', 'disabled', 'favorite', 'pinned'])
const MATERIAL_TYPE_FILTERS = new Set(['all', 'text', 'image', 'gallery', 'mixed', 'multiline'])
const MATERIAL_WEIGHT_FILTERS = new Set(['all', 'zero', 'positive', 'heavy'])
const MATERIAL_SORT_MODES = new Set(['updated_desc', 'created_desc', 'weight_desc', 'weight_asc', 'type_asc'])
const HISTORY_SORT_MODES = new Set(['newest', 'oldest', 'count_desc', 'length_desc'])

export function validateMaterialPage(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    searchTerm: limitedSearchText(source.searchTerm),
    statusFilter: allowedValue(source.statusFilter, MATERIAL_STATUS_FILTERS, '素材状态', 'all'),
    typeFilter: allowedValue(source.typeFilter, MATERIAL_TYPE_FILTERS, '素材类型', 'all'),
    weightFilter: allowedValue(source.weightFilter, MATERIAL_WEIGHT_FILTERS, '权重过滤', 'all'),
    tagFilter: optionalString(source.tagFilter, '标签过滤', 120) ?? '',
    sourceFilter: optionalString(source.sourceFilter, '来源过滤', 120) ?? '',
    createdWithinDays: source.createdWithinDays === undefined || source.createdWithinDays === null || source.createdWithinDays === ''
      ? undefined
      : boundedInteger(source.createdWithinDays, '素材时间范围', 1, 36_500),
    sortMode: allowedValue(source.sortMode, MATERIAL_SORT_MODES, '素材排序', 'created_desc'),
    ...validateCustomFieldQuery(source),
    ...validateLimitOffset(source, { defaultLimit: 120, maxLimit: 500 }),
  }
}

export function validateHistoryPage(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    selectedGroupId: nullablePositiveInteger(source.selectedGroupId, '当前素材库 ID'),
    groupFilter: optionalString(source.groupFilter, '历史素材库过滤', 40) ?? 'all',
    searchTerm: limitedSearchText(source.searchTerm),
    date: optionalString(source.date, '历史日期', 32) ?? '',
    beforeDate: optionalString(source.beforeDate, '历史分页日期', 32),
    favoriteOnly: source.favoriteOnly === true,
    sortMode: allowedValue(source.sortMode, HISTORY_SORT_MODES, '历史排序', 'newest'),
    ...validateLimitOffset(source, { defaultLimit: 80, maxLimit: 300 }),
  }
}

export function validateAppResources(payload) {
  const source = plainObject(payload)
  const resources = [...new Set(stringArray(source.resources, '应用资源', APP_DATA_RESOURCES.size))]
  if (!resources.length) throw new Error('应用资源不能为空')
  for (const resource of resources) {
    if (!APP_DATA_RESOURCES.has(resource)) throw new Error(`应用资源不支持：${resource}`)
  }
  const versionSource = objectOrEmpty(source.versions, '资源版本')
  const versions = Object.fromEntries(resources.flatMap((resource) => {
    const version = Number(versionSource[resource])
    return Number.isSafeInteger(version) && version >= 0 ? [[resource, version]] : []
  }))
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    resources,
    versions,
    includeMaterialPage: source.includeMaterialPage !== false,
    includeCatalog: source.includeCatalog !== false,
    includeDisplayFeedback: source.includeDisplayFeedback !== false,
    memorySummary: source.memorySummary === true,
    ...(source.materialQuery === undefined ? {} : { materialQuery: validateMaterialPage(source.materialQuery) }),
    ...(source.historyQuery === undefined ? {} : { historyQuery: validateHistoryPage(source.historyQuery) }),
  }
}

// 中文注释：素材分页始终按素材分页契约归一，避免服务端另一套默认页大小让冷启动比客户端实际分页多传素材；
// 历史查询只在客户端显式传入时归一，因为冷启动分支是「默认在前、入参在后」展开，补全默认值会覆盖掉按当前素材库过滤的条件。
function validateLoadAppData(payload) {
  const { deferResources, ...source } = validateGroupIdPayload(payload)
  return {
    ...source,
    materialQuery: validateMaterialPage(objectOrEmpty(source.materialQuery, '素材分页')),
    memorySummary: source.memorySummary === true,
    ...(source.historyQuery === undefined ? {} : { historyQuery: validateHistoryPage(source.historyQuery) }),
    ...(deferResources === true ? { deferResources: true } : {}),
  }
}

export const APP_RESOURCE_COMMAND_PAYLOAD_SCHEMAS = {
  clear_history: validateHistoryPage,
  load_app_data: validateLoadAppData,
  load_app_resources: validateAppResources,
  load_history: validateHistoryPage,
  load_history_detail: (payload) => validateIdPayload(payload, 'id', '历史 ID'),
  load_history_page: validateHistoryPage,
  load_history_result: (payload) => validateIdPayload(payload, 'id', '历史 ID'),
  load_material_page: validateMaterialPage,
}
