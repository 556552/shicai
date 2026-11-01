import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { errorMessage } from './appSupport'
import { importSessionWithFallbackItems, sameImportSessionSummaries } from './importTaskSupport'
import type { ImportTaskSession } from './importTypes'

type Options = {
  loadDetail: (id: number) => Promise<ImportTaskSession>
  reportSession: ImportTaskSession | null
  setReportSession: Dispatch<SetStateAction<ImportTaskSession | null>>
  setNotice: (message: string) => void
  statusOk: boolean
  taskSearch: string
}

/** 列表和报告共用请求生命周期；慢报告串行读取，只允许最新选择写回。 */
export function useImportSessionRequests({ loadDetail, reportSession, setReportSession, setNotice, statusOk, taskSearch }: Options) {
  const mountedRef = useRef(false)
  const listRequestRef = useRef(0)
  const reportRequestRef = useRef(0)
  const reportLoadingRef = useRef<Promise<ImportTaskSession> | null>(null)
  const reportSessionRef = useRef(reportSession)
  useEffect(() => { reportSessionRef.current = reportSession }, [reportSession])
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      listRequestRef.current += 1
      reportRequestRef.current += 1
    }
  }, [])
  // 搜索切换后，即使下一次刷新尚未发出，旧响应也不能写回当前列表。
  useEffect(() => () => { listRequestRef.current += 1 }, [statusOk, taskSearch])

  const beginListRequest = useCallback(() => {
    if (!mountedRef.current) return null
    const request = ++listRequestRef.current
    return () => mountedRef.current && request === listRequestRef.current
  }, [])
  const readReportSession = useCallback(() => reportSessionRef.current, [])
  const invalidateReportDetail = useCallback(() => { reportRequestRef.current += 1 }, [])
  const loadReportDetail = useCallback(async (session: ImportTaskSession, isCurrent: () => boolean = () => true) => {
    const request = ++reportRequestRef.current
    const current = () => mountedRef.current && request === reportRequestRef.current && isCurrent()
    // 只保留一个在途读取；等待期间的中间请求失效后不再发出。
    await reportLoadingRef.current?.catch(() => undefined)
    if (!current()) return
    const loading = loadDetail(session.id)
    reportLoadingRef.current = loading
    try {
      const detail = await loading
      if (!current()) return
      setReportSession((report) => report?.id === session.id && sameImportSessionSummaries([report], [session])
        ? importSessionWithFallbackItems(detail, report) : report)
    } catch (error) {
      if (current() && reportSessionRef.current?.id === session.id) {
        setNotice(`导入报告完整明细加载失败，当前仅显示预览数据：${errorMessage(error)}`)
      }
    } finally {
      if (reportLoadingRef.current === loading) reportLoadingRef.current = null
    }
  }, [loadDetail, setNotice, setReportSession])
  return { beginListRequest, readReportSession, invalidateReportDetail, loadReportDetail }
}