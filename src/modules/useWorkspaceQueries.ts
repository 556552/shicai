import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { findCustomField, parseCustomFieldFilterText } from '../customFields'
import {
  HISTORY_FAVORITES_KEY,
  historyFavorite,
  matchesMaterialType,
  matchesWeight,
  materialTags,
  materialTypeLabel,
  normalizedWeight,
  readStoredNumberSet,
  timeValue,
  uniqueTags,
  type AppData,
  type GenerationHistory,
  type HistoryQueryPayload,
  type MaterialItem,
  type HistorySortMode,
  type MaterialQueryPayload,
  type MaterialSortMode,
  type MaterialStatusFilter,
  type MaterialTypeFilter,
  type MaterialWeightFilter,
} from './appSupport'
import { DEFAULT_HISTORY_GROUP_FILTER, HISTORY_PAGE_SIZE, MATERIAL_PAGE_SIZE } from './appStateHelpers'
import { materialSourceLabel, materialSourceSearchText } from './importTaskSupport'
import {
  attachMaterialSequenceNumbers,
  compareMaterialListOrder,
  DEFAULT_MATERIAL_SORT_MODE,
} from './materialSequence'

const QUERY_DEBOUNCE_MS = 250
const EMPTY_HISTORY: GenerationHistory[] = []
const EMPTY_ITEMS: MaterialItem[] = []

export type IndexedMaterialItem = {
  createdAt: number
  item: MaterialItem
  searchText: string
  sourceLabel: string
  tagSearchText: string[]
  tags: string[]
  typeLabel: string
  updatedAt: number
  weight: number
}

export type LocalMaterialQuery = {
  createdWithinDays?: number | null
  keyword: string
  sortMode: MaterialSortMode
  sourceFilter: string
  statusFilter: MaterialStatusFilter
  tagFilter: string
  typeFilter: MaterialTypeFilter
  weightFilter: MaterialWeightFilter
}

export function createMaterialQueryIndex(items: readonly MaterialItem[]): IndexedMaterialItem[] {
  return items.map((item) => {
    const tags = materialTags(item)
    const sourceLabel = materialSourceLabel(item)
    const typeLabel = materialTypeLabel(item)
    return {
      createdAt: timeValue(item.createdAt),
      item,
      searchText: [
        item.value,
        item.title ?? '',
        materialSourceSearchText(item),
        typeLabel,
      ].join('\n').toLocaleLowerCase('zh-CN'),
      sourceLabel: sourceLabel.toLocaleLowerCase('zh-CN'),
      tagSearchText: tags.map((tag) => tag.toLocaleLowerCase('zh-CN')),
      tags,
      typeLabel,
      updatedAt: timeValue(item.updatedAt),
      weight: normalizedWeight(item.weight),
    }
  })
}

export function queryLocalMaterials(
  index: readonly IndexedMaterialItem[],
  query: LocalMaterialQuery,
  now = Date.now(),
): MaterialItem[] {
  const keyword = query.keyword.trim().toLocaleLowerCase('zh-CN')
  const tagKeyword = keyword.replace(/^#/, '')
  const sourceFilter = query.sourceFilter.trim().toLocaleLowerCase('zh-CN')
  const createdAfter = query.createdWithinDays ? now - query.createdWithinDays * 86_400_000 : null
  return index
    .filter((entry) => {
      const { item, tags } = entry
      if (createdAfter !== null && entry.createdAt < createdAfter) return false
      if (query.statusFilter === 'enabled' && !item.enabled) return false
      if (query.statusFilter === 'disabled' && item.enabled) return false
      if (!matchesMaterialType(item, query.typeFilter)) return false
      if (!matchesWeight(item.weight, query.weightFilter)) return false
      if (query.tagFilter && !tags.includes(query.tagFilter)) return false
      if (sourceFilter && !entry.sourceLabel.includes(sourceFilter)) return false
      return !keyword
        || entry.searchText.includes(keyword)
        || entry.tagSearchText.some((tag) => tag.includes(tagKeyword))
    })
    .sort((left, right) => compareMaterialListOrder({
      createdAt: left.createdAt,
      favorite: left.item.favorite,
      id: left.item.id,
      pinned: left.item.pinned,
      typeLabel: left.typeLabel,
      updatedAt: left.updatedAt,
      weight: left.weight,
    }, {
      createdAt: right.createdAt,
      favorite: right.item.favorite,
      id: right.item.id,
      pinned: right.item.pinned,
      typeLabel: right.typeLabel,
      updatedAt: right.updatedAt,
      weight: right.weight,
    }, query.sortMode))
    .map((entry) => entry.item)
}

function useDebouncedTextState(initialValue = '') {
  const [value, setValue] = useState(initialValue)
  const [query, setQuery] = useState(initialValue)

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(value), QUERY_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [value])

  const setImmediate = useCallback((nextValue: string) => {
    setValue(nextValue)
    setQuery(nextValue)
  }, [])

  return { value, query, setValue, setQuery, setImmediate }
}

