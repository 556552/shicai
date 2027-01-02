import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { scheduleOfflineAppDataSnapshot } from './offlineDatabase'
import { normalizeGenerationSourceScope, type GenerationSourceScope } from './generationSource'
import { defaultHistoryForSnapshot, defaultMaterialQueryKey, historyQueryKey, materialQueryKey } from './appStateHelpers'
import { LIBRARY_NOT_READY_NOTICE } from './readinessCopy'
import {
  csvCell,
  errorMessage,
  nextMaterialComposerDraft,
  preferredQuoteGroupId,
  settleDeferredResources,
  type AppData,
  type AppDataResourceName,
  type AppDataResourceRequest,
  type AppDataResourceResponse,
  type AppSettings,
  type HistoryQueryPayload,
  type MaterialQueryPayload,
  type RandomStatsRow,
} from './appSupport'
import type { SmartView } from './smartViews'
import { useAppResourceRefresh, type AppResourceRefreshEntry } from './useAppResourceRefresh'

type StateSetter<T> = Dispatch<SetStateAction<T>>
type MutableValue<T> = { current: T }

type ResourceSyncOptions = {
  browserMode: boolean
  enabled: boolean
  historyQueryPayload: HistoryQueryPayload
  materialQueryPayload: MaterialQueryPayload
  selectedGroupId: number | null
  loaders: {
    loadAppResources: (request: AppDataResourceRequest) => Promise<AppDataResourceResponse>
    loadFullAppData: () => Promise<unknown>
    loadRandomStats: () => Promise<RandomStatsRow[]>
    loadSmartViews: () => Promise<SmartView[]>
  }
  refs: {
    bulkInputGroup: MutableValue<number | null>
    bulkInputReloadGroup: MutableValue<number | null>
    bulkInputSnapshot: MutableValue<string>
    dataLoadRequest: MutableValue<number>
    loadedMaterialQueryKey: MutableValue<string>
    setBulkInputGroup: (value: number | null) => void
    setBulkInputReloadGroup: (value: number | null) => void
    setBulkInputSnapshot: (value: string) => void
    setLoadedHistoryQueryKey: (value: string) => void
    setLoadedMaterialQueryKey: (value: string) => void
  }
  setters: {
    setAllowRepeat: StateSetter<boolean>
    setAutoDeduplicate: StateSetter<boolean>
    setBulkInput: StateSetter<string>
    setData: StateSetter<AppData | null>
    setGenerationSourceScope: StateSetter<GenerationSourceScope | null>
    setGroupQuotas: StateSetter<Record<number, number>>
    setGroupRatios: StateSetter<Record<number, number>>
    setIncludeIndex: StateSetter<boolean>
    setNotice: StateSetter<string>
    setOutputFormat: StateSetter<AppSettings['defaultOutputFormat']>
    setRandomStatsLoading: StateSetter<boolean>
    setRandomStatsRows: StateSetter<RandomStatsRow[]>
    setResultDensity: StateSetter<AppSettings['resultDensity']>
    setResultDisplayMode: StateSetter<AppSettings['resultDisplayMode']>
    setSelectedGroupId: StateSetter<number | null>
    setSelectedItemIds: StateSetter<Set<number>>
    setSelectedMixedGroupIds: StateSetter<Set<number>>
    setSelectedQuoteGroupId: StateSetter<number | null>
    setSmartViews: StateSetter<SmartView[]>
  }
}

const APP_DATA_RESOURCE_NAMES = new Set<AppDataResourceName>([
  'history',
  'materials',
  'memory',
  'quotes',
  'settings',
  'tags',
])

