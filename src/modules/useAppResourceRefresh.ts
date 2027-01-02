import { useEffect, useRef } from 'react'
import type { ServerInvalidation, ServerResourcePatch } from '../serverEvents'
import { CHANGE_EVENTS_FALLBACK_POLL_MS, createCheckpointFallback, subscribeServerChanges } from '../serverEvents'
import { APP_DATA_CHANGE_RESOURCES } from './useServerChangeRefresh'

export type AppResourceRefreshEntry = {
  groupIds: number[] | null
  name: string
  patches?: ServerResourcePatch[]
  version: number
}

type AppResourceRefreshOptions = {
  debounceMs?: number
  enabled: boolean
  fallbackMs?: number
  onFullRefresh: () => Promise<unknown>
  onResourceRefresh: (
    resources: AppResourceRefreshEntry[],
    isCurrent: (name: string, version: number) => boolean,
  ) => Promise<unknown>
}

function mergeGroupIds(current: number[] | null | undefined, next: number[] | null) {
  if (current === null || next === null) return null
  return [...new Set([...(current ?? []), ...next])]
}

export function mergeAppResourceRefreshEvent(
  pending: Map<string, AppResourceRefreshEntry>,
  latestVersions: Map<string, number>,
  event: ServerInvalidation,
) {
  // 服务实例重启后版本从头计数，旧请求由完整刷新标记拦截。
  if (event.reason === 'restart') {
    latestVersions.clear()
    pending.clear()
    return false
  }
  if (event.resources.some((resource) => resource.name === '*')) return false
  for (const resource of event.resources) {
    const current = pending.get(resource.name)
    const groupIds = resource.scope?.groupIds?.length ? resource.scope.groupIds : null
    latestVersions.set(resource.name, Math.max(resource.version, latestVersions.get(resource.name) ?? 0))
    pending.set(resource.name, {
      groupIds: mergeGroupIds(current?.groupIds, groupIds),
      name: resource.name,
      version: Math.max(resource.version, current?.version ?? 0),
      // 任一完整失效都优先于局部补丁，避免重连快照被随后单条更新缩窄。
      ...(resource.patch && (!current || current.patches?.length)
        ? { patches: [...(current?.patches ?? []), resource.patch] }
        : {}),
    })
  }
  return true
}

export function isAppResourceRefreshCurrent(
  latestVersions: Map<string, number>,
  fullPending: boolean,
  name: string,
  version: number,
) {
  return !fullPending && (latestVersions.get(name) ?? version) <= version
}

export function createVisibleFallbackCoordinator(isVisible: () => boolean, refresh: () => void) {
  let missedFallback = false
  return {
    onTick: () => {
      if (!isVisible()) {
        missedFallback = true
        return
      }
      missedFallback = false
      refresh()
    },
    onVisibilityChange: () => {
      if (!isVisible() || !missedFallback) return
      missedFallback = false
      refresh()
    },
  }
}

export function useAppResourceRefresh({
  debounceMs = 120,
  enabled,
  fallbackMs = CHANGE_EVENTS_FALLBACK_POLL_MS,
  onFullRefresh,
  onResourceRefresh,
}: AppResourceRefreshOptions) {
  const fullRefreshRef = useRef(onFullRefresh)
  const resourceRefreshRef = useRef(onResourceRefresh)
  useEffect(() => {
    fullRefreshRef.current = onFullRefresh
    resourceRefreshRef.current = onResourceRefresh
  }, [onFullRefresh, onResourceRefresh])

  useEffect(() => {
    if (!enabled) return
    const latestVersions = new Map<string, number>()
    const pending = new Map<string, AppResourceRefreshEntry>()
    let disposed = false
    let fullPending = false
    let running = false
    let refreshTimer = 0
    let retryTimer = 0

    const initialDelay = Math.max(1000, debounceMs)
    let retryDelay = initialDelay
    const flush = async () => {
      if (running || disposed) return
      running = true
      try {
        while (!disposed && (fullPending || pending.size)) {
          if (fullPending) {
            fullPending = false
            pending.clear()
            try {
              if (await fullRefreshRef.current() === false) {
                fullPending = true
                break
              }
            } catch {
              // 中文注释：完整刷新失败时保留待办并退避重试，不能等到五分钟轮询才恢复一致性。
              fullPending = true
              break
            }
            retryDelay = initialDelay
            continue
          }
          // 请求期间仍合并同名资源的库范围和补丁。只有未被新事件替换的条目才能出队。
          const resources = [...pending.values()]
          try {
            await resourceRefreshRef.current(
              resources,
              (name, version) => !disposed
                && isAppResourceRefreshCurrent(latestVersions, fullPending, name, version),
            )
            for (const entry of resources) {
              if (pending.get(entry.name) === entry) pending.delete(entry.name)
            }
          } catch {
            // 局部协议不可用、旧服务或临时错误时回到完整快照，优先保证最终一致性。
            fullPending = true
          }
        }
      } finally {
        running = false
        if (!disposed && (fullPending || pending.size) && !retryTimer) {
          retryTimer = window.setTimeout(() => {
            retryTimer = 0
            void flush()
          }, retryDelay)
          retryDelay = Math.min(60_000, retryDelay * 2)
        }
      }
    }

    const schedule = () => {
      if (refreshTimer || disposed) return
      refreshTimer = window.setTimeout(() => {
        refreshTimer = 0
        void flush()
      }, debounceMs)
    }

    const queueFullRefresh = () => {
      fullPending = true
      pending.clear()
      schedule()
    }

    const queueResources = (event: ServerInvalidation) => {
      if (!mergeAppResourceRefreshEvent(pending, latestVersions, event)) {
        queueFullRefresh()
        return
      }
      schedule()
    }

    const unsubscribe = subscribeServerChanges(APP_DATA_CHANGE_RESOURCES, queueResources)
    const fallbackCoordinator = createVisibleFallbackCoordinator(
      () => document.visibilityState === 'visible',
      createCheckpointFallback(queueFullRefresh, fallbackMs * 3),
    )
    const fallbackTimer = fallbackMs > 0
      ? window.setInterval(fallbackCoordinator.onTick, fallbackMs)
      : 0
    if (fallbackMs > 0) document.addEventListener('visibilitychange', fallbackCoordinator.onVisibilityChange)
    return () => {
      disposed = true
      unsubscribe()
      document.removeEventListener('visibilitychange', fallbackCoordinator.onVisibilityChange)
      window.clearTimeout(refreshTimer)
      window.clearTimeout(retryTimer)
      window.clearInterval(fallbackTimer)
    }
  }, [debounceMs, enabled, fallbackMs])
}
