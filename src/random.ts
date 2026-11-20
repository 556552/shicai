import { createSeededRandomV2 as seededRandom } from '../shared/seededRandomV2.mjs'
import { createExactWeightedPool, randomBigIntBelow } from '../shared/exactWeightedV1.mjs'

export type OutputFormat = 'lines' | 'comma' | 'space' | 'tab' | 'table'
export type ExtendedOutputFormat = OutputFormat | 'template'

export type WeightedValue = {
  value: string
  weight: number
}

export type RandomSource = (() => number) & { bytes?: (length: number) => Uint8Array }

const DEFAULT_TEMPLATE = '{序号}. {内容}'
const MAX_WEIGHTED_VALUE = 1_000_000
const RANDOM_BUFFER_SIZE = 1024
const randomBuffer = new Uint32Array(RANDOM_BUFFER_SIZE)
let randomBufferIndex = RANDOM_BUFFER_SIZE
let randomBufferCrypto: Crypto | undefined
let randomBufferFill: Crypto['getRandomValues'] | undefined

function secureRandomWord() {
  const crypto = globalThis.crypto
  if (typeof crypto?.getRandomValues !== 'function') throw new Error('安全随机源不可用，请使用 HTTPS 或本地安全环境')
  // 随机源失效必须停止；更换源也会丢弃旧缓存，避免掩盖取熵故障。
  if (crypto !== randomBufferCrypto || crypto.getRandomValues !== randomBufferFill) randomBufferIndex = randomBuffer.length
  if (randomBufferIndex >= randomBuffer.length) {
    crypto.getRandomValues(randomBuffer)
    randomBufferCrypto = crypto
    // eslint-disable-next-line @typescript-eslint/unbound-method -- 仅记录方法身份，实际取熵时保留 crypto 接收者。
    randomBufferFill = crypto.getRandomValues
    randomBufferIndex = 0
  }
  return randomBuffer[randomBufferIndex++]
}

function secureRandomBytes(length: number) {
  return bytesFromWords(length, secureRandomWord)
}

export const randomFloat: RandomSource = Object.assign(() => {
  const high = secureRandomWord() >>> 11
  return (high * 0x100000000 + secureRandomWord()) / 0x20000000000000
}, { bytes: secureRandomBytes })

export function createSeededRandom(seed: string): RandomSource {
  return seededRandom(safeText(seed))
}

export function safeRandomUnit(random: RandomSource) {
  const value = random()
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value >= 1) throw new Error('随机源必须返回 [0, 1) 内的有限数值')
  return value
}

function bytesFromWords(length: number, word: () => number) {
  const bytes = new Uint8Array(length)
  for (let offset = 0; offset < length; offset += 4) {
    const value = word()
    for (let index = 0; index < Math.min(4, length - offset); index += 1) bytes[offset + index] = value >>> (24 - index * 8)
  }
  return bytes
}

/** 内置源直接使用真实随机字节；外部浮点源显式校验，不再夹逼或吞掉异常。 */
function randomBytesSource(random: RandomSource) {
  return random.bytes ? (length: number) => random.bytes!(length)
    : (length: number) => bytesFromWords(length, () => Math.floor(safeRandomUnit(random) * 0x100000000))
}

export function randomIntegerBelow(limit: number, random: RandomSource = randomFloat) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('随机整数上界必须是正安全整数')
  return Number(randomBigIntBelow(BigInt(limit), randomBytesSource(random)))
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
  const pool = sourceItems.filter(isWeightedItem).filter(item => positiveFiniteWeight(item.weight) > 0)
  const weights = createExactWeightedPool(pool.map(item => positiveFiniteWeight(item.weight)))
  return {
    pick(source: RandomSource = random) {
      const bytes = randomBytesSource(source)
      if (!sourceItems.length) throw new Error('没有可随机抽取的素材')
      if (!pool.length) throw new Error('当前随机策略没有可用素材')
      if (weights.total() === 1n) randomBigIntBelow(256n, bytes) // 单项确定结果也需确认随机源可用。
      return pool[weights.pick(bytes)]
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
  const pool = sourceItems.filter(isWeightedItem).filter(item => positiveFiniteWeight(item.weight) > 0)
  const weights = createExactWeightedPool(pool.map(item => positiveFiniteWeight(item.weight)))
  const bytes = randomBytesSource(random)
  const selected: T[] = []
  // 每次精确按剩余权重抽取并移除，避免指数分数在极端权重下溢出、形成固定顺序。
  for (let index = 0; index < Math.min(sampleCount, pool.length); index += 1) {
    if (weights.total() === 1n) randomBigIntBelow(256n, bytes)
    const selectedIndex = weights.pick(bytes)
    selected.push(pool[selectedIndex])
    weights.remove(selectedIndex)
  }
  return selected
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

  const expected = normalizeExpectedCount(expectedCount)
  if (includeIndex && format !== 'template' && format !== 'table') {
    const indexedItems = parseIndexedResult(trimmed, format)
    if (indexedItems && (!expected || indexedItems.length === expected)) return indexedItems
  }

  const parts = splitResultByFormat(trimmed, format, includeIndex)
  // 中文注释：旧纯文本历史没有 payload 序列兜底，值内出现分隔符时会被拆错；
  // 仅当调用方给出可信数量提示（如历史 countRequested）且拆分数量不一致时做保守修复，其余场景保持原有行为。
  if (expected && parts.length !== expected) {
    if (expected === 1) return [stripResultIndex(trimmed, includeIndex)]
    if (format === 'comma') {
      const bareParts = splitResultParts(trimmed, ',', includeIndex)
      if (bareParts.length === expected) return bareParts
    }
    // 旧记录没有条目边界，数量仍对不上时完整展示原文。
    return [trimmed]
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
