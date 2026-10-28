import {
  clearProductAnalyticsData,
  loadProductBehaviorReport,
  recordProductAnalyticsEvent,
  saveProductAnalyticsSettings,
} from '../runtime/product-analytics.mjs'

const DEFAULT_RANGE_DAYS = 90
const MAX_RANGE_DAYS = 365
const MAX_RANKING_ROWS = 20
const RANDOM_HIT_HISTORY_LIMIT = 20_000

export function createAnalyticsRepository(ctx) {
  const { withConfiguredConn } = ctx
  const withReadConn = ctx.withConfiguredReadConn ?? withConfiguredConn
  const loadBehaviorReport = ('loadProductBehaviorReport' in ctx ? ctx.loadProductBehaviorReport : null) ?? loadProductBehaviorReport

  return {
    // 中文注释：统计报表统一走服务端聚合，避免前端拉取大批素材后再计算。
    async load_analytics_report(payload = {}) {
      const rangeDays = normalizeRangeDays(payload?.days)
      // 日志读取和聚合不依赖数据库，不能占用数据库租约。
      const [report, productAnalytics] = await Promise.all([
        withReadConn((conn) => loadAnalyticsReport(conn, rangeDays)),
        loadBehaviorReport(rangeDays),
      ])
      return { ...report, productAnalytics }
    },

    async record_product_event(payload, req) {
      return recordProductAnalyticsEvent(payload, req)
    },

    async save_product_analytics_settings(payload) {
      return {
        settings: await saveProductAnalyticsSettings(payload.settings),
        message: '产品行为统计设置已保存',
      }
    },

    async clear_product_analytics() {
      return clearProductAnalyticsData()
    },
  }
}

async function loadAnalyticsReport(conn, rangeDays) {
  const todayKey = await loadDatabaseDateKey(conn)
  return {
    generatedAt: new Date().toISOString(),
    rangeDays,
    materialGrowth: await loadMaterialGrowth(conn, rangeDays, todayKey),
    importSuccess: await loadImportSuccess(conn, rangeDays, todayKey),
    randomHits: await loadRandomHits(conn, rangeDays),
    tagUsage: await loadTagUsage(conn, rangeDays),
    memoryAccuracy: await loadMemoryAccuracy(conn, rangeDays, todayKey),
    quoteClicks: await loadQuoteClicks(conn, rangeDays),
    historyFrequency: await loadHistoryFrequency(conn, rangeDays, todayKey),
    libraryPerformance: await loadLibraryPerformance(conn),
  }
}

async function loadMaterialGrowth(conn, rangeDays, todayKey) {
  const start = rangeStartSql(rangeDays)
  const [baselineRows] = await conn.query(
    `SELECT COUNT(*) AS count
     FROM material_items
     WHERE deleted_at IS NULL AND created_at < ${start}`,
  )
  const [rows] = await conn.query(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COUNT(*) AS count
     FROM material_items
     WHERE deleted_at IS NULL AND created_at >= ${start}
     GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
     ORDER BY date ASC`,
  )
  const countByDate = keyedNumberMap(rows, 'date', 'count')
  let total = numberValue(baselineRows[0]?.count)
  return dateKeys(rangeDays, todayKey).map((date) => {
    const count = countByDate.get(date) ?? 0
    total += count
    return { date, count, total }
  })
}

async function loadImportSuccess(conn, rangeDays, todayKey) {
  const start = rangeStartSql(rangeDays)
  const [statusRows] = await conn.query(
    `SELECT status, COUNT(*) AS sessions,
       COALESCE(SUM(total_count), 0) AS total_count,
       COALESCE(SUM(saved_count), 0) AS saved_count,
       COALESCE(SUM(skipped_count), 0) AS skipped_count,
       COALESCE(SUM(failed_count), 0) AS failed_count
     FROM import_sessions
     WHERE deleted_at IS NULL AND created_at >= ${start}
     GROUP BY status
     ORDER BY sessions DESC, status ASC`,
  )
  const [trendRows] = await conn.query(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COUNT(*) AS sessions,
       COALESCE(SUM(total_count), 0) AS total_count,
       COALESCE(SUM(saved_count), 0) AS saved_count,
       COALESCE(SUM(skipped_count), 0) AS skipped_count,
       COALESCE(SUM(failed_count), 0) AS failed_count
     FROM import_sessions
     WHERE deleted_at IS NULL AND created_at >= ${start}
     GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
     ORDER BY date ASC`,
  )
  const trendByDate = new Map(trendRows.map((row) => [String(row.date), importSuccessRow(row)]))
  return {
    totals: summarizeImportRows(statusRows),
    byStatus: statusRows.map(importSuccessRow),
    trend: dateKeys(rangeDays, todayKey).map((date) => ({
      date,
      ...(trendByDate.get(date) ?? importSuccessRow({ status: 'daily', sessions: 0 })),
    })),
  }
}

