export type OutputFormat = 'lines' | 'comma' | 'space' | 'tab' | 'table'
export type ExtendedOutputFormat = OutputFormat | 'template'

export type WeightedValue = {
  value: string
  weight: number
}

export type RandomSource = () => number

const DEFAULT_TEMPLATE = '{序号}. {内容}'
const MAX_WEIGHTED_VALUE = 1_000_000

// 中文注释：是什么：randomFloat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 randomFloat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function randomFloat() {
  try {
    if (globalThis.crypto?.getRandomValues) {
      const array = new Uint32Array(1)
      globalThis.crypto.getRandomValues(array)
      return array[0] / 0x100000000
    }
  } catch {
    return Math.random()
  }

  return Math.random()
}

// 中文注释：是什么：createSeededRandom 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createSeededRandom 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function createSeededRandom(seed: string) {
  let state = hashSeed(safeText(seed))
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000
  }
}

// 中文注释：是什么：hashSeed 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hashSeed 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hashSeed(seed: string) {
  let hash = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash || 0x9e3779b9
}

// 中文注释：是什么：randomOpenFloat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 randomOpenFloat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function randomOpenFloat(random: RandomSource) {
  return Math.max(Number.MIN_VALUE, safeRandomUnit(random))
}

// 中文注释：是什么：safeRandomUnit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeRandomUnit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function safeRandomUnit(random: RandomSource) {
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

// 中文注释：是什么：aggregateWeightedItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 aggregateWeightedItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function aggregateWeightedItems<T extends WeightedValue & { uniqueKey: string }>(items: T[]) {
  const values = new Map<string, T>()
  const sourceItems = Array.isArray(items) ? items : []
  // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：createWeightedSampler 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createWeightedSampler 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function createWeightedSampler<T extends WeightedValue>(
  items: T[],
  random: RandomSource = randomFloat,
) {
  const sourceItems = Array.isArray(items) ? items : []
  const pool = sourceItems
    .filter(isWeightedItem)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item) => ({ item, weight: boundedPositiveWeight(item.weight) }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((entry) => entry.weight > 0)
  const cumulativeWeights: number[] = []
  let totalWeight = 0

  // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  pool.forEach((entry) => {
    totalWeight += entry.weight
    cumulativeWeights.push(totalWeight)
  })

  return {
    // 中文注释：是什么：pick 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pick 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：weightedPick 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 weightedPick 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function weightedPick<T extends WeightedValue>(
  items: T[],
  random: RandomSource = randomFloat,
) {
  return createWeightedSampler(items, random).pick()
}

// 中文注释：是什么：weightedSampleWithoutRepeat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 weightedSampleWithoutRepeat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function weightedSampleWithoutRepeat<T extends WeightedValue>(
  items: T[],
  count: number,
  random: RandomSource = randomFloat,
) {
  const sourceItems = Array.isArray(items) ? items : []
  const sampleCount = Math.max(0, Math.floor(safeNumber(count) ?? 0))
  return sourceItems
    .filter(isWeightedItem)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item, order) => ({
      item,
      order,
      weight: boundedPositiveWeight(item.weight),
    }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((entry) => entry.weight > 0)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((entry) => ({
      item: entry.item,
      order: entry.order,
      score: -Math.log(randomOpenFloat(random)) / entry.weight,
    }))
    // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .sort((left, right) => left.score - right.score || left.order - right.order)
    .slice(0, sampleCount)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((entry) => entry.item)
}

// 中文注释：是什么：formatResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function formatResult(
  values: string[],
  format: ExtendedOutputFormat,
  includeIndex: boolean,
  outputTemplate: string,
) {
  const sourceValues = Array.isArray(values) ? values.map(safeText) : []
  if (format === 'template') {
    const template = safeText(outputTemplate).trim() || DEFAULT_TEMPLATE
    return sourceValues
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((value, index) =>
        template
          .replaceAll('{序号}', String(index + 1))
          .replaceAll('{内容}', value)
          .replaceAll('{index}', String(index + 1))
          .replaceAll('{value}', value),
      )
      .join('\n')
  }

  if (format === 'table') {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const rows = sourceValues.map((value, index) =>
      includeIndex ? `${index + 1}\t${value}` : value,
    )
    return includeIndex ? ['序号\t内容', ...rows].join('\n') : rows.join('\n')
  }

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const rows = sourceValues.map((value, index) => (includeIndex ? `${index + 1}. ${value}` : value))
  if (format === 'comma') return rows.join(', ')
  if (format === 'space') return rows.join(' ')
  if (format === 'tab') return rows.join('\t')
  return rows.join('\n')
}

// 中文注释：是什么：parseResultForFullscreen 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseResultForFullscreen 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function parseResultForFullscreen(
  text: string,
  format: ExtendedOutputFormat,
  includeIndex = false,
) {
  const trimmed = safeText(text).trim()
  if (!trimmed) return []

  if (includeIndex && format !== 'template' && format !== 'table') {
    const indexedItems = parseIndexedResult(trimmed, format)
    if (indexedItems) return indexedItems
  }

  if (format === 'comma') {
    return trimmed
      .split(',')
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((part) => stripResultIndex(part.trim(), includeIndex))
      .filter(Boolean)
  }
  if (format === 'space') {
    return trimmed
      .split(/\s+/)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((part) => stripResultIndex(part, includeIndex))
      .filter(Boolean)
  }
  if (format === 'tab') {
    return trimmed
      .split('\t')
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((part) => stripResultIndex(part.trim(), includeIndex))
      .filter(Boolean)
  }

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const lines = trimmed.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean)
  if (format === 'table' && lines[0]?.startsWith('序号\t')) {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return lines.slice(1).map((line) => line.replace(/^\d+\t/, '').replace(/\t/g, '  '))
  }
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return lines.map((line) => stripResultIndex(line.replace(/\t/g, '  '), includeIndex))
}

// 中文注释：是什么：parseIndexedResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseIndexedResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：stripResultIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stripResultIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function stripResultIndex(value: string, includeIndex: boolean) {
  return includeIndex ? value.replace(/^\d+\.\s*/, '').trim() : value
}

// 中文注释：是什么：boundedPositiveWeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 boundedPositiveWeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function boundedPositiveWeight(value: unknown) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight <= 0) return 0
  return Math.min(weight, MAX_WEIGHTED_VALUE)
}

// 中文注释：是什么：safeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  try {
    return String(value)
  } catch {
    return ''
  }
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

// 中文注释：是什么：isWeightedItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isWeightedItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isWeightedItem(value: unknown): value is WeightedValue {
  if (!value || typeof value !== 'object') return false
  return 'weight' in value
}
