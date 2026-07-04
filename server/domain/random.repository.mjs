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
        let items
        if (requestedGroupIds.length) {
          items = await loadItemsForGroups(conn, requestedGroupIds)
        } else {
          const settings = await loadSettings(conn)
          const groupId = Number.isFinite(requestedGroupId) && requestedGroupId > 0
            ? requestedGroupId
            : settings.defaultGroupId
          items = await loadItems(conn, groupId)
        }
        const previous = normalizeRandomPreviousPayload(payload.previous)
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
