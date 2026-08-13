import {
  MAX_TAG_GROUP_LENGTH,
  MAX_TAG_NAME_LENGTH,
  allowedValue,
  booleanValue,
  boundedInteger,
  emptyPayload,
  nullablePositiveInteger,
  optionalString,
  optionalText,
  plainObject,
  requiredString,
  stringArray,
  validateGroupIdPayload,
  validateIdPayload,
} from './commandSchemaUtils.mjs'

const TAG_CENTER_SOURCES = new Set(['all', 'material', 'quote', 'mixed', 'unused'])
const AUTO_TAG_SOURCES = new Set(['all', 'material', 'quote'])
const AUTO_TAG_MATCH_MODES = new Set(['contains', 'starts_with', 'ends_with', 'equals', 'tagless'])

function validateTagCenter(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    limit: boundedInteger(source.limit, '标签数量', 1, 500, 100),
    searchTerm: optionalString(source.searchTerm, '标签搜索', 120) ?? '',
    source: allowedValue(source.source, TAG_CENTER_SOURCES, '标签来源', 'all'),
  }
}

function validateTagNamePayload(payload, label = '标签') {
  const source = plainObject(payload)
  return {
    ...source,
    name: requiredString(source.name, label, MAX_TAG_NAME_LENGTH),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateRenameTag(payload) {
  const source = validateTagNamePayload(payload)
  return {
    ...source,
    newName: requiredString(source.newName, '新标签', MAX_TAG_NAME_LENGTH),
  }
}

function validateMergeTags(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    sourceName: requiredString(source.sourceName, '来源标签', MAX_TAG_NAME_LENGTH),
    targetName: requiredString(source.targetName, '目标标签', MAX_TAG_NAME_LENGTH),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateUpdateTagMeta(payload) {
  const source = validateTagNamePayload(payload)
  return {
    ...source,
    color: optionalString(source.color, '标签颜色', 40) ?? null,
    groupName: optionalString(source.groupName, '标签分组', MAX_TAG_GROUP_LENGTH) ?? null,
  }
}

function validateAutoTagRule(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    id: nullablePositiveInteger(source.id, '自动标签规则 ID'),
    name: requiredString(source.name, '规则名称', 120),
    sourceType: allowedValue(source.sourceType, AUTO_TAG_SOURCES, '规则来源', 'all'),
    matchMode: allowedValue(source.matchMode, AUTO_TAG_MATCH_MODES, '匹配方式', 'contains'),
    pattern: optionalText(source.pattern, '匹配内容', 1000) ?? '',
    targetTags: stringArray(source.targetTags, '目标标签', 100),
    enabled: booleanValue(source.enabled, '启用状态', true),
    priority: boundedInteger(source.priority, '规则优先级', 0, 1_000_000, 100),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateAutoTagRuleMutation(payload) {
  const source = validateIdPayload(payload, 'id', '自动标签规则 ID')
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateTagSuggestions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    searchTerm: optionalString(source.searchTerm, '标签搜索', 120) ?? '',
    limit: boundedInteger(source.limit, '标签建议数量', 1, 200, 40),
  }
}

export const TAG_COMMAND_PAYLOAD_SCHEMAS = {
  apply_auto_tag_rules: validateGroupIdPayload,
  cleanup_unused_tags: validateGroupIdPayload,
  delete_auto_tag_rule: validateAutoTagRuleMutation,
  delete_tag: validateTagNamePayload,
  list_auto_tag_rules: emptyPayload,
  load_tag_center: validateTagCenter,
  load_tag_suggestions: validateTagSuggestions,
  merge_tags: validateMergeTags,
  rename_tag: validateRenameTag,
  save_auto_tag_rule: validateAutoTagRule,
  update_tag_meta: validateUpdateTagMeta,
}
