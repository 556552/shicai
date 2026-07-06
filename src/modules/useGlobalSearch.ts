import { useEffect, useRef, useState } from 'react'
import type { GlobalSearchResponse } from './globalSearchTypes'

export type GlobalSearchBackend = {
  globalSearch: (query: string, limit?: number) => Promise<GlobalSearchResponse>
}

export function useGlobalSearch(
  backend: GlobalSearchBackend,
  enabled: boolean,
  onError: (error: unknown) => void,
) {
  const [query, setQuery] = useState('')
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
          if (!cancelled) setSearchState({ keyword, result: next, loading: false })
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

  return { loading, query, result, setQuery }
}
