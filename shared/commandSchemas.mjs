import {
  MAX_ARRAY_LENGTH,
  MAX_COMPLEX_MATERIAL_ITEMS,
  MAX_GENERATION_COUNT,
  MAX_IMAGE_BASE64_LENGTH,
  MAX_IMAGES_PER_MATERIAL,
  MAX_IMAGE_UPLOADS_PER_REQUEST,
  MAX_SOURCE_ARTIFACT_JSON_LENGTH,
  MAX_TAG_GROUP_LENGTH,
  MAX_TAG_NAME_LENGTH,
  MAX_TEXT_LENGTH,
  MAX_THUMBNAIL_BASE64_LENGTH,
  allowedValue,
  booleanValue,
  boundedInteger,
  emptyPayload,
  limitedSearchText,
  normalizedWeightValue,
  nullableImportItemId,
  nullablePositiveInteger,
  objectArray,
  objectOrEmpty,
  optionalBoolean,
  optionalClientRequestId,
  optionalNumber,
  optionalString,
  optionalText,
  plainObject,
  positiveInteger,
  positiveIntegerArray,
  requiredString,
  requiredText,
  stringArray,
  validateLimitOffset,
} from './commandSchemaUtils.mjs'
import {
  validateCreateMaterialCategory,
  validateDeleteMaterialCategory,
  validateMoveMaterialCategory,
  validateRenameMaterialCategory,
} from './materialCategoryCommandSchemas.mjs'
import { AUTOMATION_COMMAND_PAYLOAD_SCHEMAS } from './automationCommandSchemas.mjs'
import { BACKUP_COMMAND_PAYLOAD_SCHEMAS } from './backupCommandSchemas.mjs'
import { NOTIFICATION_COMMAND_PAYLOAD_SCHEMAS } from './notificationCommandSchemas.mjs'
import { RELEASE_COMMAND_PAYLOAD_SCHEMAS } from './releaseCommandSchemas.mjs'
import { SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS } from './smartViewCommandSchemas.mjs'
import { validateEphemeralRandomCandidates } from './randomCommandSchemas.mjs'
import { normalizeCustomFieldFilters } from './customFields.mjs'
import { CUSTOM_FIELD_COMMAND_PAYLOAD_SCHEMAS } from './customFieldCommandSchemas.mjs'
import { SYNC_CONFLICT_COMMAND_PAYLOAD_SCHEMAS } from './syncConflictCommandSchemas.mjs'
import { READING_COMMAND_PAYLOAD_SCHEMAS } from './readingCommandSchemas.mjs'
import { SOURCE_COMMAND_PAYLOAD_SCHEMAS } from './sourceCommandSchemas.mjs'
import { LEARNING_COMMAND_PAYLOAD_SCHEMAS } from './learningCommandSchemas.mjs'
import { FEEDBACK_COMMAND_PAYLOAD_SCHEMAS } from './feedbackCommandSchemas.mjs'
import { MATERIAL_RELATION_COMMAND_PAYLOAD_SCHEMAS } from './materialRelationCommandSchemas.mjs'
import { WORKFLOW_COMMAND_PAYLOAD_SCHEMAS } from './workflowCommandSchemas.mjs'
import { validateAppResources, validateHistoryPage, validateMaterialPage } from './appResourceCommandSchemas.mjs'
const DISPLAY_EVENT_TYPES = new Set(['copy', 'feedback', 'expand', 'low_quality'])
const IMPORT_SESSION_STATUSES = new Set(['pending', 'preparing', 'queued', 'running', 'paused', 'completed', 'failed', 'cancelled', 'rolled_back'])
const IMPORT_ITEM_STATUSES = new Set(['draft', 'rendered', 'compressed', 'uploaded', 'saved', 'skipped', 'failed', 'rolled_back'])
const BACKGROUND_STATUS_FILTERS = new Set(['all', 'enabled', 'disabled'])
const BACKGROUND_MOTION_FILTERS = new Set(['all', 'still', 'slow', 'soft'])
const BACKGROUND_SORT_MODES = new Set(['updated_desc', 'created_desc', 'weight_desc', 'weight_asc', 'title_asc'])
const QUOTE_SORT_MODES = new Set(['updated_desc', 'created_desc', 'weight_desc', 'weight_asc', 'pinned_first'])
const QUOTE_STATUS_FILTERS = new Set(['all', 'enabled', 'disabled', 'pinned'])
const QUOTE_SPOTLIGHT_MODES = new Set(['daily', 'random', 'fixed'])
const QUOTE_SPOTLIGHT_VISIBILITIES = new Set(['auto', 'compact', 'hidden'])
const OUTPUT_FORMATS = new Set(['lines', 'comma', 'space', 'tab', 'table', 'template'])
const MAX_GENERATION_RESULT_LENGTH = 5_000_000
const MEMORY_REVIEW_STATUSES = new Set(['pending', 'reviewed', 'skipped', 'postponed'])
const MEMORY_RATINGS = new Set(['again', 'hard', 'good', 'easy'])
const MEMORY_LEECH_ACTIONS = new Set(['postpone', 'reset'])
const MEMORY_SNAPSHOT_STRATEGIES = new Set(['keep', 'update'])
const CONFIG_TEMPLATE_TYPES = new Set(['scene', 'random', 'display', 'import', 'learning'])
const ACCESS_SESSION_REVOKE_MODES = new Set(['others', 'session'])
const GLOBAL_SEARCH_MODES = new Set(['auto', 'lexical', 'semantic', 'hybrid'])
const TAG_CENTER_SOURCES = new Set(['all', 'material', 'quote', 'mixed', 'unused'])
const AUTO_TAG_SOURCES = new Set(['all', 'material', 'quote'])
const AUTO_TAG_MATCH_MODES = new Set(['contains', 'starts_with', 'ends_with', 'equals', 'tagless'])
const DB_DRIVERS = new Set(['sqlite', 'mysql'])
const GENERATION_SOURCE_KINDS = new Set(['group', 'category', 'custom', 'smartView'])
const WEBHOOK_DELIVERY_STATUSES = new Set(['pending', 'processing', 'retry', 'delivered', 'dead_letter'])
const PRODUCT_ANALYTICS_EVENTS = new Set([
  'client_error',
  'generation_copied',
  'generation_reviewed',
  'generation_shared',
  'import_closed',
  'import_opened',
  'import_stage',
  'scene_template_applied',
  'workflow_installed',
  'workflow_launcher_opened',
  'workflow_undo',
])
const PRODUCT_ANALYTICS_IMPORT_STEPS = new Set(['opened', 'reading', 'parsing', 'preview', 'saving', 'queued', 'completed'])
const PRODUCT_ANALYTICS_OUTCOMES = new Set(['abandoned', 'completed', 'copied_fallback', 'error', 'ok', 'shared'])
const OBJECT_VERSION_TARGET_TYPES = new Set([
  'all',
  'material_item',
  'material_group',
  'quote_item',
  'auto_tag_rule',
  'display_config',
  'config_template',
  'automation_task',
])

