import { downloadTextFileFromBrowser } from '../backend'
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react'
import {
  IMPORT_CLEANUP_SCOPES,
  dateStamp,
  errorMessage,
  type AppData,
  type ConfirmAction,
} from './appSupport'
import type { useImportBackend } from './backendHooks'
import {
  IMPORT_SESSION_FAILURE_BACKOFF_MS,
  IMPORT_SESSION_IDLE_POLL_MS,
  IMPORT_SESSION_POLL_MS,
} from './appRuntimeConstants'
import {
  importItemStatusCounts,
  importPriorityLabel,
  importReportFilterMatches,
  importReportSearchMatches,
  importSessionOcrQuality,
  importSessionReportCsv,
  importSessionReportPayload,
  importSessionWithFallbackItems,
  importTaskSearchMatches,
  mergeImportReportSessionFromList,
  sameImportSessionSummaries,
  upsertImportSession,
} from './importTaskSupport'
import type {
  ImportCleanupScope,
  ImportReportFilter,
  ImportSessionStatus,
  ImportTaskItem,
  ImportTaskSession,
} from './importTypes'
import { IMPORT_CHANGE_RESOURCES, useServerChangeRefresh } from './useServerChangeRefresh'
import { useImportSessionRequests } from './useImportSessionRequests'

type ImportSessionBackend = Pick<ReturnType<typeof useImportBackend>,
  | 'cancelImportSession'
  | 'cleanupImportSessions'
  | 'enqueueImportSession'
  | 'listImportSessions'
  | 'loadImportSessionDetail'
  | 'pauseImportSession'
  | 'retryFailedImportItems'
  | 'retryImportItem'
  | 'rollbackImportSession'
  | 'updateImportSessionPriority'
>

type ImportSessionState = {
  cleanupScope: ImportCleanupScope
  reportFilter: ImportReportFilter
  reportSearch: string
  reportSession: ImportTaskSession | null
  sessions: ImportTaskSession[]
  taskSearch: string
  tasksSheetOpen: boolean
  setReportSession: Dispatch<SetStateAction<ImportTaskSession | null>>
  setSessions: Dispatch<SetStateAction<ImportTaskSession[]>>
}

type UseImportSessionControllerOptions = {
  applyData: (data: AppData | null | undefined) => void
  backend: ImportSessionBackend
  documentImportOpen: boolean
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
  state: ImportSessionState
  statusOk: boolean
}

const ACTIVE_IMPORT_STATUSES: readonly ImportSessionStatus[] = ['pending', 'preparing', 'queued', 'running', 'paused', 'failed', 'cancelled']
const POLLING_IMPORT_STATUSES: readonly ImportSessionStatus[] = ['pending', 'preparing', 'queued', 'running']

