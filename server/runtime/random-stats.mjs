import { parseJsonObject } from '../utils/json.mjs'
import { loadSmartViewItemIds, loadSmartViewRow, mapSmartView } from './smart-views.mjs'

const RANDOM_STATS_BATCH_SIZE = 1_000

async function loadRecentRandomItemStatsFromHistory(conn, itemIds) {
  const stats = {}
  const trackedIds = new Set(itemIds.map((id) => String(id)))
  if (!trackedIds.size) return stats

  const [rows] = await conn.query(`
    SELECT id, result_payload, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history
    WHERE result_payload IS NOT NULL AND deleted_at IS NULL
    ORDER BY id DESC
    LIMIT 200
  `)

  for (const id of trackedIds) {
    stats[id] = { hitCount: 0, missRounds: rows.length }
  }

  rows.forEach((row, round) => {
    const payload = parseJsonObject(row.result_payload)
    const sequence = Array.isArray(payload?.sequence) ? [...new Set(payload.sequence.map((id) => String(id)))] : []
    sequence.forEach((id) => {
      if (!trackedIds.has(id)) return
      const current = stats[id]
      current.hitCount += 1
      if (current.lastHitRound === undefined) {
        current.lastHitRound = round
        current.missRounds = round
        current.lastHitAt = row.created_at
      }
    })
  })

  return stats
}

export async function loadRandomItemStats(conn, itemIds) {
  const stats = {}
  const trackedIds = new Set(itemIds.map((id) => String(id)))
  if (!trackedIds.size) return stats

  for (const id of trackedIds) {
    stats[id] = { hitCount: 0, missRounds: 0 }
  }

  try {
    const trackedIdList = [...trackedIds]
    for (let offset = 0; offset < trackedIdList.length; offset += RANDOM_STATS_BATCH_SIZE) {
      const trackedIdBatch = trackedIdList.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)
      const placeholders = trackedIdBatch.map(() => '?').join(',')
      const [rows] = await conn.query(
        `SELECT item_id, hit_count, miss_rounds, last_hit_history_id,
          DATE_FORMAT(last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at
         FROM random_item_stats
         WHERE item_id IN (${placeholders})`,
        trackedIdBatch,
      )
      for (const row of rows) {
        const id = String(row.item_id)
        stats[id] = {
          hitCount: Number(row.hit_count ?? 0),
          missRounds: Number(row.miss_rounds ?? 0),
          lastHitRound: row.last_hit_history_id ? Number(row.miss_rounds ?? 0) : undefined,
          lastHitAt: row.last_hit_at ?? undefined,
        }
        trackedIds.delete(id)
      }
    }
  } catch (error) {
    if (error?.code !== 'ER_NO_SUCH_TABLE') throw error
  }

  if (trackedIds.size) {
    Object.assign(stats, await loadRecentRandomItemStatsFromHistory(conn, [...trackedIds]))
  }
  return stats
}

export async function loadRandomStatsRows(conn, payload = {}) {
  const groupId = Number(payload.groupId)
  const params = []
  const groupClause = Number.isFinite(groupId) && groupId > 0 ? 'AND i.group_id = ?' : ''
  if (groupClause) params.push(groupId)
  const [rows] = await conn.query(
    `
    SELECT
      i.id AS item_id,
      i.group_id,
      i.item_type,
      i.title,
      i.value,
      i.enabled,
      i.weight,
      COALESCE(s.unique_key, COALESCE(NULLIF(i.content_hash, ''), CONCAT(i.item_type, ':', i.value))) AS unique_key,
      COALESCE(s.hit_count, 0) AS hit_count,
      COALESCE(s.miss_rounds, 0) AS miss_rounds,
      s.last_hit_history_id,
      DATE_FORMAT(s.last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at,
      DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items i
    LEFT JOIN random_item_stats s ON s.item_id = i.id
    WHERE i.deleted_at IS NULL ${groupClause}
    ORDER BY hit_count DESC, miss_rounds DESC, i.id DESC
    LIMIT 1000
    `,
    params,
  )
  return rows.map((row) => ({
    itemId: Number(row.item_id),
    groupId: Number(row.group_id),
    itemType: row.item_type || 'text',
    title: row.title,
    value: row.value,
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    uniqueKey: row.unique_key || '',
    hitCount: Number(row.hit_count ?? 0),
    missRounds: Number(row.miss_rounds ?? 0),
    lastHitHistoryId: row.last_hit_history_id ? Number(row.last_hit_history_id) : null,
    lastHitAt: row.last_hit_at ?? null,
    updatedAt: row.updated_at ?? null,
  }))
}