function validateGroupIdPayload(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateIdPayload(payload, field = 'id', label = 'ID') {
  const source = plainObject(payload)
  return {
    ...source,
    [field]: positiveInteger(source[field], label),
  }
}

function validateOfflineMutationMetadata(source) {
  return {
    ...(source.expectedRevision === undefined
      ? {}
      : { expectedRevision: positiveInteger(source.expectedRevision, '数据版本') }),
    ...(source.requestId === undefined
      ? {}
      : { requestId: optionalClientRequestId(source.requestId) }),
  }
}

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
    compact: booleanValue(source.compact, '紧凑随机响应', false),
    rule: validateRandomRulePayload(source.rule),
    previous: {
      ...previous,
      selectedItemIds: stringArray(previous.selectedItemIds, '历史素材', MAX_ARRAY_LENGTH),
      selectedUniqueKeys: stringArray(previous.selectedUniqueKeys, '历史唯一键', MAX_ARRAY_LENGTH),
    },
  }
}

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

function validateCreateImportSession(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    sessionKey: requiredString(source.sessionKey, '导入会话', 120),
    targetGroupId: positiveInteger(source.targetGroupId, '目标素材库'),
    status: allowedValue(source.status, IMPORT_SESSION_STATUSES, '导入状态', 'pending'),
    sourceType: requiredString(source.sourceType ?? 'document', '导入来源', 24),
    sourceFileName: requiredString(source.sourceFileName, '导入文件名', 240),
    sourceFileSize: boundedInteger(source.sourceFileSize, '导入文件大小', 0, Number.MAX_SAFE_INTEGER, 0),
    totalCount: boundedInteger(source.totalCount, '导入条数', 0, MAX_ARRAY_LENGTH, 0),
    estimatedBytes: boundedInteger(source.estimatedBytes, '预计空间', 0, Number.MAX_SAFE_INTEGER, 0),
    config: objectOrEmpty(source.config, '导入配置'),
    targetPolicy: objectOrEmpty(source.targetPolicy, '导入目标策略'),
    checkpoint: objectOrEmpty(source.checkpoint, '导入断点'),
  }
}

function validateUpdateImportSession(payload) {
  const source = plainObject(payload)
  const preparationStatuses = new Set(['pending', 'preparing', 'failed', 'cancelled'])
  const status = source.status === undefined
    ? undefined
    : allowedValue(source.status, IMPORT_SESSION_STATUSES, '导入状态', 'pending')
  if (status !== undefined && !preparationStatuses.has(status)) {
    throw new Error('导入准备接口只能更新准备中、失败或取消状态')
  }
  return {
    ...source,
    sessionId: positiveInteger(source.sessionId, '导入会话 ID'),
    status,
    preparedCount: source.preparedCount === undefined ? undefined : boundedInteger(source.preparedCount, '准备数量', 0, MAX_ARRAY_LENGTH, 0),
    uploadedCount: source.uploadedCount === undefined ? undefined : boundedInteger(source.uploadedCount, '上传数量', 0, MAX_ARRAY_LENGTH, 0),
    savedCount: source.savedCount === undefined ? undefined : boundedInteger(source.savedCount, '保存数量', 0, MAX_ARRAY_LENGTH, 0),
    skippedCount: source.skippedCount === undefined ? undefined : boundedInteger(source.skippedCount, '跳过数量', 0, MAX_ARRAY_LENGTH, 0),
    failedCount: source.failedCount === undefined ? undefined : boundedInteger(source.failedCount, '失败数量', 0, MAX_ARRAY_LENGTH, 0),
    checkpoint: source.checkpoint === undefined ? undefined : objectOrEmpty(source.checkpoint, '导入断点'),
    errorMessage: optionalString(source.errorMessage, '导入错误', 2000),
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

function validateMaterialVersions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    targetType: requiredString(source.targetType ?? 'material_item', '版本目标类型', 40),
    targetId: positiveInteger(source.targetId, '版本目标 ID'),
    limit: boundedInteger(source.limit, '版本数量', 1, 80, 30),
  }
}

function validateObjectVersions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    targetType: allowedValue(source.targetType, OBJECT_VERSION_TARGET_TYPES, '版本目标类型', 'all'),
    targetKey: optionalString(source.targetKey, '版本目标键', 160) ?? '',
    searchTerm: limitedSearchText(source.searchTerm),
    limit: boundedInteger(source.limit, '版本数量', 1, 300, 160),
  }
}

function validateRestoreObjectVersion(payload) {
  const source = validateIdPayload(payload, 'versionId', '版本记录 ID')
  return { ...source, groupId: nullablePositiveInteger(source.groupId, '素材库 ID') }
}

function validateRestoreMaterialVersion(payload) {
  const source = validateIdPayload(payload, 'versionId', '版本记录 ID')
  return { ...source, targetId: positiveInteger(source.targetId, '素材 ID'), groupId: nullablePositiveInteger(source.groupId, '素材库 ID') }
}

function validateGroupIdsPayload(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupIds: stringArray(source.groupIds, '素材库列表', 500).map((item) => positiveInteger(item, '素材库 ID')).filter(Boolean),
    includeDisabled: booleanValue(source.includeDisabled, '包含停用素材', false),
  }
}

