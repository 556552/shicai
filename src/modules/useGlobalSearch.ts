import { useEffect, useRef, useState } from 'react'
import type {
  GlobalSearchMode,
  GlobalSearchResponse,
  SavedGlobalSearch,
  SearchIndexOverview,
  SearchIndexRebuildResult,
} from './globalSearchTypes'

export type GlobalSearchBackend = {
  globalSearch: (query: string, limit?: number, mode?: GlobalSearchMode, options?: { signal?: AbortSignal }) => Promise<GlobalSearchResponse>
  loadSearchIndexStatus: () => Promise<SearchIndexOverview>
  rebuildSearchIndex: () => Promise<SearchIndexRebuildResult>
}

const RECENT_GLOBAL_SEARCHES_KEY = 'random-token-studio:global-search:recent'
const SAVED_GLOBAL_SEARCHES_KEY = 'random-token-studio:global-search:saved'
const GLOBAL_SEARCH_MODE_KEY = 'random-token-studio:global-search:mode'
const MAX_RECENT_SEARCHES = 8
const MAX_SAVED_SEARCHES = 16

// 中文注释：索引概览是诊断投影，后端降级或旧版本可能少字段；在入口补齐计数，避免一处缺失把整个工作台交给错误边界。
function normalizeIndexOverview(overview: SearchIndexOverview): SearchIndexOverview {
  const counts = overview.counts
  if (counts && typeof counts.embeddings === 'number') return overview
  return {
    ...overview,
    counts: {
      documents: Number(counts?.documents ?? 0),
      chunks: Number(counts?.chunks ?? 0),
      embeddings: Number(counts?.embeddings ?? 0),
    },
  }
}

export function useGlobalSearch(
  backend: GlobalSearchBackend,
  enabled: boolean,
  onError: (error: unknown) => void,
) {
  const [query, setQuery] = useState('')
  const [mode, setModeState] = useState<GlobalSearchMode>(() =>
    normalizeGlobalSearchModePreference(readStorageJson(GLOBAL_SEARCH_MODE_KEY)))
  const [indexOverview, setIndexOverview] = useState<SearchIndexOverview | null>(null)
  const [rebuildingIndex, setRebuildingIndex] = useState(false)
  const [indexRevision, setIndexRevision] = useState(0)
  const [searchRevision, setSearchRevision] = useState(0)
  const indexStatusRef = useRef('')
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readStringList(RECENT_GLOBAL_SEARCHES_KEY))
  const [savedSearches, setSavedSearches] = useState<SavedGlobalSearch[]>(() => readSavedSearches())
  const [searchState, setSearchState] = useState<{
    keyword: string
    mode: GlobalSearchMode
    result: GlobalSearchResponse | null
    loading: boolean
  }>({ keyword: '', mode: 'auto', result: null, loading: false })
  const onErrorRef = useRef(onError)
  const keyword = enabled ? query.trim() : ''
  const result = keyword && searchState.keyword === keyword && searchState.mode === mode ? searchState.result : null
  const loading = Boolean(keyword) && searchState.keyword === keyword && searchState.mode === mode && searchState.loading

  useEffect(() => {
    onErrorRef.current = onError
  }, [onError])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let retryDelay = 5_000
    let timer: number | undefined
    const schedule = (delay: number) => {
      if (!cancelled) timer = window.setTimeout(refresh, delay)
    }
    const refresh = () => {
      if (document.hidden) {
        document.addEventListener('visibilitychange', refresh, { once: true })
        return
      }
      backend.loadSearchIndexStatus()
        .then((payload) => {
          if (cancelled) return
          retryDelay = 5_000
          const next = normalizeIndexOverview(payload)
          const becameReady = Boolean(indexStatusRef.current) && indexStatusRef.current !== 'ready' && next.status === 'ready'
          indexStatusRef.current = next.status
          setIndexOverview(next)
          if (becameReady) setSearchRevision((current) => current + 1)
          if (next.status !== 'ready' || next.pendingCount > 0) {
            const delay = next.status === 'indexing' || next.pendingCount > 0 ? 2_000 : 10_000
            schedule(delay)
          }
        })
        // 中文注释：索引状态是最终一致投影，短暂失败后继续低频探测，避免界面永久停在旧状态。
        .catch(() => {
          schedule(retryDelay)
          retryDelay = Math.min(60_000, retryDelay * 2)
        })
    }
    refresh()
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', refresh)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [backend, enabled, indexRevision])

  useEffect(() => {
    if (!keyword) return

    const controller = new AbortController()
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setSearchState({ keyword, mode, result: null, loading: true })
      backend.globalSearch(keyword, 8, mode, { signal: controller.signal })
        .then((next) => {
          if (!cancelled) {
            rememberRecentSearch(keyword, setRecentSearches)
            setSearchState({ keyword, mode, result: next, loading: false })
            if (next.retrieval?.index) {
              setIndexOverview((current) => current ? normalizeIndexOverview({ ...current, ...next.retrieval?.index }) : current)
            }
          }
        })
        .catch((error) => {
          if (cancelled) return
          setSearchState({ keyword, mode, result: null, loading: false })
          onErrorRef.current(error)
        })
    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      // 输入变化和关闭搜索都撤回请求，避免废弃查询继续占用服务端推理。
      controller.abort()
    }
  }, [backend, keyword, mode, indexRevision, searchRevision])

  const setMode = (next: GlobalSearchMode) => {
    const normalized = normalizeGlobalSearchModePreference(next)
    writeStorageJson(GLOBAL_SEARCH_MODE_KEY, normalized)
    setModeState(normalized)
  }

  const rebuildIndex = async () => {
    if (rebuildingIndex) return false
    setRebuildingIndex(true)
    try {
      const result = await backend.rebuildSearchIndex()
      indexStatusRef.current = result.index.status
      setIndexOverview(normalizeIndexOverview(result.index))
      if (result.started) setIndexRevision((current) => current + 1)
      return result.started
    } catch (error) {
      onErrorRef.current(error)
      return false
    } finally {
      setRebuildingIndex(false)
    }
  }

  const saveCurrentSearch = (name?: string) => {
    const keyword = query.trim()
    if (!keyword) return
    const now = new Date().toISOString()
    setSavedSearches((current) => {
      const next = [
        {
          id: existingSavedSearchId(current, keyword) ?? searchStorageId(),
          name: (name || keyword).trim().slice(0, 48) || keyword,
          query: keyword,
          createdAt: now,
        },
        ...current.filter((item) => item.query !== keyword),
      ].slice(0, MAX_SAVED_SEARCHES)
      writeStorageJson(SAVED_GLOBAL_SEARCHES_KEY, next)
      return next
    })
  }

  const removeSavedSearch = (id: string) => {
    setSavedSearches((current) => {
      const next = current.filter((item) => item.id !== id)
      writeStorageJson(SAVED_GLOBAL_SEARCHES_KEY, next)
      return next
    })
  }

  return {
    loading,
    mode,
    query,
    result,
    indexOverview,
    rebuildingIndex,
    recentSearches,
    savedSearches,
    setQuery,
    setMode,
    rebuildIndex,
    saveCurrentSearch,
    removeSavedSearch,
  }
}

