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
    let running = false
    let pending = false
    let disposed = false
    const refresh = () => {
      if (disposed) return
      pending = true
      if (refreshTimer || running) return
      // 定时器只调度；刷新统一在异步函数内处理异常与排队状态。
      refreshTimer = window.setTimeout(() => { void runRefresh() }, debounceMs)
    }
    const runRefresh = async () => {
      refreshTimer = 0
      pending = false
      running = true
      try {
        await refreshRef.current()
      } catch {
        // 调用方负责展示错误；失败也释放槽位，让后续事件或兜底轮询继续恢复。
      } finally {
        running = false
        // 慢请求期间只记录一次待刷新，避免持续事件把网络与数据库队列塞满。
        if (pending && !disposed) refresh()
      }
    }
    const unsubscribe = subscribeServerChanges(resources, refresh)
    const refreshVisible = () => { if (!document.hidden) refresh() }
    const fallbackTimer = fallbackMs > 0 ? window.setInterval(refreshVisible, fallbackMs) : 0
    if (fallbackTimer) document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      disposed = true
      pending = false
      unsubscribe()
      window.clearTimeout(refreshTimer)
      if (fallbackTimer) document.removeEventListener('visibilitychange', refreshVisible)
      window.clearInterval(fallbackTimer)
    }
  }, [debounceMs, enabled, fallbackMs, resources])
}
