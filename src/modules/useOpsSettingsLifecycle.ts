import { useEffect, type Dispatch, type SetStateAction } from 'react'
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
  const { accessUnlocked, settingsOpen, statusOk } = active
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

  useServerChangeRefresh({
    enabled: settingsOpen && accessUnlocked && statusOk,
    fallbackMs: 0,
    onRefresh: () => Promise.all([
      loadOpsStatusFromBrowser<ServerOpsStatus>().then(setOpsStatus),
      loadRecycleBin(160).then(setRecycleBin),
      loadOperationJournal(100).then(setOperationJournal),
    ]).catch(() => undefined),
    resources: OPS_CHANGE_RESOURCES,
  })
}
