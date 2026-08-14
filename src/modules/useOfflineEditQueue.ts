import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dispatchOfflineMutationCommandBackend } from './backendHooks'
import type { PwaInstallPromptEvent } from './appSupport'
import { errorMessage } from './appSupport'
import {
  advanceOfflineEntityRevision,
  appendOfflineEditQueue,
  countOfflineEditLines,
  createOfflineEditRequestId,
  isOfflineConflictError,
  isOfflineQueueableError,
  offlineConflictRevision,
  offlineEditQueueStats,
  readOfflineSyncPaused,
  readOfflineEditQueue,
  removeOfflineEditQueueEntry,
  removeOfflineEditQueueEntries,
  updateOfflineEditQueueEntry,
  writeOfflineSyncPaused,
  type OfflineEditPayload,
  type OfflineEditQueueEntry,
  type OfflineMutationPayload,
} from './offlineEditQueue'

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
  isOnline,
  selectedGroupId,
  clearUploadProgress,
  loadDataForGroup,
  setBusy,
  setIsOnline,
  setNotice,
}: UseOfflineEditQueueOptions) {
  const [queue, setQueue] = useState<OfflineEditQueueEntry[]>([])
  const [syncing, setSyncing] = useState(false)
  const [paused, setPausedState] = useState(readOfflineSyncPaused)
  const syncingRef = useRef(false)
  const stats = useMemo(() => offlineEditQueueStats(queue), [queue])

  const refresh = useCallback(async () => {
    const nextQueue = await readOfflineEditQueue().catch(() => [])
    setQueue(nextQueue)
    return nextQueue
  }, [])

  useEffect(() => {
    if (!browserMode) return
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [browserMode, refresh])

  useEffect(() => {
    if (!browserMode || isOnline || typeof navigator === 'undefined' || !navigator.onLine) return
    let cancelled = false
    let delay = 5_000
    let timer = 0
    const probe = async () => {
      const loaded = await loadDataForGroup(selectedGroupId)
      if (cancelled) return
      if (loaded !== false) {
        setIsOnline(true)
        setNotice('服务已恢复，正在同步离线队列')
        return
      }
      delay = Math.min(30_000, delay * 2)
      timer = window.setTimeout(() => void probe(), delay)
    }
    timer = window.setTimeout(() => void probe(), delay)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [browserMode, isOnline, loadDataForGroup, selectedGroupId, setIsOnline, setNotice])

  const enqueueMutation = useCallback(async (
    payload: OfflineEditPayload,
    requestId?: string,
    notice?: string,
  ) => {
    const { entry, compacted } = await appendOfflineEditQueue(payload, requestId)
    // IndexedDB 已按主键/合并键定位，本地状态只替换对应项，避免每次写入再克隆整个队列。
    setQueue((current) => {
      const index = current.findIndex((item) => item.id === entry.id || (
        entry.compactKey && item.compactKey === entry.compactKey
      ))
      if (index < 0) return [...current, entry]
      if (current[index] === entry) return current
      const next = [...current]
      next[index] = entry
      return next
    })
    const operation = 'command' in payload ? payload : null
    const description = operation?.description
      ?? (payload.target === 'material' ? '新增素材' : '新增语录')
    setNotice(notice ?? `${description}已离线暂存${compacted ? '并合并同类修改' : ''}，联网后自动同步`)
  }, [setNotice])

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
  ) => {
    const requestId = browserMode ? createOfflineEditRequestId() : undefined
    const persistOfflineFallback = async () => {
      try {
        await queueFallback(requestId)
        return true
      } catch (error) {
        setNotice(errorMessage(error))
        return false
      }
    }
    if (browserMode && !isOnline) return persistOfflineFallback()
    setBusy(true)
    try {
      await action(requestId)
      return true
    } catch (error) {
      if (browserMode && isOfflineQueueableError(error)) {
        setIsOnline(false)
        return persistOfflineFallback()
      }
      setNotice(errorMessage(error))
      return false
    } finally {
      clearUploadProgress()
      setBusy(false)
    }
  }, [browserMode, clearUploadProgress, isOnline, setBusy, setIsOnline, setNotice])

  const runMutation = useCallback(async (
    mutation: OfflineMutationPayload,
    action: (requestId?: string) => Promise<void>,
    applyOptimistic: () => void,
  ) => {
    const requestId = browserMode ? createOfflineEditRequestId() : undefined
    const persistOfflineFallback = async () => {
      try {
        await enqueueMutation(mutation, requestId)
        applyOptimistic()
        return true
      } catch (error) {
        setNotice(errorMessage(error))
        return false
      }
    }
    if (browserMode && !isOnline) return persistOfflineFallback()
    setBusy(true)
    try {
      await action(requestId)
      return true
    } catch (error) {
      if (browserMode && isOfflineQueueableError(error)) {
        setIsOnline(false)
        return persistOfflineFallback()
      }
      setNotice(errorMessage(error))
      return false
    } finally {
      clearUploadProgress()
      setBusy(false)
    }
  }, [
    browserMode,
    clearUploadProgress,
    enqueueMutation,
    isOnline,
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
  }: {
    ids?: string[]
    includeFailed?: boolean
    payloads?: Record<string, Record<string, unknown>>
    rebaseConflicts?: boolean
    revisions?: Record<string, number>
  } = {}) => {
    if (!browserMode || !isOnline || !accessUnlocked || syncingRef.current) return
    const selectedIds = ids?.length ? new Set(ids) : null
    const candidates = (await readOfflineEditQueue()).filter((entry) =>
      (!selectedIds || selectedIds.has(entry.id))
      && (
        entry.status === 'pending'
        || (includeFailed && entry.status === 'failed')
        || (rebaseConflicts && entry.status === 'conflict' && entry.serverRevision)
      ),
    )
    if (!candidates.length) {
      await refresh()
      return
    }
    syncingRef.current = true
    setSyncing(true)
    let syncedEntries = 0
    let syncedLines = 0
    let failedEntries = 0
    let conflictEntries = 0
    const entityRevisions = new Map<string, number>()
    try {
      for (const entry of candidates) {
        const previousRevision = entry.entityKey ? entityRevisions.get(entry.entityKey) : undefined
        const expectedRevision = previousRevision
          ?? revisions[entry.id]
          ?? (entry.status === 'conflict' && rebaseConflicts
            ? entry.serverRevision
            : entry.expectedRevision)
        await updateOfflineEditQueueEntry(entry.id, {
          status: 'pending',
          expectedRevision,
          attemptCount: entry.attemptCount + 1,
          lastAttemptAt: new Date().toISOString(),
          errorMessage: null,
          serverRevision: null,
        })
        try {
          const result = await dispatchOfflineMutationCommandBackend(entry.command, {
            ...(payloads[entry.id] ?? entry.payload),
            requestId: entry.id,
            ...(expectedRevision ? { expectedRevision } : {}),
          })
          syncedEntries += 1
          syncedLines += countOfflineEditLines(entry)
          await removeOfflineEditQueueEntry(entry.id)
          await advanceOfflineEntityRevision(entry.entityKey, result.revision)
          if (entry.entityKey && result.revision) entityRevisions.set(entry.entityKey, result.revision)
        } catch (error) {
          if (isOfflineConflictError(error)) {
            await updateOfflineEditQueueEntry(entry.id, {
              status: 'conflict',
              errorMessage: errorMessage(error),
              serverRevision: offlineConflictRevision(error),
            })
            conflictEntries += 1
          } else {
            await updateOfflineEditQueueEntry(entry.id, {
              status: isOfflineQueueableError(error) ? 'pending' : 'failed',
              errorMessage: errorMessage(error),
            })
            if (isOfflineQueueableError(error)) {
              setIsOnline(false)
              break
            }
            failedEntries += 1
          }
        }
      }
      if (syncedEntries) {
        await loadDataForGroup(selectedGroupId)
        const suffix = conflictEntries ? `，另有 ${conflictEntries} 项发生版本冲突` : ''
        setNotice(`离线队列已同步 ${syncedEntries} 项，共 ${syncedLines} 条${suffix}`)
      } else if (conflictEntries) {
        setNotice(`离线队列有 ${conflictEntries} 项发生版本冲突，请确认后按本机版本重试`)
      } else if (failedEntries) {
        setNotice(`离线队列有 ${failedEntries} 项同步失败，请检查后重试`)
      }
    } finally {
      syncingRef.current = false
      setSyncing(false)
      await refresh()
    }
  }, [
    accessUnlocked,
    browserMode,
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
  }), [processEntries])

  const discardEntries = useCallback(async (ids: string[]) => {
    if (!ids.length || syncingRef.current) return
    const nextQueue = await removeOfflineEditQueueEntries(ids)
    setQueue(nextQueue)
    if (isOnline && accessUnlocked) await loadDataForGroup(selectedGroupId)
    setNotice(`已放弃 ${ids.length} 项本机离线修改，保留服务器版本`)
  }, [accessUnlocked, isOnline, loadDataForGroup, selectedGroupId, setNotice])

  const setPaused = useCallback((nextPaused: boolean) => {
    setPausedState(nextPaused)
    writeOfflineSyncPaused(nextPaused)
    setNotice(nextPaused ? '离线队列已暂停自动同步' : '离线队列已恢复自动同步')
  }, [setNotice])

  useEffect(() => {
    if (!browserMode || !isOnline || !accessUnlocked || paused || !stats.pending) return
    const syncTimer = window.setTimeout(() => {
      void sync()
    })
    return () => window.clearTimeout(syncTimer)
  }, [accessUnlocked, browserMode, isOnline, paused, stats.pending, sync])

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
