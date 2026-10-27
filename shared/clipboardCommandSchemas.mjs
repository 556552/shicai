import { booleanValue, boundedInteger, objectArray, objectOrEmpty, optionalString, optionalText, plainObject, positiveInteger, requiredString, stringArray } from './commandSchemaUtils.mjs'
import { validateSourceArtifact } from './materialImportCommandSchemas.mjs'

export const CLIPBOARD_STATE_MAX_BYTES = 24 * 1024 * 1024
export const CLIPBOARD_WRITE_PROTOCOL_VERSION = 3
export const CLIPBOARD_NORMALIZATION_VERSION = 2
export const CLIPBOARD_WARNING_LIMITS = Object.freeze({ count: 30, length: 120 })
export const CLIPBOARD_IMAGE_NAME_LIMIT = 240
const RECORD_LIMIT = 1000
const TEXT_LIMIT = 8 * 1024 * 1024
export const CLIPBOARD_PREFERENCE_LIMITS = Object.freeze({
  maxRecords: Object.freeze({ min: 1, max: RECORD_LIMIT }),
  retentionDays: Object.freeze({ min: 1, max: 3650 }),
  maxBytes: Object.freeze({ min: 64 * 1024, max: CLIPBOARD_STATE_MAX_BYTES }),
})
export const CLIPBOARD_TAG_LIMITS = Object.freeze({ count: 80, length: 32 })
const nullableId = (value, label) => value === undefined || value === null ? null : positiveInteger(value, label)
const text = (value, label, limit = TEXT_LIMIT) => optionalText(value, label, limit) ?? ''
const tags = (value, label) => stringArray(value ?? [], label, CLIPBOARD_TAG_LIMITS.count).map((tag) => tag.slice(0, CLIPBOARD_TAG_LIMITS.length))

function imageUpload(value, label) {
  const source = plainObject(value, label)
  const mimeType = requiredString(source.mimeType, `${label}类型`, 120)
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mimeType)) throw new Error(`${label}格式不支持`)
  const dataBase64 = requiredString(source.dataBase64, `${label}内容`, 14 * 1024 * 1024)
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(dataBase64) || dataBase64.length % 4 !== 0) throw new Error(`${label}内容不正确`)
  return {
    fileName: requiredString(source.fileName, `${label}名称`, CLIPBOARD_IMAGE_NAME_LIMIT), mimeType, dataBase64,
    thumbnailMimeType: optionalString(source.thumbnailMimeType, `${label}缩略图类型`, 120),
    thumbnailDataBase64: optionalText(source.thumbnailDataBase64, `${label}缩略图`, 2 * 1024 * 1024),
  }
}

