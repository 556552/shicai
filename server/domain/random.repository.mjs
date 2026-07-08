export function createRandomRepository(ctx) {
  const {
    clearRandomStatsRows,
    generateRandomSelection,
    loadItems,
    loadItemsForGroups,
    loadRandomItemStats,
    loadRandomStatsRows,
    loadSettings,
    materialRandomCandidates,
    normalizeRandomPreviousPayload,
    normalizeRandomRulePayload,
    withConfiguredConn,
  } = ctx

  const randomCommands = {
    async generate_random_selection(payload = {}) {
      if (!payload || typeof payload !== 'object') payload = {}
      const rule = normalizeRandomRulePayload(payload.rule)
      const requestedGroupIds = Array.isArray(payload.groupIds)
        ? [...new Set(payload.groupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
        : []
      const requestedGroupId = Number(payload.groupId)

      return withConfiguredConn(async (conn) => {
        const candidateLimit = randomCandidateLimit(rule)
        let items
        let resolvedGroupId = null
        if (requestedGroupIds.length) {
          items = await loadItemsForGroups(conn, requestedGroupIds, { limit: candidateLimit, randomCandidate: true, seed: rule.seed })
        } else {
          const settings = await loadSettings(conn)
          const groupId = Number.isFinite(requestedGroupId) && requestedGroupId > 0
            ? requestedGroupId
            : settings.defaultGroupId
          resolvedGroupId = groupId
          items = await loadItems(conn, groupId, { limit: candidateLimit, randomCandidate: true, seed: rule.seed })
        }
        const previous = normalizeRandomPreviousPayload(payload.previous)
        const recentItemIds = await loadRecentHistoryItemIds(conn, {
          groupId: resolvedGroupId,
          groupIds: requestedGroupIds,
          limit: payload.recentHistoryLimit,
          candidateIds: items.map((item) => item.id),
        })
        if (recentItemIds.length) {
          previous.selectedItemIds = [...new Set([...(previous.selectedItemIds ?? []), ...recentItemIds])]
        }
        previous.statsByItemId = await loadRandomItemStats(conn, items.map((item) => item.id))
        return generateRandomSelection(rule, materialRandomCandidates(items), previous)
      })
    },

    async load_random_stats(payload) {
      return withConfiguredConn((conn) => loadRandomStatsRows(conn, payload))
    },

    async clear_random_stats(payload) {
      return withConfiguredConn((conn) => clearRandomStatsRows(conn, payload))
    },
  }

  return {
    ...randomCommands,
  }
}

function randomCandidateLimit(rule) {
  const count = Math.max(1, Math.floor(Number(rule?.count) || 1))
  const fairnessMultiplier = rule?.fairness?.enabled ? 20 : 8
  return Math.max(5_000, Math.min(200_000, count * fairnessMultiplier))
}

async function loadRecentHistoryItemIds(conn, { groupId, groupIds, limit, candidateIds }) {
  const recentLimit = Math.min(50, Math.max(0, Math.floor(Number(limit) || 0)))
  const candidateIdSet = new Set((candidateIds ?? []).map(Number).filter((id) => Number.isFinite(id) && id > 0))
  if (!recentLimit || !candidateIdSet.size) return []

  const conditions = ['h.deleted_at IS NULL', 'h.result_payload IS NOT NULL']
  const params = []
  if (Array.isArray(groupIds) && groupIds.length) {
    conditions.push(`(h.group_id IN (${groupIds.map(() => '?').join(',')}) OR h.source_label IS NOT NULL)`)
    params.push(...groupIds)
  } else if (Number.isFinite(Number(groupId)) && Number(groupId) > 0) {
    conditions.push('h.group_id = ?')
    params.push(Number(groupId))
  }

  const [rows] = await conn.query(
    `SELECT h.result_payload
     FROM generation_history h
     WHERE ${conditions.join(' AND ')}
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT ${recentLimit}`,
    params,
  )
  const selected = []
  for (const row of rows) {
    const sequence = parseResultPayloadSequence(row.result_payload)
    for (const id of sequence) {
      if (candidateIdSet.has(id)) selected.push(id)
    }
  }
  return [...new Set(selected)]
}

function parseResultPayloadSequence(value) {
  try {
    const payload = JSON.parse(value)
    return Array.isArray(payload?.sequence)
      ? payload.sequence.map(Number).filter((id) => Number.isFinite(id) && id > 0)
      : []
  } catch {
    return []
  }
}
