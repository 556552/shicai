import {
  allowedValue,
  booleanValue,
  boundedInteger,
  optionalString,
  plainObject,
  positiveInteger,
} from './commandSchemaUtils.mjs'

const READING_STATUSES = new Set(['unread', 'reading', 'read'])
const READING_ANNOTATION_TYPES = new Set(['highlight', 'note', 'bookmark'])
const MAX_READING_POSITION = 100_000_000

function validateReadingItem(payload) {
  const source = plainObject(payload)
  return { ...source, itemId: positiveInteger(source.itemId, '阅读素材 ID') }
}

function validateSaveReadingProgress(payload) {
  const source = validateReadingItem(payload)
  const progress = Number(source.progress)
  if (!Number.isFinite(progress) || progress < 0 || progress > 1) throw new Error('阅读进度必须在 0-1 之间')
  return {
    ...source,
    progress: Math.round(progress * 10_000) / 10_000,
    positionOffset: boundedInteger(source.positionOffset, '阅读位置', 0, MAX_READING_POSITION, 0),
    positionLabel: optionalString(source.positionLabel, '阅读位置说明', 200) ?? '',
    ...(source.status === undefined
      ? {}
      : { status: allowedValue(source.status, READING_STATUSES, '阅读状态', 'unread') }),
  }
}

function validateSaveReadingAnnotation(payload) {
  const source = validateReadingItem(payload)
  const annotationType = allowedValue(source.annotationType, READING_ANNOTATION_TYPES, '标注类型', 'highlight')
  const startOffset = boundedInteger(source.startOffset, '标注开始位置', 0, MAX_READING_POSITION, 0)
  const endOffset = boundedInteger(source.endOffset, '标注结束位置', 0, MAX_READING_POSITION, startOffset)
  if (endOffset < startOffset) throw new Error('标注结束位置不能早于开始位置')
  if (annotationType !== 'bookmark' && endOffset === startOffset) throw new Error('请先选择要标注的正文')
  const color = optionalString(source.color, '高亮颜色', 20) ?? ''
  if (color && !/^(?:#[0-9a-f]{3,8}|[a-z][a-z0-9_-]{0,19})$/i.test(color)) throw new Error('高亮颜色不正确')
  return {
    ...source,
    id: source.id === undefined || source.id === null ? null : positiveInteger(source.id, '标注 ID'),
    annotationType,
    startOffset,
    endOffset,
    note: optionalString(source.note, '批注内容', 10_000) ?? '',
    color,
  }
}

function validateDeleteReadingAnnotation(payload) {
  const source = validateReadingItem(payload)
  return { ...source, id: positiveInteger(source.id, '标注 ID') }
}

function validateGenerateReadingInsights(payload) {
  const source = validateReadingItem(payload)
  return { ...source, force: booleanValue(source.force, '重新生成摘要', false) }
}

function validateCreateFromReadingAnnotation(payload) {
  const source = plainObject(payload)
  const targetGroupId = source.targetGroupId === undefined || source.targetGroupId === null || `${source.targetGroupId}`.trim() === ''
    ? null
    : positiveInteger(source.targetGroupId, '目标素材库 ID')
  return {
    ...source,
    annotationId: positiveInteger(source.annotationId, '标注 ID'),
    targetGroupId,
  }
}

export const READING_COMMAND_PAYLOAD_SCHEMAS = {
  create_material_from_reading_annotation: validateCreateFromReadingAnnotation,
  create_memory_card_from_reading_annotation: validateCreateFromReadingAnnotation,
  delete_reading_annotation: validateDeleteReadingAnnotation,
  generate_reading_insights: validateGenerateReadingInsights,
  get_reading_workspace: validateReadingItem,
  save_reading_annotation: validateSaveReadingAnnotation,
  save_reading_progress: validateSaveReadingProgress,
}
