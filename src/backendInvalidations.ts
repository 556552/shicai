export type BackendInvalidationPayload = {
  command?: string
  eventId?: number
  occurredAt?: string
  resources?: unknown
  sourceClientId?: string
}

type BackendInvalidationListener = (payload: BackendInvalidationPayload) => void

const listeners = new Set<BackendInvalidationListener>()

export function publishBackendInvalidation(payload: BackendInvalidationPayload) {
  for (const listener of [...listeners]) {
    try {
      listener(payload)
    } catch (error) {
      // 写响应的局部刷新不能被某一个页面订阅者中断。
      console.error('[backend-invalidations] listener failed', error)
    }
  }
}

export function subscribeBackendInvalidations(listener: BackendInvalidationListener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
