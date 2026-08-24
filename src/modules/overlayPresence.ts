import { useEffect, useSyncExternalStore } from 'react'

const overlays = new Set<string>()
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function snapshot() {
  return [...overlays].sort().join('|')
}

/** NativeDialog / NativeSheet 自管焦点时，仍要把自己登记进全局 key，手写浮层的 Escape 收口才知道栈上还有弹层。 */
export function useOverlayPresence(id: string, active: boolean) {
  useEffect(() => {
    if (!active) return
    overlays.add(id)
    emit()
    return () => {
      overlays.delete(id)
      emit()
    }
  }, [id, active])
}

export function useOverlayPresenceKey() {
  return useSyncExternalStore(subscribe, snapshot, () => '')
}
