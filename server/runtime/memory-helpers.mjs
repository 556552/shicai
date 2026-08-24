import {
  loadSettings,
  memorySettingsFingerprint,
  normalizeDailyReviewLimit,
  normalizeDesiredRetention,
  normalizeMemoryAlgorithmMode,
  normalizeMemoryPausedStates,
  normalizeMemoryPlanGroupIds,
  normalizeMemoryPlanTags,
  normalizeNotifyTime,
} from '../db/settings.mjs'
import { parseJsonObject } from '../utils/json.mjs'
import { chunk, SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'
import { MEMORY_ALGORITHM_VERSION } from './schema.mjs'

const MAX_MYSQL_UNSIGNED_INT = 4_294_967_295
const MEMORY_FORGETTING_FACTOR = 0.2345679012
const MAX_MEMORY_COUNTER = MAX_MYSQL_UNSIGNED_INT - 1
const MAX_MEMORY_STABILITY_DAYS = 365
const MAX_MEMORY_INTERVAL_MINUTES = 365 * 24 * 60
const MEMORY_BACKFILL_BATCH_SIZE = 500
const MEMORY_ALGORITHM_CONFIGS = {
  light: {
    initial: {
      again: { difficulty: 5.5, stability: 0.25, minutes: 30 },
      hard: { difficulty: 5, stability: 1, minutes: 2 * 60 },
      good: { difficulty: 4.5, stability: 2, minutes: 2 * 24 * 60 },
      easy: { difficulty: 3.5, stability: 5, minutes: 5 * 24 * 60 },
    },
    again: { difficultyDelta: 0.55, stabilityFactor: 0.6, minStability: 0.25, minutes: 30 },
    difficultyDelta: { hard: 0.2, good: -0.2, easy: -0.55 },
    growth: { hard: [1.3, 0.35], good: [2, 1.8], easy: [3, 2.2] },
    modifier: { hard: 0.85, good: 1.15, easy: 1.35 },
    minimum: { hard: 2 * 60, good: 2 * 24 * 60, easy: 3 * 24 * 60 },
  },
  standard: {
    initial: {
      again: { difficulty: 6, stability: 0.15, minutes: 10 },
      hard: { difficulty: 5.5, stability: 0.5, minutes: 30 },
      good: { difficulty: 5, stability: 1, minutes: 24 * 60 },
      easy: { difficulty: 4, stability: 3, minutes: 3 * 24 * 60 },
    },
    again: { difficultyDelta: 0.8, stabilityFactor: 0.45, minStability: 0.15, minutes: 10 },
    difficultyDelta: { hard: 0.3, good: -0.15, easy: -0.45 },
    growth: { hard: [1.15, 0.25], good: [1.7, 1.5], easy: [2.6, 2] },
    modifier: { hard: 0.7, good: 1, easy: 1.2 },
    minimum: { hard: 30, good: 24 * 60, easy: 24 * 60 },
  },
  intensive: {
    initial: {
      again: { difficulty: 6.5, stability: 0.1, minutes: 10 },
      hard: { difficulty: 6, stability: 0.35, minutes: 20 },
      good: { difficulty: 5.2, stability: 0.75, minutes: 12 * 60 },
      easy: { difficulty: 4.5, stability: 2, minutes: 2 * 24 * 60 },
    },
    again: { difficultyDelta: 1, stabilityFactor: 0.35, minStability: 0.1, minutes: 10 },
    difficultyDelta: { hard: 0.45, good: -0.05, easy: -0.3 },
    growth: { hard: [1.05, 0.2], good: [1.35, 1.1], easy: [2.1, 1.6] },
    modifier: { hard: 0.55, good: 0.8, easy: 1 },
    minimum: { hard: 20, good: 12 * 60, easy: 24 * 60 },
  },
}
const EMPTY_MEMORY_DATA = {
  summary: {
    totalPlans: 0,
    totalReviews: 0,
    reviewedCount: 0,
    pendingCount: 0,
    dueCount: 0,
    overdueCount: 0,
    todayDueCount: 0,
    leechCount: 0,
    completionRate: 0,
    recallRate: 0,
    forgetRate: 0,
    currentStreak: 0,
    longestStreak: 0,
    shouldNotify: false,
    notificationDate: '',
    notificationText: '',
    dailyLimit: 50,
    pausedCount: 0,
  },
  dueReviews: [],
  upcomingReviews: [],
  dayCounts: [],
  reviewDayCounts: [],
  progress: {
    groupStats: [],
    stateStats: [],
  },
}

function memoryAlgorithmMode(value) {
  const text = `${value ?? ''}`.trim()
  const mode = text.includes(':') ? text.split(':').pop() : text
  return normalizeMemoryAlgorithmMode(mode)
}

function memoryAlgorithmVersion(mode) {
  return `${MEMORY_ALGORITHM_VERSION}:${normalizeMemoryAlgorithmMode(mode)}`
}
function normalizeMemoryRating(value) {
  const rating = `${value ?? ''}`.trim()
  if (['again', 'hard', 'good', 'easy'].includes(rating)) return rating
  throw new Error('记忆反馈不正确')
}

function memoryRetrievability(elapsedDays, stabilityDays) {
  const elapsed = normalizeMemoryElapsedDays(elapsedDays)
  const stability = normalizeMemoryStabilityDays(stabilityDays)
  return Math.pow(1 + MEMORY_FORGETTING_FACTOR * (elapsed / stability), -0.5)
}

function adaptiveMemoryOutcome(plan, rating) {
  const algorithmMode = memoryAlgorithmMode(plan.algorithm_version)
  const algorithm = MEMORY_ALGORITHM_CONFIGS[algorithmMode] ?? MEMORY_ALGORITHM_CONFIGS.standard
  const previousDifficulty = normalizeMemoryDifficulty(plan.difficulty)
  const previousStability = normalizeMemoryStabilityDays(plan.stability_days)
  const reviewCount = normalizeMemoryCounter(plan.review_count)
  const lapseCount = normalizeMemoryCounter(plan.lapse_count)
  const retrievability = memoryRetrievability(plan.elapsed_days, previousStability)
  const desiredRetention = normalizeDesiredRetention(plan.desired_retention)

  let difficulty
  let stability
  let intervalMinutes

  if (reviewCount === 0) {
    const initial = algorithm.initial[rating] ?? algorithm.initial.good
    difficulty = initial.difficulty
    stability = initial.stability
    intervalMinutes = initial.minutes
  } else if (rating === 'again') {
    difficulty = Math.min(10, previousDifficulty + algorithm.again.difficultyDelta)
    stability = Math.min(
      MAX_MEMORY_STABILITY_DAYS,
      Math.max(algorithm.again.minStability, previousStability * algorithm.again.stabilityFactor),
    )
    intervalMinutes = algorithm.again.minutes
  } else {
    const difficultyChange = algorithm.difficultyDelta[rating] ?? algorithm.difficultyDelta.good
    difficulty = Math.min(10, Math.max(1, previousDifficulty + difficultyChange))
    const recallGap = Math.max(0, 1 - retrievability)
    const ease = Math.max(0.1, (11 - difficulty) / 10)
    const [growthBase, growthRecall] = algorithm.growth[rating] ?? algorithm.growth.good
    const growth = growthBase + growthRecall * recallGap * (rating === 'hard' ? 1 : ease)
    stability = Math.min(MAX_MEMORY_STABILITY_DAYS, Math.max(previousStability, previousStability * growth))
    const targetDays =
      (stability / MEMORY_FORGETTING_FACTOR) * (Math.pow(desiredRetention, -2) - 1)
    const modifier = algorithm.modifier[rating] ?? algorithm.modifier.good
    intervalMinutes = Math.round(targetDays * modifier * 24 * 60)
    intervalMinutes = Math.min(MAX_MEMORY_INTERVAL_MINUTES, Math.max(algorithm.minimum[rating] ?? algorithm.minimum.good, intervalMinutes))
  }

  intervalMinutes = normalizeMemoryIntervalMinutes(intervalMinutes)
  return {
    difficulty: Math.round(difficulty * 1000) / 1000,
    stabilityDays: Math.round(stability * 1000) / 1000,
    intervalMinutes,
    intervalLabel: memoryIntervalLabel(intervalMinutes),
    state: rating === 'again' ? 'relearning' : 'review',
    reviewCount: incrementMemoryCounter(reviewCount),
    lapseCount: rating === 'again' ? incrementMemoryCounter(lapseCount) : lapseCount,
    algorithmVersion: memoryAlgorithmVersion(algorithmMode),
    retrievability,
  }
}

function finiteMemoryNumber(value, fallback) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : fallback
  } catch {
    return fallback
  }
}

