import {
  MAX_ARRAY_LENGTH,
  allowedValue,
  boundedInteger,
  emptyPayload,
  nullablePositiveInteger,
  objectArray,
  optionalString,
  optionalText,
  plainObject,
  requiredString,
  requiredText,
  validateGroupIdPayload,
  validateIdPayload,
} from './commandSchemaUtils.mjs'

const MEMORY_REVIEW_STATUSES = new Set(['pending', 'reviewed', 'skipped', 'postponed'])
const MEMORY_RATINGS = new Set(['again', 'hard', 'good', 'easy'])
const MEMORY_LEECH_ACTIONS = new Set(['postpone', 'reset'])
const MEMORY_SNAPSHOT_STRATEGIES = new Set(['keep', 'update'])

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

export const MEMORY_COMMAND_PAYLOAD_SCHEMAS = {
  adjust_memory_weights: validateGroupIdPayload,
  backfill_memory_plans: validateGroupIdPayload,
  batch_handle_memory_leeches: validateBatchHandleMemoryLeeches,
  export_memory_reviews: emptyPayload,
  load_memory_card_candidates: (payload) => validateIdPayload(payload, 'historyId', '历史 ID'),
  load_memory_card_detail: (payload) => validateIdPayload(payload, 'id', '复习 ID'),
  load_memory_timeline: validateMemoryTimeline,
  rate_memory_review: validateRateMemoryReview,
  resolve_memory_card_snapshot: validateMemorySnapshotResolution,
  sync_memory_cards: validateSyncMemoryCards,
  undo_last_memory_review: validateGroupIdPayload,
  update_memory_plan_note: validateUpdateMemoryPlanNote,
  update_memory_review_status: validateMemoryReviewStatus,
}
