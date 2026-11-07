export const RANDOM_QUOTA_MAX_EDGES = 1_000_000
export const RANDOM_QUOTA_MAX_STEPS = 8_000_000

// 共享候选使用唯一键分配容量；权重顺序交给既有抽样器，避免前后端再实现一套随机算法。
export function selectRandomQuotas({ quotas = [], candidates, count, allowRepeat = false, sample,
  maxEdges = RANDOM_QUOTA_MAX_EDGES, maxSteps = RANDOM_QUOTA_MAX_STEPS }) {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('生成数量必须是非负安全整数')
  if (!Array.isArray(quotas) || !Array.isArray(candidates) || typeof sample !== 'function') throw new Error('随机配额输入不正确')
  if (![maxEdges, maxSteps].every((value) => Number.isSafeInteger(value) && value > 0)) throw new Error('随机配额计算预算不正确')
  let quotaTotal = 0, edges = 0
  for (const quota of quotas) {
    if (!Number.isSafeInteger(quota?.count) || quota.count <= 0 || !Array.isArray(quota.candidates)) throw new Error('配额数量和候选池不正确')
    quotaTotal += quota.count
    edges += quota.candidates.length
    if (quotaTotal > count) throw new Error('配额合计不能超过生成数量')
    if (edges > maxEdges) throw new Error('配额候选超过计算预算，请减少配额或缩小候选范围')
  }

  const pool = allowRepeat ? candidates : uniqueCandidates(candidates)
  const globalKeys = new Set(pool.map(candidateKey))
  if (count && (!pool.length || (!allowRepeat && count > pool.length))) throw new Error('全局候选不足，无法满足生成数量')
  let overlapping = false
  const keyOwners = new Map()
  const pools = quotas.map((quota, quotaIndex) => {
    const next = allowRepeat ? quota.candidates : uniqueCandidates(quota.candidates)
    if (!next.length || (!allowRepeat && quota.count > next.length)) throw new Error(`第 ${quotaIndex + 1} 项配额候选不足`)
    for (const candidate of next) {
      const key = candidateKey(candidate)
      if (!globalKeys.has(key)) throw new Error('配额候选不属于全局候选池')
      if (keyOwners.has(key) && keyOwners.get(key) !== quotaIndex) overlapping = true
      keyOwners.set(key, quotaIndex)
    }
    return next
  })
  const take = (source, amount, repeat) => {
    const result = sample(source, amount, repeat)
    if (!Array.isArray(result) || result.length !== amount || (!repeat && new Set(result.map(candidateKey)).size !== amount)) {
      throw new Error('随机抽样器未返回所需数量的有效候选')
    }
    return result
  }
  const selected = !allowRepeat && overlapping
    ? matchQuotas(quotas, pools.map((source) => take(source, source.length, false)), maxSteps)
    : pools.map((source, index) => take(source, quotas[index].count, allowRepeat))
  const batches = selected.map((selections, quotaIndex) => ({ quotaIndex, selections }))
  const selections = selected.flat()
  if (selections.length < count) {
    const usedKeys = new Set(selections.map(candidateKey))
    const remaining = allowRepeat ? pool : pool.filter((candidate) => !usedKeys.has(candidateKey(candidate)))
    const tail = take(remaining, count - selections.length, allowRepeat)
    batches.push({ quotaIndex: null, selections: tail })
    selections.push(...tail)
  }
  return { selections, batches }
}

function candidateKey(candidate) {
  if (!candidate || typeof candidate.uniqueKey !== 'string' || !candidate.uniqueKey) throw new Error('随机候选缺少唯一键')
  return candidate.uniqueKey
}

function uniqueCandidates(candidates) {
  const values = new Map()
  for (const candidate of candidates) {
    const key = candidateKey(candidate)
    if (!values.has(key)) values.set(key, candidate)
  }
  return [...values.values()]
}

function matchQuotas(quotas, pools, maxSteps) {
  const owners = new Map()
  const assigned = pools.map(() => new Map())
  const freeOffsets = pools.map(() => 0)
  let steps = 0
  const step = () => {
    if (++steps > maxSteps) throw new Error('配额匹配超过计算预算，请减少配额或缩小候选范围')
  }
  const assign = (quotaIndex, candidate) => {
    assigned[quotaIndex].set(candidate.uniqueKey, candidate)
    owners.set(candidate.uniqueKey, quotaIndex)
  }
  function augment(root) {
    // 大配额先线性领取空闲候选，避免每填一项都重扫已分配的前缀。
    while (freeOffsets[root] < pools[root].length) {
      step()
      const candidate = pools[root][freeOffsets[root]++]
      if (!owners.has(candidate.uniqueKey)) { assign(root, candidate); return true }
    }
    const parents = new Map([[root, null]])
    const queue = [root]
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const quotaIndex = queue[cursor]
      for (const candidate of pools[quotaIndex]) {
        step()
        const owner = owners.get(candidate.uniqueKey)
        if (owner === undefined) {
          // 迭代回填增广路径：每项使用目标配额自己的候选对象，保留对应 ID 和业务数据。
          let target = quotaIndex, replacement = candidate
          while (true) {
            const parent = parents.get(target)
            if (parent) assigned[target].delete(parent.candidate.uniqueKey)
            assign(target, replacement)
            if (!parent) return true
            target = parent.quotaIndex
            replacement = parent.candidate
          }
        }
        if (!parents.has(owner)) {
          parents.set(owner, { quotaIndex, candidate })
          queue.push(owner)
        }
      }
    }
    return false
  }
  for (let quotaIndex = 0; quotaIndex < quotas.length; quotaIndex += 1) {
    for (let index = 0; index < quotas[quotaIndex].count; index += 1) {
      if (!augment(quotaIndex)) throw new Error('配额之间的可用候选重叠，无法同时满足全部配额')
    }
  }
  return assigned.map((values) => [...values.values()])
}