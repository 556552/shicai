import { describe, expect, it } from 'vitest'
import {
  aggregateWeightedItems,
  createSeededRandom,
  createWeightedSampler,
  formatResult,
  parseResultForFullscreen,
  safeRandomUnit,
  weightedSampleWithoutRepeat,
  randomIntegerBelow,
} from './random'
import browserMaterialHelpers from '../server/runtime/material-helpers.mjs?raw'
import randomStatsSource from '../server/runtime/random-stats.mjs?raw'

// 测试以明确接口加载 Node 实现，避免为浏览器工程引入服务端全局类型。
const materialCollectionSpecifier = '../server/runtime/material-collection.mjs'
const { loadBoundedRandomCandidates } = await import(/* @vite-ignore */ materialCollectionSpecifier) as unknown as {
  loadBoundedRandomCandidates: <Row>(
    conn: { query: (sql: string, params: number[]) => Promise<unknown[][]> },
    where: string,
    params: number[],
    select: string,
    mapRow: (row: Row) => Row,
    maxItems: number,
  ) => Promise<Row[]>
}

// 用精确票号检查区间边界，不依赖浮点随机数到字节的实现细节。
function ticketRandom(...tickets: bigint[]) {
  let cursor = 0
  return Object.assign(() => { throw new Error('应使用随机字节') }, { bytes(length: number) {
    let ticket = tickets[Math.min(cursor++, tickets.length - 1)]
    const bytes = new Uint8Array(length)
    for (let index = length - 1; index >= 0; index -= 1) { bytes[index] = Number(ticket & 255n); ticket >>= 8n }
    return bytes
  } })
}

