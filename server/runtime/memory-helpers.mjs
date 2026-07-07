import {
  loadSettings,
  normalizeDailyReviewLimit,
  normalizeDesiredRetention,
  normalizeMemoryAlgorithmMode,
  normalizeMemoryPausedStates,
  normalizeMemoryPlanGroupIds,
  normalizeMemoryPlanTags,
  normalizeNotifyTime,
} from '../db/settings.mjs'
import { parseJsonObject } from '../utils/json.mjs'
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
// 中文注释：是什么：normalizeMemoryRating 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryRating 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryRating(value) {
  const rating = `${value ?? ''}`.trim()
  if (['again', 'hard', 'good', 'easy'].includes(rating)) return rating
  throw new Error('记忆反馈不正确')
}

// 中文注释：是什么：memoryRetrievability 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryRetrievability 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function memoryRetrievability(elapsedDays, stabilityDays) {
  const elapsed = normalizeMemoryElapsedDays(elapsedDays)
  const stability = normalizeMemoryStabilityDays(stabilityDays)
  return Math.pow(1 + MEMORY_FORGETTING_FACTOR * (elapsed / stability), -0.5)
}

// 中文注释：是什么：adaptiveMemoryOutcome 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 adaptiveMemoryOutcome 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function adaptiveMemoryOutcome(plan, rating) {
  const algorithmMode = memoryAlgorithmMode(plan.algorithm_version)
  const algorithm = MEMORY_ALGORITHM_CONFIGS[algorithmMode] ?? MEMORY_ALGORITHM_CONFIGS.standard
  const previousDifficulty = normalizeMemoryDifficulty(plan.difficulty)
  const previousStability = normalizeMemoryStabilityDays(plan.stability_days)
  const reviewCount = normalizeMemoryCounter(plan.review_count)
  const lapseCount = normalizeMemoryCounter(plan.lapse_count)
  const retrievability = memoryRetrievability(plan.elapsed_days, previousStability)
  const desiredRetention = normalizeDesiredRetention(plan.desired_retention)

  let difficulty = previousDifficulty
  let stability = previousStability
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

// 中文注释：是什么：finiteMemoryNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 finiteMemoryNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function finiteMemoryNumber(value, fallback) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : fallback
  } catch {
    return fallback
  }
}

// 中文注释：是什么：normalizeMemoryDifficulty 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryDifficulty 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryDifficulty(value) {
  return Math.min(10, Math.max(1, finiteMemoryNumber(value, 5)))
}

// 中文注释：是什么：normalizeMemoryStabilityDays 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryStabilityDays 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryStabilityDays(value) {
  return Math.min(MAX_MEMORY_STABILITY_DAYS, Math.max(0.05, finiteMemoryNumber(value, 1)))
}

// 中文注释：是什么：normalizeMemoryElapsedDays 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryElapsedDays 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryElapsedDays(value) {
  return Math.max(0, finiteMemoryNumber(value, 0))
}

// 中文注释：是什么：normalizeMemoryCounter 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryCounter 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryCounter(value) {
  const count = Math.floor(finiteMemoryNumber(value, 0))
  return Math.min(MAX_MEMORY_COUNTER, Math.max(0, count))
}

// 中文注释：是什么：incrementMemoryCounter 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 incrementMemoryCounter 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function incrementMemoryCounter(value) {
  return Math.min(MAX_MYSQL_UNSIGNED_INT, normalizeMemoryCounter(value) + 1)
}

// 中文注释：是什么：normalizeMemoryIntervalMinutes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryIntervalMinutes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryIntervalMinutes(value) {
  const minutes = Math.round(finiteMemoryNumber(value, 24 * 60))
  return Math.min(MAX_MEMORY_INTERVAL_MINUTES, Math.max(1, minutes))
}

