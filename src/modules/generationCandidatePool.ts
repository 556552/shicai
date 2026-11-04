import type { AppData, MaterialItem } from './appSupport'

/** 列表翻页结束也可能只是搜索结果；用库目录启用数和唯一 ID 确认本地候选完整。 */
export function hasCompleteLoadedRandomPool(data: AppData | null, groupId: number | null, items: MaterialItem[]) {
  const group = data?.groups.find((entry) => entry.id === groupId)
  const enabledCount = group?.enabledCount
  return Boolean(group && !group.archived && !data?.materialPage?.hasMore
    && typeof enabledCount === 'number' && Number.isSafeInteger(enabledCount) && enabledCount > 0
    && items.length === enabledCount
    && items.every((item) => item.enabled && item.groupId === groupId && Number.isSafeInteger(item.id) && item.id > 0)
    && new Set(items.map((item) => item.id)).size === enabledCount)
}