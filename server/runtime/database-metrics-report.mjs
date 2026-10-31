const COUNTERS = ['acquireCount', 'acquireErrorCount', 'acquireTimeoutCount', 'queryCount', 'queryErrorCount', 'queryTimeoutCount']
const DURATIONS = ['acquireMs', 'queryMs']
const ERRORS = ['acquireErrorCount', 'acquireTimeoutCount', 'queryErrorCount', 'queryTimeoutCount']

// 只保存计数与耗时白名单；旧日志、未采样请求和损坏条目不能被当成零耗时样本。
export function normalizeDatabaseMetrics(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (typeof value.requestId !== 'string' || !/^[A-Za-z0-9._:-]{8,80}$/.test(value.requestId)) return null
  if (!Number.isFinite(value.sampleRate) || value.sampleRate <= 0 || value.sampleRate > 1) return null
  if (COUNTERS.some((key) => !Number.isSafeInteger(value[key]) || value[key] < 0)) return null
  if (DURATIONS.some((key) => !Number.isFinite(value[key]) || value[key] < 0 || value[key] > Number.MAX_SAFE_INTEGER)) return null
  if (value.acquireTimeoutCount > value.acquireErrorCount || value.acquireErrorCount > value.acquireCount
    || value.queryTimeoutCount > value.queryErrorCount || value.queryErrorCount > value.queryCount) return null
  return {
    requestId: value.requestId,
    sampleRate: value.sampleRate,
    ...Object.fromEntries([...COUNTERS, ...DURATIONS].map((key) => [key, value[key]])),
  }
}

function percentile(values) {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.ceil(sorted.length * 0.95) - 1]
}

function summary(samples) {
  return {
    sampleCount: samples.length,
    acquireP95Ms: percentile(samples.map(({ database }) => database.acquireMs)),
    queryCountP95: percentile(samples.map(({ database }) => database.queryCount)),
    queryP95Ms: percentile(samples.map(({ database }) => database.queryMs)),
    ...Object.fromEntries(ERRORS.map((key) => [key, samples.reduce((total, { database }) => total + database[key], 0)])),
  }
}

export function summarizeDatabaseMetrics(entries) {
  const samples = entries.flatMap((entry) => {
    const database = normalizeDatabaseMetrics(entry.database)
    return entry.event === 'command' && database && typeof entry.command === 'string' && /^[A-Za-z0-9._:-]{1,80}$/.test(entry.command)
      ? [{ ...entry, database }] : []
  })
  const groups = new Map()
  for (const sample of samples) {
    const values = groups.get(sample.command) ?? []
    values.push(sample)
    groups.set(sample.command, values)
  }
  const byCommand = [...groups].map(([command, values]) => ({ command, ...summary(values) }))
    .sort((left, right) => (right.acquireP95Ms + right.queryP95Ms) - (left.acquireP95Ms + left.queryP95Ms)
      || right.queryCountP95 - left.queryCountP95 || left.command.localeCompare(right.command))
    .slice(0, 12)
  // 仅列采样请求中最慢的十项，不把并行 SQL 的累计耗时误当作请求墙钟时间。
  const slowRequests = samples.filter((sample) => Number.isFinite(sample.durationMs) && sample.durationMs >= 0)
    .sort((left, right) => right.durationMs - left.durationMs || `${right.time}`.localeCompare(`${left.time}`))
    .slice(0, 10)
    .map(({ command, database, durationMs, outcome, time }) => ({
      command,
      requestId: database.requestId,
      durationMs,
      acquireMs: database.acquireMs,
      queryCount: database.queryCount,
      queryMs: database.queryMs,
      outcome: outcome === 'error' ? 'error' : 'ok',
      time,
    }))
  return { ...summary(samples), byCommand, slowRequests }
}