function normalizeMemoryDifficulty(value) {
  return Math.min(10, Math.max(1, finiteMemoryNumber(value, 5)))
}

function normalizeMemoryStabilityDays(value) {
  return Math.min(MAX_MEMORY_STABILITY_DAYS, Math.max(0.05, finiteMemoryNumber(value, 1)))
}

function normalizeMemoryElapsedDays(value) {
  return Math.max(0, finiteMemoryNumber(value, 0))
}

function normalizeMemoryCounter(value) {
  const count = Math.floor(finiteMemoryNumber(value, 0))
  return Math.min(MAX_MEMORY_COUNTER, Math.max(0, count))
}

function incrementMemoryCounter(value) {
  return Math.min(MAX_MYSQL_UNSIGNED_INT, normalizeMemoryCounter(value) + 1)
}

function normalizeMemoryIntervalMinutes(value) {
  const minutes = Math.round(finiteMemoryNumber(value, 24 * 60))
  return Math.min(MAX_MEMORY_INTERVAL_MINUTES, Math.max(1, minutes))
}

function memoryIntervalLabel(minutes) {
  if (minutes < 60) return `${minutes} 分钟`
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} 小时`
  return `${Math.round(minutes / (24 * 60))} 天`
}

function memoryRatingLabel(rating) {
  return {
    again: '忘记',
    hard: '困难',
    good: '记得',
    easy: '熟练',
  }[rating] ?? rating
}

function normalizeMemoryStatus(status) {
  const value = `${status ?? ''}`.trim()
  if (['pending', 'reviewed', 'skipped', 'postponed'].includes(value)) return value
  throw new Error('复习状态不正确')
}

function normalizedMemoryRuleTag(value) {
  return `${value ?? ''}`.trim().replace(/^#/, '').toLowerCase()
}

function memoryRuleTags(snapshot) {
  const source = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : {}
  const tags = [
    source.randomTagFilter,
    ...(Array.isArray(source.tags) ? source.tags : []),
  ]
  const quotaText = `${source.randomTagQuotaText ?? ''}`.trim()
  if (quotaText) {
    for (const part of quotaText.split(/[,\n，、;；|]/)) {
      const [tag] = part.split(/[=:：]/)
      tags.push(tag)
    }
  }
  return new Set(tags.map(normalizedMemoryRuleTag).filter(Boolean))
}

function historyMatchesMemoryRules(row, settings) {
  const groupIds = normalizeMemoryPlanGroupIds(settings.memoryPlanGroupIds)
  if (groupIds.length && !groupIds.includes(Number(row.group_id))) return false
  const planTags = normalizeMemoryPlanTags(settings.memoryPlanTags)
  if (!planTags.length) return true
  const tags = memoryRuleTags(parseJsonObject(row.rule_snapshot))
  return planTags.some((tag) => tags.has(tag))
}

function memoryPauseSql(settings, planAlias = 'p', historyAlias = 'h') {
  const pausedStates = normalizeMemoryPausedStates(settings.memoryPausedStates)
  const pausedGroupIds = normalizeMemoryPlanGroupIds(settings.memoryPausedGroupIds)
  const clauses = []
  const params = []
  const stateValues = pausedStates.filter((state) => state !== 'leech')
  if (stateValues.length) {
    clauses.push(`${planAlias}.state NOT IN (${stateValues.map(() => '?').join(',')})`)
    params.push(...stateValues)
  }
  if (pausedStates.includes('leech')) {
    clauses.push(`${planAlias}.lapse_count < 5`)
  }
  if (pausedGroupIds.length) {
    clauses.push(`(${historyAlias}.group_id IS NULL OR ${historyAlias}.group_id NOT IN (${pausedGroupIds.map(() => '?').join(',')}))`)
    params.push(...pausedGroupIds)
  }
  return {
    sql: clauses.length ? `AND ${clauses.join(' AND ')}` : '',
    params,
  }
}

function dateKey(date) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function shiftedDateKey(key, days) {
  const date = new Date(`${key}T00:00:00`)
  date.setDate(date.getDate() + days)
  return dateKey(date)
}

function memoryStreaks(dayRows) {
  const dates = new Set(dayRows.map((row) => row.date).filter(Boolean))
  let currentStreak = 0
  let cursor = dateKey(new Date())
  while (dates.has(cursor)) {
    currentStreak += 1
    cursor = shiftedDateKey(cursor, -1)
  }

  let longestStreak = 0
  let activeStreak = 0
  let previous = ''
  for (const key of [...dates].sort()) {
    activeStreak = previous && shiftedDateKey(previous, 1) === key ? activeStreak + 1 : 1
    longestStreak = Math.max(longestStreak, activeStreak)
    previous = key
  }

  return { currentStreak, longestStreak }
}

function memoryReviewSelectSql(whereSql, orderSql, limitSql = '') {
  return `
    WITH ranked_memory_reviews AS (
      SELECT
        active_review.*,
        ROW_NUMBER() OVER (
          PARTITION BY active_review.plan_id
          ORDER BY COALESCE(active_review.postponed_until, active_review.due_at) ASC, active_review.id ASC
        ) AS active_rank
      FROM memory_reviews active_review
      WHERE active_review.status IN ('pending', 'postponed')
    )
    SELECT
      r.id,
      r.plan_id,
      r.history_id,
      r.stage,
      r.interval_minutes,
      r.interval_label,
      DATE_FORMAT(r.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      r.status,
      DATE_FORMAT(r.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
      DATE_FORMAT(r.postponed_until, '%Y-%m-%d %H:%i:%s') AS postponed_until,
      DATE_FORMAT(COALESCE(r.postponed_until, r.due_at), '%Y-%m-%d %H:%i:%s') AS effective_due_at,
      h.group_id,
      g.name AS group_name,
      h.source_label,
      h.count_requested,
      h.output_format,
      h.include_index,
      c.id AS card_id,
      c.position AS card_position,
      c.front AS card_front,
      c.answer AS card_answer,
      COALESCE(c.hint, '') AS card_hint,
      COALESCE(c.explanation, '') AS card_explanation,
      c.source_item_id,
      c.source_revision,
      c.source_checked_revision,
      c.source_hash,
      c.source_checked_hash,
      CASE
        WHEN mi.content_hash IS NOT NULL
          AND COALESCE(mi.content_hash, '') <> COALESCE(c.source_checked_hash, c.source_hash, '')
        THEN 1 ELSE 0
      END AS snapshot_outdated,
      mi.revision AS current_source_revision,
      p.state AS memory_state,
      p.difficulty,
      p.stability_days,
      p.desired_retention,
      p.review_count,
      p.lapse_count,
      p.algorithm_version,
      COALESCE(p.note, '') AS note,
      ROUND(
        100 * POW(
          1 + ${MEMORY_FORGETTING_FACTOR} * (
            GREATEST(0, TIMESTAMPDIFF(SECOND, COALESCE(p.last_reviewed_at, p.created_at), NOW())) / 86400
          ) / LEAST(${MAX_MEMORY_STABILITY_DAYS}, GREATEST(0.05, p.stability_days)),
          -0.5
        ),
        1
      ) AS retrievability,
      l.rating,
      COALESCE(NULLIF(c.answer, ''), h.result) AS result_preview,
      CHAR_LENGTH(COALESCE(NULLIF(c.answer, ''), h.result)) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS history_created_at
    FROM ranked_memory_reviews r
    INNER JOIN memory_plans p ON p.id = r.plan_id
    INNER JOIN generation_history h ON h.id = r.history_id
    LEFT JOIN memory_cards c ON c.id = p.card_id
    LEFT JOIN material_items mi ON mi.id = c.source_item_id AND mi.deleted_at IS NULL
    LEFT JOIN material_groups g ON g.id = h.group_id
    LEFT JOIN memory_review_logs l ON l.review_id = r.id AND l.undone = 0
    WHERE r.active_rank = 1 AND p.enabled = 1 AND h.deleted_at IS NULL ${whereSql}
    ${orderSql}
    ${limitSql}
  `
}

function mapMemoryReview(row) {
  return {
    id: Number(row.id),
    planId: Number(row.plan_id),
    historyId: Number(row.history_id),
    stage: Number(row.stage),
    intervalMinutes: Number(row.interval_minutes),
    intervalLabel: row.interval_label,
    dueAt: row.due_at,
    status: row.status,
    reviewedAt: row.reviewed_at,
    postponedUntil: row.postponed_until,
    effectiveDueAt: row.effective_due_at,
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.group_name,
    sourceLabel: row.source_label,
    countRequested: Number(row.count_requested),
    outputFormat: row.output_format,
    includeIndex: Number(row.include_index) !== 0,
    cardId: row.card_id === null ? null : Number(row.card_id),
    cardPosition: Number(row.card_position ?? 0),
    front: row.card_front ?? '',
    answer: row.card_answer ?? '',
    hint: row.card_hint ?? '',
    explanation: row.card_explanation ?? '',
    sourceItemId: row.source_item_id === null ? null : Number(row.source_item_id),
    sourceRevision: row.source_revision === null ? null : Number(row.source_revision),
    currentSourceRevision: row.current_source_revision === null ? null : Number(row.current_source_revision),
    snapshotOutdated: Number(row.snapshot_outdated ?? 0) !== 0,
    memoryState: row.memory_state,
    difficulty: Number(row.difficulty),
    stabilityDays: Number(row.stability_days),
    desiredRetention: Number(row.desired_retention),
    reviewCount: Number(row.review_count),
    lapseCount: Number(row.lapse_count),
    algorithmVersion: row.algorithm_version,
    note: row.note ?? '',
    retrievability: Number(row.retrievability),
    rating: row.rating,
    resultPreview: row.result_preview,
    resultLength: Number(row.result_length),
    historyCreatedAt: row.history_created_at,
  }
}

function memoryPlanSettings(settingsOrRetention) {
  if (settingsOrRetention && typeof settingsOrRetention === 'object') {
    return {
      desiredRetention: normalizeDesiredRetention(settingsOrRetention.memoryDesiredRetention),
      algorithmMode: normalizeMemoryAlgorithmMode(settingsOrRetention.memoryAlgorithmMode),
      memoryPlanGroupIds: normalizeMemoryPlanGroupIds(settingsOrRetention.memoryPlanGroupIds),
      memoryPlanTags: normalizeMemoryPlanTags(settingsOrRetention.memoryPlanTags),
    }
  }
  return {
    desiredRetention: normalizeDesiredRetention(settingsOrRetention),
    algorithmMode: 'standard',
    memoryPlanGroupIds: [],
    memoryPlanTags: [],
  }
}

function memoryCardText(value, maxLength) {
  return `${value ?? ''}`.trim().slice(0, maxLength)
}

function fallbackMemoryResultItems(result, countRequested) {
  const text = `${result ?? ''}`.trim()
  if (!text) return []
  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) {
      return parsed.map((item) => typeof item === 'string' ? item : JSON.stringify(item))
        .map((item) => item.trim())
        .filter(Boolean)
    }
  } catch {
    // 普通文本结果走下面的稳定分行规则。
  }
  const lines = text.split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)、])\s*/, '').trim())
    .filter(Boolean)
  if (lines.length > 1 || Number(countRequested) > 1) return lines
  return [text]
}

function memoryCardCandidatesFromHistory(row) {
  const payload = parseJsonObject(row.result_payload)
  const sequence = Array.isArray(payload?.sequence) ? payload.sequence : []
  const sourceName = `${row.result_name ?? row.source_label ?? row.group_name ?? '生成结果'}`.trim()
  if (sequence.length && payload.items && typeof payload.items === 'object') {
    return sequence.map((sourceId, position) => {
      const item = payload.items[String(sourceId)] ?? {}
      const sourceItemId = Number(sourceId)
      const itemId = Number.isFinite(sourceItemId) && sourceItemId > 0 ? sourceItemId : position + 1
      const itemType = ['text', 'image', 'gallery', 'mixed'].includes(item.itemType) ? item.itemType : 'text'
      const title = memoryCardText(item.title, 500)
      const text = memoryCardText(item.text, 200_000)
      const snapshot = {
        version: 1,
        position,
        item: {
          itemId,
          groupId: Number(item.groupId) || undefined,
          itemType,
          title: title || null,
          text,
          assetIds: Array.isArray(item.assetIds)
            ? item.assetIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)
            : [],
        },
      }
      return {
        itemKey: `${position}:${itemId}`,
        position,
        sourceItemId: Number.isFinite(sourceItemId) && sourceItemId > 0 ? sourceItemId : null,
        front: title || `${sourceName} · 第 ${position + 1} 项`,
        answer: text || (itemType === 'text' ? title : '查看图片'),
        hint: '',
        explanation: '',
        snapshot,
      }
    })
  }

  return fallbackMemoryResultItems(row.result, row.count_requested).map((answer, position) => ({
    itemKey: `text:${position}`,
    position,
    sourceItemId: null,
    sourceRevision: null,
    sourceHash: null,
    front: `${sourceName} · 第 ${position + 1} 项`,
    answer: memoryCardText(answer, 200_000),
    hint: '',
    explanation: '',
    snapshot: {
      version: 1,
      position,
      item: {
        itemId: position + 1,
        itemType: 'text',
        title: null,
        text: memoryCardText(answer, 200_000),
        assetIds: [],
      },
    },
  }))
}

async function loadHistoryMemoryCardCandidates(conn, historyId) {
  const [rows] = await conn.execute(
    `SELECT h.id, h.result_name, h.source_label, g.name AS group_name, h.count_requested,
       h.result, h.result_payload
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id
     WHERE h.id = ? AND h.deleted_at IS NULL`,
    [historyId],
  )
  if (!rows.length) throw new Error('历史记录不存在')
  const candidates = memoryCardCandidatesFromHistory(rows[0])
  const sourceIds = [...new Set(candidates.map((candidate) => candidate.sourceItemId).filter(Boolean))]
  if (!sourceIds.length) return candidates
  const [revisionRows] = await conn.query(
    `SELECT id, revision, content_hash FROM material_items WHERE id IN (${sourceIds.map(() => '?').join(',')})`,
    sourceIds,
  )
  const revisions = new Map(revisionRows.map((row) => [Number(row.id), Math.max(1, Number(row.revision) || 1)]))
  const hashes = new Map(revisionRows.map((row) => [Number(row.id), `${row.content_hash ?? ''}`.trim() || null]))
  return candidates.map((candidate) => ({
    ...candidate,
    sourceRevision: candidate.sourceItemId ? revisions.get(candidate.sourceItemId) ?? null : null,
    sourceHash: candidate.sourceItemId ? hashes.get(candidate.sourceItemId) ?? null : null,
  }))
}

async function insertMemoryCardCandidate(conn, historyId, candidate) {
  await conn.execute(
    `INSERT IGNORE INTO memory_cards
      (history_id, source_item_id, item_key, position, front, answer, hint, explanation,
       snapshot_json, source_revision, source_checked_revision, source_hash, source_checked_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      historyId,
      candidate.sourceItemId,
      candidate.itemKey,
      candidate.position,
      memoryCardText(candidate.front, 10_000),
      memoryCardText(candidate.answer, 200_000),
      memoryCardText(candidate.hint, 10_000) || null,
      memoryCardText(candidate.explanation, 200_000) || null,
      JSON.stringify(candidate.snapshot),
      candidate.sourceRevision,
      candidate.sourceRevision,
      candidate.sourceHash,
      candidate.sourceHash,
    ],
  )
  const [rows] = await conn.execute(
    'SELECT id FROM memory_cards WHERE history_id = ? AND item_key = ?',
    [historyId, candidate.itemKey],
  )
  return Number(rows[0]?.id)
}