function validateCreateGroup(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    name: requiredString(source.name, '素材库名称', 80),
    categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID'),
  }
}

function validateAssignGroupsToCategory(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupIds: positiveIntegerArray(source.groupIds, '素材库列表', 500, 1),
    categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID'),
  }
}

function validateCopyGroup(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return {
    ...source,
    name: optionalString(source.name, '素材库名称', 80),
  }
}

function validateRenameGroup(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return {
    ...source,
    name: requiredString(source.name, '素材库名称', 80),
  }
}

function validateArchiveGroup(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return {
    ...source,
    archived: booleanValue(source.archived, '归档状态', true),
  }
}

function validateAddItems(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '素材库 ID'),
    rawText: requiredString(source.rawText, '素材内容'),
    autoDeduplicate: booleanValue(source.autoDeduplicate, '自动去重', true),
    requestId: optionalClientRequestId(source.requestId),
  }
}

function validateUpdateItem(payload) {
  const source = validateIdPayload(payload, 'id', '素材 ID')
  return {
    ...source,
    value: requiredText(source.value, '素材内容'),
    sourceArtifact: validateSourceArtifact(source.sourceArtifact, '素材原始来源'),
    enabled: booleanValue(source.enabled, '启用状态', true),
    weight: normalizedWeightValue(source.weight),
    ...validateOfflineMutationMetadata(source),
  }
}

function validateUpdateItemMeta(payload) {
  const source = validateIdPayload(payload, 'id', '素材 ID')
  return {
    ...source,
    ...(Object.hasOwn(source, 'note') ? { note: optionalString(source.note, '素材备注', 2000) } : {}),
    ...(Object.hasOwn(source, 'favorite') ? { favorite: optionalBoolean(source.favorite, '收藏状态') } : {}),
    ...(Object.hasOwn(source, 'pinned') ? { pinned: optionalBoolean(source.pinned, '置顶状态') } : {}),
    ...validateOfflineMutationMetadata(source),
  }
}

function validateBatchItems(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    ids: positiveIntegerArray(source.ids, '素材列表', MAX_ARRAY_LENGTH, 1),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateBatchUpdateItems(payload) {
  const source = validateBatchItems(payload)
  return {
    ...source,
    enabled: booleanValue(source.enabled, '启用状态', true),
  }
}

function validateBatchReplaceItems(payload) {
  const source = validateBatchItems(payload)
  const replaceText = source.replaceText === undefined || source.replaceText === null
    ? ''
    : `${source.replaceText}`
  if (replaceText.length > 2000) throw new Error('替换内容过长')
  return {
    ...source,
    findText: requiredString(source.findText, '查找内容', 2000),
    replaceText,
  }
}

function validateBatchUpdateItemWeights(payload) {
  const source = validateBatchItems(payload)
  return {
    ...source,
    weight: normalizedWeightValue(source.weight),
  }
}

function validateMoveItems(payload) {
  const source = validateBatchItems(payload)
  return {
    ...source,
    targetGroupId: positiveInteger(source.targetGroupId, '目标素材库 ID'),
  }
}

function validateMoveItemsToNewGroup(payload) {
  const source = validateBatchItems(payload)
  return {
    ...source,
    name: requiredString(source.name, '素材库名称', 80),
  }
}

function validateMergeGroups(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    sourceGroupIds: positiveIntegerArray(source.sourceGroupIds, '来源素材库列表', 200, 1),
    targetGroupId: positiveInteger(source.targetGroupId, '目标素材库 ID'),
    archiveSources: booleanValue(source.archiveSources, '归档来源素材库', true),
  }
}

function validateSaveGroupDisplayConfig(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return {
    ...source,
    displayConfig: objectOrEmpty(source.displayConfig, '展示配置'),
  }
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
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '语录库 ID'),
    rawText: requiredText(source.rawText, '语录内容'),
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

