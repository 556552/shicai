import { normalizeRandomQuotaRules } from '../../shared/randomQuotaRules.mjs'
import { materialCustomFieldValue, normalizeCustomFieldFilters } from '../../shared/customFields.mjs'
import { MAX_GENERATION_COUNT } from '../../shared/commandSchemaUtils.mjs'
import { optionalLabel } from '../utils/names.mjs'
import { safeNumber } from '../utils/numbers.mjs'
import { allowedValue, objectOrEmpty } from '../utils/validation.mjs'
import { MAX_RANDOM_WEIGHT, normalizedWeight } from './backup-data-helpers.mjs'

export function materialRandomCandidates(items, schemas = new Map(), options = {}) {
  return items.map((item) => {
    const schema = schemas.get(Number(item.groupId))
    const formulaFields = (schema?.fields ?? []).filter((field) => field.type === 'formula')
    const customFields = formulaFields.length ? { ...(item.customFields ?? {}) } : (item.customFields ?? {})
    for (const field of formulaFields) {
      customFields[field.id] = materialCustomFieldValue(item, field, schema)
    }
    return {
    id: item.id,
    groupId: item.groupId,
    value: item.value,
    weight: item.weight,
    enabled: item.enabled,
    uniqueKey: item.contentHash || `${item.groupId}:id:${item.id}`,
    tags: Array.isArray(item.tags) ? item.tags : [],
    itemType: item.itemType,
      customFields,
      item: options.includeItem === false ? undefined : item,
  }})
}

export function normalizeRandomRulePayload(rule = {}) {
  const source = objectOrEmpty(rule)
  const groupRatios = {}
  const ratioSource = objectOrEmpty(source.groupRatios)
  if (Object.keys(ratioSource).length) {
    for (const [groupId, ratio] of Object.entries(ratioSource)) {
      const id = Number(groupId)
      if (Number.isFinite(id) && id > 0) groupRatios[id] = normalizedWeight(ratio)
    }
  }

  return {
    count: Math.min(MAX_GENERATION_COUNT, Math.max(1, Math.floor(safeNumber(source.count) ?? 1))),
    allowRepeat: Boolean(source.allowRepeat),
    seed: optionalLabel(source.seed) ?? undefined,
    weightMode: allowedValue(source.weightMode, ['item', 'groupRatio', 'equal'], 'item'),
    groupRatios,
    filters: normalizeRandomFiltersPayload(source.filters),
    quotas: normalizeRandomQuotaRules(source.quotas, Math.min(MAX_GENERATION_COUNT, Math.max(1, Math.floor(safeNumber(source.count) ?? 1))), normalizeRandomFiltersPayload),
    excludePrevious: Boolean(source.excludePrevious),
    excludeScope: allowedValue(source.excludeScope, ['itemId', 'uniqueKey', 'both'], 'itemId'),
    fairness: normalizeRandomFairnessPayload(source.fairness),
    engine: 'server',
  }
}

function normalizeRandomFiltersPayload(filters = {}) {
  const source = objectOrEmpty(filters)
  const textList = (value) => Array.isArray(value)
    ? [...new Set(value.map((item) => optionalLabel(item)?.replace(/^#+/, '').toLowerCase()).filter(Boolean))]
    : []
  const groupIds = Array.isArray(source.groupIds)
    ? [...new Set(source.groupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
    : []
  return {
    tags: textList(source.tags),
    itemTypes: textList(source.itemTypes),
    groupIds,
    itemIds: source.itemIds == null ? null : [...new Set((Array.isArray(source.itemIds) ? source.itemIds : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))],
    tagMatch: source.tagMatch === 'all' ? 'all' : 'any',
    customFields: normalizeCustomFieldFilters(source.customFields),
  }
}

function normalizeRandomFairnessPayload(fairness = {}) {
  const source = objectOrEmpty(fairness)
  const mode = allowedValue(source.mode, ['off', 'cooldown', 'decay', 'pity', 'balanced'], 'off')
  return {
    enabled: Boolean(source.enabled && mode !== 'off'),
    mode,
    cooldownRounds: Math.max(0, Math.floor(safeNumber(source.cooldownRounds) ?? 1)),
    recentPenalty: Math.min(0.95, Math.max(0, safeNumber(source.recentPenalty) ?? 0.5)),
    longMissedBoost: Math.max(0, safeNumber(source.longMissedBoost) ?? 0.2),
    maxBoost: Math.min(MAX_RANDOM_WEIGHT, Math.max(1, safeNumber(source.maxBoost) ?? 3)),
    pityAfterMisses: Math.max(1, Math.floor(safeNumber(source.pityAfterMisses) ?? 8)),
  }
}

export function normalizeRandomPreviousPayload(previous = {}) {
  const source = objectOrEmpty(previous)
  return {
    selectedItemIds: Array.isArray(source.selectedItemIds) ? source.selectedItemIds : [],
    selectedUniqueKeys: Array.isArray(source.selectedUniqueKeys) ? source.selectedUniqueKeys : [],
  }
}