async function createPlanForMemoryCard(conn, historyId, cardId, planSettings) {
  const [insertResult] = await conn.execute(
    `INSERT IGNORE INTO memory_plans
      (history_id, card_id, desired_retention, due_at, algorithm_version)
     SELECT ?, ?, ?, DATE_ADD(created_at, INTERVAL 10 MINUTE), ?
     FROM generation_history WHERE id = ? AND deleted_at IS NULL`,
    [
      historyId,
      cardId,
      planSettings.desiredRetention,
      memoryAlgorithmVersion(planSettings.algorithmMode),
      historyId,
    ],
  )
  const [planRows] = await conn.execute(
    'SELECT id FROM memory_plans WHERE card_id = ?',
    [cardId],
  )
  const planId = Number(planRows[0]?.id)
  if (!planId) throw new Error('无法创建记忆计划')
  if (insertResult.affectedRows) {
    await conn.execute(
      `INSERT INTO memory_reviews
        (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
       SELECT ?, ?, 1, 10, '10 分钟', DATE_ADD(created_at, INTERVAL 10 MINUTE)
       FROM generation_history WHERE id = ?`,
      [planId, historyId, historyId],
    )
  }
  return Boolean(insertResult.affectedRows)
}

async function ensureMemoryCardsForHistory(conn, historyId, settingsOrRetention = 0.9) {
  const planSettings = memoryPlanSettings(settingsOrRetention)
  const candidates = await loadHistoryMemoryCardCandidates(conn, historyId)
  if (!candidates.length) return 0
  await conn.query(
    `INSERT IGNORE INTO memory_cards
      (history_id, source_item_id, item_key, position, front, answer, hint, explanation,
       snapshot_json, source_revision, source_checked_revision, source_hash, source_checked_hash)
     VALUES ?`,
    [candidates.map((candidate) => [
      historyId,
      candidate.sourceItemId,
      candidate.itemKey,
      candidate.position,
      memoryCardText(candidate.front, 10_000),
      memoryCardText(candidate.answer, 200_000),
      memoryCardText(candidate.hint, 10_000) || null,
      memoryCardText(candidate.explanation, 200_000) || null,
      JSON.stringify(candidate.snapshot),
      candidate.sourceRevision,
      candidate.sourceRevision,
      candidate.sourceHash,
      candidate.sourceHash,
    ])],
  )
  const [planResult] = await conn.execute(
    `INSERT IGNORE INTO memory_plans
      (history_id, card_id, desired_retention, due_at, algorithm_version)
     SELECT ?, c.id, ?, DATE_ADD(h.created_at, INTERVAL 10 MINUTE), ?
     FROM memory_cards c
     INNER JOIN generation_history h ON h.id = c.history_id AND h.deleted_at IS NULL
     WHERE c.history_id = ?`,
    [historyId, planSettings.desiredRetention, memoryAlgorithmVersion(planSettings.algorithmMode), historyId],
  )
  await conn.execute(
    `INSERT INTO memory_reviews (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
     SELECT p.id, p.history_id, 1, 10, '10 分钟', DATE_ADD(h.created_at, INTERVAL 10 MINUTE)
     FROM memory_plans p
     INNER JOIN generation_history h ON h.id = p.history_id
     WHERE p.history_id = ?
       AND NOT EXISTS (SELECT 1 FROM memory_reviews r WHERE r.plan_id = p.id)`,
    [historyId],
  )
  return Number(planResult.affectedRows ?? 0)
}

