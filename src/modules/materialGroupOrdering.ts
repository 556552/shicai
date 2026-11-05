import { normalizeMaterialGroupOrderIds } from '../../shared/materialGroupOrdering.mjs'
import { normalizePinnedMaterialGroupIds } from './materialGroupPinPreference'
import type { MaterialGroup } from './appSupport'

export type MaterialGroupOrderPosition = 'before' | 'after'
export type MaterialGroupOrderEntry = Pick<MaterialGroup, 'id' | 'categoryId' | 'parentGroupId'>
export type MaterialGroupOrderPatch = { pinnedMaterialGroupIds?: number[]; materialGroupOrderIds?: number[] }

/** 模块以父库为同级范围，顶层素材库以直属分类为同级范围。 */
export function materialGroupOrderScope(group: MaterialGroupOrderEntry) {
  return group.parentGroupId == null ? `category:${group.categoryId ?? 'unclassified'}` : `library:${group.parentGroupId}`
}

/** 各入口共享置顶顺序；未手工排列的新库保留服务端原顺序。 */
export function orderMaterialGroups<T extends { id: number }>(
  groups: readonly T[], pinnedIds: unknown, groupOrderIds: unknown,
): T[] {
  const remaining = new Map(groups.map((group) => [group.id, group]))
  const ordered: T[] = []
  for (const id of [...normalizePinnedMaterialGroupIds(pinnedIds), ...normalizeMaterialGroupOrderIds(groupOrderIds)]) {
    const group = remaining.get(id)
    if (!group) continue
    ordered.push(group)
    remaining.delete(id)
  }
  return [...ordered, ...remaining.values()]
}

/** 父库与同级模块各自沿用输入顺序。父库被筛掉时，匹配的模块仍可独立显示。 */
export function materialGroupHierarchyRows<T extends { id: number; parentGroupId?: number | null }>(groups: readonly T[]) {
  const parentIds = new Set(groups.filter((group) => group.parentGroupId == null).map((group) => group.id))
  const modulesByParent = new Map<number, T[]>()
  const roots: T[] = []
  for (const group of groups) {
    const parentId = group.parentGroupId
    if (parentId == null || !parentIds.has(parentId)) {
      roots.push(group)
      continue
    }
    const modules = modulesByParent.get(parentId) ?? []
    modules.push(group)
    modulesByParent.set(parentId, modules)
  }
  return roots.flatMap((group) => [
    { group, nested: false },
    ...(modulesByParent.get(group.id) ?? []).map((module) => ({ group: module, nested: true })),
  ])
}

export function materialGroupReorder(
  groups: readonly MaterialGroupOrderEntry[], sourceId: number, targetId: number, position: MaterialGroupOrderPosition,
  pinnedIds: unknown, groupOrderIds: unknown, globalPinnedOrder = false,
): MaterialGroupOrderPatch | null {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const source = byId.get(sourceId)
  const target = byId.get(targetId)
  if (!source || !target || sourceId === targetId) return null
  const pins = normalizePinnedMaterialGroupIds(pinnedIds).filter((id) => byId.has(id))
  const pinned = pins.includes(sourceId)
  if (pinned !== pins.includes(targetId) || (globalPinnedOrder && !pinned)) return null
  // 只有全局置顶快捷列表允许跨目录排序，库卡片只调整同级顺序。
  if (!globalPinnedOrder && materialGroupOrderScope(source) !== materialGroupOrderScope(target)) return null
  const ids = pinned ? pins : orderMaterialGroups(groups, [], groupOrderIds).map((group) => group.id)
  const next = ids.filter((id) => id !== sourceId)
  next.splice(next.indexOf(targetId) + (position === 'after' ? 1 : 0), 0, sourceId)
  if (next.every((id, index) => id === ids[index])) return null
  return pinned ? { pinnedMaterialGroupIds: next } : { materialGroupOrderIds: next }
}