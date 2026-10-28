import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { downloadTextFileFromBrowser, loadOpsStatusFromBrowser } from '../backend'
import { errorMessage } from './appSupport'
import type {
  AppData,
  ConnectionStatus,
  DataDiagnostics,
  DbConfig,
  MediaConsistencyReport,
  MobileView,
  MutationResult,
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

  const testDb = useCallback(async (): Promise<ConnectionStatus | null> => {
    let result: ConnectionStatus | null = null
    await runAction(async () => {
      const status = await appBackend.testConnection(dbConfig)
      result = status
      setNotice(status.message)
    })
    // 中文注释：保留全局提示，同时把真实连接结果交给当前设置面板，失败仍由 runAction 统一处理。
    return result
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

  const applyGovernanceEntries = useCallback(async <T,>(
    input: T | T[],
    action: (entry: T) => Promise<MutationResult>,
  ) => {
    const entries = Array.isArray(input) ? input : [input]
    const succeeded: T[] = []
    if (!entries.length) return succeeded
    await runAction(async () => {
      let latest: MutationResult | undefined
      const failures: string[] = []
      // 整批共用 busy 周期和最后一次刷新；失败项保留选择，成功项不重复提交。
      for (const entry of entries) {
        try {
          latest = await action(entry)
          succeeded.push(entry)
        } catch (error) { failures.push(errorMessage(error)) }
      }
      if (latest) applyData(latest.data)
      await loadGovernanceData()
      setNotice(entries.length === 1 && latest ? latest.message
        : `已完成 ${succeeded.length} 项${failures.length ? `，失败 ${failures.length} 项：${failures[0]}` : ''}`)
    })
    return succeeded
  }, [applyData, loadGovernanceData, runAction, setNotice])

  const restoreRecycleEntry = useCallback((entries: RecycleEntry | RecycleEntry[]) =>
    applyGovernanceEntries(entries, (entry) =>
      opsBackend.restoreRecycleEntry(entry.targetType, entry.targetId, selectedGroupId)),
  [applyGovernanceEntries, opsBackend, selectedGroupId])

  const undoOperationEntry = useCallback((entries: OperationJournalEntry | OperationJournalEntry[]) =>
    applyGovernanceEntries(entries, (entry) => opsBackend.undoOperation(entry.id, selectedGroupId)),
  [applyGovernanceEntries, opsBackend, selectedGroupId])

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