async function loadMemoryCardCandidates(conn, historyId) {
  const candidates = await loadHistoryMemoryCardCandidates(conn, historyId)
  const [rows] = await conn.execute(
    `SELECT c.id AS card_id, c.item_key, c.front, c.answer, c.hint, c.explanation,
       p.id AS plan_id, p.enabled
     FROM memory_cards c
     LEFT JOIN memory_plans p ON p.card_id = c.id
     WHERE c.history_id = ?`,
    [historyId],
  )
  const existing = new Map(rows.map((row) => [row.item_key, row]))
  return candidates.map((candidate) => {
    const row = existing.get(candidate.itemKey)
    return {
      cardId: row?.card_id ? Number(row.card_id) : null,
      planId: row?.plan_id ? Number(row.plan_id) : null,
      itemKey: candidate.itemKey,
      position: candidate.position,
      sourceItemId: candidate.sourceItemId,
      front: row?.front ?? candidate.front,
      answer: row?.answer ?? candidate.answer,
      hint: row?.hint ?? candidate.hint,
      explanation: row?.explanation ?? candidate.explanation,
      selected: Number(row?.enabled ?? 0) !== 0,
      itemType: candidate.snapshot.item.itemType,
      hasMedia: candidate.snapshot.item.assetIds.length > 0,
      assetIds: candidate.snapshot.item.assetIds,
    }
  })
}

