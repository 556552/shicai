import { createSeededRandom as seededRandom } from '../shared/seededRandom.mjs'

export type OutputFormat = 'lines' | 'comma' | 'space' | 'tab' | 'table'
export type ExtendedOutputFormat = OutputFormat | 'template'

export type WeightedValue = {
  value: string
  weight: number
}

export type RandomSource = () => number

const DEFAULT_TEMPLATE = '{序号}. {内容}'
const MAX_WEIGHTED_VALUE = 1_000_000
const RANDOM_BUFFER_SIZE = 1024
const randomBuffer = new Uint32Array(RANDOM_BUFFER_SIZE)
let randomBufferIndex = RANDOM_BUFFER_SIZE
let randomBufferCrypto: Crypto | undefined
let randomBufferFill: Crypto['getRandomValues'] | undefined

export function randomFloat() {
  const crypto = globalThis.crypto
  if (typeof crypto?.getRandomValues !== 'function') throw new Error('安全随机源不可用，请使用 HTTPS 或本地安全环境')
  // 随机源变更后重新取熵，避免旧缓存掩盖失效；失败直接终止抽取，不降级为 Math.random。
  if (crypto !== randomBufferCrypto || crypto.getRandomValues !== randomBufferFill) randomBufferIndex = randomBuffer.length
  if (randomBufferIndex >= randomBuffer.length) {
    crypto.getRandomValues(randomBuffer)
    randomBufferCrypto = crypto
    // eslint-disable-next-line @typescript-eslint/unbound-method -- 仅记录方法身份，实际取熵时保留 crypto 接收者。
    randomBufferFill = crypto.getRandomValues
    randomBufferIndex = 0
  }
  // 合并 21 + 32 位为精确的 53 位整数，减轻小权重的量化偏差，并保持结果在 [0, 1)。
  const high = randomBuffer[randomBufferIndex++] >>> 11
  const low = randomBuffer[randomBufferIndex++]
  return (high * 0x100000000 + low) / 0x20000000000000
}

export function createSeededRandom(seed: string) {
  return seededRandom(safeText(seed))
}

function randomOpenFloat(random: RandomSource) {
  return Math.max(Number.MIN_VALUE, safeRandomUnit(random))
}

export function safeRandomUnit(random: RandomSource) {
  // 内置安全源的错误必须上抛，不能被自定义 RNG 的兼容逻辑转换为固定的 0。
  if (random === randomFloat) return random()
  let value: number
  try {
    value = random()
  } catch {
    return 0
  }
  if (Number.isNaN(value)) return 0
  if (value === Number.POSITIVE_INFINITY) return 1 - Number.EPSILON
  if (!Number.isFinite(value)) return 0
  if (value <= 0) return 0
  if (value >= 1) return 1 - Number.EPSILON
  return value
}

export function aggregateWeightedItems<T extends WeightedValue & { uniqueKey: string }>(items: T[]) {
  const values = new Map<string, T>()
  const sourceItems = Array.isArray(items) ? items : []
  sourceItems.forEach((item) => {
    if (!isWeightedItem(item) || typeof item.uniqueKey !== 'string') return
    const current = values.get(item.uniqueKey)
    if (current) {
      current.weight += boundedPositiveWeight(item.weight)
    } else {
      values.set(item.uniqueKey, { ...item, weight: boundedPositiveWeight(item.weight) })
    }
  })
  return [...values.values()]
}

export function createWeightedSampler<T extends WeightedValue>(
  items: T[],
  random: RandomSource = randomFloat,
) {
  const sourceItems = Array.isArray(items) ? items : []
  const pool = sourceItems
    .filter(isWeightedItem)
    .map((item) => ({ item, weight: positiveFiniteWeight(item.weight) }))
    .filter((entry) => entry.weight > 0)
  const cumulativeWeights: number[] = []
  let totalWeight = 0
  const maxWeight = pool.reduce((max, entry) => Math.max(max, entry.weight), 0)
  // 极端外部权重可能让总和溢出；统一缩放整池，不能单独封顶而改变相对概率。
  const scale = maxWeight >= Number.MAX_VALUE / pool.length / 2 ? maxWeight : 1

  pool.forEach((entry) => {
    totalWeight += entry.weight / scale
    cumulativeWeights.push(totalWeight)
  })

  return {
    pick() {
      if (!sourceItems.length) throw new Error('没有可随机抽取的素材')
      if (!pool.length || totalWeight <= 0) throw new Error('当前随机策略没有可用素材')

      const cursor = safeRandomUnit(random) * totalWeight
      let left = 0
      let right = cumulativeWeights.length - 1
      while (left < right) {
        const middle = Math.floor((left + right) / 2)
        if (cursor < cumulativeWeights[middle]) {
          right = middle
        } else {
          left = middle + 1
        }
      }
      const selected = pool[left] ?? pool[pool.length - 1]
      if (!selected) throw new Error('当前随机策略没有可用素材')
      return selected.item
    },
  }
}

