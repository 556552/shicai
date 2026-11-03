/** 手工库顺序与置顶快捷入口独立；完整保留合法 ID，不套用 8 个快捷入口上限。 */
export function normalizeMaterialGroupOrderIds(value) {
  let source = value
  if (typeof source === 'string') {
    try { source = JSON.parse(source) } catch { return [] }
  }
  if (!Array.isArray(source)) return []
  return [...new Set(source.flatMap((entry) => {
    if (typeof entry !== 'number' && typeof entry !== 'string') return []
    const id = Number(entry)
    return Number.isSafeInteger(id) && id > 0 ? [id] : []
  }))]
}