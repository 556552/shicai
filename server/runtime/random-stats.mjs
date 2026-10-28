import { loadSmartViewGroupIds, loadSmartViewRow, mapSmartView } from './smart-views.mjs'

const RANDOM_STATS_BATCH_SIZE = 1_000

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
        `SELECT i.id AS item_id, COALESCE(s.hit_count, 0) AS hit_count,
          GREATEST(COALESCE(g.current_round, 0) - COALESCE(s.last_hit_round, g.current_round, 0), 0) AS miss_rounds,
          s.last_hit_history_id, DATE_FORMAT(s.last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at
         FROM material_items i
         LEFT JOIN random_item_stats s ON s.item_id = i.id
         LEFT JOIN random_group_stats g ON g.group_id = i.group_id
         WHERE i.id IN (${placeholders})`,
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
      GREATEST(COALESCE(g.current_round, 0) - COALESCE(s.last_hit_round, g.current_round, 0), 0) AS miss_rounds,
      s.last_hit_history_id,
      DATE_FORMAT(s.last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at,
      DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items i
    LEFT JOIN random_item_stats s ON s.item_id = i.id
    LEFT JOIN random_group_stats g ON g.group_id = i.group_id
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
    await conn.execute('UPDATE random_group_stats SET current_round = 0 WHERE group_id = ?', [groupId])
    const [result] = await conn.execute(
      `UPDATE random_item_stats
       SET hit_count = 0, miss_rounds = 0, last_hit_round = 0,
           last_hit_history_id = NULL, last_hit_at = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE group_id = ?`,
      [groupId],
    )
    return {
      deletedCount: Number(result?.affectedRows ?? 0),
      message: '已清空当前素材库随机统计',
    }
  }
  await conn.execute('UPDATE random_group_stats SET current_round = 0')
  const [result] = await conn.execute(
    `UPDATE random_item_stats
     SET hit_count = 0, miss_rounds = 0, last_hit_round = 0,
         last_hit_history_id = NULL, last_hit_at = NULL, updated_at = CURRENT_TIMESTAMP`,
  )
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
  const groupIds = new Set(randomStatsGroupIds(groupId, ruleSnapshot))

  const smartViewId = ruleSnapshot?.sourceScope?.kind === 'smartView'
    ? Number(ruleSnapshot.sourceScope.smartViewId)
    : null
  if (Number.isSafeInteger(smartViewId) && smartViewId > 0) {
    const smartViewRow = await loadSmartViewRow(conn, smartViewId)
    if (smartViewRow) {
      for (const id of await loadSmartViewGroupIds(conn, mapSmartView(smartViewRow).rule)) groupIds.add(id)
    }
  }
  if (selectedIds.length) {
    const placeholders = [...new Set(selectedIds)].map(() => '?').join(',')
    const [rows] = await conn.query(
      `SELECT DISTINCT group_id FROM material_items WHERE id IN (${placeholders})`,
      [...new Set(selectedIds)],
    )
    for (const row of rows) {
      const id = Number(row.group_id)
      if (Number.isFinite(id) && id > 0) groupIds.add(id)
    }
  }

  // 中文注释：未命中轮次由分组轮次与条目最后命中轮次相减得到；一次生成只写分组数 + 命中数。
  const participatingGroupIds = [...groupIds]
  for (let offset = 0; offset < participatingGroupIds.length; offset += RANDOM_STATS_BATCH_SIZE) {
    const batch = participatingGroupIds.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)
    await conn.execute(
      `INSERT INTO random_group_stats (group_id, current_round) VALUES ${batch.map(() => '(?, 1)').join(',')}
       ON DUPLICATE KEY UPDATE current_round = current_round + 1, updated_at = CURRENT_TIMESTAMP`,
      batch,
    )
  }

  // 中文注释：命中次数直接作为批量 UPSERT 的增量；即使同一素材重复 10000 次也只占一项。
  const hitCounts = new Map()
  for (const id of selectedIds) hitCounts.set(id, (hitCounts.get(id) ?? 0) + 1)
  const hitIds = [...hitCounts.keys()]
  for (let offset = 0; offset < hitIds.length; offset += RANDOM_STATS_BATCH_SIZE) {
    const hitIdBatch = hitIds.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)
    const placeholders = hitIdBatch.map(() => '?').join(',')
    const hitCountCases = hitIdBatch.map(() => 'WHEN ? THEN ?').join(' ')
    const hitCountParams = hitIdBatch.flatMap((id) => [id, hitCounts.get(id)])
    await conn.execute(
      `INSERT INTO random_item_stats
        (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_round, last_hit_history_id, last_hit_at)
       SELECT i.id, i.group_id, COALESCE(NULLIF(i.content_hash, ''), SUBSTR(CONCAT(i.item_type, ':', i.value), 1, 191)),
         CASE i.id ${hitCountCases} ELSE 1 END, 0, COALESCE(g.current_round, 0), ?, CURRENT_TIMESTAMP
       FROM material_items i
       LEFT JOIN random_group_stats g ON g.group_id = i.group_id
       WHERE i.id IN (${placeholders})
       ON DUPLICATE KEY UPDATE
         group_id = VALUES(group_id),
         unique_key = VALUES(unique_key),
         hit_count = hit_count + VALUES(hit_count),
         miss_rounds = 0,
         last_hit_round = VALUES(last_hit_round),
         last_hit_history_id = VALUES(last_hit_history_id),
         last_hit_at = VALUES(last_hit_at),
         updated_at = CURRENT_TIMESTAMP`,
      [...hitCountParams, historyId, ...hitIdBatch],
    )
  }
}