function validateUpdateQuote(payload) {
  const source = validateQuoteIdPayload(payload)
  return {
    ...source,
    value: requiredText(source.value, '语录内容'),
    enabled: booleanValue(source.enabled, '启用状态', true),
    weight: normalizedWeightValue(source.weight),
    pinned: booleanValue(source.pinned, '置顶状态', false),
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
    sortMode: allowedValue(source.sortMode, QUOTE_SORT_MODES, '语录排序', 'updated_desc'),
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
    countRequested: boundedInteger(source.countRequested, '生成数量', 1, MAX_GENERATION_COUNT, 1),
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

function validateMemoryReviewStatus(payload) {
  const source = validateIdPayload(payload, 'id', '复习 ID')
  return {
    ...source,
    status: allowedValue(source.status, MEMORY_REVIEW_STATUSES, '复习状态', 'pending'),
    postponedUntil: optionalString(source.postponedUntil, '推迟时间', 40),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateRateMemoryReview(payload) {
  const source = validateIdPayload(payload, 'id', '复习 ID')
  return {
    ...source,
    rating: allowedValue(source.rating, MEMORY_RATINGS, '记忆反馈', 'good'),
    requestId: requiredString(source.requestId, '复习请求编号', 64),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateUpdateMemoryPlanNote(payload) {
  const source = validateIdPayload(payload, 'planId', '记忆计划 ID')
  return {
    ...source,
    note: optionalText(source.note, '记忆笔记', 2000) ?? '',
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateSyncMemoryCards(payload) {
  const source = validateIdPayload(payload, 'historyId', '历史 ID')
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    cards: objectArray(source.cards ?? [], '记忆卡片', MAX_ARRAY_LENGTH).map((card, index) => ({
      position: boundedInteger(card.position, `第 ${index + 1} 张卡片位置`, 0, MAX_ARRAY_LENGTH, index),
      front: requiredText(card.front, `第 ${index + 1} 张卡片正面`, 10_000),
      answer: requiredText(card.answer, `第 ${index + 1} 张卡片答案`, 200_000),
      hint: optionalText(card.hint, `第 ${index + 1} 张卡片提示`, 10_000) ?? '',
      explanation: optionalText(card.explanation, `第 ${index + 1} 张卡片解析`, 200_000) ?? '',
    })),
  }
}

function validateMemorySnapshotResolution(payload) {
  const source = validateIdPayload(payload, 'id', '复习 ID')
  return {
    ...source,
    strategy: allowedValue(source.strategy, MEMORY_SNAPSHOT_STRATEGIES, '卡片快照处理方式', 'keep'),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateMemoryTimeline(payload) {
  const source = plainObject(payload)
  const planId = nullablePositiveInteger(source.planId, '记忆计划 ID')
  const historyId = nullablePositiveInteger(source.historyId, '历史 ID')
  if (!planId && !historyId) throw new Error('记忆计划 ID 不正确')
  return { ...source, planId, historyId }
}

function validateBatchHandleMemoryLeeches(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    action: allowedValue(source.action, MEMORY_LEECH_ACTIONS, '难记项处理方式', 'postpone'),
    postponedUntil: optionalString(source.postponedUntil, '推迟时间', 40),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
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

function validateDbConfigPayload(payload) {
  const source = plainObject(payload)
  const config = plainObject(source.config, '数据库配置')
  const driver = allowedValue(config.driver, DB_DRIVERS, '数据库驱动', 'sqlite')
  if (driver === 'sqlite') {
    return {
      ...source,
      config: {
        ...config,
        driver,
        path: requiredString(config.path, 'SQLite 数据文件', 1000),
        host: '',
        port: 0,
        user: '',
        password: '',
        database: optionalString(config.database, '数据库名称', 120) ?? 'random_token_studio',
      },
    }
  }
  return {
    ...source,
    config: {
      ...config,
      driver,
      path: optionalString(config.path, 'SQLite 数据文件', 1000) ?? '',
      host: requiredString(config.host, '数据库地址', 200),
      port: boundedInteger(config.port, '数据库端口', 1, 65535, 3306),
      user: requiredString(config.user, '数据库账号', 120),
      password: optionalText(config.password, '数据库密码', 1000) ?? '',
      database: requiredString(config.database, '数据库名称', 120),
    },
  }
}

function validateAppSettingsPayload(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    settings: objectOrEmpty(source.settings, '应用设置'),
  }
}

function validateAccessPassword(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    password: requiredText(source.password, '访问密码', 1000),
  }
}

function validateBookmarkSave(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    title: optionalString(source.title, '网页标题', 180) ?? '',
    url: optionalString(source.url, '网页地址', 2048) ?? '',
    selection: optionalText(source.selection, '网页选中文本', MAX_TEXT_LENGTH) ?? '',
    text: optionalText(source.text, '网页正文', MAX_TEXT_LENGTH) ?? '',
    html: optionalText(source.html, '网页 HTML', MAX_TEXT_LENGTH) ?? '',
    tags: source.tags === undefined ? ['web'] : stringArray(source.tags, '网页标签', 20),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateFetchWebDocument(payload) {
  const source = plainObject(payload)
  return {
    url: requiredString(source.url, '网页地址', 2048),
  }
}

function validateRevokeAccessSessions(payload) {
  const source = plainObject(payload)
  const mode = allowedValue(source.mode, ACCESS_SESSION_REVOKE_MODES, '会话操作', 'others')
  return {
    ...source,
    mode,
    sessionId: mode === 'session' ? requiredString(source.sessionId, '会话 ID', 120) : optionalString(source.sessionId, '会话 ID', 120),
  }
}

function validateAccessMode(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    readOnly: booleanValue(source.readOnly, '只读访问模式', false),
  }
}

function validateOpenSettingsPayload(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    settings: objectOrEmpty(source.settings, '开放能力配置'),
  }
}

function validateWebhookDeliveryLog(payload) {
  const source = plainObject(payload)
  const status = optionalString(source.status, 'Webhook 投递状态', 20) ?? ''
  if (status && !WEBHOOK_DELIVERY_STATUSES.has(status)) throw new Error('Webhook 投递状态不支持')
  return {
    ...source,
    status,
    limit: boundedInteger(source.limit, 'Webhook 投递日志数量', 1, 200, 50),
  }
}

function validateRetryWebhookDelivery(payload) {
  const source = plainObject(payload)
  const eventId = requiredString(source.eventId, 'Webhook 事件 ID', 36)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) {
    throw new Error('Webhook 事件 ID 不正确')
  }
  return { ...source, eventId }
}

function validateAnalyticsReport(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    days: boundedInteger(source.days, '统计天数', 7, 365, 90),
  }
}

function validateProductAnalyticsEvent(payload) {
  const source = plainObject(payload)
  const context = objectOrEmpty(source.context, '产品行为事件上下文')
  return {
    ...source,
    event: allowedValue(source.event, PRODUCT_ANALYTICS_EVENTS, '产品行为事件类型', 'client_error'),
    context: {
      correlationId: optionalString(context.correlationId, '关联编号', 80) ?? '',
      errorKind: optionalString(context.errorKind, '错误类型', 40) ?? '',
      featureKey: optionalString(context.featureKey, '功能标识', 80) ?? '',
      outcome: context.outcome
        ? allowedValue(context.outcome, PRODUCT_ANALYTICS_OUTCOMES, '行为结果', 'ok')
        : '',
      step: context.step
        ? allowedValue(context.step, PRODUCT_ANALYTICS_IMPORT_STEPS, '导入步骤', 'opened')
        : '',
    },
  }
}

function validateProductAnalyticsSettings(payload) {
  const source = plainObject(payload)
  const settings = objectOrEmpty(source.settings, '产品行为统计设置')
  return {
    ...source,
    settings: {
      anonymous: booleanValue(settings.anonymous, '匿名化统计', true),
      enabled: booleanValue(settings.enabled, '产品行为统计', true),
      retentionDays: boundedInteger(settings.retentionDays, '统计保留天数', 60, 730, 365),
    },
  }
}

function validateConfigTemplate(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    templateType: allowedValue(source.templateType, CONFIG_TEMPLATE_TYPES, '模板类型', 'random'),
    name: requiredString(source.name, '模板名称', 120),
    description: optionalText(source.description, '模板说明', 1000) ?? null,
    config: objectOrEmpty(source.config, '模板配置'),
    sourceGroupId: nullablePositiveInteger(source.sourceGroupId, '来源素材库 ID'),
  }
}

function validateApplyConfigTemplate(payload) {
  const source = validateIdPayload(payload, 'id', '模板 ID')
  return {
    ...source,
    targetGroupId: nullablePositiveInteger(source.targetGroupId, '目标素材库 ID'),
    groupId: nullablePositiveInteger(source.groupId, '当前素材库 ID'),
  }
}

function validateExportTextFile(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    fileName: requiredString(source.fileName, '文件名', 240),
    content: optionalText(source.content, '文件内容', Number.MAX_SAFE_INTEGER) ?? '',
  }
}

function validateDataDiagnostics(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    duplicateLimit: boundedInteger(source.duplicateLimit, '重复项数量', 1, 1000, 40),
  }
}

function validateRestoreBackup(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    backup: objectOrEmpty(source.backup, '备份数据'),
  }
}

function validateRecycleMutation(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    targetType: requiredString(source.targetType, '回收站目标类型', 80),
    targetId: positiveInteger(source.targetId, '回收站目标 ID'),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateUndoOperation(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    operationId: positiveInteger(source.operationId, '操作记录 ID'),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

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

function validateImportSessionId(payload) {
  return validateIdPayload(payload, 'sessionId', '导入任务 ID')
}

function validateImportSessionPriority(payload) {
  const source = validateImportSessionId(payload)
  return {
    ...source,
    priority: source.priority === undefined
      ? undefined
      : boundedInteger(source.priority, '导入优先级', 0, 1_000_000, 0),
  }
}

function validateImportRetryItem(payload) {
  const source = validateImportSessionId(payload)
  return {
    ...source,
    itemId: positiveInteger(source.itemId, '导入条目 ID'),
  }
}

function validateImportItemAsset(payload) {
  const source = validateImportSessionId(payload)
  return {
    ...source,
    clientItemId: requiredString(source.clientItemId, '导入条目客户端 ID', 120),
  }
}

function validateCommitImportSession(payload) {
  const source = validateImportSessionId(payload)
  return {
    sessionId: source.sessionId,
    clientItemIds: stringArray(source.clientItemIds, '导入条目客户端 ID', MAX_ARRAY_LENGTH)
      .map((id) => requiredString(id, '导入条目客户端 ID', 120)),
    autoDeduplicate: optionalBoolean(source.autoDeduplicate, '自动去重'),
    defaultGroupId: nullablePositiveInteger(source.defaultGroupId, '默认素材库 ID'),
    requestId: optionalClientRequestId(source.requestId),
  }
}

function validateImportCapacity(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    estimatedBytes: boundedInteger(source.estimatedBytes, '预计空间', 0, Number.MAX_SAFE_INTEGER, 0),
  }
}

function validateCleanupImportSessions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    statuses: stringArray(source.statuses, '导入状态', 20).map((status) =>
      allowedValue(status, IMPORT_SESSION_STATUSES, '导入状态', 'completed')),
    includeStaging: booleanValue(source.includeStaging, '包含暂存文件', true),
  }
}