async function loadRandomHits(conn, rangeDays) {
  const start = rangeStartSql(rangeDays)
  const hitCounts = new Map()
  const lastHitAt = new Map()
  let remaining = RANDOM_HIT_HISTORY_LIMIT
  let cursor = null
  // 只读取轻量序列并按时间/主键翻页，保留最近历史上限与原排序语义。
  while (remaining > 0) {
    const limit = Math.min(200, remaining)
    const seek = cursor ? ' AND (created_at < ? OR (created_at = ? AND id < ?))' : ''
    const [historyRows] = await conn.query(
      `SELECT id, result_sequence_json, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM generation_history
       WHERE deleted_at IS NULL AND result_sequence_json IS NOT NULL AND created_at >= ${start}${seek}
       ORDER BY created_at DESC, id DESC LIMIT ${limit}`,
      cursor ? [cursor.created_at, cursor.created_at, cursor.id] : [],
    )
    for (const row of historyRows) {
      for (const itemId of parseResultPayloadSequence(row.result_sequence_json)) {
        hitCounts.set(itemId, (hitCounts.get(itemId) ?? 0) + 1)
        if (!lastHitAt.has(itemId)) lastHitAt.set(itemId, row.created_at ?? null)
      }
    }
    remaining -= historyRows.length
    if (historyRows.length < limit) break
    cursor = historyRows.at(-1)
  }
  const topIds = [...hitCounts.entries()]
    .sort((left, right) => right[1] - left[1] || Number(right[0]) - Number(left[0]))
    .slice(0, MAX_RANKING_ROWS)
    .map(([itemId]) => Number(itemId))
  if (!topIds.length) return []
  const placeholders = topIds.map(() => '?').join(',')
  const [rows] = await conn.query(
    `SELECT i.id AS item_id, i.group_id, g.name AS group_name, i.item_type, i.title, i.value, i.weight,
       GREATEST(COALESCE(rgs.current_round, 0) - COALESCE(s.last_hit_round, rgs.current_round, 0), 0) AS miss_rounds
     FROM material_items i
     LEFT JOIN random_item_stats s ON s.item_id = i.id
     LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
     LEFT JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
     WHERE i.id IN (${placeholders}) AND i.deleted_at IS NULL`,
    topIds,
  )
  const rowsById = new Map(rows.map((row) => [numberValue(row.item_id), row]))
  return topIds.map((itemId) => rowsById.get(itemId)).filter(Boolean).map((row) => ({
    itemId: numberValue(row.item_id),
    groupId: row.group_id ? numberValue(row.group_id) : null,
    groupName: row.group_name ?? '未分组',
    itemType: row.item_type || 'text',
    title: row.title || textPreview(row.value),
    valuePreview: textPreview(row.value),
    weight: numberValue(row.weight, 1),
    hitCount: hitCounts.get(numberValue(row.item_id)) ?? 0,
    missRounds: numberValue(row.miss_rounds),
    lastHitAt: lastHitAt.get(numberValue(row.item_id)) ?? null,
  }))
}

