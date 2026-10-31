export const LOCAL_AUTOMATION_PUBLIC_AGENT_COMMANDS = new Set([
  'claim_local_automation_pairing',
  'agent_heartbeat_local_automation_device',
  'agent_claim_local_automation_job',
  'agent_report_local_automation_job',
])

const DEFAULT_WINDOW_MS = 60 * 1_000
const DEFAULT_LIMIT = 120
const DEFAULT_MAX_BUCKETS = 4_000

function rateLimitError() {
  const error = new Error('本机自动化连接请求过于频繁，请稍后重试')
  error.code = 'LOCAL_AUTOMATION_RATE_LIMITED'
  error.statusCode = 429
  return error
}

function normalizedNow(value, fallback) {
  const now = Number(value)
  return Number.isFinite(now) && now >= 0 ? now : fallback()
}

// Pairing and agent endpoints deliberately have no browser access session. Keep
// their limiter small and independent so regular user traffic cannot evict it.
export function createLocalAutomationPublicAgentRateLimiter({
  limit = DEFAULT_LIMIT,
  windowMs = DEFAULT_WINDOW_MS,
  maxBuckets = DEFAULT_MAX_BUCKETS,
  clock = Date.now,
} = {}) {
  const finiteLimit = (value, minimum, fallback) => Number.isFinite(Number(value)) && Number(value) > 0
    ? Math.max(minimum, Math.trunc(Number(value))) : fallback
  const safeLimit = finiteLimit(limit, 1, DEFAULT_LIMIT)
  const safeWindowMs = finiteLimit(windowMs, 1_000, DEFAULT_WINDOW_MS)
  const safeMaxBuckets = finiteLimit(maxBuckets, 64, DEFAULT_MAX_BUCKETS)
  const buckets = new Map()
  let nextPruneAt = Infinity

  function prune(now) {
    if (now < nextPruneAt) return
    nextPruneAt = Infinity
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key)
      else nextPruneAt = Math.min(nextPruneAt, bucket.resetAt)
    }
  }

  return {
    check(command, clientKey, at = clock()) {
      if (!LOCAL_AUTOMATION_PUBLIC_AGENT_COMMANDS.has(`${command ?? ''}`)) return
      const now = normalizedNow(at, clock)
      prune(now)
      const key = `${command}:${`${clientKey ?? 'unknown'}`.slice(0, 300)}`
      const existing = buckets.get(key)
      // 容量满时不能淘汰仍有效的计数，否则切换客户端键即可重置限流。
      if (!existing && buckets.size >= safeMaxBuckets) throw rateLimitError()
      const bucket = !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + safeWindowMs }
        : existing
      if (bucket.count >= safeLimit) throw rateLimitError()
      bucket.count += 1
      buckets.set(key, bucket)
      nextPruneAt = Math.min(nextPruneAt, bucket.resetAt)
    },
    size() {
      return buckets.size
    },
  }
}