// 中文注释：是什么：memoryIntervalLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryIntervalLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function memoryIntervalLabel(minutes) {
  if (minutes < 60) return `${minutes} 分钟`
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} 小时`
  return `${Math.round(minutes / (24 * 60))} 天`
}

// 中文注释：是什么：memoryRatingLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryRatingLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function memoryRatingLabel(rating) {
  return {
    again: '忘记',
    hard: '困难',
    good: '记得',
    easy: '熟练',
  }[rating] ?? rating
}

// 中文注释：是什么：normalizeMemoryStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：memoryReviewSelectSql 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryReviewSelectSql 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function memoryReviewSelectSql(whereSql, orderSql, limitSql = '') {
  return `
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
      h.result AS result_preview,
      CHAR_LENGTH(h.result) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS history_created_at
    FROM memory_reviews r
    INNER JOIN memory_plans p ON p.id = r.plan_id
    INNER JOIN generation_history h ON h.id = r.history_id
    LEFT JOIN material_groups g ON g.id = h.group_id
    LEFT JOIN memory_review_logs l ON l.review_id = r.id AND l.undone = 0
    WHERE p.enabled = 1 AND h.deleted_at IS NULL ${whereSql}
    ${orderSql}
    ${limitSql}
  `
}

// 中文注释：是什么：mapMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mapMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：createMemoryPlanForHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createMemoryPlanForHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

async function createMemoryPlanForHistory(conn, historyId, settingsOrRetention = 0.9) {
  const planSettings = memoryPlanSettings(settingsOrRetention)
  const [historyRows] = await conn.execute(
    'SELECT id, group_id, rule_snapshot FROM generation_history WHERE id = ? AND deleted_at IS NULL',
    [historyId],
  )
  const history = historyRows[0]
  if (!history || !historyMatchesMemoryRules(history, planSettings)) return false
  const [insertResult] = await conn.execute(
    `INSERT IGNORE INTO memory_plans
      (history_id, desired_retention, due_at, algorithm_version)
     SELECT ?, ?, DATE_ADD(created_at, INTERVAL 10 MINUTE), ?
     FROM generation_history WHERE id = ? AND deleted_at IS NULL`,
    [historyId, planSettings.desiredRetention, memoryAlgorithmVersion(planSettings.algorithmMode), historyId],
  )
  const [planRows] = await conn.execute('SELECT id FROM memory_plans WHERE history_id = ?', [
    historyId,
  ])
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

// 中文注释：是什么：backfillMemoryPlans 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfillMemoryPlans 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：loadMemoryData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMemoryData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadMemoryData(conn, settings) {
  if (!settings.memoryEnabled) return EMPTY_MEMORY_DATA
  const limit = normalizeDailyReviewLimit(settings.memoryMaxDailyReviews)
  const notifyTime = normalizeNotifyTime(settings.memoryNotifyTime)
  const pause = memoryPauseSql(settings)

  const [dueRows] = await conn.query(
    memoryReviewSelectSql(
      `AND r.status IN ('pending', 'postponed')
       AND COALESCE(r.postponed_until, r.due_at) <= NOW()
       ${pause.sql}
       AND r.id = (
         SELECT r2.id FROM memory_reviews r2
         WHERE r2.plan_id = r.plan_id AND r2.status IN ('pending', 'postponed')
         ORDER BY COALESCE(r2.postponed_until, r2.due_at) ASC, r2.id ASC LIMIT 1
       )`,
      'ORDER BY p.lapse_count DESC, COALESCE(r.postponed_until, r.due_at) ASC',
      `LIMIT ${limit}`,
    ),
    pause.params,
  )
  const [upcomingRows] = await conn.query(
    memoryReviewSelectSql(
      `AND r.status IN ('pending', 'postponed')
       AND COALESCE(r.postponed_until, r.due_at) > NOW()
       ${pause.sql}
       AND r.id = (
         SELECT r2.id FROM memory_reviews r2
         WHERE r2.plan_id = r.plan_id AND r2.status IN ('pending', 'postponed')
         ORDER BY COALESCE(r2.postponed_until, r2.due_at) ASC, r2.id ASC LIMIT 1
       )`,
      'ORDER BY COALESCE(r.postponed_until, r.due_at) ASC, r.stage ASC',
      'LIMIT 20',
    ),
    pause.params,
  )

  const [[totals]] = await conn.query(`
    SELECT
      (SELECT COUNT(*) FROM memory_plans p INNER JOIN generation_history h ON h.id = p.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL) AS total_plans,
      (SELECT COUNT(*) FROM memory_review_logs l INNER JOIN generation_history h ON h.id = l.history_id WHERE l.undone = 0 AND h.deleted_at IS NULL) AS total_reviews,
      (SELECT COUNT(*) FROM memory_review_logs l INNER JOIN generation_history h ON h.id = l.history_id WHERE l.undone = 0 AND h.deleted_at IS NULL) AS reviewed_count,
      (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id INNER JOIN generation_history h ON h.id = r.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND r.status IN ('pending', 'postponed') ${pause.sql}) AS pending_count,
      (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id INNER JOIN generation_history h ON h.id = r.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW() ${pause.sql}) AS due_count,
      (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id INNER JOIN generation_history h ON h.id = r.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) < CURDATE() ${pause.sql}) AS overdue_count,
      (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id INNER JOIN generation_history h ON h.id = r.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND r.status IN ('pending', 'postponed') AND DATE(COALESCE(r.postponed_until, r.due_at)) = CURDATE() ${pause.sql}) AS today_due_count,
      (SELECT COUNT(*) FROM memory_plans p INNER JOIN generation_history h ON h.id = p.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND p.lapse_count >= 5) AS leech_count,
      (SELECT COUNT(*) FROM memory_plans p INNER JOIN generation_history h ON h.id = p.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL ${pause.sql ? `AND NOT (${pause.sql.replace(/^AND /, '')})` : 'AND 0 = 1'}) AS paused_count,
      (SELECT COALESCE(ROUND(100 * AVG(l.rating <> 'again')), 0) FROM memory_review_logs l INNER JOIN generation_history h ON h.id = l.history_id WHERE l.undone = 0 AND h.deleted_at IS NULL) AS recall_rate,
      (SELECT COALESCE(ROUND(100 * AVG(l.rating = 'again')), 0) FROM memory_review_logs l INNER JOIN generation_history h ON h.id = l.history_id WHERE l.undone = 0 AND h.deleted_at IS NULL) AS forget_rate,
      DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS notification_date,
      NOW() >= STR_TO_DATE(CONCAT(CURDATE(), ' ', ?), '%Y-%m-%d %H:%i') AS after_notify_time
  `, [...pause.params, ...pause.params, ...pause.params, ...pause.params, ...pause.params, notifyTime])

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
        AND DATE(COALESCE(r.postponed_until, r.due_at)) BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 29 DAY)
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
      AND DATE(l.reviewed_at) BETWEEN DATE_SUB(CURDATE(), INTERVAL 29 DAY) AND CURDATE()
    GROUP BY DATE_FORMAT(l.reviewed_at, '%Y-%m-%d')
    ORDER BY date ASC
  `)

  const [streakRows] = await conn.query(`
    SELECT DATE_FORMAT(l.reviewed_at, '%Y-%m-%d') AS date
    FROM memory_review_logs l
    INNER JOIN generation_history h ON h.id = l.history_id
    WHERE l.undone = 0
      AND h.deleted_at IS NULL
      AND DATE(l.reviewed_at) >= DATE_SUB(CURDATE(), INTERVAL 365 DAY)
    GROUP BY DATE_FORMAT(l.reviewed_at, '%Y-%m-%d')
    ORDER BY date ASC
  `)

  const [groupStatsRows] = await conn.query(`
    SELECT
      h.group_id,
      COALESCE(g.name, h.source_label, '未分组') AS group_name,
      COUNT(DISTINCT p.id) AS total_plans,
      COUNT(DISTINCT CASE WHEN r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW() ${pause.sql} THEN r.plan_id END) AS due_count,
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
      COUNT(DISTINCT CASE WHEN r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW() THEN r.plan_id END) AS due_count,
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
    ? `记忆提醒：今天有 ${dueCount} 条历史记录需要复习，其中 ${overdueCount} 条已逾期`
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
      completionRate: totalReviews ? Math.round((reviewedCount / totalReviews) * 100) : 0,
      shouldNotify,
      notificationDate: totals.notification_date ?? '',
      notificationText,
    },
    dueReviews: dueRows.map(mapMemoryReview),
    upcomingReviews: upcomingRows.map(mapMemoryReview),
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
  loadMemoryData,
  mapMemoryReview,
  memoryRatingLabel,
  memoryReviewSelectSql,
  normalizeMemoryCounter,
  normalizeMemoryDifficulty,
  normalizeMemoryElapsedDays,
  normalizeMemoryRating,
  normalizeMemoryStabilityDays,
  normalizeMemoryStatus,
}
