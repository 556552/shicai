import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { isBackendAbortError } from '../backend'
import { defaultHistoryForSnapshot, defaultMaterialQueryKey, historyQueryKey, materialQueryKey } from './appStateHelpers'
import {
  applyDeferredAppResourcePatches,
  errorMessage,
  preferredQuoteGroupId,
  type AppData,
  type AppSettings,
  type HistoryQueryPayload,
  type MaterialQueryPayload,
  type RandomStatsRow,
} from './appSupport'
import type {
  useAppBackend,
  useGenerationBackend,
  useHistoryBackend,
  useMaterialBackend,
  useSmartViewBackend,
} from './backendHooks'
import type { GenerationSourceScope } from './generationSource'
import { scheduleOfflineAppDataSnapshot } from './offlineDatabase'
import type { SmartView } from './smartViews'
import { useAppDataResourceSync } from './useAppDataResourceSync'
import type { WorkspaceModule } from './workspaceRegistry'

type StateSetter<T> = Dispatch<SetStateAction<T>>
type MutableValue<T> = { current: T }

function setMutableValue<T>(target: MutableValue<T>, value: T) {
  target.current = value
}

type ResourceBackends = {
  app: Pick<ReturnType<typeof useAppBackend>, 'loadAppResources'>
  generation: Pick<ReturnType<typeof useGenerationBackend>, 'loadRandomStats'>
  history: Pick<ReturnType<typeof useHistoryBackend>, 'loadHistoryPage'>
  material: Pick<ReturnType<typeof useMaterialBackend>, 'loadMaterialPage'>
  smartView: Pick<ReturnType<typeof useSmartViewBackend>, 'listSmartViews'>
}

type ResourceRefs = {
  bulkInput: {
    group: MutableValue<number | null>
    reloadGroup: MutableValue<number | null>
    snapshot: MutableValue<string>
  }
  dataLoadRequest: MutableValue<number>
  queryKeys: {
    history: MutableValue<string>
    material: MutableValue<string>
  }
}

type ResourceSetters = {
  data: {
    setData: StateSetter<AppData | null>
    setNotice: StateSetter<string>
  }
  generation: {
    setAllowRepeat: StateSetter<boolean>
    setAutoDeduplicate: StateSetter<boolean>
    setGenerationSourceScope: StateSetter<GenerationSourceScope | null>
    setGroupQuotas: StateSetter<Record<number, number>>
    setGroupRatios: StateSetter<Record<number, number>>
    setIncludeIndex: StateSetter<boolean>
    setOutputFormat: StateSetter<AppSettings['defaultOutputFormat']>
    setRandomStatsLoading: StateSetter<boolean>
    setRandomStatsRows: StateSetter<RandomStatsRow[]>
    setResultDensity: StateSetter<AppSettings['resultDensity']>
    setResultDisplayMode: StateSetter<AppSettings['resultDisplayMode']>
    setSelectedMixedGroupIds: StateSetter<Set<number>>
  }
  history: {
    setPageLoading: StateSetter<boolean>
  }
  material: {
    setBulkInput: StateSetter<string>
    setPageLoading: StateSetter<boolean>
    setSelectedGroupId: StateSetter<number | null>
    setSelectedItemIds: StateSetter<Set<number>>
  }
  quote: {
    setSelectedGroupId: StateSetter<number | null>
  }
  smartView: {
    setItems: StateSetter<SmartView[]>
  }
}

export type WorkspaceResourceControllerOptions = {
  actions: {
    loadDataForGroup: (groupId: number | null) => Promise<unknown>
  }
  backends: ResourceBackends
  lifecycle: {
    /** 切换素材库时清理只属于上一个库的编辑草稿和筛选状态。 */
    resetForSelectedGroup: () => void
  }
  queries: {
    history: HistoryQueryPayload
    historyReloadKey: number
    material: MaterialQueryPayload
    materialReloadKey: number
  }
  refs: ResourceRefs
  runtime: {
    activeWorkspaceModule: WorkspaceModule
    browserMode: boolean
    resourceRefreshEnabled: boolean
    isOnline: boolean
    statusOk: boolean
  }
  setters: ResourceSetters
  state: {
    currentMaterialCount: number
    data: AppData | null
    selectedGroupId: number | null
  }
}

