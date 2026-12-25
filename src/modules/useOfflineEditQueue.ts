import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dispatchOfflineMutationCommandBackend } from './backendHooks'
import type { PwaInstallPromptEvent } from './appSupport'
import { errorMessage } from './appSupport'
import {
  advanceOfflineEntityRevision,
  appendOfflineEditQueue,
  claimOfflineEditQueueEntry,
  countOfflineEditLines,
  createOfflineEditRequestId,
  isOfflineConflictError,
  isOfflineQueueableError,
  OfflineEditQueueScopeChangedError,
  offlineConflictRevision,
  offlineEditQueueScopeForRequest,
  offlineEditQueueStats,
  OFFLINE_SYNC_PAUSED_KEY,
  readOfflineSyncPaused,
  readOfflineEditQueue,
  readOfflineEditQueueState,
  removeOfflineEditQueueEntry,
  removeOfflineEditQueueEntries,
  runIfOfflineEditScopeCurrent,
  runScopedOfflineFallback,
  updateOfflineEditQueueEntry,
  writeOfflineSyncPaused,
  type OfflineEditPayload,
  type OfflineEditQueueEntry,
  type OfflineMutationPayload,
} from './offlineEditQueue'
import {
  clearOfflineSnapshots,
  resetOfflineSnapshotScope,
} from './offlineDatabase'
import {
  OFFLINE_QUEUE_SCOPE_CHANGED_EVENT,
  isOfflineDatasetReplacementCommand,
  offlineQueueScope,
  rotateOfflineQueueDatasetScope,
} from './offlineQueueScope'
import { subscribeServerChanges } from '../serverEvents'
import { runResourceAction } from './pendingResourceActions'

export type UseBrowserConnectivityOptions = {
  browserMode: boolean
  loadDataForGroup: (groupId: number | null) => Promise<unknown>
  offlinePendingRef: { current: number }
  selectedGroupId: number | null
  setNotice: (message: string) => void
}

