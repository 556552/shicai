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
  listeners.forEach((listener) => listener(payload))
}

export function subscribeBackendInvalidations(listener: BackendInvalidationListener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
