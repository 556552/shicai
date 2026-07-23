import { useEffect, useRef, useState } from 'react'
import type { GlobalSearchResponse, SavedGlobalSearch } from './globalSearchTypes'

export type GlobalSearchBackend = {
  globalSearch: (query: string, limit?: number) => Promise<GlobalSearchResponse>
}

const RECENT_GLOBAL_SEARCHES_KEY = 'random-token-studio:global-search:recent'
const SAVED_GLOBAL_SEARCHES_KEY = 'random-token-studio:global-search:saved'
const MAX_RECENT_SEARCHES = 8
const MAX_SAVED_SEARCHES = 16

export function useGlobalSearch(
  backend: GlobalSearchBackend,
  enabled: boolean,
  onError: (error: unknown) => void,
) {
  const [query, setQuery] = useState('')
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readStringList(RECENT_GLOBAL_SEARCHES_KEY))
  const [savedSearches, setSavedSearches] = useState<SavedGlobalSearch[]>(() => readSavedSearches())
  const [searchState, setSearchState] = useState<{
    keyword: string
    result: GlobalSearchResponse | null
    loading: boolean
  }>({ keyword: '', result: null, loading: false })
  const onErrorRef = useRef(onError)
  const keyword = enabled ? query.trim() : ''
  const result = keyword && searchState.keyword === keyword ? searchState.result : null
  const loading = Boolean(keyword) && searchState.keyword === keyword && searchState.loading

  useEffect(() => {
    onErrorRef.current = onError
  }, [onError])

  useEffect(() => {
    if (!keyword) return

    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setSearchState({ keyword, result: null, loading: true })
      backend.globalSearch(keyword, 8)
        .then((next) => {
          if (!cancelled) {
            rememberRecentSearch(keyword, setRecentSearches)
            setSearchState({ keyword, result: next, loading: false })
          }
        })
        .catch((error) => {
          if (cancelled) return
          setSearchState({ keyword, result: null, loading: false })
          onErrorRef.current(error)
        })
    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [backend, keyword])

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
    query,
    result,
    recentSearches,
    savedSearches,
    setQuery,
    saveCurrentSearch,
    removeSavedSearch,
  }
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
