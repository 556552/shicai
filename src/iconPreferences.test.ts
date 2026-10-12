import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IconPreferences } from './modules/iconPreferences'
import { WORKSPACE_MODULE_REGISTRY } from './modules/workspaceRegistry'

const KEY = 'random-token-studio:icons:v1'
const CUSTOM: IconPreferences = { weight: 'fine', tone: 'accent', badge: 'circle', symbols: { generator: 'memory' } }
const record = (preferences: IconPreferences) => JSON.stringify({ version: 1, ...preferences })

function browserFixture() {
  const values = new Map<string, string>()
  const properties = new Map<string, string>([['--other-variable', 'preserve']])
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value) }),
    removeItem: vi.fn((key: string) => { values.delete(key) }),
  }
  const browser = Object.assign(new EventTarget(), { localStorage: storage })
  const root = { dataset: { theme: 'dark', iconWeight: '' }, style: {
    setProperty: (key: string, value: string) => properties.set(key, value),
    removeProperty: (key: string) => properties.delete(key),
  } }
  vi.stubGlobal('window', browser)
  vi.stubGlobal('document', { documentElement: root })
  const dispatchStorage = (key: string | null) => browser.dispatchEvent(Object.assign(new Event('storage'), { key }))
  return { values, properties, storage, browser, root, dispatchStorage }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('shared icon preferences', () => {
  it('accepts only registered symbols, canonicalizes default mappings and freezes consumer snapshots', async () => {
    const { normalizeIconPreferences, DEFAULT_ICON_PREFERENCES, iconStrokeWidth } = await import('./modules/iconPreferences')
    for (const value of [null, [], {}, { ...CUSTOM, weight: 'bold' }, { ...CUSTOM, tone: 'red' }, { ...CUSTOM, badge: 'square' },
      { ...CUSTOM, symbols: [] }, { ...CUSTOM, symbols: { unknown: 'memory' } }, { ...CUSTOM, symbols: { generator: 'unknown' } },
      { ...CUSTOM, symbols: { generator: undefined } }, { get weight() { throw new Error('Unsafe getter') } }]) {
      expect(normalizeIconPreferences(value)).toBeNull()
    }
    const defaultMappings = Object.fromEntries(WORKSPACE_MODULE_REGISTRY.map(({ id }) => [id, id]))
    expect(normalizeIconPreferences({ ...DEFAULT_ICON_PREFERENCES, symbols: defaultMappings })).toBe(DEFAULT_ICON_PREFERENCES)
    const input = { ...CUSTOM, symbols: { bazi: 'exam', generator: 'memory', history: 'history' } }
    const normalized = normalizeIconPreferences(input)!
    expect(Object.keys(normalized.symbols)).toEqual(['generator', 'bazi'])
    input.symbols.generator = 'materials'
    expect(normalized.symbols.generator).toBe('memory')
    expect(Object.isFrozen(normalized)).toBe(true)
    expect(Object.isFrozen(normalized.symbols)).toBe(true)
    expect(Reflect.set(normalized, 'weight', 'strong')).toBe(false)
    expect(Reflect.set(normalized.symbols, 'generator', 'exam')).toBe(false)
    let weightReads = 0, symbolReads = 0
    const changing = normalizeIconPreferences({ ...CUSTOM,
      get weight() { return ++weightReads === 1 ? 'fine' : 'unsafe' },
      symbols: { get generator() { return ++symbolReads === 1 ? 'memory' : 'unknown' } },
    })
    expect(changing).toEqual(CUSTOM)
    expect([weightReads, symbolReads]).toEqual([1, 1])
    expect(['regular', 'fine', 'strong'].map((weight) => iconStrokeWidth(weight as IconPreferences['weight']))).toEqual([1.9, 1.6, 2.3])
  })

  it('reads once on load and keeps equivalent snapshots stable without touching unrelated root state', async () => {
    const fixture = browserFixture()
    fixture.values.set(KEY, record(CUSTOM))
    const preferences = await import('./modules/iconPreferences')
    const first = preferences.getIconPreferencesSnapshot()
    for (let index = 0; index < 100; index += 1) expect(preferences.getIconPreferencesSnapshot()).toBe(first)
    expect(fixture.storage.getItem).toHaveBeenCalledTimes(1)
    expect(fixture.root.dataset.iconWeight).toBe('fine')
    expect(fixture.properties.get('--user-icon-stroke')).toBe('1.6')
    fixture.values.set(KEY, JSON.stringify({ version: 1, symbols: { generator: 'memory', history: 'history' }, badge: 'circle', tone: 'accent', weight: 'fine' }))
    preferences.refreshIconPreferences()
    expect(preferences.getIconPreferencesSnapshot()).toBe(first)
    expect(fixture.root.dataset.theme).toBe('dark')
    expect(fixture.properties.get('--other-variable')).toBe('preserve')
  })

  it('restores defaults for missing, malformed, oversized and incompatible records', async () => {
    const fixture = browserFixture()
    const preferences = await import('./modules/iconPreferences')
    for (const raw of [null, 'bad JSON', 'null', '[]', record(CUSTOM).replace('"version":1', '"version":2'),
      record({ ...CUSTOM, weight: 'unsafe' } as never), `${record(CUSTOM)}${' '.repeat(2048)}`]) {
      fixture.values.set(KEY, record(CUSTOM))
      preferences.refreshIconPreferences()
      expect(preferences.getIconPreferencesSnapshot().weight).toBe('fine')
      if (raw === null) fixture.values.delete(KEY)
      else fixture.values.set(KEY, raw)
      preferences.refreshIconPreferences()
      expect(preferences.getIconPreferencesSnapshot()).toBe(preferences.DEFAULT_ICON_PREFERENCES)
      expect(fixture.root.dataset.iconWeight).toBeUndefined()
      expect(fixture.properties.has('--user-icon-stroke')).toBe(false)
      expect(fixture.properties.get('--other-variable')).toBe('preserve')
    }
  })

  it('applies successful writes directly and preserves them while storage reads are denied', async () => {
    const fixture = browserFixture()
    const preferences = await import('./modules/iconPreferences')
    fixture.storage.getItem.mockImplementation(() => { throw new DOMException('Denied', 'SecurityError') })
    expect(preferences.saveIconPreferences(CUSTOM)).toBe(true)
    expect(JSON.parse(fixture.values.get(KEY)!)).toEqual({ version: 1, ...CUSTOM })
    expect(fixture.storage.getItem).toHaveBeenCalledTimes(1)
    const saved = preferences.getIconPreferencesSnapshot()
    preferences.refreshIconPreferences()
    expect(preferences.getIconPreferencesSnapshot()).toBe(saved)
    expect(fixture.properties.get('--user-icon-stroke')).toBe('1.6')
    expect(preferences.saveIconPreferences(preferences.DEFAULT_ICON_PREFERENCES)).toBe(true)
    expect(fixture.values.has(KEY)).toBe(false)
    expect(preferences.getIconPreferencesSnapshot()).toBe(preferences.DEFAULT_ICON_PREFERENCES)
    expect(fixture.properties.has('--user-icon-stroke')).toBe(false)
  })

  it('does not change the applied snapshot or notify on invalid, failed writes or failed resets', async () => {
    const fixture = browserFixture()
    const preferences = await import('./modules/iconPreferences')
    const listener = vi.fn()
    const stop = preferences.subscribeIconPreferences(listener)
    expect(preferences.saveIconPreferences(CUSTOM)).toBe(true)
    const saved = preferences.getIconPreferencesSnapshot()
    expect(listener).toHaveBeenCalledTimes(1)
    fixture.storage.setItem.mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError') })
    fixture.storage.removeItem.mockImplementation(() => { throw new DOMException('Denied', 'SecurityError') })
    expect(preferences.saveIconPreferences({ ...CUSTOM, weight: 'strong' })).toBe(false)
    expect(preferences.saveIconPreferences(preferences.DEFAULT_ICON_PREFERENCES)).toBe(false)
    expect(preferences.saveIconPreferences(null)).toBe(false)
    expect(preferences.getIconPreferencesSnapshot()).toBe(saved)
    expect(fixture.properties.get('--user-icon-stroke')).toBe('1.6')
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
  })

  it('shares storage subscriptions, catches the first-subscribe gap and cleans up the final listener', async () => {
    const fixture = browserFixture()
    const preferences = await import('./modules/iconPreferences')
    const add = vi.spyOn(fixture.browser, 'addEventListener')
    const remove = vi.spyOn(fixture.browser, 'removeEventListener')
    // 模块初始化后、首次订阅前发生跨标签更新；补读必须在原生监听注册后。
    fixture.values.set(KEY, record(CUSTOM))
    const first = vi.fn(), second = vi.fn()
    const stopFirst = preferences.subscribeIconPreferences(first)
    const stopSecond = preferences.subscribeIconPreferences(second)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
    expect(add).toHaveBeenCalledTimes(1)
    expect(add.mock.invocationCallOrder[0]).toBeLessThan(fixture.storage.getItem.mock.invocationCallOrder[1])
    expect(fixture.storage.getItem).toHaveBeenCalledTimes(2)
    fixture.dispatchStorage('unrelated-key')
    expect(fixture.storage.getItem).toHaveBeenCalledTimes(2)
    fixture.values.set(KEY, record({ ...CUSTOM, weight: 'strong' }))
    fixture.dispatchStorage(KEY)
    expect(first).toHaveBeenCalledTimes(2)
    expect(second).toHaveBeenCalledTimes(1)
    expect(fixture.properties.get('--user-icon-stroke')).toBe('2.3')
    fixture.values.clear()
    fixture.dispatchStorage(null)
    expect(preferences.getIconPreferencesSnapshot()).toBe(preferences.DEFAULT_ICON_PREFERENCES)
    expect(first).toHaveBeenCalledTimes(3)
    expect(second).toHaveBeenCalledTimes(2)
    stopFirst()
    stopFirst()
    expect(remove).not.toHaveBeenCalled()
    stopSecond()
    stopSecond()
    expect(remove).toHaveBeenCalledTimes(1)
    fixture.values.set(KEY, record(CUSTOM))
    fixture.dispatchStorage(KEY)
    expect(preferences.getIconPreferencesSnapshot()).toBe(preferences.DEFAULT_ICON_PREFERENCES)
    const stopAgain = preferences.subscribeIconPreferences(first)
    expect(add).toHaveBeenCalledTimes(2)
    expect(preferences.getIconPreferencesSnapshot()).toEqual(CUSTOM)
    stopAgain()
    expect(remove).toHaveBeenCalledTimes(2)
  })

  it('keeps the default snapshot and browser APIs optional outside the client runtime', async () => {
    const preferences = await import('./modules/iconPreferences')
    expect(preferences.getIconPreferencesSnapshot()).toBe(preferences.DEFAULT_ICON_PREFERENCES)
    expect(preferences.saveIconPreferences(CUSTOM)).toBe(false)
    const stop = preferences.subscribeIconPreferences(() => undefined)
    expect(() => preferences.refreshIconPreferences()).not.toThrow()
    expect(() => stop()).not.toThrow()
  })
})