export type WorkspaceQueryDependencies = {
  data: AppData | null
  selectedGroupId: number | null
}

/**
 * 中文注释：集中管理素材与历史查询的草稿值、实际请求值和本地降级筛选。
 * 返回值按 search / filters / page / view 分组，避免 App 再维护一组平铺状态。
 */
export function useWorkspaceQueries({ data, selectedGroupId }: WorkspaceQueryDependencies) {
  const materialSearch = useDebouncedTextState()
  const customFieldSearch = useDebouncedTextState()
  const historySearch = useDebouncedTextState()
  const resetCustomFieldSearch = customFieldSearch.setImmediate

  const [materialStatusFilter, setMaterialStatusFilter] = useState<MaterialStatusFilter>('all')
  const [materialTypeFilter, setMaterialTypeFilter] = useState<MaterialTypeFilter>('all')
  const [materialWeightFilter, setMaterialWeightFilter] = useState<MaterialWeightFilter>('all')
  const [materialTagFilter, setMaterialTagFilter] = useState('')
  const [materialSourceFilter, setMaterialSourceFilter] = useState('')
  const [materialCreatedWithinDays, setMaterialCreatedWithinDays] = useState<number | null>(null)
  const [materialSortMode, setMaterialSortMode] = useState<MaterialSortMode>(DEFAULT_MATERIAL_SORT_MODE)
  const [customFieldSortKey, setCustomFieldSortKey] = useState('')
  const [customFieldGroupBy, setCustomFieldGroupBy] = useState('')
  const [customFieldsDialogOpen, setCustomFieldsDialogOpen] = useState(false)
  const [materialPageLoading, setMaterialPageLoading] = useState(false)
  const [materialReloadKey, reloadMaterials] = useReducer((value: number) => value + 1, 0)

  const [historyGroupFilter, setHistoryGroupFilter] = useState(DEFAULT_HISTORY_GROUP_FILTER)
  const [historyDateFilter, setHistoryDateFilter] = useState('')
  const [historyFavoriteOnly, setHistoryFavoriteOnly] = useState(false)
  const [historySortMode, setHistorySortMode] = useState<HistorySortMode>('newest')
  const [historyPageLoading, setHistoryPageLoading] = useState(false)
  const [historyReloadKey, reloadHistory] = useReducer((value: number) => value + 1, 0)
  const [favoriteHistoryIds, setFavoriteHistoryIds] = useState<Set<number>>(() =>
    readStoredNumberSet(HISTORY_FAVORITES_KEY),
  )
  const historyEntries = data?.history ?? EMPTY_HISTORY
  const historyPage = data?.historyPage
  const materialItems = data?.items ?? EMPTY_ITEMS
  const materialPage = data?.materialPage
  const tagStats = data?.tagStats

  const selectedGroup = useMemo(
    () => data?.groups.find((group) => group.id === selectedGroupId) ?? null,
    [data?.groups, selectedGroupId],
  )

  const resetCustomFieldFilters = useCallback(() => {
    resetCustomFieldSearch('')
    setCustomFieldSortKey('')
    setCustomFieldGroupBy('')
    setCustomFieldsDialogOpen(false)
  }, [resetCustomFieldSearch])

  const materialQueryPayload = useMemo<MaterialQueryPayload>(() => {
    const [sortFieldId, sortDirection] = customFieldSortKey.split(':')
    return {
      groupId: selectedGroupId,
      searchTerm: materialSearch.query,
      statusFilter: materialStatusFilter,
      typeFilter: materialTypeFilter,
      weightFilter: materialWeightFilter,
      tagFilter: materialTagFilter,
      sourceFilter: materialSourceFilter,
      ...(materialCreatedWithinDays === null ? {} : { createdWithinDays: materialCreatedWithinDays }),
      sortMode: materialSortMode,
      customFieldFilters: parseCustomFieldFilterText(customFieldSearch.query, selectedGroup?.fieldSchema),
      customFieldSort: findCustomField(selectedGroup?.fieldSchema, sortFieldId)
        ? { fieldId: sortFieldId, direction: sortDirection === 'desc' ? 'desc' : 'asc' }
        : null,
      customFieldGroupBy: findCustomField(selectedGroup?.fieldSchema, customFieldGroupBy)?.id ?? '',
      limit: MATERIAL_PAGE_SIZE,
      offset: 0,
    }
  }, [
    customFieldGroupBy,
    customFieldSearch.query,
    customFieldSortKey,
    materialSearch.query,
    materialSortMode,
    materialSourceFilter,
    materialCreatedWithinDays,
    materialStatusFilter,
    materialTagFilter,
    materialTypeFilter,
    materialWeightFilter,
    selectedGroup?.fieldSchema,
    selectedGroupId,
  ])

  const historyQueryPayload = useMemo<HistoryQueryPayload>(() => ({
    groupId: selectedGroupId,
    selectedGroupId,
    groupFilter: historyGroupFilter,
    searchTerm: historySearch.query,
    date: historyDateFilter,
    favoriteOnly: historyFavoriteOnly,
    sortMode: historySortMode,
    limit: HISTORY_PAGE_SIZE,
    offset: 0,
  }), [
    historyDateFilter,
    historyFavoriteOnly,
    historyGroupFilter,
    historySearch.query,
    historySortMode,
    selectedGroupId,
  ])

  const selectedHistory = useMemo(() => {
    if (historyPage) return historyEntries
    const date = historyDateFilter.trim()
    const keyword = historySearch.query.trim().toLocaleLowerCase('zh-CN')
    const timestamps = new Map(historyEntries.map((entry) => [entry.id, timeValue(entry.createdAt)]))
    return historyEntries
      .filter((entry) => {
        if (historyGroupFilter === 'current' && entry.groupId !== selectedGroupId) return false
        if (historyGroupFilter === 'mixed' && !entry.sourceLabel) return false
        if (historyGroupFilter.startsWith('group:')) {
          const groupId = Number(historyGroupFilter.slice(6))
          if (entry.groupId !== groupId) return false
        }
        if (historyFavoriteOnly && !historyFavorite(entry, favoriteHistoryIds)) return false
        if (date && !entry.createdAt.startsWith(date)) return false
        if (keyword && ![
          entry.groupName,
          entry.sourceLabel,
          entry.resultName,
          entry.resultPreview,
        ].some((value) => value?.toLocaleLowerCase('zh-CN').includes(keyword))) return false
        return true
      })
      .sort((left, right) => {
        const favoriteDelta =
          Number(historyFavorite(right, favoriteHistoryIds)) -
          Number(historyFavorite(left, favoriteHistoryIds))
        if (favoriteDelta) return favoriteDelta
        if (historySortMode === 'oldest') return (timestamps.get(left.id) ?? 0) - (timestamps.get(right.id) ?? 0)
        if (historySortMode === 'count_desc') return right.countRequested - left.countRequested
        if (historySortMode === 'length_desc') return right.resultLength - left.resultLength
        return (timestamps.get(right.id) ?? 0) - (timestamps.get(left.id) ?? 0)
      })
  }, [
    favoriteHistoryIds,
    historyEntries,
    historyDateFilter,
    historyFavoriteOnly,
    historyGroupFilter,
    historyPage,
    historySearch.query,
    historySortMode,
    selectedGroupId,
  ])

  const currentItems = useMemo(() => {
    if (selectedGroupId === null) return EMPTY_ITEMS
    const items = materialItems.filter((item) => item.groupId === selectedGroupId)
    // 分页结果已由服务端带上库内稳定序号；本地降级才按当前库全量重算。
    return materialPage ? items : attachMaterialSequenceNumbers(items)
  }, [materialItems, materialPage, selectedGroupId])

  // 服务端分页已完成正文筛选；仅本地降级需要构建完整搜索索引。
  const materialQueryIndex = useMemo(
    () => materialPage ? [] : createMaterialQueryIndex(currentItems),
    [currentItems, materialPage],
  )

  const materialTagOptions = useMemo(
    () => tagStats?.length
      ? uniqueTags(tagStats.filter((tag) => tag.materialCount > 0).map((tag) => tag.name))
      : uniqueTags(materialPage
        ? currentItems.flatMap(materialTags)
        : materialQueryIndex.flatMap((entry) => entry.tags)),
    [currentItems, materialPage, materialQueryIndex, tagStats],
  )

  const materialSourceOptions = useMemo(
    () => uniqueTags(currentItems.map(materialSourceLabel).filter(Boolean)),
    [currentItems],
  )

  const filteredItems = useMemo(() => {
    if (materialPage) return currentItems
    return queryLocalMaterials(materialQueryIndex, {
      keyword: materialSearch.query,
      sortMode: materialSortMode,
      sourceFilter: materialSourceFilter,
      createdWithinDays: materialCreatedWithinDays,
      statusFilter: materialStatusFilter,
      tagFilter: materialTagFilter,
      typeFilter: materialTypeFilter,
      weightFilter: materialWeightFilter,
    })
  }, [
    currentItems,
    materialQueryIndex,
    materialSearch.query,
    materialPage,
    materialSortMode,
    materialSourceFilter,
    materialCreatedWithinDays,
    materialStatusFilter,
    materialTagFilter,
    materialTypeFilter,
    materialWeightFilter,
  ])

  const enabledItems = useMemo(
    () => currentItems.filter((item) => item.enabled),
    [currentItems],
  )

  return {
    material: {
      search: materialSearch,
      filters: {
        status: materialStatusFilter,
        type: materialTypeFilter,
        weight: materialWeightFilter,
        tag: materialTagFilter,
        source: materialSourceFilter,
        createdWithinDays: materialCreatedWithinDays,
        sort: materialSortMode,
        customField: {
          value: customFieldSearch.value,
          query: customFieldSearch.query,
          sortKey: customFieldSortKey,
          groupBy: customFieldGroupBy,
        },
      },
      setFilters: {
        status: setMaterialStatusFilter,
        type: setMaterialTypeFilter,
        weight: setMaterialWeightFilter,
        tag: setMaterialTagFilter,
        source: setMaterialSourceFilter,
        createdWithinDays: setMaterialCreatedWithinDays,
        sort: setMaterialSortMode,
        customFieldValue: customFieldSearch.setValue,
        customFieldQuery: customFieldSearch.setQuery,
        customFieldImmediate: customFieldSearch.setImmediate,
        customFieldSortKey: setCustomFieldSortKey,
        customFieldGroupBy: setCustomFieldGroupBy,
        resetCustomField: resetCustomFieldFilters,
      },
      customFieldsDialog: {
        open: customFieldsDialogOpen,
        setOpen: setCustomFieldsDialogOpen,
      },
      page: {
        loading: materialPageLoading,
        setLoading: setMaterialPageLoading,
        reloadKey: materialReloadKey,
        reload: reloadMaterials,
      },
      payload: materialQueryPayload,
      view: {
        selectedGroup,
        currentItems,
        tagOptions: materialTagOptions,
        sourceOptions: materialSourceOptions,
        filteredItems,
        enabledItems,
      },
    },
    history: {
      search: historySearch,
      filters: {
        group: historyGroupFilter,
        date: historyDateFilter,
        favoriteOnly: historyFavoriteOnly,
        sort: historySortMode,
      },
      setFilters: {
        group: setHistoryGroupFilter,
        date: setHistoryDateFilter,
        favoriteOnly: setHistoryFavoriteOnly,
        sort: setHistorySortMode,
      },
      favorites: {
        ids: favoriteHistoryIds,
        setIds: setFavoriteHistoryIds,
      },
      page: {
        loading: historyPageLoading,
        setLoading: setHistoryPageLoading,
        reloadKey: historyReloadKey,
        reload: reloadHistory,
      },
      payload: historyQueryPayload,
      view: {
        items: selectedHistory,
      },
    },
  }
}

export type WorkspaceQueries = ReturnType<typeof useWorkspaceQueries>