export function useImportSessionController({
  applyData,
  backend,
  documentImportOpen,
  requestConfirm,
  runAction,
  setNotice,
  state,
  statusOk,
}: UseImportSessionControllerOptions) {
  const {
    cleanupScope,
    reportFilter,
    reportSearch,
    reportSession,
    sessions,
    taskSearch,
    tasksSheetOpen,
    setReportSession,
    setSessions,
  } = state
  const failureRef = useRef({ count: 0, lastAt: 0 })
  const { beginListRequest, readReportSession, invalidateReportDetail, loadReportDetail } = useImportSessionRequests({
    loadDetail: backend.loadImportSessionDetail, reportSession, setReportSession, setNotice, statusOk, taskSearch,
  })
  useEffect(() => {
    failureRef.current = { count: 0, lastAt: 0 }
  }, [statusOk, taskSearch])
  const filteredSessions = sessions.filter((session) => importTaskSearchMatches(session, taskSearch))
  const runningSessions = filteredSessions.filter((session) => ACTIVE_IMPORT_STATUSES.includes(session.status))
  const recentSessions = filteredSessions.filter((session) => !ACTIVE_IMPORT_STATUSES.includes(session.status))
  const hasLiveSession = sessions.some((session) => POLLING_IMPORT_STATUSES.includes(session.status))
  const pollingNeeded = documentImportOpen || Boolean(reportSession) || Boolean(taskSearch.trim()) || hasLiveSession
  const visibleSessions = taskSearch.trim()
    ? filteredSessions
    : [
        ...runningSessions.slice(0, 3),
        ...recentSessions.slice(0, 5),
      ]
  const reportItems = useMemo(
    () => reportSession?.items
      .filter((item) => importReportFilterMatches(item, reportFilter))
      .filter((item) => importReportSearchMatches(item, reportSearch)) ?? [],
    [reportFilter, reportSearch, reportSession],
  )
  const reportCounts = useMemo(
    () => importItemStatusCounts(reportSession?.items ?? []),
    [reportSession],
  )
  const reportOcrQuality = useMemo(
    () => importSessionOcrQuality(reportSession?.items ?? []),
    [reportSession],
  )
  const itemsNeeded = tasksSheetOpen || Boolean(reportSession)
  const refreshSessions = useCallback(async (options: { includeItems?: boolean; silent?: boolean } = {}) => {
    if (!statusOk) return
    const failures = failureRef.current
    if (
      options.silent &&
      failures.count >= 2 &&
      Date.now() - failures.lastAt < IMPORT_SESSION_FAILURE_BACKOFF_MS
    ) {
      return
    }
    const isCurrent = beginListRequest()
    if (!isCurrent) return
    try {
      const nextSessions = await backend.listImportSessions(
        taskSearch.trim() ? 100 : 30,
        taskSearch,
        options.includeItems ?? itemsNeeded,
      )
      if (!isCurrent()) return
      failureRef.current = { count: 0, lastAt: 0 }
      // 中文注释：轮询结果与现有列表摘要一致时复用旧引用，触发 React bailout 避免整树重渲染。
      setSessions((current) => sameImportSessionSummaries(current, nextSessions) ? current : nextSessions)
      setReportSession((current) => mergeImportReportSessionFromList(current, nextSessions))
      const nextReport = mergeImportReportSessionFromList(readReportSession(), nextSessions)
      if (nextReport && nextSessions.some((session) => session.id === nextReport.id)) {
        invalidateReportDetail()
        if (nextReport.itemsPartial) await loadReportDetail(nextReport, isCurrent)
      }
    } catch (error) {
      if (!isCurrent()) return
      failureRef.current = {
        count: failures.count + 1,
        lastAt: Date.now(),
      }
      if (!options.silent || failures.count === 0) setNotice(errorMessage(error))
    }
  }, [backend, beginListRequest, invalidateReportDetail, itemsNeeded, loadReportDetail, readReportSession, setNotice, setReportSession, setSessions, statusOk, taskSearch])

  async function rollbackSession(session: ImportTaskSession) {
    // 撤回会删除本次创建的素材，复用公共确认流程并默认停留在取消操作。
    await requestConfirm({
      dialogClassName: 'import-rollback-confirm',
      eyebrow: '撤回导入',
      title: session.sourceFileName || '导入任务',
      details: [
        { label: '文件', value: session.sourceFileName || '导入任务' },
        { label: '已保存', value: `${session.savedCount} 条` },
        { label: '素材库', value: session.targetGroupName ?? session.targetGroupId ?? '未指定' },
      ],
      description: '确认撤回这次导入所创建的内容？请核对任务和素材库范围。',
      confirmText: '撤回',
      danger: true,
      onConfirm: async () => {
        await runAction(async () => {
          const result = await backend.rollbackImportSession(session.id)
          applyData(result.data)
          setNotice(result.message)
          await refreshSessions()
        })
      },
    })
  }

  async function enqueueSession(session: ImportTaskSession, priority = session.priority ?? 0) {
    await runAction(async () => {
      const updated = await backend.enqueueImportSession(session.id, priority)
      setReportSession((current) => (current?.id === updated.id ? importSessionWithFallbackItems(updated, current) : current))
      setNotice('导入任务已加入后台队列')
      await refreshSessions()
    })
  }

  async function resumeSession(session: ImportTaskSession) {
    if (!session.targetGroupId) {
      setNotice('导入任务缺少目标素材库，无法继续')
      return
    }
    await enqueueSession(session)
  }

  async function updateSessionPriority(session: ImportTaskSession, priority: number) {
    await runAction(async () => {
      const updated = await backend.updateImportSessionPriority(session.id, priority)
      setSessions((current) => upsertImportSession(current, updated))
      setReportSession((current) => (current?.id === updated.id ? importSessionWithFallbackItems(updated, current) : current))
      setNotice(`导入任务优先级已设为${importPriorityLabel(priority)}`)
    })
  }

  async function pauseSession(session: ImportTaskSession) {
    await runAction(async () => {
      await backend.pauseImportSession(session.id)
      setNotice('导入任务已暂停')
      await refreshSessions()
    })
  }

  async function cancelSession(session: ImportTaskSession) {
    await runAction(async () => {
      await backend.cancelImportSession(session.id)
      setNotice('导入任务已取消，已保存内容可撤回，未保存项仍保留记录')
      await refreshSessions()
    })
  }

  async function retryFailedSession(session: ImportTaskSession) {
    await runAction(async () => {
      await backend.retryFailedImportItems(session.id)
      setNotice('失败项已重新加入后台队列')
      await refreshSessions()
    })
  }

  async function retryItem(session: ImportTaskSession, item: ImportTaskItem) {
    await runAction(async () => {
      const updated = await backend.retryImportItem(session.id, item.id)
      setReportSession((current) => importSessionWithFallbackItems(updated, current))
      setNotice('该失败项已重新加入后台队列')
      await refreshSessions()
    })
  }

  async function openSessionReport(session: ImportTaskSession) {
    invalidateReportDetail()
    setReportSession(session)
    if (!session.itemsPartial && session.items.length >= session.totalCount) {
      return
    }
    await loadReportDetail(session)
  }

  function cleanupSessions() {
    const config = IMPORT_CLEANUP_SCOPES[cleanupScope]
    void requestConfirm({
      eyebrow: '清理导入任务',
      title: config.label,
      description: '会隐藏匹配的导入任务记录，并清理对应暂存文件；已导入素材不会被删除。',
      confirmText: '确认清理',
      danger: cleanupScope !== 'finished',
      onConfirm: async () => {
        await runAction(async () => {
          const result = await backend.cleanupImportSessions(config.statuses, true)
          if (result.deletedCount && reportSession && config.statuses.includes(reportSession.status)) {
            setReportSession(null)
          }
          setNotice(result.message)
          await refreshSessions()
        })
      },
    })
  }

  function exportSessionReport(
    session: ImportTaskSession,
    format: 'json' | 'csv' = 'json',
    items = session.items,
  ) {
    if (session.itemsPartial || session.items.length < session.totalCount) {
      setNotice('导入报告完整明细尚未加载，请刷新任务后再导出')
      return
    }
    const fileName = `import-report-${session.id}-${dateStamp()}.${format}`
    const content = format === 'csv'
      ? importSessionReportCsv(session, items)
      : JSON.stringify(importSessionReportPayload(session, items), null, 2)
    downloadTextFileFromBrowser(fileName, content)
    setNotice(`已导出导入报告：${fileName}`)
  }

  useEffect(() => {
    if (!statusOk) {
      const timer = window.setTimeout(() => setSessions([]), 0)
      return () => window.clearTimeout(timer)
    }
    const delay = pollingNeeded ? 0 : 800
    const timer = window.setTimeout(() => void refreshSessions({
      includeItems: itemsNeeded,
      silent: true,
    }), delay)
    return () => window.clearTimeout(timer)
  }, [itemsNeeded, pollingNeeded, refreshSessions, setSessions, statusOk])
  useServerChangeRefresh({
    debounceMs: 80,
    enabled: statusOk && pollingNeeded,
    fallbackMs: hasLiveSession
      ? Math.max(60_000, IMPORT_SESSION_POLL_MS)
      : Math.max(180_000, IMPORT_SESSION_IDLE_POLL_MS),
    onRefresh: () => refreshSessions({ silent: true }),
    resources: IMPORT_CHANGE_RESOURCES,
  })

  return {
    cancelSession,
    cleanupSessions,
    exportSessionReport,
    openSessionReport,
    pauseSession,
    recentSessions,
    refreshSessions,
    reportCounts,
    reportItems,
    reportOcrQuality,
    retryFailedSession,
    retryItem,
    rollbackSession,
    runningSessions,
    resumeSession,
    updateSessionPriority,
    visibleSessions,
  }
}
