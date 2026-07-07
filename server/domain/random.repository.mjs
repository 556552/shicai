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
    // 中文注释：是什么：generate_random_selection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generate_random_selection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async generate_random_selection(payload = {}) {
      if (!payload || typeof payload !== 'object') payload = {}
      const rule = normalizeRandomRulePayload(payload.rule)
      const requestedGroupIds = Array.isArray(payload.groupIds)
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        ? [...new Set(payload.groupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
        : []
      const requestedGroupId = Number(payload.groupId)

      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        previous.statsByItemId = await loadRandomItemStats(conn, items.map((item) => item.id))
        return generateRandomSelection(rule, materialRandomCandidates(items), previous)
      })
    },

    // 中文注释：是什么：load_random_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_random_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_random_stats(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn((conn) => loadRandomStatsRows(conn, payload))
    },

    // 中文注释：是什么：clear_random_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_random_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async clear_random_stats(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：读取最近 N 次生成涉及的素材 ID；为什么：生成规则需要跨会话排除近期结果；用处：generate_random_selection；目的：让“最近 N 次排除”在服务端完整素材池下生效。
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