export function normalizeGlobalSearchModePreference(value: unknown): GlobalSearchMode {
  return value === 'lexical' || value === 'semantic' || value === 'hybrid' ? value : 'auto'
}

function readStringList(key: string) {
  return normalizeRecentSearches(readStorageJson(key))
}

export function normalizeRecentSearches(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.map(storageText).map((item) => item.trim()).filter(Boolean).slice(0, MAX_RECENT_SEARCHES)
}

function readSavedSearches() {
  return normalizeSavedSearches(readStorageJson(SAVED_GLOBAL_SEARCHES_KEY))
}

export function normalizeSavedSearches(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.map(normalizeSavedSearch).filter(Boolean).slice(0, MAX_SAVED_SEARCHES) as SavedGlobalSearch[]
}

function normalizeSavedSearch(value: unknown): SavedGlobalSearch | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const item = value as Record<string, unknown>
  const query = storageText(item.query).trim()
  if (!query) return null
  return {
    id: storageText(item.id).trim() || searchStorageId(),
    name: storageText(item.name).trim().slice(0, 48) || query,
    query,
    createdAt: storageText(item.createdAt).trim() || new Date().toISOString(),
  }
}

function rememberRecentSearch(keyword: string, setRecentSearches: (updater: (current: string[]) => string[]) => void) {
  setRecentSearches((current) => {
    const next = [keyword, ...current.filter((item) => item !== keyword)].slice(0, MAX_RECENT_SEARCHES)
    writeStorageJson(RECENT_GLOBAL_SEARCHES_KEY, next)
    return next
  })
}

function existingSavedSearchId(items: SavedGlobalSearch[], query: string) {
  return items.find((item) => item.query === query)?.id ?? null
}

function readStorageJson(key: string): unknown {
  if (typeof window === 'undefined') return null
  try {
    return JSON.parse(window.localStorage.getItem(key) || 'null') as unknown
  } catch {
    return null
  }
}

function writeStorageJson(key: string, value: unknown) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 中文注释：本地存储不可用时不阻断搜索，仅放弃最近/保存条件持久化。
  }
}

function searchStorageId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function storageText(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : ''
}
