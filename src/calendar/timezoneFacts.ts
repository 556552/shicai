import { NS_PER_MILLISECOND, NS_PER_SECOND } from './civil'
import { calendarError } from './errors'
import type { EpochNanoseconds, InstantRange, TimezoneTransitionFact } from './types'

const DAY_MS = 24 * 60 * 60 * 1000
const DEFAULT_START_MS = Date.UTC(1899, 0, 1)
const DEFAULT_END_MS = Date.UTC(2102, 0, 1)
const formatterCache = new Map<string, Intl.DateTimeFormat>()
const zoneValidityCache = new Map<string, boolean>()
const candidateCache = new Map<string, number[]>()
const transitionCache = new Map<string, TimezoneTransitionFact[]>()

function formatter(zoneId: string) {
  let value = formatterCache.get(zoneId)
  if (!value) {
    value = new Intl.DateTimeFormat('en-CA-u-ca-iso8601-nu-latn', {
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
      minute: '2-digit',
      month: '2-digit',
      second: '2-digit',
      timeZone: zoneId,
      year: 'numeric',
    })
    cacheBounded(formatterCache, zoneId, value)
  }
  return value
}

function rangeMilliseconds(range?: InstantRange) {
  if (!range) return { start: DEFAULT_START_MS, end: DEFAULT_END_MS }
  const start = Number(range.start / NS_PER_MILLISECOND)
  const end = Number(range.end / NS_PER_MILLISECOND)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw calendarError('DATA_PACK_INVALID', '时区事实查询范围无效。', {}, false)
  }
  return { start, end }
}

export function intlTimeZoneExists(zoneId: string) {
  const normalized = `${zoneId ?? ''}`.trim()
  if (!normalized) return false
  const cached = zoneValidityCache.get(normalized)
  if (cached !== undefined) return cached
  let valid = false
  try {
    formatter(normalized).format(0)
    valid = true
  } catch {
    formatterCache.delete(normalized)
  }
  cacheBounded(zoneValidityCache, normalized, valid)
  return valid
}

export function intlTimeZones() {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  return [...new Set(['UTC', ...zones])]
}

export function intlTimeZoneOffsetSeconds(zoneId: string, instant: EpochNanoseconds) {
  if (!intlTimeZoneExists(zoneId)) throw calendarError('UNKNOWN_TIME_ZONE', `未知时区：${zoneId}`, { zoneId })
  // 负纪元的小数秒必须向下取整；向零截断会给历史时间凭空增加一秒时差。
  const second = instant / NS_PER_SECOND - (instant < 0n && instant % NS_PER_SECOND !== 0n ? 1n : 0n)
  const milliseconds = Number(second) * 1000
  const parts = Object.fromEntries(
    formatter(zoneId).formatToParts(new Date(milliseconds))
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  )
  const localAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  const offset = (localAsUtc - milliseconds) / 1000
  if (!Number.isInteger(offset)) {
    throw calendarError('DATA_PACK_INVALID', `时区 ${zoneId} 的偏移量无效。`, { zoneId }, false)
  }
  return offset
}

export function intlTimeZoneOffsetCandidates(zoneId: string, range?: InstantRange) {
  const requested = rangeMilliseconds(range)
  // 候选缓存按整天共用，采样范围也取整；复用跳变定位，不能用每月抽样漏掉短期偏移。
  const start = Math.floor(requested.start / DAY_MS) * DAY_MS
  const end = Math.ceil(requested.end / DAY_MS) * DAY_MS
  const cacheKey = `${zoneId}:${start}:${end}`
  const cached = candidateCache.get(cacheKey)
  if (cached) return cached
  const offsets = new Set([offsetAtMilliseconds(zoneId, start), offsetAtMilliseconds(zoneId, end - 1)])
  for (const transition of intlTimeZoneTransitions(zoneId, {
    start: BigInt(start) * NS_PER_MILLISECOND, end: BigInt(end) * NS_PER_MILLISECOND,
  })) {
    offsets.add(transition.offsetBeforeSeconds)
    offsets.add(transition.offsetAfterSeconds)
  }
  const result = [...offsets].sort((left, right) => left - right)
  cacheBounded(candidateCache, cacheKey, result)
  return result
}

export function intlTimeZoneTransitions(zoneId: string, range?: InstantRange) {
  const { start, end } = rangeMilliseconds(range)
  const cacheKey = `${zoneId}:${Math.floor(start / 1000)}:${Math.ceil(end / 1000)}`
  const cached = transitionCache.get(cacheKey)
  if (cached) return cached
  const transitions: TimezoneTransitionFact[] = []
  // 例如巴西 2000 年 10 月部分地区仅间隔 167 小时就撤回夏令时。
  const step = end - start <= 8 * DAY_MS ? 3 * 60 * 60 * 1000 : 6 * DAY_MS
  let previousInstant = start
  let previousOffset = offsetAtMilliseconds(zoneId, previousInstant)
  for (let cursor = Math.min(end, start + step); cursor <= end; cursor = Math.min(end, cursor + step)) {
    const nextOffset = offsetAtMilliseconds(zoneId, cursor)
    if (nextOffset !== previousOffset) {
      const transitionMs = findOffsetTransition(zoneId, previousInstant, cursor, previousOffset)
      transitions.push({
        instant: BigInt(transitionMs) * NS_PER_MILLISECOND,
        offsetBeforeSeconds: previousOffset,
        offsetAfterSeconds: offsetAtMilliseconds(zoneId, transitionMs),
      })
    }
    if (cursor === end) break
    previousInstant = cursor
    previousOffset = nextOffset
  }
  cacheBounded(transitionCache, cacheKey, transitions)
  return transitions
}

function offsetAtMilliseconds(zoneId: string, milliseconds: number) {
  return intlTimeZoneOffsetSeconds(zoneId, BigInt(Math.trunc(milliseconds)) * NS_PER_MILLISECOND)
}

function findOffsetTransition(zoneId: string, lower: number, upper: number, offsetBefore: number) {
  let low = Math.floor(lower / 1000) * 1000
  let high = Math.ceil(upper / 1000) * 1000
  while (high - low > 1000) {
    const middle = Math.floor((low + high) / 2000) * 1000
    if (offsetAtMilliseconds(zoneId, middle) === offsetBefore) low = middle
    else high = middle
  }
  return high
}

function cacheBounded<T>(cache: Map<string, T>, key: string, value: T) {
  if (cache.size >= 80) cache.delete(cache.keys().next().value ?? '')
  cache.set(key, value)
}