export function validateClipboardState(payload, sizeErrorMessage = '剪贴板历史超过请求容量，请清理历史或缩小图片') {
  const source = plainObject(payload, '剪贴板状态')
  if (new TextEncoder().encode(JSON.stringify(source)).byteLength > CLIPBOARD_STATE_MAX_BYTES) throw new Error(sizeErrorMessage)
  if (source.schemaVersion !== 1) throw new Error('剪贴板状态版本不支持')
  const recordIds = new Set()
  const records = objectArray(source.records ?? [], '剪贴板记录', RECORD_LIMIT).map((value, index) => {
    const item = plainObject(value)
    const id = requiredString(item.id, '剪贴板记录编号', 120)
    if (recordIds.has(id)) throw new Error('剪贴板记录编号重复')
    recordIds.add(id)
    const capturedAt = requiredString(item.capturedAt, '复制时间', 80)
    if (!Number.isFinite(Date.parse(capturedAt))) throw new Error('复制时间不正确')
    const status = item.status ?? 'pending'
    if (!['pending', 'saved', 'duplicate', 'ignored'].includes(status)) throw new Error('剪贴板记录状态不正确')
    return {
      id, contentHash: requiredString(item.contentHash, '内容摘要', 128), capturedAt: new Date(capturedAt).toISOString(),
      title: text(item.title, '记录标题', 1000), plainText: text(item.plainText, '复制原文'), html: optionalText(item.html, '复制 HTML', TEXT_LIMIT),
      text: text(item.text, '整理正文'), sourceLabel: text(item.sourceLabel, '来源名称', 200), status,
      materialId: nullableId(item.materialId, '已保存素材编号'),
      images: objectArray(item.images ?? [], '复制图片', 120).map((image, imageIndex) => imageUpload(image, `记录 ${index + 1} 图片 ${imageIndex + 1}`)),
      sourceArtifact: validateSourceArtifact(item.sourceArtifact, '复制原始来源'),
      ...(item.captureMode === undefined ? {} : { captureMode: requiredString(item.captureMode, '采集方式', 80) }),
      ...(item.normalizationVersion === undefined ? {} : { normalizationVersion: boundedInteger(item.normalizationVersion, '整理版本', 0, CLIPBOARD_NORMALIZATION_VERSION) }),
      ...(item.sourceApp === undefined ? {} : { sourceApp: text(item.sourceApp, '来源应用', 240) }),
      ...(item.captureMeta === undefined ? {} : { captureMeta: {
        deviceId: requiredString(item.captureMeta.deviceId, '采集设备编号', 80),
        eventId: requiredString(item.captureMeta.eventId, '采集事件编号', 80),
        captureHash: requiredString(item.captureMeta.captureHash, '采集摘要', 64),
      } }),
      warnings: stringArray(item.warnings ?? [], '格式提示', CLIPBOARD_WARNING_LIMITS.count).map((warning) => warning.slice(0, 2000)),
    }
  })
  const drafts = {}
  for (const [id, value] of Object.entries(objectOrEmpty(source.drafts, '剪贴板草稿'))) {
    if (!recordIds.has(id)) continue
    const draft = plainObject(value, '剪贴板草稿')
    const saveStatus = draft.saveStatus ?? 'draft'
    if (!['draft', 'saving', 'saved', 'duplicate', 'failed', 'queued'].includes(saveStatus)) throw new Error('草稿保存状态不正确')
    Object.defineProperty(drafts, id, { enumerable: true, configurable: true, writable: true, value: {
      title: text(draft.title, '草稿标题', 1000), text: text(draft.text, '草稿正文'), tags: tags(draft.tags, '草稿标签'),
      customFields: objectOrEmpty(draft.customFields, '草稿自定义字段'), saveStatus, error: optionalString(draft.error, '草稿错误', 2000),
    } })
  }
  const session = objectOrEmpty(source.session, '保存会话')
  const activeTab = session.activeTab ?? 'preview'
  if (!['preview', 'original', 'edit'].includes(activeTab)) throw new Error('剪贴板展示方式不正确')
  const preferences = objectOrEmpty(source.preferences, '剪贴板偏好')
  return {
    schemaVersion: 1, records, drafts,
    session: {
      selectedIds: [...new Set(stringArray(session.selectedIds ?? [], '所选复制记录', RECORD_LIMIT))].filter((id) => recordIds.has(id)),
      targetGroupId: nullableId(session.targetGroupId, '目标素材库编号'), commonTags: tags(session.commonTags, '统一标签'), activeTab,
      open: booleanValue(session.open, '保存窗口状态', false),
      ...(session.saveRequest ? { saveRequest: { id: requiredString(session.saveRequest.id, '保存批次编号', 80), signature: requiredString(session.saveRequest.signature, '保存批次摘要', 128) } } : {}),
    },
    preferences: {
      captureEnabled: booleanValue(preferences.captureEnabled, '剪贴板识别开关', false),
      recentGroupId: nullableId(preferences.recentGroupId, '最近素材库编号'), lockedGroupId: nullableId(preferences.lockedGroupId, '锁定素材库编号'),
      maxRecords: boundedInteger(preferences.maxRecords, '历史数量上限', CLIPBOARD_PREFERENCE_LIMITS.maxRecords.min, CLIPBOARD_PREFERENCE_LIMITS.maxRecords.max, 100),
      retentionDays: boundedInteger(preferences.retentionDays, '历史保留天数', CLIPBOARD_PREFERENCE_LIMITS.retentionDays.min, CLIPBOARD_PREFERENCE_LIMITS.retentionDays.max, 30),
      maxBytes: boundedInteger(preferences.maxBytes, '历史容量上限', CLIPBOARD_PREFERENCE_LIMITS.maxBytes.min, CLIPBOARD_PREFERENCE_LIMITS.maxBytes.max, 12 * 1024 * 1024),
    },
  }
}

export const CLIPBOARD_COMMAND_PAYLOAD_SCHEMAS = {
  load_clipboard_state(payload) {
    const source = plainObject(payload)
    return { summaryOnly: booleanValue(source.summaryOnly, '只读取剪贴板概要', false) }
  },
  save_clipboard_state(payload) {
    const source = plainObject(payload)
    const metadata = {
      clientProtocolVersion: boundedInteger(source.clientProtocolVersion, '剪贴板写入协议版本', 1, CLIPBOARD_WRITE_PROTOCOL_VERSION, 1),
      expectedRevision: boundedInteger(source.expectedRevision, '剪贴板修订号', 0, Number.MAX_SAFE_INTEGER),
      expectedScope: requiredString(source.expectedScope, '剪贴板工作区标识', 120),
    }
    if (source.draftPatch === undefined) return { ...metadata, state: validateClipboardState(source.state) }
    const patch = plainObject(source.draftPatch, '剪贴板草稿补丁')
    if (patch.version !== 1 || source.state !== undefined) throw new Error('剪贴板草稿补丁版本不支持')
    if (new TextEncoder().encode(JSON.stringify(patch)).byteLength > CLIPBOARD_STATE_MAX_BYTES) throw new Error('剪贴板草稿超过请求容量')
    const drafts = plainObject(patch.drafts, '剪贴板草稿补丁')
    if (Object.keys(drafts).length > RECORD_LIMIT) throw new Error('剪贴板草稿数量过多')
    for (const [id, draft] of Object.entries(drafts)) { requiredString(id, '剪贴板记录编号', 120); plainObject(draft, '剪贴板草稿') }
    const removedDraftIds = stringArray(patch.removedDraftIds, '删除的草稿编号', RECORD_LIMIT)
    if (removedDraftIds.some((id) => Object.hasOwn(drafts, id))) throw new Error('剪贴板草稿补丁包含重复操作')
    // 原始记录从服务端当前修订读取；在合并后按完整协议校验会话和草稿。
    return { ...metadata, draftPatch: { version: 1, drafts, removedDraftIds, session: plainObject(patch.session, '保存会话') } }
  },
}