import { useEffect, useRef } from 'react'
import {
  CHANGE_EVENTS_FALLBACK_POLL_MS,
  setServerEventsEnabled,
  subscribeServerChanges,
} from '../serverEvents'

export const APP_DATA_CHANGE_RESOURCES = [
  'history',
  'materials',
  'memory',
  'quotes',
  'quote-usage',
  'random-stats',
  'settings',
  'smart-views',
  'tags',
] as const
export const IMPORT_CHANGE_RESOURCES = ['imports'] as const
export const OPS_CHANGE_RESOURCES = ['backups', 'operations'] as const

type ServerChangeRefreshOptions = {
  debounceMs?: number
  enabled: boolean
  fallbackMs?: number
  onRefresh: () => void | Promise<unknown>
  resources: readonly string[]
}

export function useServerEventsEnabled(enabled: boolean) {
  useEffect(() => {
    setServerEventsEnabled(enabled)
    return () => {
      if (enabled) setServerEventsEnabled(false)
    }
  }, [enabled])
}

export function useServerChangeRefresh({
  debounceMs = 100,
  enabled,
  fallbackMs = CHANGE_EVENTS_FALLBACK_POLL_MS,
  onRefresh,
  resources,
}: ServerChangeRefreshOptions) {
  const refreshRef = useRef(onRefresh)
  useEffect(() => {
    refreshRef.current = onRefresh
  }, [onRefresh])
  useEffect(() => {
    if (!enabled) return
    let refreshTimer = 0
    const refresh = () => {
      if (refreshTimer) return
      refreshTimer = window.setTimeout(() => {
        refreshTimer = 0
        void refreshRef.current()
      }, debounceMs)
    }
    const unsubscribe = subscribeServerChanges(resources, refresh)
    const fallbackTimer = fallbackMs > 0 ? window.setInterval(refresh, fallbackMs) : 0
    return () => {
      unsubscribe()
      window.clearTimeout(refreshTimer)
      window.clearInterval(fallbackTimer)
    }
  }, [debounceMs, enabled, fallbackMs, resources])
}
