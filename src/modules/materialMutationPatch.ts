import type { InvalidationMutationResult, MaterialItem } from './appSupport'

/** 轻量写入只合并目标字段及服务端版本，不用旧整页响应重置用户的导航与筛选。 */
export function confirmedMaterialPatch(result: InvalidationMutationResult, id: number, patch: Partial<MaterialItem>) {
  const saved = result.data?.items.find((item) => item.id === id)
  const confirmed = saved
    ? Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, Object.hasOwn(saved, key) ? saved[key as keyof MaterialItem] : value]))
    : patch
  const revision = result.revision ?? saved?.revision
  return { ...confirmed, ...(revision === undefined ? {} : { revision }) } as Partial<MaterialItem>
}

export function mergeMaterialMutationPatch(item: MaterialItem, patch: Partial<MaterialItem>) {
  // SSE 可能先送达更新版本；迟到的写入回执不能覆盖它。
  if (patch.revision !== undefined && item.revision > patch.revision) return item
  return { ...item, ...patch }
}