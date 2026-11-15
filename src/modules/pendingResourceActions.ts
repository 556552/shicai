type Listener = () => void
const pending = new Map<string, Set<string>>()
const listeners = new Map<string, Set<Listener>>()

export function resourceActionPending(scope: string, key: string) {
  return pending.get(scope)?.has(key) ?? false
}

export function subscribeResourceAction(key: string, listener: Listener) {
  const subscribers = listeners.get(key) ?? new Set<Listener>()
  subscribers.add(listener)
  listeners.set(key, subscribers)
  return () => {
    subscribers.delete(listener)
    if (!subscribers.size) listeners.delete(key)
  }
}

function notify(key: string) { listeners.get(key)?.forEach((listener) => listener()) }

/** 同一数据集的同一条目只接纳一个写操作；其他条目与页面继续可用。 */
export async function runResourceAction(scope: string, key: string, action: () => Promise<boolean>) {
  if (resourceActionPending(scope, key)) return false
  const keys = pending.get(scope) ?? new Set<string>()
  keys.add(key)
  pending.set(scope, keys)
  notify(key)
  try {
    return await action()
  } finally {
    keys.delete(key)
    if (!keys.size) pending.delete(scope)
    notify(key)
  }
}