describe('random core', () => {
  it('aggregates duplicate unique keys by weight', () => {
    const items = aggregateWeightedItems([
      { value: 'A', weight: 1, uniqueKey: 'same' },
      { value: 'A copy', weight: 2, uniqueKey: 'same' },
      { value: 'B', weight: 4, uniqueKey: 'b' },
    ])

    expect(items).toEqual([
      { value: 'A', weight: 3, uniqueKey: 'same' },
      { value: 'B', weight: 4, uniqueKey: 'b' },
    ])
  })

  it('picks weighted items with a deterministic random source', () => {
    const sampler = createWeightedSampler(
      [
        { value: 'A', weight: 1 },
        { value: 'B', weight: 3 },
      ],
      () => 0.4,
    )

    expect(sampler.pick().value).toBe('B')
  })

  it('rejects pools without positive weights', () => {
    const sampler = createWeightedSampler([
      { value: 'A', weight: 0 },
      { value: 'B', weight: -1 },
    ])

    expect(() => sampler.pick()).toThrow('当前随机策略没有可用素材')
  })

  it('creates repeatable random values from the same seed', () => {
    const left = createSeededRandom('stable-seed')
    const right = createSeededRandom('stable-seed')

    expect([left(), left(), left()]).toEqual([right(), right(), right()])
  })

  it('samples without repeat and ignores zero weight items', () => {
    const randomValues = [0.9, 0.8, 0.7]
    const selected = weightedSampleWithoutRepeat(
      [
        { value: 'A', weight: 1 },
        { value: 'B', weight: 1 },
        { value: 'C', weight: 0 },
      ],
      3,
      () => randomValues.shift() ?? 0.5,
    )

    expect(selected.map((item) => item.value).sort()).toEqual(['A', 'B'])
  })

  it('draws from remaining weights in order and never repeats a removed item', () => {
    const items = [{ value: 'A', weight: 1 }, { value: 'B', weight: 2 }, { value: 'C', weight: 1 }]
    expect(weightedSampleWithoutRepeat(items, 3, ticketRandom(1n, 1n, 0n)).map(item => item.value)).toEqual(['B', 'C', 'A'])
    const large = Array.from({ length: 10_000 }, (_, index) => ({ value: String(index), weight: (index % 13) + 1 }))
    const first = weightedSampleWithoutRepeat(large, 7, createSeededRandom('bounded-sample'))
    expect(first).toEqual(weightedSampleWithoutRepeat(large, 7, createSeededRandom('bounded-sample')))
    expect(new Set(first).size).toBe(7)
  })

  it('rejects broken custom random sources without silently selecting a fixed item', () => {
    expect(() => safeRandomUnit(() => { throw new Error('rng failed') })).toThrow('rng failed')
    for (const value of [Number.NaN, -1, 1, Number.POSITIVE_INFINITY]) {
      expect(() => safeRandomUnit(() => value)).toThrow('随机源')
      expect(() => createWeightedSampler([{ value: 'A', weight: 1 }], () => value).pick()).toThrow('随机源')
    }
  })

  it('retains equal chances for subnormal and maximum weights at exact interval boundaries', () => {
    for (const weight of [Number.MIN_VALUE, 1e-320, Number.MAX_VALUE]) {
      const items = [{ value: 'A', weight }, { value: 'B', weight }]
      const middle = weight === Number.MIN_VALUE ? 1n : weight === 1e-320 ? 253n : (1n << 53n) - 1n
      expect(createWeightedSampler(items, ticketRandom(0n)).pick().value).toBe('A')
      expect(createWeightedSampler(items, ticketRandom(middle)).pick().value).toBe('B')
      expect(weightedSampleWithoutRepeat(items, 2, ticketRandom(middle, 0n)).map(item => item.value)).toEqual(['B', 'A'])
    }
  })

  it('keeps tiny positive mass addressable after a much larger weight', () => {
    const items = [{ value: 'large', weight: 2 ** 53 }, { value: 'tiny', weight: 1 }]
    expect(createWeightedSampler(items, ticketRandom(1n << 53n)).pick().value).toBe('tiny')
  })

  it('rejects out-of-range integer tickets instead of applying biased modulo', () => {
    expect(randomIntegerBelow(3, ticketRandom(3n, 2n))).toBe(2)
    expect(() => randomIntegerBelow(3, ticketRandom(3n))).toThrow('随机源')
    expect(() => randomIntegerBelow(0)).toThrow('上界')
    const invalid = Object.assign(() => 0, { bytes: () => new Uint8Array(0) })
    expect(() => createWeightedSampler([{ value: 'only', weight: 1 }], invalid).pick()).toThrow('随机字节源')
  })

  it('keeps extreme weights finite during sampling', () => {
    const sampler = createWeightedSampler([
      { value: 'A', weight: Number.MAX_VALUE },
      { value: 'B', weight: Number.POSITIVE_INFINITY },
      { value: 'C', weight: 1 },
    ], () => 0)

    expect(sampler.pick().value).toBe('A')
    expect(weightedSampleWithoutRepeat([
      { value: 'A', weight: Number.MAX_VALUE },
      { value: 'B', weight: Number.POSITIVE_INFINITY },
      { value: 'C', weight: 1 },
    ], 3, () => 0.5).map((item) => item.value)).toEqual(['A', 'C'])
  })

  it('scales extreme weights together instead of overflowing their total', () => {
    const items = [{ value: 'A', weight: Number.MAX_VALUE }, { value: 'B', weight: Number.MAX_VALUE }]
    expect(createWeightedSampler(items, ticketRandom(0n)).pick().value).toBe('A')
    expect(createWeightedSampler(items, ticketRandom(1n << 53n)).pick().value).toBe('B')
  })

  it('keeps rounding at the finite-total boundary from favoring the last item', () => {
    const items = ['A', 'B', 'C'].map((value) => ({ value, weight: Number.MAX_VALUE / 3 }))
    expect(createWeightedSampler(items, ticketRandom(0n)).pick().value).toBe('A')
    expect(createWeightedSampler(items, ticketRandom(1n << 53n)).pick().value).toBe('B')
    expect(createWeightedSampler(items, ticketRandom(3n << 52n)).pick().value).toBe('C')
  })

  it('keeps dirty runtime values from crashing reusable random helpers', () => {
    const brokenValue = {
      toString() {
        throw new Error('cannot stringify')
      },
    }
    const seeded = createSeededRandom(brokenValue as never)
    const sampler = createWeightedSampler([
      null,
      { value: 'bad', weight: Symbol('bad-weight') },
      { value: 'A', weight: 1 },
    ] as never, () => 0)

    expect(seeded()).toBeGreaterThanOrEqual(0)
    expect(sampler.pick().value).toBe('A')
    expect(weightedSampleWithoutRepeat([
      { value: 'bad', weight: brokenValue },
      { value: 'B', weight: 1 },
    ] as never, 2, () => 0)).toEqual([{ value: 'B', weight: 1 }])
    expect(weightedSampleWithoutRepeat([{ value: 'D', weight: 1 }], Symbol('count') as never, () => 0)).toEqual([])
    expect(aggregateWeightedItems([
      null,
      { value: 'bad', weight: brokenValue, uniqueKey: 'same' },
      { value: 'C', weight: 2, uniqueKey: 'same' },
    ] as never)).toEqual([{ value: 'bad', weight: 2, uniqueKey: 'same' }])
  })
})

