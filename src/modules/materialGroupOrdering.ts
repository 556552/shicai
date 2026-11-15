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

/** 同级沿用输入顺序；父库被筛掉时仍展示匹配项，迭代遍历支持任意深度并防止循环。 */
export function materialGroupHierarchyRows<T extends { id: number; parentGroupId?: number | null }>(groups: readonly T[]) {
  const ids = new Set(groups.map((group) => group.id))
  const children = new Map<number, T[]>()
  const roots: T[] = []
  for (const group of groups) {
    if (group.parentGroupId == null || !ids.has(group.parentGroupId)) roots.push(group)
    else {
      const siblings = children.get(group.parentGroupId) ?? []
      siblings.push(group); children.set(group.parentGroupId, siblings)
    }
  }
  const rows: Array<{ group: T; nested: boolean }> = []
  const visited = new Set<number>()
  const pending = roots.map((group) => ({ group, nested: false })).reverse()
  while (pending.length) {
    const current = pending.pop()!
    if (visited.has(current.group.id)) continue
    visited.add(current.group.id); rows.push(current)
    const descendants = children.get(current.group.id) ?? []
    for (let index = descendants.length - 1; index >= 0; index -= 1) pending.push({ group: descendants[index], nested: true })
  }
  return rows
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