async function syncMemoryCardsForHistory(conn, historyId, cardDrafts, settingsOrRetention = 0.9) {
  const candidates = await loadHistoryMemoryCardCandidates(conn, historyId)
  const candidateByPosition = new Map(candidates.map((candidate) => [candidate.position, candidate]))
  const selected = []
  for (const draft of Array.isArray(cardDrafts) ? cardDrafts : []) {
    const candidate = candidateByPosition.get(Number(draft.position))
    if (!candidate) continue
    selected.push({
      candidate,
      front: memoryCardText(draft.front ?? candidate.front, 10_000),
      answer: memoryCardText(draft.answer ?? candidate.answer, 200_000),
      hint: memoryCardText(draft.hint, 10_000) || null,
      explanation: memoryCardText(draft.explanation, 200_000) || null,
    })
  }
  await conn.execute(
    `UPDATE memory_plans
     SET enabled = 0
     WHERE history_id = ? AND card_id IS NOT NULL`,
    [historyId],
  )
  if (!selected.length) return 0

  // 中文注释：选卡后一次性插入/回写卡片、计划与缺省复习，避免每张卡 6–8 次往返。
  await conn.query(
    `INSERT IGNORE INTO memory_cards
      (history_id, source_item_id, item_key, position, front, answer, hint, explanation,
       snapshot_json, source_revision, source_checked_revision, source_hash, source_checked_hash)
     VALUES ?`,
    [selected.map(({ candidate, front, answer, hint, explanation }) => [
      historyId,
      candidate.sourceItemId,
      candidate.itemKey,
      candidate.position,
      front,
      answer,
      hint,
      explanation,
      JSON.stringify(candidate.snapshot),
      candidate.sourceRevision,
      candidate.sourceRevision,
      candidate.sourceHash,
      candidate.sourceHash,
    ])],
  )
  const keys = selected.map(({ candidate }) => candidate.itemKey)
  const [cardRows] = await conn.execute(
    `SELECT id, item_key FROM memory_cards
     WHERE history_id = ? AND item_key IN (${keys.map(() => '?').join(',')})`,
    [historyId, ...keys],
  )
  const cardIdByKey = new Map(cardRows.map((row) => [row.item_key, Number(row.id)]))
  const selectedCards = selected.flatMap((entry) => {
    const cardId = cardIdByKey.get(entry.candidate.itemKey)
    return cardId ? [{ ...entry, cardId }] : []
  })
  if (!selectedCards.length) return 0

  const planSettings = memoryPlanSettings(settingsOrRetention)
  for (const batch of chunk(selectedCards, SQL_BATCH_SIZE)) {
    const ids = batch.map((entry) => entry.cardId)
    const cases = batch.map(() => 'WHEN ? THEN ?').join(' ')
    await conn.execute(
      `UPDATE memory_cards
       SET front = CASE id ${cases} ELSE front END,
           answer = CASE id ${cases} ELSE answer END,
           hint = CASE id ${cases} ELSE hint END,
           explanation = CASE id ${cases} ELSE explanation END
       WHERE history_id = ? AND id IN (${ids.map(() => '?').join(',')})`,
      [
        ...batch.flatMap((entry) => [entry.cardId, entry.front]),
        ...batch.flatMap((entry) => [entry.cardId, entry.answer]),
        ...batch.flatMap((entry) => [entry.cardId, entry.hint]),
        ...batch.flatMap((entry) => [entry.cardId, entry.explanation]),
        historyId,
        ...ids,
      ],
    )
    await conn.execute(
      `INSERT IGNORE INTO memory_plans
        (history_id, card_id, desired_retention, due_at, algorithm_version)
       SELECT ?, c.id, ?, DATE_ADD(h.created_at, INTERVAL 10 MINUTE), ?
       FROM memory_cards c
       INNER JOIN generation_history h ON h.id = c.history_id AND h.deleted_at IS NULL
       WHERE c.history_id = ? AND c.id IN (${ids.map(() => '?').join(',')})`,
      [
        historyId,
        planSettings.desiredRetention,
        memoryAlgorithmVersion(planSettings.algorithmMode),
        historyId,
        ...ids,
      ],
    )
    await conn.execute(
      `UPDATE memory_plans SET enabled = 1 WHERE history_id = ? AND card_id IN (${ids.map(() => '?').join(',')})`,
      [historyId, ...ids],
    )
    await conn.execute(
      `INSERT INTO memory_reviews (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
       SELECT p.id, p.history_id,
         COALESCE((SELECT MAX(r.stage) FROM memory_reviews r WHERE r.plan_id = p.id), 0) + 1,
         10, '10 分钟', DATE_ADD(NOW(), INTERVAL 10 MINUTE)
       FROM memory_plans p
       WHERE p.history_id = ?
         AND p.card_id IN (${ids.map(() => '?').join(',')})
         AND p.enabled = 1
         AND NOT EXISTS (
           SELECT 1 FROM memory_reviews pending
           WHERE pending.plan_id = p.id AND pending.status IN ('pending', 'postponed')
         )`,
      [historyId, ...ids],
    )
  }
  return selectedCards.length
}