describe('result formatting', () => {
  it('formats and parses indexed table output', () => {
    const text = formatResult(['甲', '乙'], 'table', true, '')

    expect(text).toBe('序号\t内容\n1\t甲\n2\t乙')
    expect(parseResultForFullscreen(text, 'table', true)).toEqual(['甲', '乙'])
  })

  it('formats custom templates', () => {
    expect(formatResult(['甲'], 'template', false, '第{序号}条：{内容}')).toBe('第1条：甲')
  })

  it('parses comma output with indexes without splitting code-like text', () => {
    const text = formatResult(['const a = 1', 'path/to/file'], 'comma', true, '')

    expect(parseResultForFullscreen(text, 'comma', true)).toEqual(['const a = 1', 'path/to/file'])
  })

  it('restores legacy comma output whose values contain bare commas', () => {
    const text = formatResult(['1,2-二氯乙烷', '甲苯'], 'comma', false, '')

    expect(text).toBe('1,2-二氯乙烷, 甲苯')
    expect(parseResultForFullscreen(text, 'comma', false)).toEqual(['1,2-二氯乙烷', '甲苯'])
    // 手工编辑的裸逗号文本仍按旧行为切分。
    expect(parseResultForFullscreen('a,b,c', 'comma', false)).toEqual(['a', 'b', 'c'])
  })

  it('repairs legacy plain-text history with a trusted count hint', () => {
    // 数量提示与拆分不一致时做保守修复：单条结果回退为整段文本。
    expect(parseResultForFullscreen('红, 苹果', 'comma', false, 1)).toEqual(['红, 苹果'])
    expect(parseResultForFullscreen('New York', 'space', false, 1)).toEqual(['New York'])
    // 「, 」切分与提示不符而裸逗号切分恰好命中时，采用裸逗号切分。
    expect(parseResultForFullscreen('甲, 乙,丙', 'comma', false, 3)).toEqual(['甲', '乙', '丙'])
    expect(parseResultForFullscreen('3,14, 2,71', 'comma', false)).toEqual(['3,14', '2,71'])
    expect(parseResultForFullscreen('北京, 上海, 广州', 'comma', false, 2)).toEqual(['北京, 上海, 广州'])
    expect(parseResultForFullscreen('New York Paris', 'space', false, 2)).toEqual(['New York Paris'])
    // 提示与拆分一致、提示非法或缺失时保持原有行为。
    expect(parseResultForFullscreen('甲, 乙', 'comma', false, 2)).toEqual(['甲', '乙'])
    expect(parseResultForFullscreen('甲, 乙', 'comma', false, 0)).toEqual(['甲', '乙'])
    expect(parseResultForFullscreen('甲, 乙', 'comma', false, Number.NaN)).toEqual(['甲', '乙'])
  })

  it('keeps dirty runtime values safe during formatting and parsing', () => {
    const brokenValue = {
      toString() {
        throw new Error('cannot stringify')
      },
    }

    expect(formatResult(['甲', brokenValue] as never, 'template', false, brokenValue as never)).toBe('1. 甲\n2. ')
    expect(parseResultForFullscreen(brokenValue as never, 'lines', true)).toEqual([])
  })
})

describe('browser random candidate SQL', () => {
  it('avoids full-table random sorting and advances the candidate cursor in bounded batches', async () => {
    expect(browserMaterialHelpers).toContain('async function loadRandomCandidateItems')
    expect(browserMaterialHelpers).toContain('loadBoundedRandomCandidates(conn, activeClause, params, MATERIAL_RANDOM_CANDIDATE_SELECT_SQL, mapMaterialItem, MAX_RANDOM_CANDIDATE_ITEMS)')
    expect(browserMaterialHelpers).not.toContain('function randomCandidateOffset')
    expect(browserMaterialHelpers).not.toContain('ORDER BY RAND')
    const rows = Array.from({ length: 201 }, (_, index) => ({ id: index + 1, value: `item-${index + 1}` }))
    const queries: string[] = []
    const cursors: number[] = []
    const connection = {
      query(sql: string, params: number[]) {
        queries.push(sql)
        if (sql.includes('AS row_bytes')) {
          const afterId = params.at(-1) ?? 0
          cursors.push(afterId)
          const limit = Number(sql.match(/LIMIT (\d+)/)?.[1])
          expect(limit).toBeLessThanOrEqual(200)
          return Promise.resolve([rows.filter((row) => row.id > afterId).slice(0, limit).map((row) => ({ id: row.id, row_bytes: 1024 }))])
        }
        const count = sql.match(/AND id IN \(([^)]+)\)/)?.[1].split(',').length ?? 0
        const ids = params.slice(1, count + 1)
        return Promise.resolve([rows.filter((row) => ids.includes(row.id))])
      },
    }
    const result = await loadBoundedRandomCandidates(connection, 'group_id = ?', [7], 'id, value', (row: typeof rows[number]) => row, 500)
    expect(result).toEqual(rows)
    expect(cursors).toEqual([0, 200])
    expect(queries.every((sql) => !/ORDER BY RAND/i.test(sql))).toBe(true)
    await expect(loadBoundedRandomCandidates(connection, 'group_id = ?', [7], 'id, value', (row: typeof rows[number]) => row, 200))
      .rejects.toThrow('随机候选超过 200 条')
  })

  it('loads random fairness statistics in bounded database batches', () => {
    expect(randomStatsSource).toContain('offset < trackedIdList.length; offset += RANDOM_STATS_BATCH_SIZE')
    expect(randomStatsSource).toContain('trackedIdList.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)')
    expect(randomStatsSource).toContain('trackedIdBatch.map(() =>')
  })

  it('batches large random-stat updates and keeps mixed seed inputs deterministic', () => {
    expect(randomStatsSource).toContain('offset += RANDOM_STATS_BATCH_SIZE')
    expect(randomStatsSource).toContain('hitIds.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)')
    expect(randomStatsSource).toContain('current_round = current_round + 1')
    expect(randomStatsSource).not.toContain('for (const itemId of candidateIds.filter')
  })
})