function validateStageImportItemAsset(payload) {
  const source = validateImportSessionId(payload)
  return {
    ...source,
    clientItemId: requiredString(source.clientItemId, '导入条目客户端 ID', 120),
    assetIndex: boundedInteger(source.assetIndex, '图片序号', 0, MAX_ARRAY_LENGTH, 0),
    fileName: requiredString(source.fileName, '图片文件名', 240),
    mimeType: requiredString(source.mimeType, '图片类型', 120),
    dataBase64: requiredText(source.dataBase64, '图片内容', MAX_IMAGE_BASE64_LENGTH),
    thumbnailMimeType: optionalString(source.thumbnailMimeType, '缩略图类型', 120),
    thumbnailDataBase64: optionalText(source.thumbnailDataBase64, '缩略图内容', MAX_THUMBNAIL_BASE64_LENGTH),
  }
}

function validateImportItemPayload(payload, index) {
  const source = plainObject(payload, `导入条目 ${index + 1}`), label = `导入条目 ${index + 1}`
  return { ...source, clientItemId: requiredString(source.clientItemId, `${label}客户端 ID`, 120), targetGroupId: nullableImportItemId(source.targetGroupId, `${label}目标素材库 ID`), status: allowedValue(source.status, IMPORT_ITEM_STATUSES, `${label}状态`, 'draft'), itemType: optionalString(source.itemType, `${label}类型`, 24) ?? 'text', title: optionalText(source.title, `${label}标题`, 1000), textPreview: optionalText(source.textPreview, `${label}预览`, MAX_TEXT_LENGTH) ?? '', text: optionalText(source.text, `${label}正文`, MAX_TEXT_LENGTH) ?? '', tags: stringArray(source.tags ?? [], `${label}标签`, MAX_ARRAY_LENGTH).map((tag) => tag.slice(0, MAX_TAG_NAME_LENGTH)), sourceMeta: source.sourceMeta === undefined || source.sourceMeta === null ? null : objectOrEmpty(source.sourceMeta, `${label}来源信息`), sourceArtifact: validateSourceArtifact(source.sourceArtifact, `${label}原始来源`), contentHash: optionalString(source.contentHash, `${label}内容哈希`, 64) ?? '', perceptualHash: optionalString(source.perceptualHash, `${label}感知哈希`, 80) ?? '', imageWidth: source.imageWidth === undefined ? undefined : boundedInteger(source.imageWidth, `${label}图片宽度`, 0, Number.MAX_SAFE_INTEGER, 0), imageHeight: source.imageHeight === undefined ? undefined : boundedInteger(source.imageHeight, `${label}图片高度`, 0, Number.MAX_SAFE_INTEGER, 0), originalSize: boundedInteger(source.originalSize, `${label}原始大小`, 0, Number.MAX_SAFE_INTEGER, 0), compressedSize: boundedInteger(source.compressedSize, `${label}压缩大小`, 0, Number.MAX_SAFE_INTEGER, 0), stagingFilePath: optionalString(source.stagingFilePath, `${label}暂存路径`, 512) ?? '', materialItemId: nullableImportItemId(source.materialItemId, `${label}素材 ID`), errorMessage: optionalString(source.errorMessage, `${label}错误信息`, 2000) ?? '', retryCount: boundedInteger(source.retryCount, `${label}重试次数`, 0, Number.MAX_SAFE_INTEGER, 0), retryDelta: boundedInteger(source.retryDelta, `${label}重试增量`, 0, Number.MAX_SAFE_INTEGER, 0), sortOrder: boundedInteger(source.sortOrder, `${label}排序`, 0, Number.MAX_SAFE_INTEGER, index) }
}

