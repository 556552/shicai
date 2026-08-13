import {
  allowedValue,
  limitedSearchText,
  normalizedWeightValue,
  nullablePositiveInteger,
  objectOrEmpty,
  optionalBoolean,
  optionalString,
  plainObject,
  stringArray,
  validateIdPayload,
  validateLimitOffset,
} from './commandSchemaUtils.mjs'

const BACKGROUND_STATUS_FILTERS = new Set(['all', 'enabled', 'disabled'])
const BACKGROUND_MOTION_FILTERS = new Set(['all', 'still', 'slow', 'soft'])
const BACKGROUND_SORT_MODES = new Set(['updated_desc', 'created_desc', 'weight_desc', 'weight_asc', 'title_asc'])

function validateBackgroundPage(payload) {
  const source = plainObject(payload)
  const page = validateLimitOffset(source, { defaultLimit: 80, maxLimit: 200 })
  return {
    ...source,
    searchTerm: limitedSearchText(source.searchTerm),
    statusFilter: allowedValue(source.statusFilter, BACKGROUND_STATUS_FILTERS, '背景状态', 'all'),
    motionFilter: allowedValue(source.motionFilter, BACKGROUND_MOTION_FILTERS, '背景动效', 'all'),
    sortMode: allowedValue(source.sortMode, BACKGROUND_SORT_MODES, '背景排序', 'updated_desc'),
    ...page,
  }
}

function validatePickBackgroundAsset(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    seed: optionalString(source.seed, '随机种子', 200) ?? '',
    previousId: nullablePositiveInteger(source.previousId, '上一张背景 ID'),
  }
}

function validateUpdateBackgroundAsset(payload) {
  const source = validateIdPayload(payload, 'id', '背景图片 ID')
  return {
    ...source,
    title: optionalString(source.title, '背景标题', 120),
    enabled: optionalBoolean(source.enabled, '启用状态'),
    weight: source.weight === undefined ? undefined : normalizedWeightValue(source.weight),
    motionPreset: optionalString(source.motionPreset, '背景动效', 40),
    palette: source.palette === undefined ? undefined : objectOrEmpty(source.palette, '背景色板'),
    tags: source.tags === undefined ? undefined : stringArray(source.tags, '背景标签', 100),
  }
}

export const BACKGROUND_COMMAND_PAYLOAD_SCHEMAS = {
  delete_background_asset: (payload) => validateIdPayload(payload, 'id', '背景图片 ID'),
  list_background_assets: validateBackgroundPage,
  pick_background_asset: validatePickBackgroundAsset,
  update_background_asset: validateUpdateBackgroundAsset,
  upload_background_asset: plainObject,
}
