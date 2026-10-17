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
import {
  normalizeSpiderVerseEffectBeat,
  normalizeSpiderVerseEffectScene,
} from './spiderVerseEffectBinding.mjs'

const BACKGROUND_STATUS_FILTERS = new Set(['all', 'enabled', 'disabled'])
const BACKGROUND_MOTION_FILTERS = new Set(['all', 'still', 'slow', 'soft'])
const BACKGROUND_EFFECT_FILTERS = new Set(['all', 'bound', 'unbound'])
const BACKGROUND_SORT_MODES = new Set(['updated_desc', 'created_desc', 'weight_desc', 'weight_asc', 'title_asc'])

function validateBackgroundPage(payload) {
  const source = plainObject(payload)
  const page = validateLimitOffset(source, { defaultLimit: 80, maxLimit: 200 })
  return {
    ...source,
    searchTerm: limitedSearchText(source.searchTerm),
    statusFilter: allowedValue(source.statusFilter, BACKGROUND_STATUS_FILTERS, '背景状态', 'all'),
    motionFilter: allowedValue(source.motionFilter, BACKGROUND_MOTION_FILTERS, '背景动效', 'all'),
    effectFilter: allowedValue(source.effectFilter, BACKGROUND_EFFECT_FILTERS, '特效绑定', 'all'),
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
  const next = {
    ...source,
    title: optionalString(source.title, '背景标题', 120),
    enabled: optionalBoolean(source.enabled, '启用状态'),
    weight: source.weight === undefined ? undefined : normalizedWeightValue(source.weight),
    motionPreset: optionalString(source.motionPreset, '背景动效', 40),
    palette: source.palette === undefined ? undefined : objectOrEmpty(source.palette, '背景色板'),
    tags: source.tags === undefined ? undefined : stringArray(source.tags, '背景标签', 100),
  }
  // 校验器会给未出现的键补 undefined；effectBeat 必须按「调用方有没有传」决定，
  // 否则改标题也会把特效绑定清掉。
  if (Object.hasOwn(source, 'effectBeat')) {
    next.effectBeat = normalizeSpiderVerseEffectBeat(source.effectBeat)
    next.effectScene = Object.hasOwn(source, 'effectScene')
      ? normalizeSpiderVerseEffectScene(source.effectScene)
      : undefined
  }
  return next
}

export const BACKGROUND_COMMAND_PAYLOAD_SCHEMAS = {
  delete_background_asset: (payload) => validateIdPayload(payload, 'id', '背景图片 ID'),
  get_background_asset: (payload) => {
    const source = plainObject(payload)
    const id = Number(source.id)
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('背景图片 ID 必须是正整数')
    return { ...source, id }
  },
  list_background_assets: validateBackgroundPage,
  pick_background_asset: validatePickBackgroundAsset,
  update_background_asset: validateUpdateBackgroundAsset,
  upload_background_asset: plainObject,
}
