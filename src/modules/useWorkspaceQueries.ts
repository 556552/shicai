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
  type HistoryQueryPayload,
  type HistorySortMode,
  type MaterialQueryPayload,
  type MaterialSortMode,
  type MaterialStatusFilter,
  type MaterialTypeFilter,
  type MaterialWeightFilter,
} from './appSupport'
import { HISTORY_PAGE_SIZE, MATERIAL_PAGE_SIZE } from './appStateHelpers'
import { materialSourceLabel, materialSourceSearchText } from './importTaskSupport'

const QUERY_DEBOUNCE_MS = 250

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
  const [materialSortMode, setMaterialSortMode] = useState<MaterialSortMode>('updated_desc')
  const [customFieldSortKey, setCustomFieldSortKey] = useState('')
  const [customFieldGroupBy, setCustomFieldGroupBy] = useState('')
  const [customFieldsDialogOpen, setCustomFieldsDialogOpen] = useState(false)
  const [materialPageLoading, setMaterialPageLoading] = useState(false)
  const [materialReloadKey, reloadMaterials] = useReducer((value: number) => value + 1, 0)

  const [historyGroupFilter, setHistoryGroupFilter] = useState('current')
  const [historyDateFilter, setHistoryDateFilter] = useState('')
  const [historyFavoriteOnly, setHistoryFavoriteOnly] = useState(false)
  const [historySortMode, setHistorySortMode] = useState<HistorySortMode>('newest')
  const [historyPageLoading, setHistoryPageLoading] = useState(false)
  const [historyReloadKey, reloadHistory] = useReducer((value: number) => value + 1, 0)
  const [favoriteHistoryIds, setFavoriteHistoryIds] = useState<Set<number>>(() =>
    readStoredNumberSet(HISTORY_FAVORITES_KEY),
  )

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
    if (data?.historyPage) return data.history
    const date = historyDateFilter.trim()
    const entries = data?.history ?? []
    return entries
      .filter((entry) => {
        if (historyGroupFilter === 'current' && entry.groupId !== selectedGroupId) return false
        if (historyGroupFilter === 'mixed' && !entry.sourceLabel) return false
        if (historyGroupFilter.startsWith('group:')) {
          const groupId = Number(historyGroupFilter.slice(6))
          if (entry.groupId !== groupId) return false
        }
        if (historyFavoriteOnly && !historyFavorite(entry, favoriteHistoryIds)) return false
        if (date && !entry.createdAt.startsWith(date)) return false
        return true
      })
      .sort((left, right) => {
        const favoriteDelta =
          Number(historyFavorite(right, favoriteHistoryIds)) -
          Number(historyFavorite(left, favoriteHistoryIds))
        if (favoriteDelta) return favoriteDelta
        if (historySortMode === 'oldest') return timeValue(left.createdAt) - timeValue(right.createdAt)
        if (historySortMode === 'count_desc') return right.countRequested - left.countRequested
        if (historySortMode === 'length_desc') return right.resultLength - left.resultLength
        return timeValue(right.createdAt) - timeValue(left.createdAt)
      })
  }, [
    data,
    favoriteHistoryIds,
    historyDateFilter,
    historyFavoriteOnly,
    historyGroupFilter,
    historySortMode,
    selectedGroupId,
  ])

  const currentItems = useMemo(() => {
    if (!data || selectedGroupId === null) return []
    return data.items.filter((item) => item.groupId === selectedGroupId)
  }, [data, selectedGroupId])

  const materialTagOptions = useMemo(
    () => data?.tagStats?.length
      ? uniqueTags(data.tagStats.filter((tag) => tag.materialCount > 0).map((tag) => tag.name))
      : uniqueTags(currentItems.flatMap(materialTags)),
    [currentItems, data],
  )

  const materialSourceOptions = useMemo(
    () => uniqueTags(currentItems.map(materialSourceLabel).filter(Boolean)),
    [currentItems],
  )

  const filteredItems = useMemo(() => {
    if (data?.materialPage) return currentItems
    const keyword = materialSearch.value.trim().toLowerCase()
    return currentItems
      .filter((item) => {
        if (materialStatusFilter === 'enabled' && !item.enabled) return false
        if (materialStatusFilter === 'disabled' && item.enabled) return false
        if (!matchesMaterialType(item, materialTypeFilter)) return false
        if (!matchesWeight(item.weight, materialWeightFilter)) return false
        const tags = materialTags(item)
        if (materialTagFilter && !tags.includes(materialTagFilter)) return false
        if (materialSourceFilter && !materialSourceLabel(item).toLowerCase().includes(materialSourceFilter.toLowerCase())) return false
        if (!keyword) return true
        return (
          item.value.toLowerCase().includes(keyword) ||
          item.title?.toLowerCase().includes(keyword) ||
          materialSourceSearchText(item).toLowerCase().includes(keyword) ||
          materialTypeLabel(item).toLowerCase().includes(keyword) ||
          tags.some((tag) => tag.includes(keyword.replace(/^#/, '')))
        )
      })
      .sort((left, right) => {
        if (materialSortMode === 'created_desc') return timeValue(right.createdAt) - timeValue(left.createdAt)
        if (materialSortMode === 'weight_desc') return normalizedWeight(right.weight) - normalizedWeight(left.weight)
        if (materialSortMode === 'weight_asc') return normalizedWeight(left.weight) - normalizedWeight(right.weight)
        if (materialSortMode === 'type_asc') return materialTypeLabel(left).localeCompare(materialTypeLabel(right), 'zh-Hans-CN')
        return timeValue(right.updatedAt) - timeValue(left.updatedAt)
      })
  }, [
    currentItems,
    data?.materialPage,
    materialSearch.value,
    materialSortMode,
    materialSourceFilter,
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
