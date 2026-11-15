import { useCallback, useSyncExternalStore } from 'react'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import { resourceActionPending, subscribeResourceAction } from './pendingResourceActions'

/** 等待状态按条目订阅，列表和详情共用；切换账号或数据集后不沿用旧状态。 */
export function useResourceActionPending(key: string) {
  const subscribe = useCallback((listener: () => void) => {
    const unsubscribe = subscribeResourceAction(key, listener)
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, listener)
    return () => {
      unsubscribe()
      window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, listener)
    }
  }, [key])
  const snapshot = useCallback(() => resourceActionPending(offlineQueueScope(), key), [key])
  return useSyncExternalStore(subscribe, snapshot, () => false)
}