export function useAppDataResourceSync(options: ResourceSyncOptions) {
  const { browserMode, enabled, historyQueryPayload, loaders, materialQueryPayload, refs, selectedGroupId, setters } = options
  const randomStatsLoadedRef = useRef(false)
  const viewRef = useRef({ historyQueryKey: '', materialQueryKey: '', selectedGroupId: null as number | null })
  useEffect(() => {
    viewRef.current = {
      historyQueryKey: historyQueryKey(historyQueryPayload),
      materialQueryKey: materialQueryKey(materialQueryPayload),
      selectedGroupId,
    }
  }, [historyQueryPayload, materialQueryPayload, selectedGroupId])

  const applyRandomStats = (rows: RandomStatsRow[]) => {
    randomStatsLoadedRef.current = true
    setters.setRandomStatsRows(rows)
  }

  async function refreshResources(
    resources: AppResourceRefreshEntry[],
    isCurrent: (name: string, version: number) => boolean,
  ) {
    const requiresFullRefresh = resources.some((resource) => resource.name === 'access')
    const appResources = resources.filter((resource): resource is AppResourceRefreshEntry & { name: AppDataResourceName } =>
      APP_DATA_RESOURCE_NAMES.has(resource.name as AppDataResourceName),
    )
    const materialResource = appResources.find((resource) => resource.name === 'materials')
    const includeMaterialPage = !materialResource
      || materialResource.groupIds === null
      || selectedGroupId === null
      || materialResource.groupIds.includes(selectedGroupId)
    const smartViewResource = resources.find((resource) => resource.name === 'smart-views')
    const randomStatsResource = resources.find((resource) => resource.name === 'random-stats')
    const quoteUsageResource = resources.find((resource) => resource.name === 'quote-usage')
    const quoteUsagePatches = resources
      .filter((resource) => resource.name === 'quote-usage')
      .flatMap((resource) => resource.patches ?? [])
      .flatMap((patch) => patch.quoteClick ? [patch.quoteClick] : [])
    const quoteUsageRequiresReload = Boolean(quoteUsageResource && !quoteUsagePatches.length)
    const requestedAppResourceNames = appResources.map((resource) => resource.name)
    if (quoteUsageRequiresReload && !requestedAppResourceNames.includes('quotes')) {
      requestedAppResourceNames.push('quotes')
    }
    const appDataRequestId = refs.dataLoadRequest.current
    const requestedHistoryQueryKey = historyQueryKey(historyQueryPayload)
    const requestedMaterialQueryKey = materialQueryKey(materialQueryPayload)
    const resourceRequest = requiresFullRefresh
      ? loaders.loadFullAppData().then(() => null)
      : requestedAppResourceNames.length
        ? loaders.loadAppResources({
            resources: requestedAppResourceNames,
            versions: Object.fromEntries([
              ...appResources.map((resource) => [resource.name, resource.version] as const),
              ...(quoteUsageRequiresReload && quoteUsageResource
                ? [['quotes', quoteUsageResource.version] as const]
                : []),
            ]),
            groupId: selectedGroupId,
            includeMaterialPage,
            materialQuery: materialQueryPayload,
            historyQuery: historyQueryPayload,
          })
        : null
    const [response, refreshedSmartViews, refreshedRandomStats] = await Promise.all([
      resourceRequest,
      smartViewResource ? loaders.loadSmartViews() : null,
      randomStatsResource && randomStatsLoadedRef.current ? loaders.loadRandomStats() : null,
    ])

    if (requiresFullRefresh) {
      if (smartViewResource && refreshedSmartViews && isCurrent('smart-views', smartViewResource.version)) {
        setters.setSmartViews(refreshedSmartViews)
      }
      if (randomStatsResource && refreshedRandomStats && isCurrent('random-stats', randomStatsResource.version)) {
        applyRandomStats(refreshedRandomStats)
      }
      return
    }

    const currentVersion = (name: AppDataResourceName) => {
      const resource = appResources.find((entry) => entry.name === name)
      return resource && isCurrent(name, resource.version)
    }
    const fullDataStillCurrent = refs.dataLoadRequest.current === appDataRequestId
    // 补丁与整份资源快照使用相同的新旧判定，不能把旧数据集的点击计数写进新快照。
    const currentQuoteUsagePatches = fullDataStillCurrent && quoteUsageResource
      && isCurrent('quote-usage', quoteUsageResource.version) ? quoteUsagePatches : []
    const latestView = viewRef.current
    const materialResponsePatch = fullDataStillCurrent && currentVersion('materials')
      ? response?.resources.materials
      : undefined
    const materialPageStillCurrent = latestView.selectedGroupId === selectedGroupId
      && latestView.materialQueryKey === requestedMaterialQueryKey
    const currentSelectedGroupId = latestView.selectedGroupId
    const materialsPatch = materialResponsePatch && !materialPageStillCurrent
      ? {
          activeGroupId: currentSelectedGroupId !== null
            && (materialResponsePatch.groups ?? []).some((group) => group.id === currentSelectedGroupId)
            ? currentSelectedGroupId
            : materialResponsePatch.activeGroupId,
          ...(materialResponsePatch.categories ? { categories: materialResponsePatch.categories } : {}),
          ...(materialResponsePatch.groups ? { groups: materialResponsePatch.groups } : {}),
        }
      : materialResponsePatch
    const historyPatch = fullDataStillCurrent
      && latestView.historyQueryKey === requestedHistoryQueryKey
      && currentVersion('history')
      ? response?.resources.history
      : undefined
    const quotesCurrent = currentVersion('quotes')
      || (quoteUsageRequiresReload && quoteUsageResource
        && isCurrent('quote-usage', quoteUsageResource.version))
    const quotesPatch = fullDataStillCurrent && quotesCurrent ? response?.resources.quotes : undefined
    const tagsPatch = fullDataStillCurrent && currentVersion('tags') ? response?.resources.tags : undefined
    const memoryPatch = fullDataStillCurrent && currentVersion('memory') ? response?.resources.memory : undefined
    const settingsPatch = fullDataStillCurrent && currentVersion('settings') ? response?.resources.settings : undefined
    if (materialsPatch || historyPatch || quotesPatch || tagsPatch || memoryPatch || settingsPatch || currentQuoteUsagePatches.length) {
      const pageKey = materialsPatch?.items && materialsPatch.materialPage
        ? materialQueryKey({ ...materialQueryPayload, groupId: materialsPatch.activeGroupId })
        : refs.loadedMaterialQueryKey.current
      setters.setData((current) => {
        if (!current) return current
        let next = current
        if (materialsPatch) {
          next = {
            ...next,
            ...materialsPatch,
            items: materialsPatch.items ?? next.items,
            materialPage: materialsPatch.materialPage ?? next.materialPage,
          }
        }
        if (historyPatch) next = { ...next, ...historyPatch, defaultHistory: defaultHistoryForSnapshot(next, historyQueryPayload) }
        if (quotesPatch) next = { ...next, ...quotesPatch }
        if (tagsPatch) next = { ...next, ...tagsPatch }
        if (memoryPatch) next = { ...next, ...memoryPatch }
        if (settingsPatch) next = { ...next, ...settingsPatch }
        next = settleDeferredResources(next, {
          history: Boolean(historyPatch),
          memory: Boolean(memoryPatch),
          quotes: Boolean(quotesPatch),
          tags: Boolean(tagsPatch),
        })
        if (currentQuoteUsagePatches.length) {
          const usageById = new Map(currentQuoteUsagePatches.map((patch) => [patch.id, patch]))
          next = {
            ...next,
            quoteItems: next.quoteItems.map((item) => {
              const patch = usageById.get(item.id)
              return patch && patch.clickCount >= item.clickCount
                ? { ...item, clickCount: patch.clickCount, lastClickedAt: patch.lastClickedAt }
                : item
            }),
          }
        }
        if (browserMode && pageKey === defaultMaterialQueryKey(next.activeGroupId)) scheduleOfflineAppDataSnapshot(next)
        return next
      })
    }

    if (materialsPatch) {
      const nextActiveGroupId = materialsPatch.activeGroupId
      setters.setSelectedGroupId(nextActiveGroupId)
      const catalogGroups = materialsPatch.groups
      if (catalogGroups) {
        setters.setGenerationSourceScope((current) => normalizeGenerationSourceScope(
          current,
          catalogGroups,
          materialsPatch.categories ?? [],
          nextActiveGroupId,
        ))
        setters.setGroupRatios((current) => {
          const next = { ...current }
          catalogGroups.forEach((group) => { next[group.id] ??= 1 })
          return next
        })
        setters.setGroupQuotas((current) => {
          const knownIds = new Set(catalogGroups.map((group) => group.id))
          return Object.fromEntries(Object.entries(current)
            .map(([groupId, count]) => [Number(groupId), count] as const)
            .filter(([groupId, count]) => knownIds.has(groupId) && count > 0))
        })
        setters.setSelectedMixedGroupIds((current) => {
          const knownIds = new Set(catalogGroups.map((group) => group.id))
          return new Set([...current].filter((id) => knownIds.has(id)))
        })
      }
      if (materialsPatch.items && materialsPatch.materialPage) {
        refs.setLoadedMaterialQueryKey(materialQueryKey({
          ...materialQueryPayload,
          groupId: nextActiveGroupId,
        }))
        const visibleItemIds = new Set(materialsPatch.items.map((item) => item.id))
        setters.setSelectedItemIds((current) => new Set([...current].filter((id) => visibleItemIds.has(id))))
        const groupChanged = refs.bulkInputGroup.current !== nextActiveGroupId
        if (refs.bulkInputReloadGroup.current === nextActiveGroupId) refs.setBulkInputReloadGroup(null)
        refs.setBulkInputGroup(nextActiveGroupId)
        setters.setBulkInput((current) => {
          const nextDraft = nextMaterialComposerDraft(current, refs.bulkInputSnapshot.current, groupChanged)
          refs.setBulkInputSnapshot('')
          return nextDraft
        })
      }
    }
    if (historyPatch) refs.setLoadedHistoryQueryKey(historyQueryKey(historyQueryPayload))
    if (quotesPatch) {
      setters.setSelectedQuoteGroupId((current) => preferredQuoteGroupId(current, quotesPatch.quoteGroups))
    }
    if (settingsPatch) {
      setters.setAutoDeduplicate(settingsPatch.settings.autoDeduplicate)
      setters.setAllowRepeat(settingsPatch.settings.defaultAllowRepeat)
      setters.setIncludeIndex(settingsPatch.settings.includeIndex)
      setters.setOutputFormat(settingsPatch.settings.defaultOutputFormat)
      setters.setResultDisplayMode(settingsPatch.settings.resultDisplayMode ?? 'auto')
      setters.setResultDensity(settingsPatch.settings.resultDensity ?? 'standard')
    }
    if (smartViewResource && refreshedSmartViews && isCurrent('smart-views', smartViewResource.version)) {
      setters.setSmartViews(refreshedSmartViews)
    }
    if (randomStatsResource && refreshedRandomStats && isCurrent('random-stats', randomStatsResource.version)) {
      applyRandomStats(refreshedRandomStats)
    }
  }

  const refreshFullState = async () => {
    const [result, smartViews, randomStats] = await Promise.all([
      loaders.loadFullAppData(),
      loaders.loadSmartViews().catch(() => null),
      randomStatsLoadedRef.current ? loaders.loadRandomStats().catch(() => null) : null,
    ])
    if (smartViews) setters.setSmartViews(smartViews)
    if (randomStats) applyRandomStats(randomStats)
    return smartViews && (!randomStatsLoadedRef.current || randomStats) ? result : false
  }

  useAppResourceRefresh({
    enabled,
    onFullRefresh: refreshFullState,
    onResourceRefresh: refreshResources,
  })

  const loadRandomStats = async () => {
    if (!enabled) {
      setters.setNotice(LIBRARY_NOT_READY_NOTICE)
      return
    }
    setters.setRandomStatsLoading(true)
    try {
      const rows = await loaders.loadRandomStats()
      applyRandomStats(rows)
      setters.setNotice(`已刷新随机统计：${rows.length} 条`)
    } catch (error) {
      setters.setNotice(errorMessage(error))
    } finally {
      setters.setRandomStatsLoading(false)
    }
  }
  const loadAppResource = async (name: AppDataResourceName, groupIds: number[] | null = null) => {
    try {
      await refreshResources([{ groupIds, name, version: 0 }], () => true)
      return true
    } catch (error) {
      setters.setNotice(errorMessage(error))
      return false
    }
  }
  return { applyRandomStats, loadAppResource, loadRandomStats }
}

export function randomStatsCsv(rows: RandomStatsRow[]) {
  const csvRows = [
    ['素材ID', '素材库ID', '类型', '标题', '内容', '启用', '权重', '唯一键', '命中次数', '未中轮数', '最近历史ID', '最近命中', '更新时间'],
    ...rows.map((row) => [
      row.itemId,
      row.groupId,
      row.itemType,
      row.title ?? '',
      row.value,
      row.enabled ? '是' : '否',
      row.weight,
      row.uniqueKey,
      row.hitCount,
      row.missRounds,
      row.lastHitHistoryId ?? '',
      row.lastHitAt ?? '',
      row.updatedAt ?? '',
    ]),
  ]
  return csvRows.map((row) => row.map(csvCell).join(',')).join('\n')
}