function validateUpsertImportItems(payload) { const source = validateImportSessionId(payload); return { ...source, items: objectArray(source.items, '导入条目', MAX_ARRAY_LENGTH).map(validateImportItemPayload) } }

function validateAddComplexItems(payload) {
  const source = plainObject(payload)
  const entries = objectArray(source.entries, '复杂素材', MAX_COMPLEX_MATERIAL_ITEMS).map((entry, index) => validateComplexMaterialEntry(entry, `复杂素材 ${index + 1}`))
  const imageCount = entries.reduce((count, entry) => count + entry.images.length, 0)
  if (imageCount > MAX_IMAGE_UPLOADS_PER_REQUEST) throw new Error(`单次最多上传 ${MAX_IMAGE_UPLOADS_PER_REQUEST} 张图片，请分批保存`)
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '素材库 ID'),
    entries,
    autoDeduplicate: booleanValue(source.autoDeduplicate, '自动去重', true),
  }
}

function validateUpdateComplexItem(payload) {
  const source = validateIdPayload(payload, 'id', '素材 ID')
  const newImages = objectArray(source.newImages, '新增图片', MAX_IMAGE_UPLOADS_PER_REQUEST).map((image, index) => validateImageUpload(image, `新增图片 ${index + 1}`))
  return {
    ...source,
    title: optionalText(source.title, '素材标题', 1000),
    text: optionalText(source.text, '素材正文') ?? '',
    enabled: booleanValue(source.enabled, '启用状态', true),
    weight: normalizedWeightValue(source.weight),
    keepAssetIds: positiveIntegerArray(source.keepAssetIds ?? [], '保留图片列表', MAX_ARRAY_LENGTH, 0),
    newImages,
    sourceArtifact: validateSourceArtifact(source.sourceArtifact, '素材原始来源'),
    customFields: source.customFields === undefined ? undefined : objectOrEmpty(source.customFields, '自定义字段'),
    autoDeduplicate: booleanValue(source.autoDeduplicate, '自动去重', true),
    ...validateOfflineMutationMetadata(source),
  }
}

function validateImageUpload(payload, label) {
  const source = plainObject(payload, label)
  return { ...source, fileName: requiredString(source.fileName, `${label}文件名`, 240), mimeType: requiredString(source.mimeType, `${label}类型`, 120), dataBase64: requiredText(source.dataBase64, `${label}内容`, MAX_IMAGE_BASE64_LENGTH), thumbnailMimeType: optionalString(source.thumbnailMimeType, `${label}缩略图类型`, 120), thumbnailDataBase64: optionalText(source.thumbnailDataBase64, `${label}缩略图内容`, MAX_THUMBNAIL_BASE64_LENGTH) }
}

function validateComplexMaterialEntry(payload, label) {
  const source = plainObject(payload, label)
  return {
    ...source,
    title: optionalText(source.title, `${label}标题`, 1000),
    text: optionalText(source.text, `${label}正文`) ?? '',
    tags: stringArray(source.tags ?? [], `${label}标签`, MAX_ARRAY_LENGTH).map((tag) => tag.slice(0, MAX_TAG_NAME_LENGTH)),
    customFields: source.customFields === undefined ? undefined : objectOrEmpty(source.customFields, `${label}自定义字段`),
    images: objectArray(source.images ?? [], `${label}图片`, MAX_IMAGES_PER_MATERIAL).map((image, index) => validateImageUpload(image, `${label}图片 ${index + 1}`)),
    sourceArtifact: validateSourceArtifact(source.sourceArtifact, `${label}原始来源`),
  }
}

function validateSourceArtifact(payload, label) {
  if (payload === undefined || payload === null) return undefined
  const serialized = JSON.stringify(payload)
  if (serialized.length > MAX_SOURCE_ARTIFACT_JSON_LENGTH) throw new Error(`${label}过大`)
  const source = plainObject(payload, label)
  const parts = objectArray(source.parts ?? [], `${label}片段`, 512).map((part, index) => ({
    mimeType: requiredString(part.mimeType, `${label}片段 ${index + 1} MIME`, 200),
    role: allowedValue(part.role, new Set(['canonical', 'original']), `${label}片段 ${index + 1}角色`, 'original'),
    encoding: allowedValue(part.encoding, new Set(['utf-16le-code-units']), `${label}片段 ${index + 1}编码`, 'utf-16le-code-units'),
    dataBase64: optionalText(part.dataBase64, `${label}片段 ${index + 1}内容`, MAX_SOURCE_ARTIFACT_JSON_LENGTH) ?? '',
    byteLength: boundedInteger(part.byteLength, `${label}片段 ${index + 1}长度`, 0, Number.MAX_SAFE_INTEGER, 0),
    sha256: optionalString(part.sha256, `${label}片段 ${index + 1}哈希`, 64) ?? '',
  }))
  const files = objectArray(source.files ?? [], `${label}文件`, MAX_IMAGES_PER_MATERIAL).map((file, index) => ({
    sortOrder: boundedInteger(file.sortOrder, `${label}文件 ${index + 1}顺序`, 0, Number.MAX_SAFE_INTEGER, index),
    fileName: optionalText(file.fileName, `${label}文件 ${index + 1}名称`, 255) ?? '',
    mimeType: optionalString(file.mimeType, `${label}文件 ${index + 1}类型`, 120) ?? 'application/octet-stream',
    byteLength: boundedInteger(file.byteLength, `${label}文件 ${index + 1}长度`, 0, Number.MAX_SAFE_INTEGER, 0),
    lastModified: boundedInteger(file.lastModified, `${label}文件 ${index + 1}时间`, 0, Number.MAX_SAFE_INTEGER, 0),
    sha256: optionalString(file.sha256, `${label}文件 ${index + 1}哈希`, 64) ?? '',
  }))
  return {
    schemaVersion: boundedInteger(source.schemaVersion, `${label}版本`, 1, 1, 1),
    sourceKind: allowedValue(source.sourceKind, new Set(['clipboard', 'manual-edit', 'import']), `${label}类型`, 'clipboard'),
    captureMode: allowedValue(source.captureMode, new Set(['paste-event', 'manual-edit', 'import']), `${label}采集方式`, 'paste-event'),
    capturedAt: optionalString(source.capturedAt, `${label}采集时间`, 80) ?? '',
    primaryMimeType: optionalString(source.primaryMimeType, `${label}主 MIME`, 200) ?? '',
    parts,
    files,
  }
}

