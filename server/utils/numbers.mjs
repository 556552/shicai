export function readNumberEnv(name, fallback, options = {}) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback

  const value = Number(raw)
  const min = options.min ?? Number.NEGATIVE_INFINITY
  const max = options.max ?? Number.POSITIVE_INFINITY
  const normalized = options.integer ? Math.trunc(value) : value
  if (!Number.isFinite(value) || normalized < min || normalized > max) {
    console.warn(`[config] ${name}=${raw} 无效，已使用默认值 ${fallback}`)
    return fallback
  }
  return normalized
}

export function safeNumber(value) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

export function safeOptionalNumber(value) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
  } catch {
    return undefined
  }
}

export function pageLimit(value, fallback, max) {
  const limit = Math.trunc(safeNumber(value) ?? NaN)
  if (!Number.isFinite(limit) || limit <= 0) return fallback
  return Math.min(max, limit)
}

export function pageOffset(value) {
  const offset = Math.trunc(safeNumber(value) ?? NaN)
  return Number.isFinite(offset) && offset > 0 ? offset : 0
}

export function numberOrZero(value) {
  const number = safeNumber(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

export function boundedPositiveInteger(value, fallback, max) {
  const number = safeNumber(value)
  const safeFallback = Math.min(max, Math.max(1, Math.floor(safeNumber(fallback) ?? 1)))
  if (!Number.isFinite(number)) return safeFallback
  return Math.min(max, Math.max(1, Math.floor(number)))
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)}GB`
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)}MB`
  if (value >= 1024) return `${(value / 1024).toFixed(1)}KB`
  return `${value}B`
}
