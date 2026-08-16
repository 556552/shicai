import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { downloadTextFileFromBrowser, loadOpsStatusFromBrowser } from '../backend'
import type {
  AppData,
  DataDiagnostics,
  DbConfig,
  MediaConsistencyReport,
  MobileView,
  OperationJournalEntry,
  RecycleEntry,
  ServerOpsStatus,
} from './appSupport'
import type {
  OperationJournalQuery,
  useAccessBackend,
  useAppBackend,
  useOpsBackend,
} from './backendHooks'
import { LIBRARY_READY } from './readinessCopy'
import type { WorkspaceModule } from './workspaceRegistry'

type SystemGovernanceSetters = {
  setDataDiagnostics: Dispatch<SetStateAction<DataDiagnostics | null>>
  setMediaConsistencyReport: Dispatch<SetStateAction<MediaConsistencyReport | null>>
  setMobileView: Dispatch<SetStateAction<MobileView>>
  setOperationJournal: Dispatch<SetStateAction<OperationJournalEntry[]>>
  setOpsStatus: Dispatch<SetStateAction<ServerOpsStatus | null>>
  setRecycleBin: Dispatch<SetStateAction<RecycleEntry[]>>
}

type UseSystemGovernanceActionsOptions = {
  accessBackend: Pick<ReturnType<typeof useAccessBackend>,
    'loadAccessAudit' | 'revokeAccessSessions' | 'saveAccessMode'>
  appBackend: Pick<ReturnType<typeof useAppBackend>, 'initializeDatabase' | 'testConnection'>
  applyData: (data: AppData | null | undefined) => unknown
  dbConfig: DbConfig
  getActiveWorkspaceModule: () => WorkspaceModule
  getBackgroundLibraryOpen: () => boolean
  loadDataForGroup: (groupId: number | null) => Promise<boolean>
  mobileView: MobileView
  opsBackend: Pick<ReturnType<typeof useOpsBackend>,
    | 'exportDiagnosticBundle'
    | 'loadDataDiagnostics'
    | 'loadOperationJournal'
    | 'loadRecycleBin'
    | 'restoreRecycleEntry'
    | 'runMediaConsistencyCheck'
    | 'undoOperation'>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  selectedGroupId: number | null
  setBackgroundLibraryOpen: (open: boolean) => void
  setNotice: (message: string) => void
  setters: SystemGovernanceSetters
  statusOk: boolean
  updateActiveWorkspaceModule: (module: WorkspaceModule) => void
}

