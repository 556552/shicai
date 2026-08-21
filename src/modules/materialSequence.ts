import type { MaterialItem, MaterialSortMode } from './appSupport'

export const DEFAULT_MATERIAL_SORT_MODE: MaterialSortMode = 'created_desc'

export type MaterialListSortEntry = {
  createdAt: number
  favorite?: boolean
  id: number
  pinned?: boolean
  typeLabel: string
  updatedAt: number
  weight: number
}

/** 当前库内按写入先后（id 升序）编号，搜索筛选和置顶收藏都不改这个号。 */
export function attachMaterialSequenceNumbers(items: readonly MaterialItem[]): MaterialItem[] {
  if (!items.length) return []
  const ranks = new Map<number, number>()
  const byGroup = new Map<number, MaterialItem[]>()
  for (const item of items) {
    const groupItems = byGroup.get(item.groupId) ?? []
    groupItems.push(item)
    byGroup.set(item.groupId, groupItems)
  }
  for (const groupItems of byGroup.values()) {
    [...groupItems]
      .sort((left, right) => left.id - right.id)
      .forEach((item, index) => ranks.set(item.id, index + 1))
  }
  return items.map((item) => {
    const sequenceNumber = ranks.get(item.id)
    return item.sequenceNumber === sequenceNumber ? item : { ...item, sequenceNumber }
  })
}

/** 置顶、收藏插到最前面；同档内最早录入的在最下面。同一秒用 id 打破并列。 */
export function compareMaterialListOrder(
  left: MaterialListSortEntry,
  right: MaterialListSortEntry,
  sortMode: MaterialSortMode,
): number {
  const pinned = Number(Boolean(right.pinned)) - Number(Boolean(left.pinned))
  if (pinned) return pinned
  const favorite = Number(Boolean(right.favorite)) - Number(Boolean(left.favorite))
  if (favorite) return favorite
  if (sortMode === 'created_desc') return right.createdAt - left.createdAt || right.id - left.id
  if (sortMode === 'weight_desc') return right.weight - left.weight || right.updatedAt - left.updatedAt || right.id - left.id
  if (sortMode === 'weight_asc') return left.weight - right.weight || right.updatedAt - left.updatedAt || right.id - left.id
  if (sortMode === 'type_asc') {
    return left.typeLabel.localeCompare(right.typeLabel, 'zh-Hans-CN') || right.updatedAt - left.updatedAt || right.id - left.id
  }
  return right.updatedAt - left.updatedAt || right.id - left.id
}