export function weightedPick<T extends WeightedValue>(
  items: T[],
  random: RandomSource = randomFloat,
) {
  return createWeightedSampler(items, random).pick()
}

export function weightedSampleWithoutRepeat<T extends WeightedValue>(
  items: T[],
  count: number,
  random: RandomSource = randomFloat,
) {
  const sourceItems = Array.isArray(items) ? items : []
  const sampleCount = Math.max(0, Math.floor(safeNumber(count) ?? 0))
  if (!sampleCount) return []

  const selected: Array<{ item: T; order: number; score: number }> = []
  sourceItems.forEach((item, order) => {
    if (!isWeightedItem(item)) return
    const weight = positiveFiniteWeight(item.weight)
    if (weight <= 0) return
    const entry = {
      item,
      order,
      score: -Math.log(randomOpenFloat(random)) / weight,
    }

    if (selected.length < sampleCount) {
      selected.push(entry)
      siftWeightedSampleUp(selected, selected.length - 1)
      return
    }
    if (compareWeightedSampleEntries(entry, selected[0]) >= 0) return
    selected[0] = entry
    siftWeightedSampleDown(selected, 0)
  })

  return selected.sort(compareWeightedSampleEntries).map((entry) => entry.item)
}

function compareWeightedSampleEntries<T>(
  left: { item: T; order: number; score: number },
  right: { item: T; order: number; score: number },
) {
  return left.score - right.score || left.order - right.order
}

// 只保留分数最小的 count 项，避免小批量抽取时对整个候选池再次排序。
function siftWeightedSampleUp<T>(heap: Array<{ item: T; order: number; score: number }>, start: number) {
  let index = start
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2)
    if (compareWeightedSampleEntries(heap[parent], heap[index]) >= 0) return
    const current = heap[index]
    heap[index] = heap[parent]
    heap[parent] = current
    index = parent
  }
}

function siftWeightedSampleDown<T>(heap: Array<{ item: T; order: number; score: number }>, start: number) {
  let index = start
  while (true) {
    const left = index * 2 + 1
    if (left >= heap.length) return
    const right = left + 1
    const largest = right < heap.length && compareWeightedSampleEntries(heap[right], heap[left]) > 0
      ? right
      : left
    if (compareWeightedSampleEntries(heap[index], heap[largest]) >= 0) return
    const current = heap[index]
    heap[index] = heap[largest]
    heap[largest] = current
    index = largest
  }
}

export function formatResult(
  values: string[],
  format: ExtendedOutputFormat,
  includeIndex: boolean,
  outputTemplate: string,
) {
  const sourceValues = Array.isArray(values) ? values.map(safeText) : []
  if (format === 'template') {
    const template = safeText(outputTemplate).trim() || DEFAULT_TEMPLATE
    // 中文注释：单遍替换所有占位符，避免素材内容里的字面量 {index}/{value} 被后续替换轮次二次展开。
    return sourceValues
      .map((value, index) =>
        template.replace(/\{(?:序号|index)\}|\{(?:内容|value)\}/g, (token) =>
          token === '{序号}' || token === '{index}' ? String(index + 1) : value,
        ),
      )
      .join('\n')
  }

  if (format === 'table') {
    const rows = sourceValues.map((value, index) =>
      includeIndex ? `${index + 1}\t${value}` : value,
    )
    return includeIndex ? ['序号\t内容', ...rows].join('\n') : rows.join('\n')
  }

  const rows = sourceValues.map((value, index) => (includeIndex ? `${index + 1}. ${value}` : value))
  if (format === 'comma') return rows.join(', ')
  if (format === 'space') return rows.join(' ')
  if (format === 'tab') return rows.join('\t')
  return rows.join('\n')
}

