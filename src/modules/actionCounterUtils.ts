import type { ActionCounterState } from './actionCounterTypes'

export function mergeActionCounterState(current: ActionCounterState | null, incoming: ActionCounterState) {
  if (!current || current.scopeType !== incoming.scopeType || current.scopeKey !== incoming.scopeKey) return incoming
  if (incoming.counterEpoch > current.counterEpoch) return incoming
  if (incoming.counterEpoch < current.counterEpoch) return current
  const config = incoming.configRevision >= current.configRevision ? incoming : current
  return {
    ...config,
    clickCount: Math.max(current.clickCount, incoming.clickCount),
    lastClickedAtMs: Math.max(current.lastClickedAtMs ?? 0, incoming.lastClickedAtMs ?? 0) || null,
    createdAtMs: current.createdAtMs ?? incoming.createdAtMs,
    updatedAtMs: Math.max(current.updatedAtMs ?? 0, incoming.updatedAtMs ?? 0) || null,
  }
}
