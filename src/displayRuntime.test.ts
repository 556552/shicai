import { describe, expect, it } from 'vitest'
import { buildDisplayItem } from './displayEngine'
import {
  buildVirtualOffsets,
  boundedSynchronousDisplayItem,
  displayCacheKey,
  displayInputsExceedSyncBudget,
  displayInputsCacheKey,
  displayInputsRuntimeKey,
  displayReaderHighlightWithinBudget,
  displayRuntimeCacheKey,
  displayWorkerTimeoutMs,
  findVirtualIndex,
  initialDisplayWorkerItems,
  normalizeDisplayWorkerResponse,
} from './displayRuntime'

describe('display runtime guards', () => {
  it('keeps cache identities compact and sensitive to content and config changes', () => {
    const first = { id: 'a', index: 0, text: '正文'.repeat(10000), config: { defaultMode: 'card' as const } }
    const second = { ...first, text: `${first.text}变更` }
    const configured = { ...first, config: { defaultMode: 'raw' as const } }

    expect(displayCacheKey(first)).toHaveLength(16)
    expect(displayCacheKey(first)).not.toBe(displayCacheKey(second))
    expect(displayCacheKey(first)).not.toBe(displayCacheKey(configured))
    expect(displayInputsCacheKey([first, second])).not.toBe(displayInputsCacheKey([second, first]))
  })

  it('does not let unsafe runtime objects break cache identity generation', () => {
    const input = Object.create(null, {
      text: { get: () => { throw new Error('bad text') } },
      config: { get: () => { throw new Error('bad config') } },
    }) as unknown as object

    expect(() => displayCacheKey(input)).not.toThrow()
    expect(() => displayInputsCacheKey([input])).not.toThrow()
  })

  it('defers oversized first-pass analysis to the worker with a bounded placeholder', () => {
    const text = `首行标题\n${'正文段落 '.repeat(1024 * 1024)}`
    const input = { id: 'large', index: 0, text }
    const clone = { ...input }
    const cache = new Map<string, ReturnType<typeof buildDisplayItem>>()
    const [pending] = initialDisplayWorkerItems(cache, [input], 32)

    expect(pending.rules[0]?.id).toBe('worker-pending')
    expect(pending.rawText).toBe(text)
    expect(pending.body.length).toBeLessThanOrEqual(1200)
    expect(pending.diagnostics.metrics.charCount).toBe(text.length)
    expect(displayInputsExceedSyncBudget([input], 60)).toBe(true)
    expect(displayInputsExceedSyncBudget([{ text: '短文本' }], 60)).toBe(false)
    expect(displayInputsExceedSyncBudget(Array.from({ length: 61 }, () => ({ text: '' })), 60)).toBe(true)
    expect(displayRuntimeCacheKey(input)).toBe(displayRuntimeCacheKey(input))
    expect(displayRuntimeCacheKey(input)).not.toBe(displayRuntimeCacheKey(clone))
    expect(displayInputsRuntimeKey([input])).not.toBe(displayInputsRuntimeKey([clone]))
    const fallback = boundedSynchronousDisplayItem(cache, input)
    expect(fallback.rules[0]?.id).toBe('bounded-fallback')
    expect(fallback.rawText).toBe(text)
    expect(fallback.body.length).toBeLessThanOrEqual(1200)
  })

  it('accepts bounded worker batches and rejects malformed or out-of-range messages', () => {
    const item = buildDisplayItem({ id: 'a', index: 0, text: '稳定内容' })
    expect(normalizeDisplayWorkerResponse({ jobId: 7, start: 0, items: [item], done: true }, 7, 1)).toMatchObject({
      jobId: 7,
      start: 0,
      done: true,
    })
    expect(normalizeDisplayWorkerResponse({ jobId: 8, start: 0, items: [item], done: true }, 7, 1)).toBeNull()
    expect(normalizeDisplayWorkerResponse({ jobId: 7, start: 1, items: [item], done: true }, 7, 1)).toBeNull()
    expect(normalizeDisplayWorkerResponse({ jobId: 7, start: 0, items: [{}], done: true }, 7, 1)).toBeNull()
  })

  it('scales worker timeouts with bounded workload estimates', () => {
    expect(displayWorkerTimeoutMs([])).toBe(4000)
    expect(displayWorkerTimeoutMs(Array.from({ length: 1000 }, () => ({ text: 'x'.repeat(2000) })))).toBeGreaterThan(4000)
    expect(displayWorkerTimeoutMs(Array.from({ length: 4000 }, () => ({ text: '' })))).toBe(20000)
  })

  it('bounds reader highlighting by source length and match count', () => {
    expect(displayReaderHighlightWithinBudget('需要突出重点', /(重点)/gi)).toBe(true)
    expect(displayReaderHighlightWithinBudget('a'.repeat(2000), /(a)/gi)).toBe(false)
    expect(displayReaderHighlightWithinBudget('正文'.repeat(100_001), /(正文)/gi)).toBe(false)
  })

  it('keeps virtual offsets finite when measurements are stale or invalid', () => {
    const offsets = buildVirtualOffsets(3, 100, new Map([
      [0, 120],
      [1, Number.NaN],
      [2, -10],
    ]))

    expect(offsets).toEqual([0, 120, 220, 320])
    expect(findVirtualIndex(offsets, 0)).toBe(0)
    expect(findVirtualIndex(offsets, 219)).toBe(1)
    expect(findVirtualIndex(offsets, Number.NaN)).toBe(0)
    expect(findVirtualIndex([], 100)).toBe(0)
  })

  it('keeps virtual offsets and display fallback stable with hostile runtime objects', () => {
    const badHeights = {
      get() {
        throw new Error('bad height')
      },
    }
    const source = {}
    Object.defineProperty(source, 'missing', {
      get() {
        throw new Error('bad missing')
      },
    })

    expect(buildVirtualOffsets(3, Symbol('bad-height') as never, badHeights as never)).toEqual([0, 1, 2, 3])
    expect(buildDisplayItem(source as never).rules[0]?.id).toBe('algorithm-fallback')
  })
})
