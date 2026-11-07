import { useEffect, useState } from 'react'
import { DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS } from './appRuntimeConstants'
import type { RecycleBinPage, RecycleBinQuery, RecycleTargetFilter } from './recycleBinTypes'

const PAGE_SIZE = 80
const EMPTY_PAGE: RecycleBinPage = { items: [], hasMore: false, nextCursor: null }

type PageLoader = (query: RecycleBinQuery, signal?: AbortSignal) => Promise<RecycleBinPage>

export function useRecycleBinPage(loadPage: PageLoader, enabled: boolean, searchTerm: string, targetType: RecycleTargetFilter, revision: unknown) {
  const filterKey = JSON.stringify([searchTerm.trim(), targetType])
  const [position, setPosition] = useState<{ key: string; cursors: (string | null)[] }>({ key: '', cursors: [null] })
  const [retry, setRetry] = useState(0)
  const cursors = position.key === filterKey ? position.cursors : [null]
  const cursor = cursors.at(-1) ?? null
  const requestKey = JSON.stringify([filterKey, cursor, retry])
  const [state, setState] = useState({ key: '', revision, page: EMPTY_PAGE, loading: false, error: '' })
  const current = state.key === requestKey && state.revision === revision
  const loading = enabled && (!current || state.loading)
  const page = current ? state.page : EMPTY_PAGE

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    // 查询变化立即取消旧请求，搜索防抖；页面只保留当前页，避免累积完整回收站 DOM。
    async function refresh() {
      setPosition((value) => value.key === filterKey ? value : { key: filterKey, cursors: [null] })
      setState({ key: requestKey, revision, page: EMPTY_PAGE, loading: true, error: '' })
      try {
        const result = await loadPage({ limit: PAGE_SIZE, searchTerm: searchTerm.trim(), targetType, cursor }, controller.signal)
        if (!controller.signal.aborted) setState({ key: requestKey, revision, page: result, loading: false, error: '' })
      } catch (error) {
        if (!controller.signal.aborted) setState({ key: requestKey, revision, page: EMPTY_PAGE, loading: false, error: error instanceof Error ? error.message : '回收站读取失败' })
      }
    }
    const timer = window.setTimeout(() => { void refresh() }, searchTerm.trim() ? DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS : 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [cursor, enabled, filterKey, loadPage, requestKey, revision, searchTerm, targetType])

  return {
    ...page,
    loading,
    error: current ? state.error : '',
    pageNumber: cursors.length,
    reset: () => setPosition({ key: '', cursors: [null] }),
    previous: () => setPosition({ key: filterKey, cursors: cursors.slice(0, -1) }),
    next: () => { if (page.nextCursor) setPosition({ key: filterKey, cursors: [...cursors, page.nextCursor] }) },
    retry: () => setRetry((value) => value + 1),
  }
}