export type OutputFormat = 'lines' | 'comma' | 'space' | 'tab' | 'table'
export type ExtendedOutputFormat = OutputFormat | 'template'

export type WeightedValue = {
  value: string
  weight: number
}

type RandomSource = () => number

const DEFAULT_TEMPLATE = '{序号}. {内容}'

export function randomFloat() {
  if (!globalThis.crypto?.getRandomValues) {
    return Math.random()
  }
  const array = new Uint32Array(1)
  globalThis.crypto.getRandomValues(array)
  return array[0] / 0x100000000
}

export function createSeededRandom(seed: string) {
  let state = hashSeed(seed)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000
  }
}

function hashSeed(seed: string) {
  let hash = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash || 0x9e3779b9
}

function randomOpenFloat(random: RandomSource) {
  return Math.max(Number.MIN_VALUE, random())
}

export function aggregateWeightedItems<T extends WeightedValue & { uniqueKey: string }>(items: T[]) {
  const values = new Map<string, T>()
  items.forEach((item) => {
    const current = values.get(item.uniqueKey)
    if (current) {
      current.weight += item.weight
    } else {
      values.set(item.uniqueKey, { ...item })
    }
  })
  return [...values.values()]
}

export function createWeightedSampler<T extends WeightedValue>(
  items: T[],
  random: RandomSource = randomFloat,
) {
  const weightedItems = items.filter((item) => item.weight > 0)
  const pool = weightedItems.length ? weightedItems : items
  const cumulativeWeights: number[] = []
  let totalWeight = 0

  pool.forEach((item) => {
    totalWeight += Math.max(0, item.weight)
    cumulativeWeights.push(totalWeight)
  })

  return {
    pick() {
      if (!pool.length) throw new Error('没有可随机抽取的素材')
      if (totalWeight <= 0) return pool[0]

      const cursor = random() * totalWeight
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
      return pool[left] ?? pool[pool.length - 1]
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
  return items
    .filter((item) => item.weight > 0)
    .map((item, order) => ({
      item,
      order,
      score: -Math.log(randomOpenFloat(random)) / item.weight,
    }))
    .sort((left, right) => left.score - right.score || left.order - right.order)
    .slice(0, count)
    .map((entry) => entry.item)
}

export function formatResult(
  values: string[],
  format: ExtendedOutputFormat,
  includeIndex: boolean,
  outputTemplate: string,
) {
  if (format === 'template') {
    const template = outputTemplate.trim() || DEFAULT_TEMPLATE
    return values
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
    const rows = values.map((value, index) =>
      includeIndex ? `${index + 1}\t${value}` : value,
    )
    return includeIndex ? ['序号\t内容', ...rows].join('\n') : rows.join('\n')
  }

  const rows = values.map((value, index) => (includeIndex ? `${index + 1}. ${value}` : value))
  if (format === 'comma') return rows.join(', ')
  if (format === 'space') return rows.join(' ')
  if (format === 'tab') return rows.join('\t')
  return rows.join('\n')
}

export function parseResultForFullscreen(
  text: string,
  format: ExtendedOutputFormat,
  includeIndex = false,
) {
  const trimmed = text.trim()
  if (!trimmed) return []

  if (includeIndex && format !== 'template' && format !== 'table') {
    const indexedItems = parseIndexedResult(trimmed, format)
    if (indexedItems) return indexedItems
  }

  if (format === 'comma') {
    return trimmed
      .split(',')
      .map((part) => stripResultIndex(part.trim(), includeIndex))
      .filter(Boolean)
  }
  if (format === 'space') {
    return trimmed
      .split(/\s+/)
      .map((part) => stripResultIndex(part, includeIndex))
      .filter(Boolean)
  }
  if (format === 'tab') {
    return trimmed
      .split('\t')
      .map((part) => stripResultIndex(part.trim(), includeIndex))
      .filter(Boolean)
  }

  const lines = trimmed.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean)
  if (format === 'table' && lines[0]?.startsWith('序号\t')) {
    return lines.slice(1).map((line) => line.replace(/^\d+\t/, '').replace(/\t/g, '  '))
  }
  return lines.map((line) => stripResultIndex(line.replace(/\t/g, '  '), includeIndex))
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
