import {
  MAX_ARRAY_LENGTH,
  MAX_COMPLEX_MATERIAL_ITEMS,
  MAX_IMAGE_BASE64_LENGTH,
  MAX_IMAGES_PER_MATERIAL,
  MAX_IMAGE_UPLOADS_PER_REQUEST,
  MAX_SOURCE_ARTIFACT_JSON_LENGTH,
  MAX_TAG_NAME_LENGTH,
  MAX_THUMBNAIL_BASE64_LENGTH,
  allowedValue,
  booleanValue,
  boundedInteger,
  normalizedWeightValue,
  objectArray,
  objectOrEmpty,
  optionalString,
  optionalText,
  plainObject,
  positiveInteger,
  positiveIntegerArray,
  requiredString,
  requiredText,
  stringArray,
  validateIdPayload,
  validateOfflineMutationMetadata,
} from './commandSchemaUtils.mjs'

function validateImageUpload(payload, label) {
  const source = plainObject(payload, label)
  return { ...source, fileName: requiredString(source.fileName, `${label}文件名`, 240), mimeType: requiredString(source.mimeType, `${label}类型`, 120), dataBase64: requiredText(source.dataBase64, `${label}内容`, MAX_IMAGE_BASE64_LENGTH), thumbnailMimeType: optionalString(source.thumbnailMimeType, `${label}缩略图类型`, 120), thumbnailDataBase64: optionalText(source.thumbnailDataBase64, `${label}缩略图内容`, MAX_THUMBNAIL_BASE64_LENGTH) }
}

export function validateSourceArtifact(payload, label) {
  if (payload === undefined || payload === null) return undefined
  const serialized = JSON.stringify(payload)
  if (serialized.length > MAX_SOURCE_ARTIFACT_JSON_LENGTH) throw new Error(`${label}过大`)
  const source = plainObject(payload, label)
  const schemaVersion = boundedInteger(source.schemaVersion, `${label}版本`, 1, 2, 1)
  const parts = objectArray(source.parts ?? [], `${label}片段`, 512).map((part, index) => ({
    mimeType: requiredString(part.mimeType, `${label}片段 ${index + 1} MIME`, 200),
    role: allowedValue(part.role, new Set(schemaVersion === 2 ? ['canonical', 'original', 'derived'] : ['canonical', 'original']), `${label}片段 ${index + 1}角色`, 'original'),
    encoding: allowedValue(part.encoding, new Set(schemaVersion === 2 && part.role !== 'canonical' ? ['utf-16le-code-units', 'binary'] : ['utf-16le-code-units']), `${label}片段 ${index + 1}编码`, 'utf-16le-code-units'),
    dataBase64: optionalText(part.dataBase64, `${label}片段 ${index + 1}内容`, MAX_SOURCE_ARTIFACT_JSON_LENGTH) ?? '',
    byteLength: boundedInteger(part.byteLength, `${label}片段 ${index + 1}长度`, 0, Number.MAX_SAFE_INTEGER, 0),
    sha256: optionalString(part.sha256, `${label}片段 ${index + 1}哈希`, 64) ?? '',
    ...(part.itemIndex === undefined ? {} : { itemIndex: boundedInteger(part.itemIndex, `${label}片段 ${index + 1}条目`, 0, 2000) }),
    ...(part.nativeType === undefined ? {} : { nativeType: requiredString(part.nativeType, `${label}片段 ${index + 1}原生类型`, 200) }),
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
    schemaVersion,
    sourceKind: allowedValue(source.sourceKind, new Set(['clipboard', 'manual-edit', 'import']), `${label}类型`, 'clipboard'),
    captureMode: allowedValue(source.captureMode, new Set(schemaVersion === 2 ? ['paste-event', 'browser-read', 'native-clipboard', 'manual-edit', 'import'] : ['paste-event', 'browser-read', 'manual-edit', 'import']), `${label}采集方式`, 'paste-event'),
    capturedAt: optionalString(source.capturedAt, `${label}采集时间`, 80) ?? '',
    primaryMimeType: optionalString(source.primaryMimeType, `${label}主 MIME`, 200) ?? '',
    parts,
    files,
  }
}

function validateComplexMaterialEntry(payload, label) {
  const source = plainObject(payload, label)
  return {
    ...source,
    clientId: optionalString(source.clientId, `${label}客户端条目编号`, 120),
    title: optionalText(source.title, `${label}标题`, 1000),
    text: optionalText(source.text, `${label}正文`) ?? '',
    tags: stringArray(source.tags ?? [], `${label}标签`, MAX_ARRAY_LENGTH).map((tag) => tag.slice(0, MAX_TAG_NAME_LENGTH)),
    customFields: source.customFields === undefined ? undefined : objectOrEmpty(source.customFields, `${label}自定义字段`),
    images: objectArray(source.images ?? [], `${label}图片`, MAX_IMAGES_PER_MATERIAL).map((image, index) => validateImageUpload(image, `${label}图片 ${index + 1}`)),
    sourceArtifact: validateSourceArtifact(source.sourceArtifact, `${label}原始来源`),
  }
}

function validateAddComplexItems(payload) {
  const source = plainObject(payload)
  const entries = objectArray(source.entries, '复杂素材', MAX_COMPLEX_MATERIAL_ITEMS).map((entry, index) => validateComplexMaterialEntry(entry, `复杂素材 ${index + 1}`))
  const clientIds = entries.map((entry) => entry.clientId).filter(Boolean)
  if (new Set(clientIds).size !== clientIds.length) throw new Error('客户端条目编号重复')
  const imageCount = entries.reduce((count, entry) => count + entry.images.length, 0)
  if (imageCount > MAX_IMAGE_UPLOADS_PER_REQUEST) throw new Error(`单次最多上传 ${MAX_IMAGE_UPLOADS_PER_REQUEST} 张图片，请分批保存`)
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '素材库 ID'),
    clipboardScope: optionalString(source.clipboardScope, '剪贴板工作区标识', 120),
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

export const MATERIAL_IMPORT_COMMAND_PAYLOAD_SCHEMAS = {
  add_complex_items: validateAddComplexItems,
  update_complex_item: validateUpdateComplexItem,
  update_item: validateUpdateItem,
}