export function useBrowserConnectivity({
  browserMode,
  loadDataForGroup,
  offlinePendingRef,
  selectedGroupId,
  setNotice,
}: UseBrowserConnectivityOptions) {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  const [pwaPrompt, setPwaPrompt] = useState<PwaInstallPromptEvent | null>(null)
  const clearPwaPrompt = useCallback(() => setPwaPrompt(null), [])

  useEffect(() => {
    if (!browserMode) return

    const handleOnline = () => {
      setIsOnline(true)
      setNotice(offlinePendingRef.current ? '网络已恢复，正在同步离线队列' : '网络已恢复，正在刷新数据')
      void loadDataForGroup(selectedGroupId)
    }
    const handleOffline = () => {
      setIsOnline(false)
      setNotice('网络已断开，已进入离线浏览模式')
    }
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setPwaPrompt(event as PwaInstallPromptEvent)
    }
    const handleAppInstalled = () => {
      setPwaPrompt(null)
      setNotice('已安装到桌面')
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [browserMode, loadDataForGroup, offlinePendingRef, selectedGroupId, setNotice])

  return useMemo(() => ({
    clearPwaPrompt,
    isOnline,
    pwaPrompt,
    setIsOnline,
  }), [clearPwaPrompt, isOnline, pwaPrompt])
}

export type UseOfflineEditQueueOptions = {
  accessUnlocked: boolean
  browserMode: boolean
  datasetReady: boolean
  isOnline: boolean
  selectedGroupId: number | null
  clearUploadProgress: () => void
  loadDataForGroup: (groupId: number | null) => Promise<unknown>
  setBusy: (busy: boolean) => void
  setIsOnline: (online: boolean) => void
  setNotice: (message: string) => void
}

export function useOfflineEditQueue({
  accessUnlocked,
  browserMode,
  datasetReady,
  isOnline,
  selectedGroupId,
  clearUploadProgress,
  loadDataForGroup,
  setBusy,
  setIsOnline,
  setNotice,
}: UseOfflineEditQueueOptions) {
  const [queue, setQueue] = useState<OfflineEditQueueEntry[]>([])
  const [isolatedCount, setIsolatedCount] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [paused, setPausedState] = useState(readOfflineSyncPaused)
  const syncingRef = useRef(false)
  const syncAbortControllerRef = useRef<AbortController | null>(null)
  const stats = useMemo(() => offlineEditQueueStats(queue, isolatedCount), [isolatedCount, queue])

  const refresh = useCallback(async () => {
    const scope = offlineQueueScope()
    const state = await readOfflineEditQueueState(scope).catch(() => ({ entries: [], isolatedCount: 0 }))
    if (offlineQueueScope() !== scope) return []
    setQueue(state.entries)
    setIsolatedCount(state.isolatedCount)
    return state.entries
  }, [])

  useEffect(() => {
    if (!browserMode) return
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [browserMode, refresh])

  useEffect(() => {
    if (!browserMode) return
    const handleStorage = (event: StorageEvent) => {
      // 与 examKnowledgeStore 相同：只同步其他标签页写入的暂停键。
      if (event.key !== OFFLINE_SYNC_PAUSED_KEY) return
      setPausedState(event.newValue === 'true')
    }
    const refreshFromDisk = () => {
      void refresh()
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshFromDisk()
    }
    window.addEventListener('storage', handleStorage)
    window.addEventListener('online', refreshFromDisk)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener('online', refreshFromDisk)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [browserMode, refresh])

  useEffect(() => {
    if (!browserMode) return
    return subscribeServerChanges(['*'], (event) => {
      if (!isOfflineDatasetReplacementCommand(event.command)) return
      resetOfflineSnapshotScope()
      rotateOfflineQueueDatasetScope()
      void clearOfflineSnapshots().catch(() => undefined)
    })
  }, [browserMode])

  useEffect(() => {
    if (!browserMode) return
    const handleScopeChanged = () => {
      syncAbortControllerRef.current?.abort()
      void refresh()
    }
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, handleScopeChanged)
    return () => window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, handleScopeChanged)
  }, [browserMode, refresh])

  useEffect(() => {
    if (!browserMode || isOnline || typeof navigator === 'undefined' || !navigator.onLine) return
    let cancelled = false
    let delay = 5_000
    let timer = 0
    let probing = false
    const probe = async () => {
      if (probing || cancelled || document.hidden) return
      probing = true
      const loaded = await loadDataForGroup(selectedGroupId).catch(() => false)
      probing = false
      if (cancelled) return
      if (loaded !== false) {
        setIsOnline(true)
        setNotice('服务已恢复，正在同步离线队列')
        return
      }
      delay = Math.min(30_000, delay * 2)
      timer = window.setTimeout(() => void probe(), delay)
    }
    const resume = () => {
      window.clearTimeout(timer)
      if (!document.hidden) void probe()
    }
    if (!document.hidden) timer = window.setTimeout(() => void probe(), delay)
    document.addEventListener('visibilitychange', resume)
    return () => {
      document.removeEventListener('visibilitychange', resume)
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [browserMode, isOnline, loadDataForGroup, selectedGroupId, setIsOnline, setNotice])

  const enqueueMutation = useCallback(async (
    payload: OfflineEditPayload,
    requestId?: string,
    notice?: string,
    requestedScope?: string,
  ) => {
    let appended
    try {
      const scope = requestedScope ?? offlineEditQueueScopeForRequest(requestId)
      appended = await appendOfflineEditQueue(payload, requestId, { scope })
    } catch (error) {
      if (error instanceof OfflineEditQueueScopeChangedError) void refresh()
      throw error
    }
    const { entry, compacted } = appended
    // IndexedDB 已按主键/合并键定位，本地状态只替换对应项，避免每次写入再克隆整个队列。
    setQueue((current) => {
      const scopedCurrent = current.filter((item) => item.scope === entry.scope)
      const index = scopedCurrent.findIndex((item) => item.id === entry.id || (
        entry.compactKey && item.compactKey === entry.compactKey
      ))
      if (index < 0) return [...scopedCurrent, entry]
      if (scopedCurrent[index] === entry) return scopedCurrent
      const next = [...scopedCurrent]
      next[index] = entry
      return next
    })
    const operation = 'command' in payload ? payload : null
    const description = operation?.description
      ?? (payload.target === 'material' ? '新增素材' : '新增语录')
    setNotice(notice ?? `${description}已离线暂存${compacted ? '并合并同类修改' : ''}，联网后自动同步`)
  }, [refresh, setNotice])

  const enqueue = useCallback(async (
    payload: OfflineEditPayload,
    itemCount: number,
    duplicateValues: string[],
    requestId?: string,
  ) => {
    const label = payload.target === 'material' ? '素材' : '语录'
    const duplicateText = duplicateValues.length ? `，跳过重复 ${duplicateValues.length} 条` : ''
    await enqueueMutation(payload, requestId, `已离线暂存 ${itemCount} 条${label}${duplicateText}，联网后自动同步`)
  }, [enqueueMutation])

  const runQueueableSave = useCallback(async (
    action: (requestId?: string) => Promise<void>,
    queueFallback: (requestId?: string) => Promise<void> | void,
    clientRequestId?: string,
  ) => {
    const requestId = clientRequestId ?? (browserMode ? createOfflineEditRequestId() : undefined)
    const operationScope = offlineQueueScope()
    let attempted = false
    const persistOfflineFallback = async () => {
      try {
        const persisted = await runScopedOfflineFallback(
          requestId,
          operationScope,
          () => Promise.resolve(queueFallback(requestId)),
          undefined,
          undefined,
          attempted,
        )
        if (!persisted.current) await refresh()
        return persisted.current
      } catch (error) {
        if (error instanceof OfflineEditQueueScopeChangedError || offlineQueueScope() !== operationScope) {
          await refresh()
          return false
        }
        setNotice(errorMessage(error))
        return false
      }
    }
    if (browserMode && !isOnline) return persistOfflineFallback()
    setBusy(true)
    try {
      attempted = true
      await action(requestId)
      return true
    } catch (error) {
      if (browserMode && isOfflineQueueableError(error)) {
        runIfOfflineEditScopeCurrent(operationScope, () => setIsOnline(false))
        return persistOfflineFallback()
      }
      setNotice(errorMessage(error))
      return false
    } finally {
      clearUploadProgress()
      setBusy(false)
    }
  }, [browserMode, clearUploadProgress, isOnline, refresh, setBusy, setIsOnline, setNotice])

  const runMutation = useCallback(async (
    mutation: OfflineMutationPayload,
    action: (requestId?: string) => Promise<void>,
    applyOptimistic: () => void,
    options: { blocking?: boolean } = {},
  ) => {
    const requestId = browserMode ? createOfflineEditRequestId() : undefined
    const operationScope = offlineQueueScope()
    const blocking = options.blocking !== false
    const execute = async () => {
      let attempted = false
      const persistOfflineFallback = async () => {
        try {
          const persisted = await runScopedOfflineFallback(
            requestId,
            operationScope,
            () => enqueueMutation(mutation, requestId, undefined, operationScope),
            applyOptimistic,
            undefined,
            attempted,
          )
          if (!persisted.current) await refresh()
          return persisted.current
        } catch (error) {
          if (error instanceof OfflineEditQueueScopeChangedError || offlineQueueScope() !== operationScope) {
            await refresh()
            return false
          }
          setNotice(errorMessage(error))
          return false
        }
      }
      if (browserMode && !isOnline) return persistOfflineFallback()
      if (blocking) setBusy(true)
      try {
        attempted = true
        await action(requestId)
        return offlineQueueScope() === operationScope
      } catch (error) {
        if (offlineQueueScope() !== operationScope) return false
        if (browserMode && isOfflineQueueableError(error)) {
          runIfOfflineEditScopeCurrent(operationScope, () => setIsOnline(false))
          return persistOfflineFallback()
        }
        setNotice(errorMessage(error))
        return false
      } finally {
        if (blocking) {
          clearUploadProgress()
          setBusy(false)
        }
      }
    }
    return mutation.entityKey ? runResourceAction(operationScope, mutation.entityKey, execute) : execute()
  }, [
    browserMode,
    clearUploadProgress,
    enqueueMutation,
    isOnline,
    refresh,
    setBusy,
    setIsOnline,
    setNotice,
  ])

  const processEntries = useCallback(async ({
    ids,
    includeFailed = false,
    payloads = {},
    rebaseConflicts = false,
    revisions = {},
    throwOnError = false,
  }: {
    ids?: string[]
    includeFailed?: boolean
    payloads?: Record<string, Record<string, unknown>>
    rebaseConflicts?: boolean
    revisions?: Record<string, number>
    throwOnError?: boolean
  } = {}) => {
    if (!browserMode || !datasetReady || !isOnline || !accessUnlocked || syncingRef.current) return
    const processingScope = offlineQueueScope()
    const syncController = new AbortController()
    // 读取 IndexedDB 前占用同步槽，自动同步与手动重试不能同时派发同一队列。
    syncingRef.current = true
    syncAbortControllerRef.current = syncController
    setSyncing(true)
    let syncedEntries = 0
    let syncedLines = 0
    let failedEntries = 0
    let conflictEntries = 0
    const entityRevisions = new Map<string, number>()
    try {
      const selectedIds = ids?.length ? new Set(ids) : null
      const candidates = (await readOfflineEditQueue(processingScope)).filter((entry) =>
        (!selectedIds || selectedIds.has(entry.id))
        && (
          entry.status === 'pending'
          || (includeFailed && entry.status === 'failed')
          || (rebaseConflicts && entry.status === 'conflict' && entry.serverRevision)
        ),
      )
      if (!candidates.length) return
      for (const entry of candidates) {
        if (syncController.signal.aborted || offlineQueueScope() !== processingScope) break
        const claimedEntry = await claimOfflineEditQueueEntry(
          entry.id,
          processingScope,
          (currentEntry) => {
            const previousRevision = currentEntry.entityKey
              ? entityRevisions.get(currentEntry.entityKey)
              : undefined
            return previousRevision
              ?? revisions[currentEntry.id]
              ?? (currentEntry.status === 'conflict' && rebaseConflicts
                ? currentEntry.serverRevision
                : currentEntry.expectedRevision)
          },
          payloads[entry.id],
        )
        if (!claimedEntry) continue
        const expectedRevision = claimedEntry.expectedRevision
        try {
          const result = await dispatchOfflineMutationCommandBackend(claimedEntry.command, {
            ...claimedEntry.payload,
            requestId: claimedEntry.id,
            ...(expectedRevision ? { expectedRevision } : {}),
          }, { signal: syncController.signal, offlineQueueScope: processingScope })
          syncedEntries += 1
          syncedLines += countOfflineEditLines(claimedEntry)
          await removeOfflineEditQueueEntry(claimedEntry.id, processingScope)
          await advanceOfflineEntityRevision(claimedEntry.entityKey, result.revision, processingScope)
          if (claimedEntry.entityKey && result.revision) entityRevisions.set(claimedEntry.entityKey, result.revision)
        } catch (error) {
          if (syncController.signal.aborted || offlineQueueScope() !== processingScope) break
          if (isOfflineConflictError(error)) {
            await updateOfflineEditQueueEntry(claimedEntry.id, {
              status: 'conflict',
              errorMessage: errorMessage(error),
              serverRevision: offlineConflictRevision(error),
            }, processingScope)
            conflictEntries += 1
          } else {
            await updateOfflineEditQueueEntry(claimedEntry.id, {
              status: isOfflineQueueableError(error) ? 'pending' : 'failed',
              errorMessage: errorMessage(error),
            }, processingScope)
            if (isOfflineQueueableError(error)) {
              setIsOnline(false)
              break
            }
            failedEntries += 1
          }
        }
      }
      const scopeChanged = syncController.signal.aborted || offlineQueueScope() !== processingScope
      if (scopeChanged) {
        // Token、后端或数据集已变化；旧作用域结果只留在隔离队列，不刷新或提示为当前数据集的同步结果。
      } else if (syncedEntries) {
        await loadDataForGroup(selectedGroupId)
        const suffix = conflictEntries ? `，另有 ${conflictEntries} 项发生版本冲突` : ''
        setNotice(`离线队列已同步 ${syncedEntries} 项，共 ${syncedLines} 条${suffix}`)
      } else if (conflictEntries) {
        setNotice(`离线队列有 ${conflictEntries} 项发生版本冲突，请确认后按本机版本重试`)
      } else if (failedEntries) {
        setNotice(`离线队列有 ${failedEntries} 项同步失败，请检查后重试`)
      }
    } catch (error) {
      // 本地队列读取/落盘失败同样保留记录并释放槽位，自动同步不能留下未处理拒绝。
      if (!syncController.signal.aborted && offlineQueueScope() === processingScope) {
        setNotice(`离线队列同步失败：${errorMessage(error)}`)
        // 手动处理冲突需由弹窗保留错误与重试入口；后台自动同步仍消化异常。
        if (throwOnError) throw error
      }
    } finally {
      if (syncAbortControllerRef.current === syncController) syncAbortControllerRef.current = null
      syncingRef.current = false
      setSyncing(false)
      await refresh()
    }
  }, [
    accessUnlocked,
    browserMode,
    datasetReady,
    isOnline,
    loadDataForGroup,
    refresh,
    selectedGroupId,
    setIsOnline,
    setNotice,
  ])

  const sync = useCallback((
    includeFailed = false,
    rebaseConflicts = false,
  ) => processEntries({ includeFailed, rebaseConflicts }), [processEntries])

  const retryEntries = useCallback((
    ids: string[],
    payloads: Record<string, Record<string, unknown>> = {},
    revisions: Record<string, number> = {},
  ) => processEntries({
    ids,
    includeFailed: true,
    payloads,
    rebaseConflicts: true,
    revisions,
    throwOnError: true,
  }), [processEntries])

  const discardEntries = useCallback(async (ids: string[]) => {
    if (!ids.length || syncingRef.current) return
    const scope = offlineQueueScope()
    const nextQueue = await removeOfflineEditQueueEntries(ids, scope)
    if (offlineQueueScope() !== scope) {
      await refresh()
      return
    }
    setQueue(nextQueue)
    if (isOnline && accessUnlocked) await loadDataForGroup(selectedGroupId)
    setNotice(`已放弃 ${ids.length} 项本机离线修改，保留服务器版本`)
  }, [accessUnlocked, isOnline, loadDataForGroup, refresh, selectedGroupId, setNotice])

  const setPaused = useCallback((nextPaused: boolean) => {
    setPausedState(nextPaused)
    writeOfflineSyncPaused(nextPaused)
    setNotice(nextPaused ? '离线队列已暂停自动同步' : '离线队列已恢复自动同步')
  }, [setNotice])

  useEffect(() => {
    if (!browserMode || !datasetReady || !isOnline || !accessUnlocked || paused || !stats.pending) return
    const syncTimer = window.setTimeout(() => {
      void sync()
    })
    return () => window.clearTimeout(syncTimer)
  }, [accessUnlocked, browserMode, datasetReady, isOnline, paused, stats.pending, sync])

  return useMemo(() => ({
    discardEntries,
    enqueue,
    paused,
    queue,
    retryEntries,
    runMutation,
    runQueueableSave,
    setPaused,
    stats,
    sync,
    syncing,
  }), [
    discardEntries,
    enqueue,
    paused,
    queue,
    retryEntries,
    runMutation,
    runQueueableSave,
    setPaused,
    stats,
    sync,
    syncing,
  ])
}
