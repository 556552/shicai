import { describe, expect, it } from 'vitest'
import {
  aggregateWeightedItems,
  createSeededRandom,
  createWeightedSampler,
  formatResult,
  parseResultForFullscreen,
  safeRandomUnit,
  weightedSampleWithoutRepeat,
} from './random'
import browserMaterialHelpers from '../server/runtime/material-helpers.mjs?raw'
import browserCoreSource from '../server/runtime/core.mjs?raw'
import tauriLibSource from '../src-tauri/src/lib.rs?raw'
import tauriRandomCommandsSource from '../src-tauri/src/random_commands.rs?raw'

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

  it('keeps bounded sampling identical to a full deterministic ranking', () => {
    const items = Array.from({ length: 10_000 }, (_, index) => ({
      value: `item-${index}`,
      weight: (index % 13) + 1,
    }))
    const expectedRandom = createSeededRandom('bounded-sample')
    const expected = items
      .map((item, order) => ({
        item,
        order,
        score: -Math.log(Math.max(Number.MIN_VALUE, safeRandomUnit(expectedRandom))) / item.weight,
      }))
      .sort((left, right) => left.score - right.score || left.order - right.order)
      .slice(0, 7)
      .map((entry) => entry.item)

    expect(weightedSampleWithoutRepeat(items, 7, createSeededRandom('bounded-sample'))).toEqual(expected)
  })

  it('normalizes invalid custom random source values', () => {
    expect(safeRandomUnit(() => {
      throw new Error('rng failed')
    })).toBe(0)
    expect(safeRandomUnit(() => Number.NaN)).toBe(0)
    expect(safeRandomUnit(() => -1)).toBe(0)
    expect(safeRandomUnit(() => 1)).toBeLessThan(1)

    const sampler = createWeightedSampler([
      { value: 'A', weight: 1 },
      { value: 'B', weight: 1 },
    ], () => Number.POSITIVE_INFINITY)

    expect(sampler.pick().value).toBe('B')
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
  it('avoids full-table random sorting for large material pools', () => {
    expect(browserMaterialHelpers).toContain('async function loadRandomCandidateItems')
    expect(browserMaterialHelpers).toContain('randomCandidateOffset(total, options.seed')
    expect(browserMaterialHelpers).toContain('Math.random() * span')
    expect(browserMaterialHelpers).toContain('LIMIT ${limit} OFFSET ${offset}')
    expect(browserMaterialHelpers).not.toContain('ORDER BY RAND')
    expect(tauriLibSource).toContain('random_candidate_offset')
    expect(tauriLibSource).not.toContain('ORDER BY RAND')
  })

  it('loads random fairness statistics in bounded database batches', () => {
    expect(browserCoreSource).toContain('offset < trackedIdList.length; offset += RANDOM_STATS_BATCH_SIZE')
    expect(browserCoreSource).toContain('trackedIdList.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)')
    expect(browserCoreSource).toContain('trackedIdBatch.map(() =>')
  })

  it('batches large random-stat updates and keeps mixed seed inputs deterministic', () => {
    expect(browserCoreSource).toContain('offset += RANDOM_STATS_BATCH_SIZE')
    expect(browserCoreSource).toContain('missedIds.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)')
    expect(tauriRandomCommandsSource).toContain('missed_ids.chunks(RANDOM_STATS_BATCH_SIZE)')
    expect(tauriLibSource).toContain('let ids = unique_ids(group_ids.into_iter().collect())')
    expect(tauriRandomCommandsSource).not.toContain('for item_id in candidate_ids.iter().filter')
  })
})
