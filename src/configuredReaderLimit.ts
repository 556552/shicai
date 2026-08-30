const MAX_CONFIGURED_READER_LIMIT_MULTIPLIER = 4

/** 构建期预算保持可配置，但误填超大值不能解除运行时安全边界。 */
export function configuredReaderLimit(value: unknown, fallback: number) {
  const safeFallback = Math.max(1, Math.trunc(Number(fallback) || 1))
  const hardMaximum = Math.min(Number.MAX_SAFE_INTEGER, safeFallback * MAX_CONFIGURED_READER_LIMIT_MULTIPLIER)
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return safeFallback
  return Math.min(hardMaximum, Math.max(1, Math.trunc(parsed)))
}