export async function clearRandomStatsRows(conn, payload = {}) {
  const groupId = Number(payload.groupId)
  if (Number.isFinite(groupId) && groupId > 0) {
    const [result] = await conn.execute(
      `DELETE s FROM random_item_stats s
       INNER JOIN material_items i ON i.id = s.item_id
       WHERE i.group_id = ?`,
      [groupId],
    )
    return {
      deletedCount: Number(result?.affectedRows ?? 0),
      message: '已清空当前素材库随机统计',
    }
  }
  const [result] = await conn.execute('DELETE FROM random_item_stats')
  return {
    deletedCount: Number(result?.affectedRows ?? 0),
    message: '已清空全部随机统计',
  }
}

function randomStatsGroupIds(groupId, ruleSnapshot) {
  if (ruleSnapshot?.useMixedGroups && Array.isArray(ruleSnapshot.activeMixedGroupIds)) {
    return [...new Set(ruleSnapshot.activeMixedGroupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
  }
  const id = Number(groupId)
  return Number.isFinite(id) && id > 0 ? [id] : []
}

export async function syncRandomItemStats(conn, historyId, resultItemIds, ruleSnapshot, groupId) {
  const selectedIds = resultItemIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)
  const selectedSet = new Set(selectedIds)
  const groupIds = randomStatsGroupIds(groupId, ruleSnapshot)
  let candidateIds = [...selectedSet]

  const smartViewId = ruleSnapshot?.sourceScope?.kind === 'smartView'
    ? Number(ruleSnapshot.sourceScope.smartViewId)
    : null
  if (Number.isSafeInteger(smartViewId) && smartViewId > 0) {
    const smartViewRow = await loadSmartViewRow(conn, smartViewId)
    if (smartViewRow) {
      candidateIds = [...new Set([...candidateIds, ...await loadSmartViewItemIds(conn, mapSmartView(smartViewRow).rule)])]
    }
  } else if (groupIds.length) {
    const placeholders = groupIds.map(() => '?').join(',')
    const [rows] = await conn.query(
      `SELECT id FROM material_items
       WHERE group_id IN (${placeholders}) AND enabled = 1 AND deleted_at IS NULL`,
      groupIds,
    )
    candidateIds = [...new Set([...candidateIds, ...rows.map((row) => Number(row.id)).filter((id) => Number.isFinite(id))])]
  }

  const missedIds = candidateIds.filter((id) => !selectedSet.has(id))
  // 中文注释：大素材库按批更新未命中统计，避免单条 SQL 参数过多导致生成完成后保存失败。
  for (let offset = 0; offset < missedIds.length; offset += RANDOM_STATS_BATCH_SIZE) {
    const missedIdBatch = missedIds.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)
    const placeholders = missedIdBatch.map(() => '?').join(',')
    await conn.query(
      `INSERT INTO random_item_stats (item_id, group_id, unique_key, hit_count, miss_rounds)
       SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 0, 1
       FROM material_items
       WHERE id IN (${placeholders})
       ON DUPLICATE KEY UPDATE
         group_id = VALUES(group_id),
         unique_key = VALUES(unique_key),
         miss_rounds = miss_rounds + 1,
         updated_at = CURRENT_TIMESTAMP`,
      missedIdBatch,
    )
  }

  // 中文注释：命中侧同样集合化——原先逐条 upsert（保存 10000 条=10000 条 SQL 同一事务持锁）。
  // allowRepeat 下同一素材可出现多次且每次都计一次命中：按「轮次」批量，第 n 轮处理出现
  // 次数 ≥n 的素材，轮数=最大重复次数（无重复时恰为 1 轮），语句数 ~10000 → ~10。
  const hitCounts = new Map()
  for (const id of selectedIds) hitCounts.set(id, (hitCounts.get(id) ?? 0) + 1)
  let round = 1
  let roundIds = [...hitCounts.keys()]
  while (roundIds.length) {
    for (let offset = 0; offset < roundIds.length; offset += RANDOM_STATS_BATCH_SIZE) {
      const hitIdBatch = roundIds.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)
      const placeholders = hitIdBatch.map(() => '?').join(',')
      await conn.execute(
        `INSERT INTO random_item_stats
          (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_history_id, last_hit_at)
         SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 1, 0, ?, CURRENT_TIMESTAMP
         FROM material_items
         WHERE id IN (${placeholders})
         ON DUPLICATE KEY UPDATE
           group_id = VALUES(group_id),
           unique_key = VALUES(unique_key),
           hit_count = hit_count + 1,
           miss_rounds = 0,
           last_hit_history_id = VALUES(last_hit_history_id),
           last_hit_at = VALUES(last_hit_at),
           updated_at = CURRENT_TIMESTAMP`,
        [historyId, ...hitIdBatch],
      )
    }
    round += 1
    roundIds = roundIds.filter((id) => (hitCounts.get(id) ?? 0) >= round)
  }
}
