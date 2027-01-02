import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react'
import { isBrowserRuntime } from '../backend'
import { resolveGenerationSourceScopeOnApply, type GenerationSourceScope } from './generationSource'
import {
  nextMaterialComposerDraft,
  preferredQuoteGroupId,
  errorMessage,
  type AppData,
  type DbConfig,
  type MaterialDetailViewer,
  type MaterialItem,
  type QuoteItem,
  type UploadProgress,
} from './appSupport'
import { defaultHistoryQueryKey, defaultMaterialQueryKey, MATERIAL_PAGE_SIZE } from './appStateHelpers'
import type { useAppBackend } from './backendHooks'
import { useLibraryBootstrap } from './useLibraryBootstrap'
import { useLatestSaveQueue } from './latestSaveQueue'
import { scheduleOfflineAppDataSnapshot } from './offlineDatabase'
import { configureOfflineQueueDatasetIdentity } from './offlineQueueScope'
import { useBrowserConnectivity, useOfflineEditQueue } from './useOfflineEditQueue'
import { useServerEventsEnabled } from './useServerChangeRefresh'
import { useStableEvent } from './useAppEnvironment'
import { mergeMaterialMutationPatch } from './materialMutationPatch'

type SetValue<T> = Dispatch<SetStateAction<T>>

export type AppDataControllerOptions = {
  accessUnlocked: boolean
  backend: ReturnType<typeof useAppBackend>
  hasData: boolean
  selectedGroupId: number | null
  reload: {
    history: () => void
    materials: () => void
  }
  setters: {
    core: {
      setBusy: SetValue<boolean>
      setData: SetValue<AppData | null>
      setDbConfig: SetValue<DbConfig>
      setNotice: SetValue<string>
      setSelectedGroupId: SetValue<number | null>
      setUploadProgress: SetValue<UploadProgress | null>
    }
    generation: {
      setAllowRepeat: SetValue<boolean>
      setAutoDeduplicate: SetValue<boolean>
      setGenerationSourceScope: SetValue<GenerationSourceScope | null>
      setGroupQuotas: SetValue<Record<number, number>>
      setGroupRatios: SetValue<Record<number, number>>
      setIncludeIndex: SetValue<boolean>
      setOutputFormat: SetValue<AppData['settings']['defaultOutputFormat']>
      setResultDensity: (value: AppData['settings']['resultDensity']) => void
      setResultDisplayMode: (value: AppData['settings']['resultDisplayMode']) => void
      setSelectedMixedGroupIds: SetValue<Set<number>>
    }
    material: {
      setBulkInput: SetValue<string>
      setMergeTargetGroupId: SetValue<number | null>
      setMoveNewGroupName: SetValue<string>
      setMoveTargetGroupId: SetValue<number | null>
      setSelectedItemIds: SetValue<Set<number>>
      setMaterialDetailViewer: SetValue<MaterialDetailViewer | null>
    }
    quote: {
      setSelectedGroupId: SetValue<number | null>
    }
  }
}

