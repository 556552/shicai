/** 固定窗口失败记录：容量满时拒绝新来源，不淘汰仍有效的锁定状态。 */
export function createAccessFailureStore({ maxSources, windowMs, maxFailures, now = () => Date.now(), schedule = true }) {
  const entries = new Map()
  let nextExpiry = Infinity
  const prune = () => {
    const time = now()
    if (time < nextExpiry) return
    nextExpiry = Infinity
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= time) entries.delete(key)
      else nextExpiry = Math.min(nextExpiry, entry.expiresAt)
    }
  }
  // 无请求的长驻进程也会回收旧来源；单次扫描受 maxSources 严格约束。
  const timer = schedule ? setInterval(prune, Math.min(windowMs, 60_000)) : null
  timer?.unref()
  return {
    info(key) {
      prune()
      const current = entries.get(key)
      if (current) return { key, ...current }
      if (entries.size >= maxSources) return { key, count: maxFailures, expiresAt: nextExpiry, saturated: true }
      return { key, count: 0, expiresAt: now() + windowMs }
    },
    record(info) {
      if (info.saturated) return
      entries.set(info.key, { count: info.count + 1, expiresAt: info.expiresAt })
      nextExpiry = Math.min(nextExpiry, info.expiresAt)
    },
    delete(key) {
      // 删除最早来源后，下次查询/定时回收重算到期时间，避免饱和重试指向已删除窗口。
      const current = entries.get(key)
      if (entries.delete(key) && current.expiresAt === nextExpiry) nextExpiry = -Infinity
    },
    entries() { prune(); return entries.entries() },
    get size() { prune(); return entries.size },
    close() { if (timer) clearInterval(timer) },
  }
}