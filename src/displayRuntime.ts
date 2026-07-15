import {
  DISPLAY_ALGORITHM_VERSION,
  normalizeDisplayConfig,
  type DisplayInput,
  type DisplayItem,
} from './displayEngine'

export type DisplayWorkerResponse = {
  jobId: number
  start: number
  items: DisplayItem[]
  done: boolean
  error?: string
}

const DISPLAY_KINDS = new Set(['plain', 'structured', 'table', 'longText', 'media', 'mixed', 'code', 'missing'])
const DISPLAY_MODES = new Set(['card', 'list', 'table', 'raw', 'reader'])

export function displayCacheKey(input: unknown) {
  const text = cacheText(safeRecordValue(input, 'text'))
  const config = safeNormalizedConfig(safeRecordValue(input, 'config'))
  return fingerprint([
    DISPLAY_ALGORITHM_VERSION,
    cacheText(safeRecordValue(input, 'id')),
    cacheText(safeRecordValue(input, 'index')),
    cacheText(safeRecordValue(input, 'title')),
    text,
    cacheText(safeRecordValue(input, 'itemType')),
    cacheText(safeRecordValue(input, 'assetCount')),
    safeRecordValue(input, 'missing') ? '1' : '0',
    JSON.stringify(config),
  ])
}

export function displayInputsCacheKey(inputs: unknown) {
  if (!Array.isArray(inputs)) return `${DISPLAY_ALGORITHM_VERSION}:0`
  return `${inputs.length}:${fingerprint(inputs.map(displayCacheKey))}`
}

export function normalizeDisplayWorkerResponse(
  value: unknown,
  expectedJobId: number,
  total: number,
): DisplayWorkerResponse | null {
  if (!isRecord(value)) return null
  const jobId = finiteInteger(safeRecordValue(value, 'jobId'))
  const start = finiteInteger(safeRecordValue(value, 'start'))
  const safeTotal = Math.max(0, Math.floor(finiteNumber(total) ?? 0))
  if (jobId !== expectedJobId || start === null || start < 0 || start > safeTotal) return null

  const error = cacheText(safeRecordValue(value, 'error')).slice(0, 500)
  if (error) return { jobId, start, items: [], done: true, error }
  const items = safeRecordValue(value, 'items')
  if (!Array.isArray(items) || items.length > safeTotal - start || !items.every(isDisplayItem)) return null

  return {
    jobId,
    start,
    items,
    done: safeRecordValue(value, 'done') === true,
  }
}

export function displayWorkerTimeoutMs(inputs: unknown) {
  if (!Array.isArray(inputs)) return 4000
  let textChars = 0
  for (const input of inputs) {
    const text = safeRecordValue(input, 'text')
    if (typeof text === 'string') textChars = Math.min(10000000, textChars + text.length)
  }
  const workloadDelay = inputs.length * 5 + Math.ceil(textChars / 2000)
  return 4000 + Math.min(16000, workloadDelay)
}

export function buildVirtualOffsets(
  total: number,
  estimatedRowHeight: number,
  measuredHeights: ReadonlyMap<number, number>,
) {
  const safeTotal = Math.max(0, Math.floor(finiteNumber(total) ?? 0))
  const safeEstimate = Math.max(1, finiteNumber(estimatedRowHeight) ?? 1)
  const offsets = new Array<number>(safeTotal + 1)
  offsets[0] = 0
  for (let index = 0; index < safeTotal; index += 1) {
    const measured = finiteNumber(safeMeasuredHeight(measuredHeights, index))
    offsets[index + 1] = offsets[index] + (measured && measured > 0 ? measured : safeEstimate)
  }
  return offsets
}

export function findVirtualIndex(offsets: number[], position: number) {
  if (!Array.isArray(offsets) || offsets.length <= 1) return 0
  const safePosition = Math.max(0, finiteNumber(position) ?? 0)
  let low = 0
  let high = offsets.length - 1
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if ((finiteNumber(offsets[mid]) ?? 0) <= safePosition) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return Math.max(0, Math.min(offsets.length - 2, low - 1))
}

function safeNormalizedConfig(value: unknown) {
  try {
    return normalizeDisplayConfig(value as DisplayInput['config'])
  } catch {
    return normalizeDisplayConfig()
  }
}

function fingerprint(parts: string[]) {
  let first = 0x811c9dc5
  let second = 0x9e3779b9
  for (const part of parts) {
    for (let index = 0; index < part.length; index += 1) {
      const code = part.charCodeAt(index)
      first = Math.imul(first ^ code, 0x01000193)
      second = Math.imul(second ^ code, 0x85ebca6b)
    }
    first = Math.imul(first ^ 0xff, 0x01000193)
    second = Math.imul(second ^ 0xff, 0x85ebca6b)
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`
}

function isDisplayItem(value: unknown): value is DisplayItem {
  if (!isRecord(value)) return false
  const quality = safeRecordValue(value, 'quality')
  return typeof safeRecordValue(value, 'id') === 'string' &&
    finiteInteger(safeRecordValue(value, 'index')) !== null &&
    DISPLAY_KINDS.has(cacheText(safeRecordValue(value, 'kind'))) &&
    DISPLAY_MODES.has(cacheText(safeRecordValue(value, 'preferredMode'))) &&
    typeof safeRecordValue(value, 'rawText') === 'string' &&
    Array.isArray(safeRecordValue(value, 'fields')) &&
    Array.isArray(safeRecordValue(value, 'riskFlags')) &&
    isRecord(quality) &&
    finiteNumber(safeRecordValue(quality, 'score')) !== null
}

function finiteInteger(value: unknown) {
  const number = finiteNumber(value)
  return number !== null && Number.isInteger(number) ? number : null
}

function safeMeasuredHeight(measuredHeights: unknown, index: number) {
  if (!measuredHeights || typeof measuredHeights !== 'object') return undefined
  const getter = safeRecordValue(measuredHeights, 'get')
  if (typeof getter !== 'function') return undefined
  try {
    return getter.call(measuredHeights, index)
  } catch {
    return undefined
  }
}

function finiteNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function cacheText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  return ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function safeRecordValue<T = unknown>(value: unknown, key: string): T | undefined {
  if (!isRecord(value)) return undefined
  try {
    return value[key] as T | undefined
  } catch {
    return undefined
  }
}