/** 应用数据读取、离线队列和局部快照更新共用一个运行时边界。 */
export function useAppDataController({
  accessUnlocked,
  backend,
  hasData,
  reload,
  selectedGroupId,
  setters,
}: AppDataControllerOptions) {
  const browserMode = isBrowserRuntime()
  const loadedMaterialQueryKeyRef = useRef('')
  const loadedHistoryQueryKeyRef = useRef('')
  const dataLoadRequestRef = useRef(0)
  const bulkInputGroupRef = useRef<number | null>(null)
  const bulkInputReloadGroupRef = useRef<number | null>(null)
  const bulkInputSnapshotRef = useRef('')

  const applyData = useStableEvent((next: AppData | null | undefined, loadRequestId?: number) => {
    if (!next) return false
    if (loadRequestId !== undefined && loadRequestId !== dataLoadRequestRef.current) return false
    if (browserMode) configureOfflineQueueDatasetIdentity(next.dbConfig)
    if (loadRequestId === undefined) dataLoadRequestRef.current += 1
    const groupChanged = bulkInputGroupRef.current !== next.activeGroupId
    if (bulkInputReloadGroupRef.current === next.activeGroupId) bulkInputReloadGroupRef.current = null
    bulkInputGroupRef.current = next.activeGroupId
    setters.material.setBulkInput((current) => {
      const nextDraft = nextMaterialComposerDraft(current, bulkInputSnapshotRef.current, groupChanged)
      // 快照仅表示刚保存的正文；读取时消费，不能把未保存草稿记成下一次刷新要清空的文本。
      bulkInputSnapshotRef.current = ''
      return nextDraft
    })
    setters.core.setData(next)
    setters.core.setDbConfig(next.dbConfig)
    setters.generation.setAutoDeduplicate(next.settings.autoDeduplicate)
    setters.generation.setAllowRepeat(next.settings.defaultAllowRepeat)
    setters.generation.setIncludeIndex(next.settings.includeIndex)
    setters.generation.setOutputFormat(next.settings.defaultOutputFormat)
    setters.generation.setResultDisplayMode(next.settings.resultDisplayMode ?? 'auto')
    setters.generation.setResultDensity(next.settings.resultDensity ?? 'standard')
    setters.core.setSelectedGroupId(next.activeGroupId)
    setters.generation.setGenerationSourceScope((current) => resolveGenerationSourceScopeOnApply(
      current,
      next.settings.generationSourceScope,
      next.groups,
      next.categories ?? [],
      next.activeGroupId,
    ))
    setters.material.setSelectedItemIds(new Set())
    setters.material.setMoveTargetGroupId(null)
    setters.material.setMergeTargetGroupId(null)
    setters.material.setMoveNewGroupName('')
    setters.generation.setGroupRatios((current) => {
      const nextRatios = { ...current }
      next.groups.forEach((group) => { nextRatios[group.id] ??= 1 })
      return nextRatios
    })
    setters.generation.setGroupQuotas((current) => {
      const knownIds = new Set(next.groups.map((group) => group.id))
      return Object.fromEntries(
        Object.entries(current)
          .map(([groupId, count]) => [Number(groupId), Math.max(0, Math.floor(Number(count) || 0))] as const)
          .filter(([groupId, count]) => knownIds.has(groupId) && count > 0),
      )
    })
    setters.generation.setSelectedMixedGroupIds((current) => {
      const knownIds = new Set(next.groups.map((group) => group.id))
      const selected = new Set([...current].filter((id) => knownIds.has(id)))
      if (!current.size) next.groups.forEach((group) => selected.add(group.id))
      return selected
    })
    setters.quote.setSelectedGroupId((current) => preferredQuoteGroupId(
      current,
      next.quoteGroups,
      !next.deferredResources?.includes('quotes'),
    ))
    loadedMaterialQueryKeyRef.current = defaultMaterialQueryKey(next.activeGroupId)
    loadedHistoryQueryKeyRef.current = defaultHistoryQueryKey(next.activeGroupId)
    reload.history()
    return true
  })

  const saveSettingsInOrder = useLatestSaveQueue(backend.saveAppSettingsPatch, applyData)
  const activateGroup = useStableEvent((groupId: number) => {
    dataLoadRequestRef.current += 1
    loadedMaterialQueryKeyRef.current = ''
    setters.core.setSelectedGroupId(groupId)
    setters.material.setSelectedItemIds(new Set())
    setters.material.setMoveTargetGroupId(null)
    setters.material.setMergeTargetGroupId(null)
    setters.material.setMoveNewGroupName('')
    setters.core.setData((current) => {
      if (!current) return current
      const catalogTotal = current.groups.find((group) => group.id === groupId)?.itemCount ?? 0
      const next = {
        ...current,
        activeGroupId: groupId,
        settings: current.settings.defaultGroupId === groupId
          ? current.settings
          : { ...current.settings, defaultGroupId: groupId },
        items: current.items.filter((item) => item.groupId === groupId),
        materialPage: {
          // 中文注释：切库期间沿用目录统计，避免把尚未返回的分页误报成空库。
          total: catalogTotal,
          limit: current.materialPage?.limit ?? MATERIAL_PAGE_SIZE,
          offset: 0,
          hasMore: false,
        },
      }
      // 切库时这里只是分页占位，真实素材返回后再更新快照。
      return next
    })
  })
  const loadDataForGroup = useStableEvent(async (groupId: number | null, requireExactGroup = false, probeSignal?: AbortSignal) => {
    const requestId = ++dataLoadRequestRef.current
    try {
      const next = probeSignal
        ? await backend.loadAppData(groupId, false, { networkOnly: true, maxAttempts: 1, signal: probeSignal })
        : await backend.loadAppData(groupId)
      if (probeSignal && (probeSignal.aborted || !navigator.onLine || !next.status.ok)) return false
      return (!requireExactGroup || next.activeGroupId === groupId) && applyData(next, requestId)
    } catch (error) {
      if (!probeSignal && requestId === dataLoadRequestRef.current) setters.core.setNotice(errorMessage(error))
      return false
    }
  })
  const loadInitialData = useCallback(
    (signal: AbortSignal) => backend.loadAppData(null, typeof navigator === 'undefined' || navigator.onLine !== false, { signal, preferCompleteSnapshot: true }),
    [backend],
  )
  const connectivity = useBrowserConnectivity({
    browserMode,
    setNotice: setters.core.setNotice,
  })
  const offlineEdits = useOfflineEditQueue({
    accessUnlocked,
    browserMode,
    datasetReady: hasData,
    clearUploadProgress: () => setters.core.setUploadProgress(null),
    isOnline: connectivity.isOnline,
    loadDataForGroup,
    selectedGroupId,
    setBusy: setters.core.setBusy,
    setIsOnline: connectivity.setIsOnline,
    setNotice: setters.core.setNotice,
  })
  useServerEventsEnabled(accessUnlocked)
  const library = useLibraryBootstrap({
    accessUnlocked,
    hasData,
    load: loadInitialData,
    applyData,
  })

  const runAction = useStableEvent(async (action: () => Promise<void>) => {
    setters.core.setBusy(true)
    try {
      await action()
      return true
    } catch (error) {
      setters.core.setNotice(errorMessage(error))
      return false
    } finally {
      setters.core.setUploadProgress(null)
      setters.core.setBusy(false)
    }
  })

  function applyOfflineDataUpdate(update: (current: AppData) => AppData) {
    setters.core.setData((current) => {
      if (!current) return current
      const next = update(current)
      if (browserMode && loadedMaterialQueryKeyRef.current === defaultMaterialQueryKey(next.activeGroupId)) scheduleOfflineAppDataSnapshot(next)
      return next
    })
  }
  function patchOfflineMaterialItem(id: number, patch: Partial<MaterialItem>) {
    applyOfflineDataUpdate((current) => ({
      ...current,
      items: current.items.map((item) => item.id === id ? mergeMaterialMutationPatch(item, patch) : item),
    }))
    setters.material.setMaterialDetailViewer((current) => !current || current.item.id !== id
      ? current
      : { ...current, item: mergeMaterialMutationPatch(current.item, patch) })
  }
  function patchOfflineQuoteItem(id: number, patch: Partial<QuoteItem>) {
    applyOfflineDataUpdate((current) => ({
      ...current,
      quoteItems: current.quoteItems.map((item) => item.id === id ? { ...item, ...patch } : item),
    }))
  }
  function patchOfflineHistoryEntry(id: number, favorite: boolean) {
    applyOfflineDataUpdate((current) => ({
      ...current,
      history: current.history.map((entry) => entry.id === id ? { ...entry, favorite } : entry),
    }))
  }

  return {
    activateGroup,
    applyData,
    browserMode,
    connectivity,
    library,
    loadDataForGroup,
    offlineEdits,
    patchOfflineHistoryEntry,
    patchOfflineMaterialItem,
    patchOfflineQuoteItem,
    refs: {
      bulkInputGroupRef,
      bulkInputReloadGroupRef,
      bulkInputSnapshotRef,
      dataLoadRequestRef,
      loadedHistoryQueryKeyRef,
      loadedMaterialQueryKeyRef,
    },
    runAction,
    saveSettingsInOrder,
  }
}

export type AppDataController = ReturnType<typeof useAppDataController>