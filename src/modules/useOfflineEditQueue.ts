import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppData, PwaInstallPromptEvent } from './appSupport'
import { errorMessage } from './appSupport'
import {
  appendOfflineEditQueue,
  countOfflineEditLines,
  createOfflineEditRequestId,
  isOfflineQueueableError,
  offlineEditQueueStats,
  readOfflineEditQueue,
  removeOfflineEditQueueEntry,
  updateOfflineEditQueueEntry,
  type OfflineEditPayload,
  type OfflineEditQueueEntry,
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

type OfflineEditMaterialBackend = {
  addItems: (groupId: number, rawText: string, autoDeduplicate: boolean, requestId?: string) => Promise<{ data: AppData }>
}

type OfflineEditQuoteBackend = {
  addQuotes: (
    groupId: number,
    rawText: string,
    autoDeduplicate: boolean,
    materialGroupId: number | null,
    requestId?: string,
  ) => Promise<{ data: AppData }>
}

export type UseOfflineEditQueueOptions = {
  accessUnlocked: boolean
  browserMode: boolean
  isOnline: boolean
  selectedGroupId: number | null
  materialBackend: OfflineEditMaterialBackend
  quoteBackend: OfflineEditQuoteBackend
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
  materialBackend,
  quoteBackend,
  clearUploadProgress,
  loadDataForGroup,
  setBusy,
  setIsOnline,
  setNotice,
}: UseOfflineEditQueueOptions) {
  const [queue, setQueue] = useState<OfflineEditQueueEntry[]>(readOfflineEditQueue)
  const [syncing, setSyncing] = useState(false)
  const syncingRef = useRef(false)
  const stats = useMemo(() => offlineEditQueueStats(queue), [queue])

  const refresh = useCallback(() => {
    setQueue(readOfflineEditQueue())
  }, [])

  const enqueue = useCallback((payload: OfflineEditPayload, itemCount: number, duplicateValues: string[], requestId?: string) => {
    const { queue: nextQueue } = appendOfflineEditQueue(payload, requestId)
    setQueue(nextQueue)
    const label = payload.target === 'material' ? '素材' : '语录'
    const duplicateText = duplicateValues.length ? `，跳过重复 ${duplicateValues.length} 条` : ''
    setNotice(`已离线暂存 ${itemCount} 条${label}${duplicateText}，联网后自动同步`)
  }, [setNotice])

  const runQueueableSave = useCallback(async (
    action: (requestId?: string) => Promise<void>,
    queueFallback: (requestId?: string) => void,
  ) => {
    const requestId = browserMode ? createOfflineEditRequestId() : undefined
    const persistOfflineFallback = () => {
      try {
        queueFallback(requestId)
        return true
      } catch (error) {
        setNotice(errorMessage(error))
        return false
      }
    }
    if (browserMode && !isOnline) {
      return persistOfflineFallback()
    }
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

  const sync = useCallback(async (includeFailed = false) => {
    if (!browserMode || !isOnline || !accessUnlocked || syncingRef.current) return
    const candidates = readOfflineEditQueue().filter((entry) => includeFailed || entry.status !== 'failed')
    if (!candidates.length) {
      refresh()
      return
    }
    syncingRef.current = true
    setSyncing(true)
    let syncedEntries = 0
    let syncedLines = 0
    let failedEntries = 0
    try {
      for (const entry of candidates) {
        updateOfflineEditQueueEntry(entry.id, {
          status: 'pending',
          attemptCount: entry.attemptCount + 1,
          lastAttemptAt: new Date().toISOString(),
          errorMessage: null,
        })
        refresh()
        try {
          if (entry.target === 'material') {
            await materialBackend.addItems(entry.groupId, entry.rawText, entry.autoDeduplicate, entry.id)
          } else {
            await quoteBackend.addQuotes(entry.groupId, entry.rawText, entry.autoDeduplicate, entry.materialGroupId, entry.id)
          }
          syncedEntries += 1
          syncedLines += countOfflineEditLines(entry)
          removeOfflineEditQueueEntry(entry.id)
          refresh()
        } catch (error) {
          updateOfflineEditQueueEntry(entry.id, {
            status: isOfflineQueueableError(error) ? 'pending' : 'failed',
            errorMessage: errorMessage(error),
          })
          refresh()
          if (isOfflineQueueableError(error)) {
            setIsOnline(false)
            break
          }
          failedEntries += 1
        }
      }
      if (syncedEntries) {
        await loadDataForGroup(selectedGroupId)
        setNotice(`离线队列已同步 ${syncedEntries} 项，共 ${syncedLines} 条`)
      } else if (failedEntries) {
        setNotice(`离线队列有 ${failedEntries} 项同步失败，请检查后重试`)
      }
    } finally {
      syncingRef.current = false
      setSyncing(false)
      refresh()
    }
  }, [
    accessUnlocked,
    browserMode,
    isOnline,
    loadDataForGroup,
    materialBackend,
    quoteBackend,
    refresh,
    selectedGroupId,
    setIsOnline,
    setNotice,
  ])

  useEffect(() => {
    if (!browserMode || !isOnline || !accessUnlocked || !stats.pending) return
    const syncTimer = window.setTimeout(() => {
      void sync()
    })
    return () => window.clearTimeout(syncTimer)
  }, [accessUnlocked, browserMode, isOnline, stats.pending, sync])

  return useMemo(() => ({
    enqueue,
    queue,
    runQueueableSave,
    stats,
    sync,
    syncing,
  }), [enqueue, queue, runQueueableSave, stats, sync, syncing])
}