async function loadTagUsage(conn, rangeDays) {
  const start = rangeStartSql(rangeDays)
  const [rows] = await conn.query(
    `SELECT t.name, t.color, t.group_name,
       COALESCE(SUM(CASE WHEN it.target_type = 'material' AND mi.id IS NOT NULL AND mg.id IS NOT NULL AND mi.created_at >= ${start} THEN 1 ELSE 0 END), 0) AS material_count,
       COALESCE(SUM(CASE WHEN it.target_type = 'quote' AND qi.id IS NOT NULL AND qg.id IS NOT NULL AND qi.created_at >= ${start} THEN 1 ELSE 0 END), 0) AS quote_count
     FROM tags t
     LEFT JOIN item_tags it ON it.tag_id = t.id
     LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
     LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
     LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
     LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
     GROUP BY t.id, t.name, t.color, t.group_name
     HAVING material_count + quote_count > 0
     ORDER BY material_count + quote_count DESC, t.name ASC
     LIMIT ${MAX_RANKING_ROWS}`,
  )
  return rows.map((row) => {
    const materialCount = numberValue(row.material_count)
    const quoteCount = numberValue(row.quote_count)
    return {
      name: row.name,
      color: row.color ?? null,
      groupName: row.group_name ?? null,
      materialCount,
      quoteCount,
      totalCount: materialCount + quoteCount,
    }
  })
}

async function loadMemoryAccuracy(conn, rangeDays, todayKey) {
  const start = rangeStartSql(rangeDays)
  const [rows] = await conn.query(
    `SELECT DATE_FORMAT(l.reviewed_at, '%Y-%m-%d') AS date, COUNT(*) AS total,
       COALESCE(SUM(l.rating <> 'again'), 0) AS correct,
       COALESCE(SUM(l.rating = 'again'), 0) AS again
     FROM memory_review_logs l
     INNER JOIN generation_history h ON h.id = l.history_id AND h.deleted_at IS NULL
     WHERE l.undone = 0 AND l.reviewed_at >= ${start}
     GROUP BY DATE_FORMAT(l.reviewed_at, '%Y-%m-%d')
     ORDER BY date ASC`,
  )
  const trendByDate = new Map(rows.map((row) => [String(row.date), memoryTrendRow(row)]))
  const trend = dateKeys(rangeDays, todayKey).map((date) => trendByDate.get(date) ?? memoryTrendRow({ date, total: 0 }))
  const overall = trend.reduce(
    (acc, row) => ({
      total: acc.total + row.total,
      correct: acc.correct + row.correct,
      again: acc.again + row.again,
      accuracy: 0,
    }),
    { total: 0, correct: 0, again: 0, accuracy: 0 },
  )
  overall.accuracy = percent(overall.correct, overall.total)
  return { trend, overall }
}

export async function loadQuoteClicks(conn, rangeDays) {
  const start = rangeStartSql(rangeDays)
  const [rows] = await conn.query(
    `SELECT q.id, q.group_id, g.name AS group_name, q.value, q.click_count,
       DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
     FROM quote_items q
     INNER JOIN quote_groups g ON g.id = q.group_id AND g.deleted_at IS NULL
     WHERE q.deleted_at IS NULL AND q.click_count > 0 AND q.last_clicked_at >= ${start}
     ORDER BY q.click_count DESC, q.last_clicked_at DESC, q.id DESC
     LIMIT ${MAX_RANKING_ROWS}`,
  )
  return rows.map((row) => ({
    quoteId: numberValue(row.id),
    groupId: row.group_id ? numberValue(row.group_id) : null,
    groupName: row.group_name ?? '未分组',
    valuePreview: textPreview(row.value),
    clickCount: numberValue(row.click_count),
    lifetimeClickCount: numberValue(row.click_count),
    lastClickedAt: row.last_clicked_at ?? null,
  }))
}