async function atomizeLegacyMemoryPlans(conn) {
  const [legacyPlans] = await conn.query(
    `SELECT p.id, p.history_id
     FROM memory_plans p
     INNER JOIN generation_history h ON h.id = p.history_id AND h.deleted_at IS NULL
     WHERE p.card_id IS NULL
     ORDER BY p.id ASC
     LIMIT ${MEMORY_BACKFILL_BATCH_SIZE}`,
  )
  for (const legacy of legacyPlans) {
    const historyId = Number(legacy.history_id)
    const candidates = await loadHistoryMemoryCardCandidates(conn, historyId)
    const cardIds = []
    for (const candidate of candidates) {
      cardIds.push(await insertMemoryCardCandidate(conn, historyId, candidate))
    }
    if (!cardIds.length) continue
    await conn.execute(
      'UPDATE memory_plans SET card_id = ? WHERE id = ? AND card_id IS NULL',
      [cardIds[0], legacy.id],
    )
    const [pendingRows] = await conn.execute(
      `SELECT history_id, stage, interval_minutes, interval_label, due_at, status,
         reviewed_at, postponed_until
       FROM memory_reviews
       WHERE plan_id = ? AND status IN ('pending', 'postponed')
       ORDER BY COALESCE(postponed_until, due_at), id
       LIMIT 1`,
      [legacy.id],
    )
    for (const cardId of cardIds.slice(1)) {
      const [insertResult] = await conn.execute(
        `INSERT IGNORE INTO memory_plans
          (history_id, card_id, enabled, state, difficulty, stability_days, desired_retention,
           review_count, lapse_count, last_reviewed_at, due_at, algorithm_version)
         SELECT history_id, ?, enabled, state, difficulty, stability_days, desired_retention,
           review_count, lapse_count, last_reviewed_at, due_at, algorithm_version
         FROM memory_plans WHERE id = ?`,
        [cardId, legacy.id],
      )
      if (!insertResult.affectedRows || !pendingRows.length) continue
      const review = pendingRows[0]
      await conn.execute(
        `INSERT INTO memory_reviews
          (plan_id, history_id, stage, interval_minutes, interval_label, due_at, status,
           reviewed_at, postponed_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          insertResult.insertId,
          review.history_id,
          review.stage,
          review.interval_minutes,
          review.interval_label,
          review.due_at,
          review.status,
          review.reviewed_at,
          review.postponed_until,
        ],
      )
    }
  }
  return legacyPlans.length
}

async function createMemoryPlanForHistory(conn, historyId, settingsOrRetention = 0.9) {
  const planSettings = memoryPlanSettings(settingsOrRetention)
  const [historyRows] = await conn.execute(
    'SELECT id, group_id, rule_snapshot FROM generation_history WHERE id = ? AND deleted_at IS NULL',
    [historyId],
  )
  const history = historyRows[0]
  if (!history || !historyMatchesMemoryRules(history, planSettings)) return false
  return (await ensureMemoryCardsForHistory(conn, historyId, settingsOrRetention)) > 0
}

async function backfillMemoryPlans(conn) {
  const settings = await loadSettings(conn)
  let count = 0
  let lastHistoryId = 0
  while (true) {
    const [rows] = await conn.query(
      `SELECT h.id, h.group_id, h.rule_snapshot
       FROM generation_history h
       LEFT JOIN memory_plans p ON p.history_id = h.id
       WHERE p.id IS NULL AND h.deleted_at IS NULL AND h.id > ?
       ORDER BY h.id ASC
       LIMIT ${MEMORY_BACKFILL_BATCH_SIZE}`,
      [lastHistoryId],
    )
    if (!rows.length) break
    for (const row of rows) {
      if (historyMatchesMemoryRules(row, settings)) {
        const created = await createMemoryPlanForHistory(conn, Number(row.id), settings)
        if (created) count += 1
      }
    }
    lastHistoryId = Number(rows[rows.length - 1].id)
    if (rows.length < MEMORY_BACKFILL_BATCH_SIZE) break
  }

  return count
}

const MEMORY_DATA_CACHE_MS = 30_000
let memoryDataCache = null

function invalidateMemoryDataCache() {
  memoryDataCache = null
}

async function loadMemoryData(conn, settings) {
  if (!settings.memoryEnabled) return EMPTY_MEMORY_DATA
  const cacheKey = memorySettingsFingerprint(settings)
  if (memoryDataCache?.key === cacheKey && memoryDataCache.expiresAt > Date.now()) {
    return memoryDataCache.value
  }
  const value = loadMemoryDataUncached(conn, settings).catch((error) => {
    if (memoryDataCache?.value === value) memoryDataCache = null
    throw error
  })
  memoryDataCache = { expiresAt: Date.now() + MEMORY_DATA_CACHE_MS, key: cacheKey, value }
  return value
}

async function loadMemoryDataUncached(conn, settings) {
  const limit = normalizeDailyReviewLimit(settings.memoryMaxDailyReviews)
  const notifyTime = normalizeNotifyTime(settings.memoryNotifyTime)
  const pause = memoryPauseSql(settings)

  const [dueRows] = await conn.query(
    memoryReviewSelectSql(
      `AND ((r.status = 'pending' AND r.due_at <= NOW())
        OR (r.status = 'postponed' AND (r.postponed_until <= NOW() OR (r.postponed_until IS NULL AND r.due_at <= NOW()))))
       ${pause.sql}`,
      'ORDER BY p.lapse_count DESC, COALESCE(r.postponed_until, r.due_at) ASC',
      `LIMIT ${limit}`,
    ),
    pause.params,
  )
  const [upcomingRows] = await conn.query(
    memoryReviewSelectSql(
      `AND ((r.status = 'pending' AND r.due_at > NOW())
        OR (r.status = 'postponed' AND (r.postponed_until > NOW() OR (r.postponed_until IS NULL AND r.due_at > NOW()))))
       ${pause.sql}`,
      'ORDER BY COALESCE(r.postponed_until, r.due_at) ASC, r.stage ASC',
      'LIMIT 20',
    ),
    pause.params,
  )

  const pausePredicate = pause.sql ? pause.sql.replace(/^AND\s+/, '') : '1 = 1'
  const [[planTotals]] = await conn.query(`
    SELECT
      COUNT(*) AS total_plans,
      SUM(p.lapse_count >= 5) AS leech_count,
      SUM(NOT (${pausePredicate})) AS paused_count
    FROM memory_plans p
    INNER JOIN generation_history h ON h.id = p.history_id
    WHERE p.enabled = 1 AND h.deleted_at IS NULL
  `, pause.params)
  const [[reviewTotals]] = await conn.query(`
    SELECT
      SUM(r.status <> 'superseded') AS total_reviews,
      COUNT(DISTINCT CASE WHEN r.status IN ('pending', 'postponed') AND ${pausePredicate} THEN r.plan_id END) AS pending_count,
      COUNT(DISTINCT CASE WHEN ((r.status = 'pending' AND r.due_at <= NOW()) OR (r.status = 'postponed' AND (r.postponed_until <= NOW() OR (r.postponed_until IS NULL AND r.due_at <= NOW())))) AND ${pausePredicate} THEN r.plan_id END) AS due_count,
      COUNT(DISTINCT CASE WHEN ((r.status = 'pending' AND r.due_at < CURDATE()) OR (r.status = 'postponed' AND (r.postponed_until < CURDATE() OR (r.postponed_until IS NULL AND r.due_at < CURDATE())))) AND ${pausePredicate} THEN r.plan_id END) AS overdue_count,
      COUNT(DISTINCT CASE WHEN ((r.status = 'pending' AND r.due_at >= CURDATE() AND r.due_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)) OR (r.status = 'postponed' AND ((r.postponed_until >= CURDATE() AND r.postponed_until < DATE_ADD(CURDATE(), INTERVAL 1 DAY)) OR (r.postponed_until IS NULL AND r.due_at >= CURDATE() AND r.due_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY))))) AND ${pausePredicate} THEN r.plan_id END) AS today_due_count
    FROM memory_reviews r
    INNER JOIN memory_plans p ON p.id = r.plan_id
    INNER JOIN generation_history h ON h.id = r.history_id
    WHERE p.enabled = 1 AND h.deleted_at IS NULL
  `, [...pause.params, ...pause.params, ...pause.params, ...pause.params])
  const [[logTotals]] = await conn.query(`
    SELECT
      COUNT(*) AS reviewed_count,
      COALESCE(ROUND(100 * AVG(l.rating <> 'again')), 0) AS recall_rate,
      COALESCE(ROUND(100 * AVG(l.rating = 'again')), 0) AS forget_rate
    FROM memory_review_logs l
    INNER JOIN generation_history h ON h.id = l.history_id
    WHERE l.undone = 0 AND h.deleted_at IS NULL
  `)
  const [[clock]] = await conn.query(`
    SELECT
      DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS notification_date,
      NOW() >= STR_TO_DATE(CONCAT(CURDATE(), ' ', ?), '%Y-%m-%d %H:%i') AS after_notify_time
  `, [notifyTime])
  const totals = { ...planTotals, ...reviewTotals, ...logTotals, ...clock }

  const [dayRows] = await conn.query(`
    SELECT
      DATE_FORMAT(day_date, '%Y-%m-%d') AS date,
      COUNT(DISTINCT plan_id) AS count
    FROM (
      SELECT r.plan_id, DATE(COALESCE(r.postponed_until, r.due_at)) AS day_date
      FROM memory_reviews r
      INNER JOIN memory_plans p ON p.id = r.plan_id
      INNER JOIN generation_history h ON h.id = r.history_id
      WHERE p.enabled = 1
        AND h.deleted_at IS NULL
        AND r.status IN ('pending', 'postponed')
        ${pause.sql}
        AND ((r.status = 'pending' AND r.due_at >= CURDATE() AND r.due_at < DATE_ADD(CURDATE(), INTERVAL 30 DAY))
          OR (r.status = 'postponed' AND ((r.postponed_until >= CURDATE() AND r.postponed_until < DATE_ADD(CURDATE(), INTERVAL 30 DAY))
            OR (r.postponed_until IS NULL AND r.due_at >= CURDATE() AND r.due_at < DATE_ADD(CURDATE(), INTERVAL 30 DAY)))))
    ) AS due_days
    GROUP BY day_date
    ORDER BY day_date ASC
  `, pause.params)

  const [reviewDayRows] = await conn.query(`
    SELECT
      DATE_FORMAT(l.reviewed_at, '%Y-%m-%d') AS date,
      COUNT(*) AS count,
      SUM(l.rating <> 'again') AS remembered_count,
      SUM(l.rating = 'again') AS forgotten_count,
      COALESCE(ROUND(100 * AVG(l.rating <> 'again')), 0) AS recall_rate,
      COALESCE(ROUND(100 * AVG(l.rating = 'again')), 0) AS forget_rate
    FROM memory_review_logs l
    INNER JOIN generation_history h ON h.id = l.history_id
    WHERE l.undone = 0
      AND h.deleted_at IS NULL
      AND l.reviewed_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY)
      AND l.reviewed_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)
    GROUP BY DATE_FORMAT(l.reviewed_at, '%Y-%m-%d')
    ORDER BY date ASC
  `)

  const [streakRows] = await conn.query(`
    SELECT DATE_FORMAT(l.reviewed_at, '%Y-%m-%d') AS date
    FROM memory_review_logs l
    INNER JOIN generation_history h ON h.id = l.history_id
    WHERE l.undone = 0
      AND h.deleted_at IS NULL
      AND l.reviewed_at >= DATE_SUB(CURDATE(), INTERVAL 365 DAY)
    GROUP BY DATE_FORMAT(l.reviewed_at, '%Y-%m-%d')
    ORDER BY date ASC
  `)

  const [groupStatsRows] = await conn.query(`
    SELECT
      h.group_id,
      COALESCE(g.name, h.source_label, '未分组') AS group_name,
      COUNT(DISTINCT p.id) AS total_plans,
      COUNT(DISTINCT CASE WHEN ((r.status = 'pending' AND r.due_at <= NOW()) OR (r.status = 'postponed' AND (r.postponed_until <= NOW() OR (r.postponed_until IS NULL AND r.due_at <= NOW())))) ${pause.sql} THEN r.plan_id END) AS due_count,
      COUNT(DISTINCT l.id) AS reviewed_count,
      COALESCE(ROUND(100 * AVG(l.rating <> 'again')), 0) AS recall_rate
    FROM memory_plans p
    INNER JOIN generation_history h ON h.id = p.history_id
    LEFT JOIN material_groups g ON g.id = h.group_id
    LEFT JOIN memory_reviews r ON r.plan_id = p.id
    LEFT JOIN memory_review_logs l ON l.plan_id = p.id AND l.undone = 0
    WHERE p.enabled = 1 AND h.deleted_at IS NULL
    GROUP BY h.group_id, COALESCE(g.name, h.source_label, '未分组')
    ORDER BY total_plans DESC, group_name ASC
    LIMIT 12
  `, pause.params)
  const [stateStatsRows] = await conn.query(`
    SELECT
      p.state,
      COUNT(DISTINCT p.id) AS total_plans,
      COUNT(DISTINCT CASE WHEN (r.status = 'pending' AND r.due_at <= NOW()) OR (r.status = 'postponed' AND (r.postponed_until <= NOW() OR (r.postponed_until IS NULL AND r.due_at <= NOW()))) THEN r.plan_id END) AS due_count,
      COUNT(DISTINCT l.id) AS reviewed_count,
      COALESCE(ROUND(100 * AVG(l.rating <> 'again')), 0) AS recall_rate
    FROM memory_plans p
    INNER JOIN generation_history h ON h.id = p.history_id
    LEFT JOIN memory_reviews r ON r.plan_id = p.id
    LEFT JOIN memory_review_logs l ON l.plan_id = p.id AND l.undone = 0
    WHERE p.enabled = 1 AND h.deleted_at IS NULL
    GROUP BY p.state
    ORDER BY FIELD(p.state, 'learning', 'relearning', 'review'), p.state
  `)

  const totalReviews = Number(totals.total_reviews ?? 0)
  const reviewedCount = Number(totals.reviewed_count ?? 0)
  const dueCount = Number(totals.due_count ?? 0)
  const overdueCount = Number(totals.overdue_count ?? 0)
  const shouldNotify = Boolean(Number(totals.after_notify_time)) && dueCount > 0
  const streaks = memoryStreaks(streakRows)
  const notificationText = shouldNotify
    ? `记忆提醒：今天有 ${dueCount} 张卡片需要复习，其中 ${overdueCount} 张已逾期`
    : ''

  return {
    summary: {
      totalPlans: Number(totals.total_plans ?? 0),
      totalReviews,
      reviewedCount,
      pendingCount: Number(totals.pending_count ?? 0),
      dueCount,
      overdueCount,
      todayDueCount: Number(totals.today_due_count ?? 0),
      leechCount: Number(totals.leech_count ?? 0),
      dailyLimit: limit,
      pausedCount: Number(totals.paused_count ?? 0),
      currentStreak: streaks.currentStreak,
      longestStreak: streaks.longestStreak,
      recallRate: Number(totals.recall_rate ?? 0),
      forgetRate: Number(totals.forget_rate ?? 0),
      completionRate: totalReviews ? Math.min(100, Math.round((reviewedCount / totalReviews) * 100)) : 0,
      shouldNotify,
      notificationDate: totals.notification_date ?? '',
      notificationText,
    },
    dueReviews: dueRows.map(mapMemoryReview),
    upcomingReviews: upcomingRows.map(mapMemoryReview),
    dayCounts: dayRows.map((row) => ({
      date: row.date,
      count: Number(row.count),
    })),
    reviewDayCounts: reviewDayRows.map((row) => ({
      date: row.date,
      count: Number(row.count),
      rememberedCount: Number(row.remembered_count ?? 0),
      forgottenCount: Number(row.forgotten_count ?? 0),
      recallRate: Number(row.recall_rate ?? 0),
      forgetRate: Number(row.forget_rate ?? 0),
    })),
    progress: {
      groupStats: groupStatsRows.map((row) => ({
        groupId: row.group_id === null ? null : Number(row.group_id),
        groupName: row.group_name,
        totalPlans: Number(row.total_plans ?? 0),
        dueCount: Number(row.due_count ?? 0),
        reviewedCount: Number(row.reviewed_count ?? 0),
        recallRate: Number(row.recall_rate ?? 0),
      })),
      stateStats: stateStatsRows.map((row) => ({
        state: row.state,
        totalPlans: Number(row.total_plans ?? 0),
        dueCount: Number(row.due_count ?? 0),
        reviewedCount: Number(row.reviewed_count ?? 0),
        recallRate: Number(row.recall_rate ?? 0),
      })),
    },
  }
}

export {
  EMPTY_MEMORY_DATA,
  adaptiveMemoryOutcome,
  backfillMemoryPlans,
  createMemoryPlanForHistory,
  incrementMemoryCounter,
  invalidateMemoryDataCache,
  loadMemoryCardCandidates,
  loadMemoryData,
  atomizeLegacyMemoryPlans as migrateLegacyMemoryPlans,
  mapMemoryReview,
  memoryIntervalLabel,
  memoryCardCandidatesFromHistory,
  memoryPauseSql,
  memoryRatingLabel,
  memoryReviewSelectSql,
  normalizeMemoryCounter,
  normalizeMemoryDifficulty,
  normalizeMemoryElapsedDays,
  normalizeMemoryRating,
  normalizeMemoryStabilityDays,
  normalizeMemoryStatus,
  syncMemoryCardsForHistory,
}
