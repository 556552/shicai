import {
  DISPLAY_ALGORITHM_VERSION,
  buildDisplayItem,
  buildPendingDisplayItem,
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
export const DISPLAY_SYNC_TEXT_BUDGET = 64 * 1024
const DISPLAY_READER_HIGHLIGHT_MAX_CHARS = 200000
const DISPLAY_READER_HIGHLIGHT_MAX_MATCHES = 1000
const runtimeInputIds = new WeakMap<object, number>()
let nextRuntimeInputId = 0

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

// 超长正文不在主线程计算全文指纹；输入对象变化时使用新的运行期标识，避免复用过期 Worker 结果。
export function displayRuntimeCacheKey(input: unknown) {
  const text = cacheText(safeRecordValue(input, 'text'))
  if (text.length <= DISPLAY_SYNC_TEXT_BUDGET || !isRecord(input)) return displayCacheKey(input)
  let runtimeId = runtimeInputIds.get(input)
  if (!runtimeId) {
    nextRuntimeInputId += 1
    runtimeId = nextRuntimeInputId
    runtimeInputIds.set(input, runtimeId)
  }
  return fingerprint([
    DISPLAY_ALGORITHM_VERSION,
    `runtime:${runtimeId}`,
    cacheText(safeRecordValue(input, 'id')),
    cacheText(safeRecordValue(input, 'index')),
    `${text.length}`,
    JSON.stringify(safeNormalizedConfig(safeRecordValue(input, 'config'))),
  ])
}

export function displayInputsRuntimeKey(inputs: unknown) {
  if (!Array.isArray(inputs)) return `${DISPLAY_ALGORITHM_VERSION}:0`
  return `${inputs.length}:${fingerprint(inputs.map(displayRuntimeCacheKey))}`
}

export function displayInputsExceedSyncBudget(inputs: unknown, itemBudget: number) {
  if (!Array.isArray(inputs)) return false
  const safeItemBudget = Math.max(0, Math.floor(finiteNumber(itemBudget) ?? 0))
  if (inputs.length > safeItemBudget) return true
  let textChars = 0
  for (const input of inputs) {
    textChars += cacheText(safeRecordValue(input, 'text')).length
    if (textChars > DISPLAY_SYNC_TEXT_BUDGET) return true
  }
  return false
}

export function displayReaderHighlightWithinBudget(text: string, pattern: RegExp) {
  if (text.length > DISPLAY_READER_HIGHLIGHT_MAX_CHARS) return false
  let matchCount = 0
  while (pattern.exec(text)) {
    matchCount += 1
    if (matchCount > DISPLAY_READER_HIGHLIGHT_MAX_MATCHES) return false
  }
  pattern.lastIndex = 0
  return true
}

export function initialDisplayWorkerItems(
  cache: Map<string, DisplayItem>,
  inputs: DisplayInput[],
  cachedItemLimit: number,
) {
  const safeLimit = Math.max(0, Math.floor(finiteNumber(cachedItemLimit) ?? 0))
  // 首屏只复用已完成缓存；未命中时生成有界占位，禁止在 Worker 启动前同步 buildDisplayItem。
  return inputs.map((input, index) =>
    (index < safeLimit ? cache.get(displayRuntimeCacheKey(input)) : undefined) ?? buildPendingDisplayItem(input),
  )
}

export function boundedSynchronousDisplayItem(cache: Map<string, DisplayItem>, input: DisplayInput) {
  const key = displayRuntimeCacheKey(input)
  const cached = cache.get(key)
  if (cached) return cached
  if ((typeof input.text === 'string' ? input.text.length : 0) > DISPLAY_SYNC_TEXT_BUDGET) {
    return buildPendingDisplayItem(input, 'fallback')
  }
  return cachedDisplayItem(cache, input)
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
    return Reflect.apply(getter, measuredHeights, [index]) as unknown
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

// ===== 展示缓存：条数上限 + 字节预算的双重淘汰，供结果视图共享 =====

const DISPLAY_CACHE_LIMIT = 1600
// 展示缓存字节预算：估算总量超过该值后按插入序淘汰，防止长文本条目占满内存（可按需调整）
const DISPLAY_CACHE_BYTE_BUDGET = 32 * 1024 * 1024
// 字节淘汰时保留的最少条数，保证近期条目仍能命中缓存
const DISPLAY_CACHE_MIN_ENTRIES = 200
// 单条 DisplayItem 除文本外的固定结构开销估算值
const DISPLAY_ITEM_BASE_BYTES = 512

export function cachedDisplayItem(cache: Map<string, DisplayItem>, input: DisplayInput) {
  const key = displayCacheKey(input)
  const cached = cache.get(key)
  if (cached) return cached
  const item = buildDisplayItem(input)
  setDisplayCacheEntry(cache, key, item)
  trimDisplayCache(cache)
  return item
}

// 展示缓存的字节账本：跟随缓存 Map 记录每个键的估算字节与总量，供字节预算淘汰使用
type DisplayCacheAccounting = { totalBytes: number; entryBytes: Map<string, number> }
const displayCacheAccounting = new WeakMap<Map<string, DisplayItem>, DisplayCacheAccounting>()

function ensureDisplayCacheAccounting(cache: Map<string, DisplayItem>): DisplayCacheAccounting {
  let accounting = displayCacheAccounting.get(cache)
  if (!accounting) {
    accounting = { totalBytes: 0, entryBytes: new Map() }
    displayCacheAccounting.set(cache, accounting)
  }
  return accounting
}

// 估算单条 DisplayItem 的内存占用：JS 字符串按 UTF-16（2 字节/字符）粗算，只统计文本大头
function estimateDisplayItemBytes(item: DisplayItem) {
  const fieldChars = item.fields.reduce((sum, field) => sum + field.label.length + field.value.length, 0)
  const textChars = item.rawText.length + item.body.length + item.summary.length +
    item.title.length + item.subtitle.length + fieldChars
  return DISPLAY_ITEM_BASE_BYTES + textChars * 2
}

// 写入缓存并同步字节账本；淘汰统一交给 trimDisplayCache 处理
export function setDisplayCacheEntry(cache: Map<string, DisplayItem>, key: string, item: DisplayItem) {
  const accounting = ensureDisplayCacheAccounting(cache)
  const previousBytes = accounting.entryBytes.get(key)
  if (previousBytes !== undefined) accounting.totalBytes -= previousBytes
  cache.set(key, item)
  const bytes = estimateDisplayItemBytes(item)
  accounting.entryBytes.set(key, bytes)
  accounting.totalBytes += bytes
}

// 清空缓存与字节账本，供持有组件卸载时释放内存
export function clearDisplayCache(cache: Map<string, DisplayItem>) {
  cache.clear()
  const accounting = displayCacheAccounting.get(cache)
  if (accounting) {
    accounting.totalBytes = 0
    accounting.entryBytes.clear()
  }
}

export function trimDisplayCache(cache: Map<string, DisplayItem>) {
  const accounting = displayCacheAccounting.get(cache)
  // 条数超上限，或估算字节超预算且条数仍高于保留底线时，按插入序淘汰最旧条目
  while (
    cache.size > DISPLAY_CACHE_LIMIT ||
    (accounting !== undefined &&
      accounting.totalBytes > DISPLAY_CACHE_BYTE_BUDGET &&
      cache.size > DISPLAY_CACHE_MIN_ENTRIES)
  ) {
    const firstKey = cache.keys().next().value
    if (!firstKey) return
    cache.delete(firstKey)
    if (accounting) {
      const bytes = accounting.entryBytes.get(firstKey)
      if (bytes !== undefined) {
        accounting.totalBytes -= bytes
        accounting.entryBytes.delete(firstKey)
      }
    }
  }
}