async function loadHistoryFrequency(conn, rangeDays, todayKey) {
  const start = rangeStartSql(rangeDays)
  const [trendRows] = await conn.query(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COUNT(*) AS count,
       COALESCE(SUM(count_requested), 0) AS total_requested
     FROM generation_history
     WHERE deleted_at IS NULL AND created_at >= ${start}
     GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
     ORDER BY date ASC`,
  )
  const trendByDate = new Map(trendRows.map((row) => [String(row.date), historyTrendRow(row)]))
  const [hourRows] = await conn.query(
    `SELECT HOUR(created_at) AS hour, COUNT(*) AS count
     FROM generation_history
     WHERE deleted_at IS NULL AND created_at >= ${start}
     GROUP BY HOUR(created_at)
     ORDER BY hour ASC`,
  )
  const [groupRows] = await conn.query(
    `SELECT h.group_id, COALESCE(g.name, h.source_label, '未分组') AS group_name,
       COUNT(*) AS count, COALESCE(SUM(h.count_requested), 0) AS total_requested
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id AND g.deleted_at IS NULL
     WHERE h.deleted_at IS NULL AND h.created_at >= ${start}
     GROUP BY h.group_id, COALESCE(g.name, h.source_label, '未分组')
     ORDER BY count DESC, group_name ASC
     LIMIT ${MAX_RANKING_ROWS}`,
  )
  return {
    trend: dateKeys(rangeDays, todayKey).map((date) => trendByDate.get(date) ?? historyTrendRow({ date, count: 0 })),
    byHour: hourRows.map((row) => ({ hour: numberValue(row.hour), count: numberValue(row.count) })),
    byGroup: groupRows.map((row) => ({
      groupId: row.group_id ? numberValue(row.group_id) : null,
      groupName: row.group_name ?? '未分组',
      count: numberValue(row.count),
      totalRequested: numberValue(row.total_requested),
    })),
  }
}

async function loadLibraryPerformance(conn) {
  const [rows] = await conn.query(
    `SELECT g.id, g.name, g.archived, COUNT(i.id) AS item_count,
       COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.enabled <> 0 THEN 1 ELSE 0 END), 0) AS enabled_count,
       COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.item_type <> 'text' THEN 1 ELSE 0 END), 0) AS media_count,
       COALESCE(SUM(CHAR_LENGTH(i.value)), 0) AS total_text_length,
       COALESCE(ROUND(AVG(CASE WHEN i.id IS NULL THEN NULL ELSE CHAR_LENGTH(i.value) END)), 0) AS avg_text_length,
       COALESCE(MAX(CHAR_LENGTH(i.value)), 0) AS max_text_length,
       COALESCE(SUM(a.asset_count), 0) AS asset_count,
       DATE_FORMAT(MAX(i.updated_at), '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM material_groups g
     LEFT JOIN material_items i ON i.group_id = g.id AND i.deleted_at IS NULL
     LEFT JOIN (SELECT item_id, COUNT(*) AS asset_count FROM material_assets GROUP BY item_id) a ON a.item_id = i.id
     WHERE g.deleted_at IS NULL
     GROUP BY g.id, g.name, g.archived, g.updated_at
     ORDER BY item_count DESC, asset_count DESC, g.updated_at DESC
     LIMIT ${MAX_RANKING_ROWS}`,
  )
  return rows.map((row) => {
    const itemCount = numberValue(row.item_count)
    const assetCount = numberValue(row.asset_count)
    const totalTextLength = numberValue(row.total_text_length)
    return {
      groupId: numberValue(row.id),
      name: row.name,
      archived: numberValue(row.archived) !== 0,
      itemCount,
      enabledCount: numberValue(row.enabled_count),
      mediaCount: numberValue(row.media_count),
      assetCount,
      totalTextLength,
      avgTextLength: numberValue(row.avg_text_length),
      maxTextLength: numberValue(row.max_text_length),
      updatedAt: row.updated_at ?? null,
      performanceScore: Math.round(itemCount + assetCount * 2 + totalTextLength / 5000),
    }
  })
}

function importSuccessRow(row) {
  const totalCount = numberValue(row.total_count)
  const savedCount = numberValue(row.saved_count)
  const skippedCount = numberValue(row.skipped_count)
  const failedCount = numberValue(row.failed_count)
  const attemptedCount = Math.max(totalCount, savedCount + skippedCount + failedCount)
  return {
    status: row.status ?? null,
    sessions: numberValue(row.sessions),
    totalCount,
    savedCount,
    skippedCount,
    failedCount,
    attemptedCount,
    successRate: percent(savedCount, attemptedCount),
  }
}

function summarizeImportRows(rows) {
  const total = rows.reduce(
    (acc, row) => ({
      sessions: acc.sessions + numberValue(row.sessions),
      totalCount: acc.totalCount + numberValue(row.total_count),
      savedCount: acc.savedCount + numberValue(row.saved_count),
      skippedCount: acc.skippedCount + numberValue(row.skipped_count),
      failedCount: acc.failedCount + numberValue(row.failed_count),
      attemptedCount: 0,
      successRate: 0,
    }),
    { sessions: 0, totalCount: 0, savedCount: 0, skippedCount: 0, failedCount: 0, attemptedCount: 0, successRate: 0 },
  )
  total.attemptedCount = Math.max(total.totalCount, total.savedCount + total.skippedCount + total.failedCount)
  total.successRate = percent(total.savedCount, total.attemptedCount)
  return total
}

function memoryTrendRow(row) {
  const total = numberValue(row.total)
  const correct = numberValue(row.correct)
  const again = numberValue(row.again)
  return { date: String(row.date), total, correct, again, accuracy: percent(correct, total) }
}

function historyTrendRow(row) {
  return { date: String(row.date), count: numberValue(row.count), totalRequested: numberValue(row.total_requested) }
}

function parseResultPayloadSequence(value) {
  try {
    const sequence = JSON.parse(value)
    return Array.isArray(sequence)
      ? sequence.map(Number).filter((id) => Number.isFinite(id) && id > 0)
      : []
  } catch {
    return []
  }
}

function normalizeRangeDays(value) {
  const days = Math.floor(Number(value))
  if (!Number.isFinite(days) || days <= 0) return DEFAULT_RANGE_DAYS
  return Math.min(MAX_RANGE_DAYS, Math.max(7, days))
}

function rangeStartSql(rangeDays) {
  return `DATE_SUB(CURDATE(), INTERVAL ${Math.max(0, rangeDays - 1)} DAY)`
}

async function loadDatabaseDateKey(conn) {
  const [rows] = await conn.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS date")
  return rows[0]?.date ? String(rows[0].date) : utcDateKey(new Date())
}

function dateKeys(rangeDays, todayKey) {
  const today = dateKeyToUtcDate(todayKey)
  return Array.from({ length: rangeDays }, (_, index) => {
    const date = new Date(today)
    date.setUTCDate(today.getUTCDate() - (rangeDays - index - 1))
    return utcDateKey(date)
  })
}

function dateKeyToUtcDate(value) {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) {
    const now = new Date()
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
}

function utcDateKey(date) {
  return `${date.getUTCFullYear()}-${`${date.getUTCMonth() + 1}`.padStart(2, '0')}-${`${date.getUTCDate()}`.padStart(2, '0')}`
}

function keyedNumberMap(rows, keyName, valueName) {
  return new Map(rows.map((row) => [String(row[keyName]), numberValue(row[valueName])]))
}

function numberValue(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function percent(value, total) {
  const denominator = numberValue(total)
  if (!denominator) return 0
  return Math.round((numberValue(value) / denominator) * 1000) / 10
}

function textPreview(value) {
  const text = `${value ?? ''}`.replace(/\s+/g, ' ').trim()
  return text.length > 80 ? `${text.slice(0, 80)}...` : text
}
