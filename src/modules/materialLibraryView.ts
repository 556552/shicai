import { canContainMaterialGroups } from '../../shared/materialHierarchy.mjs'
import type { MaterialGroup } from './appSupport'

export const MATERIAL_LIBRARY_SORT_OPTIONS = [
  { value: 'manual', label: '默认顺序（可拖动）' },
  { value: 'name-asc', label: '名称：升序' },
  { value: 'name-desc', label: '名称：降序' },
  { value: 'created-asc', label: '创建时间：最早优先' },
  { value: 'created-desc', label: '创建时间：最近优先' },
  { value: 'updated-desc', label: '最近更新：从新到旧' },
  { value: 'updated-asc', label: '最近更新：从旧到新' },
  { value: 'size-desc', label: '大小：从大到小' },
  { value: 'size-asc', label: '大小：从小到大' },
  { value: 'count-desc', label: '素材数量：从多到少' },
  { value: 'count-asc', label: '素材数量：从少到多' },
] as const

export type MaterialLibrarySort = typeof MATERIAL_LIBRARY_SORT_OPTIONS[number]['value']
export type MaterialLibraryView = 'grid' | 'list'
export type MaterialLibraryViewPreference = { view: MaterialLibraryView; sort: MaterialLibrarySort }

const nameCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

export function normalizeMaterialLibraryViewPreference(value: unknown): MaterialLibraryViewPreference {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return {
    view: source.view === 'list' ? 'list' : 'grid',
    sort: MATERIAL_LIBRARY_SORT_OPTIONS.find((option) => option.value === source.sort)?.value ?? 'manual',
  }
}

/** 搜索当前目录的完整结果集，卡片与列表使用相同候选。 */
export function filterMaterialLibraryGroups<T extends Pick<MaterialGroup, 'name' | 'description'>>(groups: T[], search: string) {
  const query = search.trim().toLocaleLowerCase()
  return query ? groups.filter((group) => `${group.name} ${group.description ?? ''}`.toLocaleLowerCase().includes(query)) : groups
}

function timestamp(value: string | undefined) {
  // 无时区的 MySQL 时间仅比较年月日时分秒，以 UTC 作排序坐标，避免浏览器夏令时归一化改变顺序。
  const normalized = value?.replace(' ', 'T')
  const result = normalized ? Date.parse(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(normalized) ? `${normalized}Z` : normalized) : NaN
  return Number.isFinite(result) ? result : null
}

function sortValue(group: MaterialGroup, field: string): string | number | null {
  if (field === 'name') return group.name
  if (field === 'created') return timestamp(group.createdAt)
  if (field === 'updated') return timestamp(group.lastUpdatedAt ?? group.updatedAt)
  // 父库的素材存放在子库中，数量排序使用该层级汇总的素材总数。
  const count = canContainMaterialGroups(group) ? group.aggregateItemCount ?? group.itemCount : group.itemCount
  const value = field === 'size' ? group.sizeBytes : count
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

/** 在完整集合上排序，再交给分类筛选和分页；同值沿用原有手动顺序。 */
export function sortMaterialLibraryGroups(
  groups: readonly MaterialGroup[], sort: MaterialLibrarySort, pinnedIds: ReadonlySet<number>,
): MaterialGroup[] {
  if (sort === 'manual') return [...groups]
  const [field, direction] = sort.split('-')
  const multiplier = direction === 'desc' ? -1 : 1
  return groups.map((group) => ({ group, value: sortValue(group, field) }))
    .sort((a, b) => {
      const pinDifference = Number(pinnedIds.has(b.group.id)) - Number(pinnedIds.has(a.group.id))
      if (pinDifference) return pinDifference
      // 老服务尚无容量字段时显示未知并放在末尾，不能当成空库的 0 B。
      if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null)
      return multiplier * (typeof a.value === 'string'
        ? nameCollator.compare(a.value, String(b.value))
        : a.value - Number(b.value))
    })
    .map(({ group }) => group)
}