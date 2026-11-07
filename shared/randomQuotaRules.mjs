/** 配额只保存数量和过滤条件，禁止嵌套规则并在建池前检查总量。 */
export function normalizeRandomQuotaRules(value, count, normalizeFilters) {
  if (value == null) return []
  if (!Array.isArray(value) || value.length > count) throw new Error('配额数量超过生成数量')
  let total = 0
  return value.map((quota) => {
    const quantity = typeof quota?.count === 'number' || typeof quota?.count === 'string' ? Number(quota.count) : NaN
    if (!Number.isSafeInteger(quantity) || quantity < 1 || (total += quantity) > count) throw new Error('配额合计超过生成数量或配额数量无效')
    return { count: quantity, filters: normalizeFilters(quota.filters) }
  })
}