export function parseResultForFullscreen(
  text: string,
  format: ExtendedOutputFormat,
  includeIndex = false,
  expectedCount: number | null = null,
) {
  const trimmed = safeText(text).trim()
  if (!trimmed) return []

  if (includeIndex && format !== 'template' && format !== 'table') {
    const indexedItems = parseIndexedResult(trimmed, format)
    if (indexedItems) return indexedItems
  }

  const parts = splitResultByFormat(trimmed, format, includeIndex)
  // 中文注释：旧纯文本历史没有 payload 序列兜底，值内出现分隔符时会被拆错；
  // 仅当调用方给出可信数量提示（如历史 countRequested）且拆分数量不一致时做保守修复，其余场景保持原有行为。
  const expected = normalizeExpectedCount(expectedCount)
  if (expected && parts.length !== expected) {
    if (expected === 1) return [stripResultIndex(trimmed, includeIndex)]
    if (format === 'comma') {
      const bareParts = splitResultParts(trimmed, ',', includeIndex)
      if (bareParts.length === expected) return bareParts
    }
  }
  return parts
}

function splitResultByFormat(trimmed: string, format: ExtendedOutputFormat, includeIndex: boolean) {
  if (format === 'comma') {
    // 中文注释：生成端固定用「, 」连接，优先按其还原，避免值内的裸逗号（如 1,2-二氯乙烷）被拆开；
    // 文本里没有可切分的「, 」时回退为裸逗号切分，兼容手工编辑的旧文本。
    const spacedParts = splitResultParts(trimmed, ', ', includeIndex)
    return spacedParts.length > 1 ? spacedParts : splitResultParts(trimmed, ',', includeIndex)
  }
  if (format === 'space') {
    return trimmed
      .split(/\s+/)
      .map((part) => stripResultIndex(part, includeIndex))
      .filter(Boolean)
  }
  if (format === 'tab') {
    return splitResultParts(trimmed, '\t', includeIndex)
  }

  const lines = trimmed.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean)
  if (format === 'table' && lines[0]?.startsWith('序号\t')) {
    return lines.slice(1).map((line) => line.replace(/^\d+\t/, '').replace(/\t/g, '  '))
  }
  return lines.map((line) => stripResultIndex(line.replace(/\t/g, '  '), includeIndex))
}

function splitResultParts(text: string, delimiter: string, includeIndex: boolean) {
  return text
    .split(delimiter)
    .map((part) => stripResultIndex(part.trim(), includeIndex))
    .filter(Boolean)
}

function normalizeExpectedCount(value: number | null) {
  const count = safeNumber(value)
  return count && count > 0 ? Math.floor(count) : null
}

function parseIndexedResult(text: string, format: ExtendedOutputFormat) {
  const normalized = text.replace(/\r\n|\r/g, '\n')
  if (!normalized.startsWith('1. ')) return null

  const delimiter =
    format === 'comma' ? ', ' : format === 'tab' ? '\t' : format === 'lines' ? '\n' : ' '
  const items: string[] = []
  let valueStart = 3
  let index = 2

  while (valueStart <= normalized.length) {
    const marker = `${delimiter}${index}. `
    const markerStart = normalized.indexOf(marker, valueStart)
    if (markerStart < 0) {
      const lastValue = normalized.slice(valueStart).trim()
      if (lastValue) items.push(lastValue)
      break
    }

    const value = normalized.slice(valueStart, markerStart).trim()
    if (value) items.push(value)
    valueStart = markerStart + marker.length
    index += 1
  }

  return items.length ? items : null
}

function stripResultIndex(value: string, includeIndex: boolean) {
  return includeIndex ? value.replace(/^\d+\.\s*/, '').trim() : value
}

export function boundedPositiveWeight(value: unknown) {
  return Math.min(positiveFiniteWeight(value), MAX_WEIGHTED_VALUE)
}

// 输入权重可设上限，倍增或合并后的有效权重只校验合法性，保留配置的比例。
export function positiveFiniteWeight(value: unknown) {
  return Math.max(0, safeNumber(value) ?? 0)
}

function safeText(value: unknown) {
  if (typeof value === 'object' || typeof value === 'function') return ''
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- 结构化对象已在上方排除。
  return value == null ? '' : String(value)
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function isWeightedItem(value: unknown): value is WeightedValue {
  if (!value || typeof value !== 'object') return false
  return 'weight' in value
}
