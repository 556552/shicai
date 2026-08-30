export const PINNED_MATERIAL_GROUP_LIMIT = 8
export const PINNED_MATERIAL_GROUP_LIMIT_NOTICE = '最多置顶 8 个素材库，请先取消一个'

export type PinnedMaterialGroup = {
  id: number
  name: string
  itemCount: number
}

export type TogglePinnedMaterialGroupResult =
  | { ok: true; ids: number[]; pinned: boolean }
  | { ok: false; reason: 'invalid' | 'limit'; ids: number[] }

function parsePinnedGroupIdList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return []
  const text = value.trim()
  if (!text) return []
  try {
    const parsed = JSON.parse(text) as unknown
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function positiveGroupId(value: unknown): number | null {
  const id = Math.floor(Number(value))
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** 中文注释：置顶名单保序去重，上限 8；非法输入回落为空数组。 */
export function normalizePinnedMaterialGroupIds(value: unknown): number[] {
  const seen = new Set<number>()
  const ids: number[] = []
  for (const item of parsePinnedGroupIdList(value)) {
    const id = positiveGroupId(item)
    if (id == null || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
    if (ids.length >= PINNED_MATERIAL_GROUP_LIMIT) break
  }
  return ids
}

export function togglePinnedMaterialGroupId(
  ids: unknown,
  groupId: unknown,
): TogglePinnedMaterialGroupResult {
  const current = normalizePinnedMaterialGroupIds(ids)
  const id = positiveGroupId(groupId)
  if (id == null) return { ok: false, reason: 'invalid', ids: current }
  if (current.includes(id)) {
    return { ok: true, ids: current.filter((item) => item !== id), pinned: false }
  }
  if (current.length >= PINNED_MATERIAL_GROUP_LIMIT) {
    return { ok: false, reason: 'limit', ids: current }
  }
  return { ok: true, ids: [id, ...current], pinned: true }
}

export function resolvePinnedMaterialGroups(
  ids: unknown,
  groups: Array<{ id: number; name: string; itemCount: number }>,
): PinnedMaterialGroup[] {
  const groupMap = new Map(groups.map((group) => [group.id, group]))
  return normalizePinnedMaterialGroupIds(ids).flatMap((id) => {
    const group = groupMap.get(id)
    return group ? [{ id: group.id, name: group.name, itemCount: group.itemCount }] : []
  })
}

export function prunePinnedMaterialGroupIds(
  ids: unknown,
  groups: Array<{ id: number }>,
): number[] {
  const liveIds = new Set(groups.map((group) => group.id))
  return normalizePinnedMaterialGroupIds(ids).filter((id) => liveIds.has(id))
}