/** 中文注释：集中系统连接、诊断、回收站和访问治理动作，避免 App 直接编排后端命令。 */
export function useSystemGovernanceActions({
  accessBackend,
  appBackend,
  applyData,
  dbConfig,
  getActiveWorkspaceModule,
  getBackgroundLibraryOpen,
  loadDataForGroup,
  mobileView,
  opsBackend,
  runAction,
  selectedGroupId,
  setBackgroundLibraryOpen,
  setNotice,
  setters,
  statusOk,
  updateActiveWorkspaceModule,
}: UseSystemGovernanceActionsOptions) {
  const {
    setDataDiagnostics,
    setMediaConsistencyReport,
    setMobileView,
    setOperationJournal,
    setOpsStatus,
    setRecycleBin,
  } = setters

  const refreshData = useCallback(async () => {
    const workspaceModule = getActiveWorkspaceModule()
    const backgroundLibraryWasOpen = getBackgroundLibraryOpen()
    const loaded = await loadDataForGroup(selectedGroupId)
    if (!loaded) return
    updateActiveWorkspaceModule(workspaceModule)
    setMobileView(mobileView)
    setBackgroundLibraryOpen(backgroundLibraryWasOpen)
  }, [getActiveWorkspaceModule, getBackgroundLibraryOpen, loadDataForGroup, mobileView, selectedGroupId, setBackgroundLibraryOpen, setMobileView, updateActiveWorkspaceModule])

  const initializeDb = useCallback(async () => {
    await runAction(async () => {
      const next = await appBackend.initializeDatabase(dbConfig)
      applyData(next)
      setNotice(LIBRARY_READY)
    })
  }, [appBackend, applyData, dbConfig, runAction, setNotice])

  const testDb = useCallback(async () => {
    await runAction(async () => {
      const status = await appBackend.testConnection(dbConfig)
      setNotice(status.message)
    })
  }, [appBackend, dbConfig, runAction, setNotice])

  const loadGovernanceData = useCallback(async () => {
    if (!statusOk) return
    const [recycleEntries, operations] = await Promise.all([
      opsBackend.loadRecycleBin(160),
      opsBackend.loadOperationJournal(100),
    ])
    setRecycleBin(recycleEntries)
    setOperationJournal(operations)
  }, [opsBackend, setOperationJournal, setRecycleBin, statusOk])

  const refreshOpsStatus = useCallback(async () => {
    await runAction(async () => {
      const status = await loadOpsStatusFromBrowser<ServerOpsStatus>()
      setOpsStatus(status)
      await loadGovernanceData()
      setNotice(status.ok ? '数据服务状态正常' : '数据服务状态需要检查')
    })
  }, [loadGovernanceData, runAction, setNotice, setOpsStatus])

  const filterOperationJournal = useCallback(async (query: OperationJournalQuery) => {
    if (!statusOk) return
    const operations = await opsBackend.loadOperationJournal(query)
    setOperationJournal(operations)
  }, [opsBackend, setOperationJournal, statusOk])

  const refreshGovernanceData = useCallback(async () => {
    await runAction(async () => {
      await loadGovernanceData()
      setNotice('数据治理状态已刷新')
    })
  }, [loadGovernanceData, runAction, setNotice])

  const restoreRecycleEntry = useCallback(async (entry: RecycleEntry) => {
    await runAction(async () => {
      const result = await opsBackend.restoreRecycleEntry(entry.targetType, entry.targetId, selectedGroupId)
      applyData(result.data)
      await loadGovernanceData()
      setNotice(result.message)
    })
  }, [applyData, loadGovernanceData, opsBackend, runAction, selectedGroupId, setNotice])

  const undoOperationEntry = useCallback(async (entry: OperationJournalEntry) => {
    await runAction(async () => {
      const result = await opsBackend.undoOperation(entry.id, selectedGroupId)
      applyData(result.data)
      await loadGovernanceData()
      setNotice(result.message)
    })
  }, [applyData, loadGovernanceData, opsBackend, runAction, selectedGroupId, setNotice])

  const runMediaConsistencyCheck = useCallback(async () => {
    await runAction(async () => {
      const report = await opsBackend.runMediaConsistencyCheck()
      setMediaConsistencyReport(report)
      const status = await loadOpsStatusFromBrowser<ServerOpsStatus>()
      setOpsStatus(status)
      setNotice(`媒体巡检完成：缺失 ${report.missingCount}，孤儿 ${report.orphanCount}`)
    })
  }, [opsBackend, runAction, setMediaConsistencyReport, setNotice, setOpsStatus])

  const runDataDiagnostics = useCallback(async () => {
    await runAction(async () => {
      const report = await opsBackend.loadDataDiagnostics(60)
      setDataDiagnostics(report)
      setNotice(`数据体检完成：${report.quality.score} 分，重复组 ${report.duplicates.totalGroups}`)
    })
  }, [opsBackend, runAction, setDataDiagnostics, setNotice])

  const exportDiagnosticBundle = useCallback(async () => {
    await runAction(async () => {
      const exported = await opsBackend.exportDiagnosticBundle()
      const exportedName = downloadTextFileFromBrowser(exported.fileName, exported.content)
      setNotice(`已下载诊断包：${exportedName}`)
    })
  }, [opsBackend, runAction, setNotice])

  const loadAccessAudit = useCallback(() => accessBackend.loadAccessAudit(), [accessBackend])

  const revokeAccessSessions = useCallback((mode: 'others' | 'session', sessionId?: string) =>
    runAction(async () => {
      const result = await accessBackend.revokeAccessSessions(mode, sessionId)
      setNotice(result.message)
    }), [accessBackend, runAction, setNotice])

  const saveAccessMode = useCallback((readOnly: boolean) =>
    runAction(async () => {
      const result = await accessBackend.saveAccessMode(readOnly)
      setNotice(result.message)
    }), [accessBackend, runAction, setNotice])

  return {
    exportDiagnosticBundle,
    filterOperationJournal,
    initializeDb,
    loadAccessAudit,
    loadGovernanceData,
    refreshData,
    refreshGovernanceData,
    refreshOpsStatus,
    restoreRecycleEntry,
    revokeAccessSessions,
    runDataDiagnostics,
    runMediaConsistencyCheck,
    saveAccessMode,
    testDb,
    undoOperationEntry,
  }
}
