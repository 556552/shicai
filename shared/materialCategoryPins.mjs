/** 分类置顶在 Web 与服务端共用校验，保留顺序并忽略无效、重复的 ID。 */
export function normalizePinnedMaterialCategoryIds(value) {
  let source = value
  if (typeof source === 'string') {
    try { source = JSON.parse(source) } catch { return [] }
  }
  if (!Array.isArray(source)) return []
  const ids = new Set()
  for (const entry of source) {
    if (typeof entry !== 'number' && typeof entry !== 'string') continue
    const id = Number(entry)
    if (Number.isSafeInteger(id) && id > 0) ids.add(id)
  }
  return [...ids]
}