function validateLooseObject(payload, label = 'payload') {
  return plainObject(payload, label)
}

function validateListImportSessions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    includeItems: booleanValue(source.includeItems, '包含导入项预览', true),
    limit: boundedInteger(source.limit, '导入任务数量', 1, 200, 80),
    searchTerm: limitedSearchText(source.searchTerm, '导入任务搜索'),
  }
}

function validateLimitedList(payload, label, defaultLimit = 80, maxLimit = 500) {
  const source = plainObject(payload)
  return {
    ...source,
    limit: boundedInteger(source.limit, label, 1, maxLimit, defaultLimit),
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

function validateOperationJournal(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    limit: boundedInteger(source.limit, '操作日志数量', 1, 500, 100),
    action: optionalString(source.action, '操作类型', 80),
    actor: optionalString(source.actor, '操作人', 120),
    actorQuery: optionalString(source.actorQuery, '操作人', 120),
    targetType: optionalString(source.targetType, '目标类型', 80),
    status: optionalString(source.status, '操作状态', 40),
    reversible: typeof source.reversible === 'boolean' ? source.reversible : undefined,
    searchTerm: limitedSearchText(source.searchTerm, '操作日志搜索'),
    from: optionalString(source.from, '开始时间', 40),
    to: optionalString(source.to, '结束时间', 40),
  }
}

const COMMAND_PAYLOAD_SCHEMAS = {
  ...AUTOMATION_COMMAND_PAYLOAD_SCHEMAS,
  ...BACKUP_COMMAND_PAYLOAD_SCHEMAS,
  ...NOTIFICATION_COMMAND_PAYLOAD_SCHEMAS,
  ...RELEASE_COMMAND_PAYLOAD_SCHEMAS,
  ...SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS,
  ...CUSTOM_FIELD_COMMAND_PAYLOAD_SCHEMAS,
  ...SYNC_CONFLICT_COMMAND_PAYLOAD_SCHEMAS,
  ...READING_COMMAND_PAYLOAD_SCHEMAS,
  ...SOURCE_COMMAND_PAYLOAD_SCHEMAS,
  ...LEARNING_COMMAND_PAYLOAD_SCHEMAS,
  ...FEEDBACK_COMMAND_PAYLOAD_SCHEMAS,
  ...MATERIAL_RELATION_COMMAND_PAYLOAD_SCHEMAS,
  ...WORKFLOW_COMMAND_PAYLOAD_SCHEMAS,
  access_status: emptyPayload,
  add_items: validateAddItems,
  add_complex_items: validateAddComplexItems,
  add_quotes: validateAddQuotes,
  adjust_memory_weights: validateGroupIdPayload,
  apply_auto_tag_rules: validateGroupIdPayload,
  apply_config_template: validateApplyConfigTemplate,
  archive_group: validateArchiveGroup,
  backfill_memory_plans: validateGroupIdPayload,
  batch_handle_memory_leeches: validateBatchHandleMemoryLeeches,
  batch_delete_items: validateBatchItems,
  batch_replace_items: validateBatchReplaceItems,
  batch_update_item_weights: validateBatchUpdateItemWeights,
  batch_update_items: validateBatchUpdateItems,
  bookmark_save: validateBookmarkSave,
  cancel_import_session: validateImportSessionId,
  check_import_capacity: validateImportCapacity,
  clear_history: validateHistoryPage,
  clear_product_analytics: emptyPayload,
  cleanup_import_session_staging: validateImportSessionId,
  cleanup_import_sessions: validateCleanupImportSessions,
  cleanup_unused_tags: validateGroupIdPayload,
  assign_groups_to_category: validateAssignGroupsToCategory,
  create_import_session: validateCreateImportSession,
  clear_group_items: (payload) => validateIdPayload(payload, 'groupId', '素材库 ID'),
  clear_random_stats: validateGroupIdPayload,
  copy_group: validateCopyGroup,
  copy_config_template: (payload) => validateIdPayload(payload, 'id', '模板 ID'),
  create_group: validateCreateGroup,
  create_material_category: validateCreateMaterialCategory,
  create_quote_group: validateQuoteGroup,
  create_backup: emptyPayload,
  commit_import_session: validateCommitImportSession,
  delete_background_asset: (payload) => validateIdPayload(payload, 'id', '背景图片 ID'),
  delete_auto_tag_rule: validateAutoTagRuleMutation,
  delete_config_template: (payload) => validateIdPayload(payload, 'id', '模板 ID'),
  delete_group: (payload) => validateIdPayload(payload, 'id', '素材库 ID'),
  delete_material_category: validateDeleteMaterialCategory,
  delete_history: validateHistoryMutation,
  delete_item: (payload) => validateIdPayload(payload, 'id', '素材 ID'),
  delete_preset: validatePresetMutation,
  delete_quote: validateQuoteIdPayload,
  delete_quote_group: validateQuoteGroupWithId,
  delete_tag: validateTagNamePayload,
  enqueue_import_session: validateImportSessionPriority,
  export_diagnostic_bundle: emptyPayload,
  export_memory_reviews: emptyPayload,
  export_quote_group: (payload) => validateIdPayload(payload, 'groupId', '语录库 ID'),
  export_text_file: validateExportTextFile,
  fetch_web_document: validateFetchWebDocument,
  generate_random_selection: validateGenerateRandomSelection,
  get_import_item_asset: validateImportItemAsset,
  get_material_detail: (payload) => validateIdPayload(payload, 'id', '素材 ID'),
  global_search: validateGlobalSearch,
  load_search_index_status: emptyPayload,
  import_text_file: emptyPayload,
  initialize_database: validateDbConfigPayload,
  issue_api_token: emptyPayload,
  list_background_assets: validateBackgroundPage,
  list_auto_tag_rules: emptyPayload,
  list_import_sessions: validateListImportSessions,
  load_import_session_detail: (payload) => validateIdPayload(payload, 'id', '导入任务 ID'),
  load_access_audit: emptyPayload,
  load_analytics_report: validateAnalyticsReport,
  load_app_data: (payload) => {
    const { deferResources, ...source } = validateGroupIdPayload(payload)
    return deferResources === true ? { ...source, deferResources: true } : source
  },
  load_app_resources: validateAppResources,
  load_config_templates: emptyPayload,
  load_data_diagnostics: validateDataDiagnostics,
  load_history: validateHistoryPage,
  load_history_detail: (payload) => validateIdPayload(payload, 'id', '历史 ID'),
  load_history_page: validateHistoryPage,
  load_history_result: (payload) => validateIdPayload(payload, 'id', '历史 ID'),
  load_items_for_groups: validateGroupIdsPayload,
  load_memory_card_candidates: (payload) => validateIdPayload(payload, 'historyId', '历史 ID'),
  load_memory_card_detail: (payload) => validateIdPayload(payload, 'id', '复习 ID'),
  load_memory_timeline: validateMemoryTimeline,
  load_material_page: validateMaterialPage,
  load_quote_page: validateQuotePage,
  load_material_versions: validateMaterialVersions,
  load_open_capabilities: emptyPayload,
  load_object_versions: validateObjectVersions,
  load_webhook_deliveries: validateWebhookDeliveryLog,
  load_operation_journal: validateOperationJournal,
  load_random_stats: validateGroupIdPayload,
  load_recycle_bin: (payload) => validateLimitedList(payload, '回收站数量', 80, 500),
  load_tag_center: validateTagCenter,
  load_tag_suggestions: validateTagSuggestions,
  merge_groups: validateMergeGroups,
  merge_tags: validateMergeTags,
  move_items: validateMoveItems,
  move_items_to_new_group: validateMoveItemsToNewGroup,
  move_material_category: validateMoveMaterialCategory,
  pause_import_session: validateImportSessionId,
  pick_background_asset: validatePickBackgroundAsset,
  pick_quote_spotlight: validatePickQuoteSpotlight,
  rate_memory_review: validateRateMemoryReview,
  rebuild_search_index: emptyPayload,
  record_product_event: validateProductAnalyticsEvent,
  record_quote_click: (payload) => validateIdPayload(payload, 'id', '语录 ID'),
  record_display_observation: validateDisplayObservation,
  rename_group: validateRenameGroup,
  rename_material_category: validateRenameMaterialCategory,
  rename_quote_group: validateRenameQuoteGroup,
  rename_tag: validateRenameTag,
  restore_material_version: validateRestoreMaterialVersion,
  restore_object_version: validateRestoreObjectVersion,
  restore_backup: validateRestoreBackup,
  resolve_memory_card_snapshot: validateMemorySnapshotResolution,
  restore_recycle_entry: validateRecycleMutation,
  retry_failed_import_items: validateImportSessionId,
  retry_import_item: validateImportRetryItem,
  revoke_access_sessions: validateRevokeAccessSessions,
  rollback_import_session: validateImportSessionId,
  retry_webhook_delivery: validateRetryWebhookDelivery,
  run_media_consistency_check: emptyPayload,
  save_access_mode: validateAccessMode,
  save_app_settings: validateAppSettingsPayload,
  save_auto_tag_rule: validateAutoTagRule,
  save_config_template: validateConfigTemplate,
  save_generation_history: validateSaveGenerationHistory,
  save_group_display_config: validateSaveGroupDisplayConfig,
  save_open_capabilities: validateOpenSettingsPayload,
  save_product_analytics_settings: validateProductAnalyticsSettings,
  save_preset: validateSavePreset,
  save_quote_spotlight_preference: validateQuoteSpotlightPreference,
  stage_import_item_asset: validateStageImportItemAsset,
  sync_memory_cards: validateSyncMemoryCards,
  test_connection: validateDbConfigPayload,
  test_open_webhook: validateOpenSettingsPayload,
  toggle_history_favorite: validateToggleHistoryFavorite,
  undo_last_memory_review: validateGroupIdPayload,
  undo_operation: validateUndoOperation,
  update_background_asset: validateUpdateBackgroundAsset,
  update_complex_item: validateUpdateComplexItem,
  update_import_items: validateUpsertImportItems,
  update_import_session_priority: validateImportSessionPriority,
  update_memory_plan_note: validateUpdateMemoryPlanNote,
  update_memory_review_status: validateMemoryReviewStatus,
  update_item: validateUpdateItem,
  update_item_meta: validateUpdateItemMeta,
  update_import_session: validateUpdateImportSession,
  update_quote: validateUpdateQuote,
  update_tag_meta: validateUpdateTagMeta,
  upload_background_asset: validateLooseObject,
  upsert_import_items: validateUpsertImportItems,
  verify_access: validateAccessPassword,
}
export function validateCommandPayload(command, payload = {}) {
  const source = payload === undefined || payload === null ? {} : payload
  const validator = COMMAND_PAYLOAD_SCHEMAS[command]
  return validator ? validator(source) : plainObject(source)
}

export function commandHasSharedSchema(command) {
  return Boolean(COMMAND_PAYLOAD_SCHEMAS[command])
}
