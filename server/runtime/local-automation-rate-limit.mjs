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
  const safeLimit = Math.max(1, Math.trunc(Number(limit) || DEFAULT_LIMIT))
  const safeWindowMs = Math.max(1_000, Math.trunc(Number(windowMs) || DEFAULT_WINDOW_MS))
  const safeMaxBuckets = Math.max(64, Math.trunc(Number(maxBuckets) || DEFAULT_MAX_BUCKETS))
  const buckets = new Map()
  let lastPrunedAt = 0

  function prune(now) {
    if (now - lastPrunedAt < safeWindowMs && buckets.size <= safeMaxBuckets) return
    lastPrunedAt = now
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now || buckets.size > safeMaxBuckets) buckets.delete(key)
    }
  }

  return {
    check(command, clientKey, at = clock()) {
      if (!LOCAL_AUTOMATION_PUBLIC_AGENT_COMMANDS.has(`${command ?? ''}`)) return
      const now = normalizedNow(at, clock)
      prune(now)
      const key = `${command}:${`${clientKey ?? 'unknown'}`.slice(0, 300)}`
      const existing = buckets.get(key)
      const bucket = !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + safeWindowMs }
        : existing
      if (bucket.count >= safeLimit) throw rateLimitError()
      bucket.count += 1
      buckets.set(key, bucket)
    },
    size() {
      return buckets.size
    },
  }
}
