import {
  MAX_ARRAY_LENGTH,
  MAX_IMAGE_BASE64_LENGTH,
  MAX_TAG_NAME_LENGTH,
  MAX_TEXT_LENGTH,
  MAX_THUMBNAIL_BASE64_LENGTH,
  allowedValue,
  booleanValue,
  boundedInteger,
  limitedSearchText,
  nullableImportItemId,
  nullablePositiveInteger,
  objectArray,
  objectOrEmpty,
  optionalBoolean,
  optionalClientRequestId,
  optionalString,
  optionalText,
  plainObject,
  positiveInteger,
  requiredString,
  requiredText,
  stringArray,
  validateIdPayload,
} from './commandSchemaUtils.mjs'
import { validateSourceArtifact } from './materialImportCommandSchemas.mjs'

const IMPORT_SESSION_STATUSES = new Set(['pending', 'preparing', 'queued', 'running', 'paused', 'completed', 'failed', 'cancelled', 'rolled_back'])
const IMPORT_ITEM_STATUSES = new Set(['draft', 'rendered', 'compressed', 'uploaded', 'saved', 'skipped', 'failed', 'rolled_back'])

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
    offset: boundedInteger(source.offset, '图片偏移', 0, MAX_ARRAY_LENGTH + 1, 0),
    limit: source.limit === undefined ? undefined : boundedInteger(source.limit, '图片数量', 1, 20, 1),
    variant: allowedValue(source.variant, new Set(['original', 'thumbnail']), '图片版本', 'original'),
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

function validateListImportSessions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    includeItems: booleanValue(source.includeItems, '包含导入项预览', true),
    limit: boundedInteger(source.limit, '导入任务数量', 1, 200, 80),
    searchTerm: limitedSearchText(source.searchTerm, '导入任务搜索'),
  }
}

export const IMPORT_COMMAND_PAYLOAD_SCHEMAS = {
  cancel_import_session: validateImportSessionId,
  check_import_capacity: validateImportCapacity,
  cleanup_import_session_staging: validateImportSessionId,
  cleanup_import_sessions: validateCleanupImportSessions,
  commit_import_session: validateCommitImportSession,
  create_import_session: validateCreateImportSession,
  enqueue_import_session: validateImportSessionPriority,
  get_import_item_asset: validateImportItemAsset,
  list_import_sessions: validateListImportSessions,
  load_import_session_detail: (payload) => validateIdPayload(payload, 'id', '导入任务 ID'),
  pause_import_session: validateImportSessionId,
  retry_failed_import_items: validateImportSessionId,
  retry_import_item: validateImportRetryItem,
  rollback_import_session: validateImportSessionId,
  stage_import_item_asset: validateStageImportItemAsset,
  update_import_items: validateUpsertImportItems,
  update_import_session: validateUpdateImportSession,
  update_import_session_priority: validateImportSessionPriority,
  upsert_import_items: validateUpsertImportItems,
}
