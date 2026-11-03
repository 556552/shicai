import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  actionCounterEffectPreferencesKey,
  actionCounterEffectRenderConfig,
  DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES,
  normalizeActionCounterEffectPreferences,
  readActionCounterEffectPreferences,
  writeActionCounterEffectPreferences,
} from './actionCounterEffectPreferences'

afterEach(() => vi.unstubAllGlobals())

function mockStorage() {
  const values = new Map<string, string>()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  })
  return values
}

describe('action counter effect preferences', () => {
  it('normalizes registered packs and bounded integer durations', () => {
    expect(normalizeActionCounterEffectPreferences({ pack: ' Noir ', durationMs: 2_400.6, showQuotes: false }))
      .toEqual({ pack: 'noir', durationMs: 2_401, showQuotes: false })
    expect(normalizeActionCounterEffectPreferences({ pack: 'spider-verse', durationMs: 1 }).durationMs).toBe(1_200)
    expect(normalizeActionCounterEffectPreferences({ pack: 'spider-quotes', durationMs: 10_001 }).durationMs).toBe(10_000)
    expect(Object.isFrozen(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES)).toBe(true)
  })

  it('falls back for malformed input and disables captions only for explicit false', () => {
    for (const value of [null, undefined, [], 'noir', 42]) {
      expect(normalizeActionCounterEffectPreferences(value)).toEqual(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES)
    }
    for (const durationMs of [NaN, Infinity, -1, 0, '2400', true, null]) {
      expect(normalizeActionCounterEffectPreferences({ pack: 'unregistered', durationMs, showQuotes: 0 }))
        .toEqual(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES)
    }
  })

  it('isolates scope segments even when names contain separators or encoded characters', () => {
    const scopes = [['a:b', 'c'], ['a', 'b:c'], ['a', 'b%3Ac'], ['a/b', 'c'], ['a', 'b/c'], ['global', '点击计数']]
    const keys = scopes.map(([type, key]) => actionCounterEffectPreferencesKey(type, key))
    expect(new Set(keys).size).toBe(scopes.length)
    expect(keys[0]).toContain(':a%3Ab:c')
    expect(keys[5]).toContain(encodeURIComponent('点击计数'))
    const values = mockStorage()
    expect(writeActionCounterEffectPreferences(keys[0], { pack: 'noir', durationMs: 3_000, showQuotes: false })).toBe(true)
    expect(readActionCounterEffectPreferences(keys[1])).toEqual(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES)
    expect(values.size).toBe(1)
  })

  it('round trips a versioned preference without persisting media or caption content', () => {
    const values = mockStorage()
    const preference = { pack: 'noir', durationMs: 3_000, showQuotes: false }
    expect(writeActionCounterEffectPreferences('counter', { ...preference, media: '/private.mp4', quotes: 'custom caption' })).toBe(true)
    expect(JSON.parse(values.get('counter')!)).toEqual({ version: 1, ...preference })
    expect(readActionCounterEffectPreferences('counter')).toEqual(preference)
  })

  it('rejects missing versions, unknown versions, corrupt and oversized stored data', () => {
    const values = mockStorage()
    const valid = JSON.stringify({ version: 1, pack: 'noir', durationMs: 3_000, showQuotes: false })
    for (const raw of ['{broken', 'null', '[]', '{"pack":"noir"}', '{"version":2,"pack":"noir"}', '{"version":"1","pack":"noir"}', valid.padEnd(4_097)]) {
      values.set('counter', raw)
      expect(readActionCounterEffectPreferences('counter')).toEqual(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES)
    }
    values.set('counter', valid.padEnd(4_096))
    expect(readActionCounterEffectPreferences('counter').pack).toBe('noir')
    values.set('counter', '{"version":1,"pack":"unknown","durationMs":"bad","showQuotes":false}')
    expect(readActionCounterEffectPreferences('counter')).toEqual({ ...DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES, showQuotes: false })
  })

  it('keeps preferences optional when browser storage is absent or denied', () => {
    const fail = () => { throw new Error('storage denied') }
    for (const browser of [undefined, { localStorage: { getItem: fail, setItem: fail } }, { get localStorage() { return fail() } }]) {
      vi.stubGlobal('window', browser)
      expect(readActionCounterEffectPreferences('counter')).toEqual(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES)
      expect(writeActionCounterEffectPreferences('counter', DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES)).toBe(false)
    }
  })

  it('maps visibility to the shared renderer while leaving captions configurable', () => {
    expect(actionCounterEffectRenderConfig(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES))
      .toEqual({ pack: 'spider-quotes', durationMs: 4_800, quotes: undefined })
    expect(actionCounterEffectRenderConfig({ pack: 'noir', durationMs: 3_000, showQuotes: false }))
      .toEqual({ pack: 'noir', durationMs: 3_000, quotes: false })
  })
})