/**
 * 统一管理工作区的增量资源刷新与分页生命周期，避免切库、筛选和后台失效事件互相覆盖。
 */
export function useWorkspaceResourceController(options: WorkspaceResourceControllerOptions) {
  const { actions, backends, lifecycle, queries, refs, runtime, setters, state } = options
  const { loadDataForGroup } = actions
  const {
    app: { loadAppResources },
    generation: { loadRandomStats: fetchRandomStats },
    history: { loadHistoryPage },
    material: { loadMaterialPage },
    smartView: { listSmartViews },
  } = backends
  const { resetForSelectedGroup } = lifecycle
  const {
    history: historyQueryPayload,
    historyReloadKey,
    material: materialQueryPayload,
    materialReloadKey,
  } = queries
  const {
    bulkInput: bulkInputRefs,
    dataLoadRequest: dataLoadRequestRef,
    queryKeys: {
      history: loadedHistoryQueryKeyRef,
      material: loadedMaterialQueryKeyRef,
    },
  } = refs
  const {
    activeWorkspaceModule,
    browserMode,
    isOnline,
    resourceRefreshEnabled,
    statusOk,
  } = runtime
  const {
    data: { setData, setNotice },
    generation: generationSetters,
    history: { setPageLoading: setHistoryPageLoading },
    material: {
      setBulkInput,
      setPageLoading: setMaterialPageLoading,
      setSelectedGroupId,
      setSelectedItemIds,
    },
    quote: { setSelectedGroupId: setSelectedQuoteGroupId },
    smartView: { setItems: setSmartViews },
  } = setters
  const { currentMaterialCount, data, selectedGroupId } = state
  const selectedGroupLifecycleRef = useRef<number | null>(null)
  const loadedMaterialReloadKeyRef = useRef(materialReloadKey)

  useEffect(() => {
    if (selectedGroupLifecycleRef.current === selectedGroupId) return
    selectedGroupLifecycleRef.current = selectedGroupId
    resetForSelectedGroup()
  }, [resetForSelectedGroup, selectedGroupId])

  const { applyRandomStats, loadAppResource, loadRandomStats } = useAppDataResourceSync({
    browserMode,
    enabled: resourceRefreshEnabled,
    historyQueryPayload,
    materialQueryPayload,
    selectedGroupId,
    loaders: {
      loadAppResources,
      loadFullAppData: () => loadDataForGroup(selectedGroupId),
      loadRandomStats: () => fetchRandomStats(selectedGroupId),
      loadSmartViews: listSmartViews,
    },
    refs: {
      bulkInputGroup: bulkInputRefs.group,
      bulkInputReloadGroup: bulkInputRefs.reloadGroup,
      bulkInputSnapshot: bulkInputRefs.snapshot,
      dataLoadRequest: dataLoadRequestRef,
      loadedMaterialQueryKey: loadedMaterialQueryKeyRef,
      setBulkInputGroup: (value) => setMutableValue(bulkInputRefs.group, value),
      setBulkInputReloadGroup: (value) => setMutableValue(bulkInputRefs.reloadGroup, value),
      setBulkInputSnapshot: (value) => setMutableValue(bulkInputRefs.snapshot, value),
      setLoadedHistoryQueryKey: (value) => setMutableValue(loadedHistoryQueryKeyRef, value),
      setLoadedMaterialQueryKey: (value) => setMutableValue(loadedMaterialQueryKeyRef, value),
    },
    setters: {
      ...generationSetters,
      setBulkInput,
      setData,
      setNotice,
      setSelectedGroupId,
      setSelectedItemIds,
      setSelectedQuoteGroupId,
      setSmartViews,
    },
  })

  const deferredResources = data?.deferredResources
  useEffect(() => {
    if (!data?.status.ok || !isOnline || !deferredResources?.length) return
    let cancelled = false
    let retryTimer = 0
    let retryCount = 0
    const controller = new AbortController()
    const loadDeferredResources = () => {
      void loadAppResources({
        resources: deferredResources,
        versions: {},
        groupId: data.activeGroupId,
        includeMaterialPage: false,
        historyQuery: historyQueryPayload,
      }, { signal: controller.signal }).then((response) => {
        if (cancelled) return
        const { history, memory, quotes, tags } = response.resources
        setData((current) => {
          // 中文注释：语录/历史不跟素材库切换走。切库会抬 dataLoadRequest，不能因此把已到达的延迟资源丢掉。
          const next = applyDeferredAppResourcePatches(current, {
            history: current && history ? { ...history, defaultHistory: defaultHistoryForSnapshot(current, historyQueryPayload) } : history,
            memory, quotes, tags,
          })
          if (!next || next === current) return current
          if (browserMode && loadedMaterialQueryKeyRef.current === defaultMaterialQueryKey(next.activeGroupId)) scheduleOfflineAppDataSnapshot(next)
          return next
        })
        if (history) setMutableValue(loadedHistoryQueryKeyRef, historyQueryKey(historyQueryPayload))
        if (quotes) {
          setSelectedQuoteGroupId((current) => preferredQuoteGroupId(current, quotes.quoteGroups))
        }
      }).catch((error) => {
        if (cancelled || isBackendAbortError(error)) return
        retryCount += 1
        if (retryCount === 1) setNotice(`${errorMessage(error)}，正在重试延迟资源`)
        retryTimer = window.setTimeout(loadDeferredResources, Math.min(30_000, 2_000 * 2 ** (retryCount - 1)))
      })
    }
    loadDeferredResources()
    return () => {
      cancelled = true
      window.clearTimeout(retryTimer)
      controller.abort()
    }
  }, [
    browserMode,
    data?.activeGroupId,
    data?.status.ok,
    deferredResources,
    historyQueryPayload,
    isOnline,
    loadAppResources,
    loadedHistoryQueryKeyRef,
    loadedMaterialQueryKeyRef,
    setData,
    setNotice,
    setSelectedQuoteGroupId,
  ])

  useEffect(() => {
    if (!statusOk || selectedGroupId === null) return
    const queryKey = materialQueryKey(materialQueryPayload)
    const pageAlreadyLoaded = (
      data?.activeGroupId === selectedGroupId
      && data.materialPage
      && loadedMaterialQueryKeyRef.current === queryKey
      && loadedMaterialReloadKeyRef.current === materialReloadKey
    )
    if (pageAlreadyLoaded) {
      setMaterialPageLoading(false)
      return
    }
    let cancelled = false
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setMaterialPageLoading(true)
      loadMaterialPage(materialQueryPayload, { signal: controller.signal })
        .then((page) => {
          if (cancelled) return
          setMutableValue(loadedMaterialQueryKeyRef, queryKey)
          loadedMaterialReloadKeyRef.current = materialReloadKey
          setData((current) => {
            if (!current || current.activeGroupId !== selectedGroupId) return current
            const next = {
              ...current,
              items: [
                ...current.items.filter((item) => item.groupId !== selectedGroupId),
                ...page.items,
              ],
              materialPage: {
                total: page.total,
                limit: page.limit,
                offset: page.offset,
                hasMore: page.hasMore,
                nextCursor: page.nextCursor,
              },
            }
            // 切库后只保存真实返回的默认页，搜索和筛选结果仍按各自请求缓存。
            if (browserMode && queryKey === defaultMaterialQueryKey(selectedGroupId)) scheduleOfflineAppDataSnapshot(next)
            return next
          })
          setSelectedItemIds(new Set())
        })
        .catch((error) => {
          if (!cancelled && !isBackendAbortError(error)) setNotice(errorMessage(error))
        })
        .finally(() => {
          if (!cancelled) setMaterialPageLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [
    browserMode,
    data?.activeGroupId,
    data?.materialPage,
    loadMaterialPage,
    loadedMaterialQueryKeyRef,
    materialQueryPayload,
    materialReloadKey,
    selectedGroupId,
    setData,
    setMaterialPageLoading,
    setNotice,
    setSelectedItemIds,
    statusOk,
  ])

  useEffect(() => {
    if (!statusOk || activeWorkspaceModule !== 'history') return
    const queryKey = historyQueryKey(historyQueryPayload)
    if (data?.historyPage && loadedHistoryQueryKeyRef.current === queryKey) return
    let cancelled = false
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setHistoryPageLoading(true)
      loadHistoryPage(historyQueryPayload, { signal: controller.signal })
        .then((history) => {
          if (cancelled) return
          setMutableValue(loadedHistoryQueryKeyRef, queryKey)
          setData((current) => current ? {
            ...current,
            defaultHistory: defaultHistoryForSnapshot(current, historyQueryPayload),
            history: history.items,
            historyPage: {
              total: history.total,
              limit: history.limit,
              offset: history.offset,
              hasMore: history.hasMore,
              nextCursor: history.nextCursor,
            },
          } : current)
        })
        .catch((error) => {
          if (!cancelled && !isBackendAbortError(error)) setNotice(errorMessage(error))
        })
        .finally(() => {
          if (!cancelled) setHistoryPageLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [
    activeWorkspaceModule,
    data?.historyPage,
    historyQueryPayload,
    historyReloadKey,
    loadHistoryPage,
    loadedHistoryQueryKeyRef,
    setData,
    setHistoryPageLoading,
    setNotice,
    statusOk,
  ])

  async function loadMoreMaterials() {
    if (!data?.materialPage || !data.materialPage.hasMore || selectedGroupId === null) return
    const requestedQueryKey = materialQueryKey(materialQueryPayload)
    setMaterialPageLoading(true)
    try {
      const page = await loadMaterialPage({
        ...materialQueryPayload,
        offset: currentMaterialCount,
        ...(data.materialPage.nextCursor ? { cursor: data.materialPage.nextCursor } : {}),
      })
      setData((current) => {
        if (!current || current.activeGroupId !== selectedGroupId || loadedMaterialQueryKeyRef.current !== requestedQueryKey) {
          return current
        }
        const existing = current.items.filter((item) => item.groupId === selectedGroupId)
        const seen = new Set(existing.map((item) => item.id))
        const merged = [...existing, ...page.items.filter((item) => !seen.has(item.id))]
        return {
          ...current,
          items: [...current.items.filter((item) => item.groupId !== selectedGroupId), ...merged],
          materialPage: {
            total: page.total,
            limit: page.limit,
            offset: page.offset,
            hasMore: page.hasMore,
            nextCursor: page.nextCursor,
          },
        }
      })
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setMaterialPageLoading(false)
    }
  }

  async function loadMoreHistory() {
    if (!data?.historyPage || !data.historyPage.hasMore) return
    const requestedQueryKey = historyQueryKey(historyQueryPayload)
    setHistoryPageLoading(true)
    try {
      const page = await loadHistoryPage({
        ...historyQueryPayload,
        offset: data.history.length,
        ...(data.historyPage.nextCursor ? { cursor: data.historyPage.nextCursor } : {}),
      })
      setData((current) => {
        if (!current || loadedHistoryQueryKeyRef.current !== requestedQueryKey) return current
        const seen = new Set(current.history.map((entry) => entry.id))
        return {
          ...current,
          history: [...current.history, ...page.items.filter((entry) => !seen.has(entry.id))],
          historyPage: {
            total: page.total,
            limit: page.limit,
            offset: page.offset,
            hasMore: page.hasMore,
            nextCursor: page.nextCursor,
          },
        }
      })
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setHistoryPageLoading(false)
    }
  }

  return { applyRandomStats, loadAppResource, loadMoreHistory, loadMoreMaterials, loadRandomStats }
}
