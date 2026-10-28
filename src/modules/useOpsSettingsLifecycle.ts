import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { loadOpsStatusFromBrowser } from '../backend'
import type {
  OperationJournalEntry,
  RecycleEntry,
  ServerOpsStatus,
} from './appSupport'
import type { useOpsBackend } from './backendHooks'
import {
  OPS_CHANGE_RESOURCES,
  useServerChangeRefresh,
} from './useServerChangeRefresh'

export type OpsSettingsLifecycleOptions = {
  active: {
    accessUnlocked: boolean
    busy: boolean
    settingsOpen: boolean
    statusOk: boolean
  }
  backend: Pick<ReturnType<typeof useOpsBackend>, 'loadOperationJournal' | 'loadRecycleBin'>
  setters: {
    setOperationJournal: Dispatch<SetStateAction<OperationJournalEntry[]>>
    setOpsStatus: Dispatch<SetStateAction<ServerOpsStatus | null>>
    setRecycleBin: Dispatch<SetStateAction<RecycleEntry[]>>
  }
}

/** 中文注释：设置打开时延迟读取运维摘要，并在服务端变更事件后同步刷新。 */
export function useOpsSettingsLifecycle({ active, backend, setters }: OpsSettingsLifecycleOptions) {
  const { accessUnlocked, busy, settingsOpen, statusOk } = active
  const { loadOperationJournal, loadRecycleBin } = backend
  const { setOperationJournal, setOpsStatus, setRecycleBin } = setters

  useEffect(() => {
    if (!settingsOpen) return
    const timer = window.setTimeout(() => {
      loadOpsStatusFromBrowser<ServerOpsStatus>()
        .then(async (status) => {
          setOpsStatus(status)
          if (!statusOk) return
          const [recycleEntries, operations] = await Promise.all([
            loadRecycleBin(160),
            loadOperationJournal(100),
          ])
          setRecycleBin(recycleEntries)
          setOperationJournal(operations)
        })
        .catch(() => undefined)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [
    loadOperationJournal,
    loadRecycleBin,
    setOperationJournal,
    setOpsStatus,
    setRecycleBin,
    settingsOpen,
    statusOk,
  ])

  const busyRef = useRef(busy)
  const pendingRefreshRef = useRef(false)
  const refresh = useCallback(() => {
    if (busyRef.current) { pendingRefreshRef.current = true; return }
    pendingRefreshRef.current = false
    return Promise.all([
      loadOpsStatusFromBrowser<ServerOpsStatus>().then(setOpsStatus),
      loadRecycleBin(160).then(setRecycleBin),
      loadOperationJournal(100).then(setOperationJournal),
    ]).catch(() => undefined)
  }, [loadOperationJournal, loadRecycleBin, setOperationJournal, setOpsStatus, setRecycleBin])
  useEffect(() => {
    busyRef.current = busy
    // 批量恢复期间的服务事件合并，退出 busy 后补齐一次外部变更。
    if (!busy && settingsOpen && pendingRefreshRef.current) void refresh()
  }, [busy, refresh, settingsOpen])

  useServerChangeRefresh({
    enabled: settingsOpen && accessUnlocked && statusOk,
    fallbackMs: 0,
    onRefresh: refresh,
    resources: OPS_CHANGE_RESOURCES,
  })
}
