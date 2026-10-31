import { afterEach, describe, expect, it, vi } from 'vitest'
import { APPEARANCE_PRESETS, DEFAULT_APPEARANCE_COLORS, createAppearanceTokens, appearancePreviewStyle, normalizeAppearanceColors, readableForegroundColor } from './modules/appearancePalette'
import { APPEARANCE_STORAGE_KEY, applyStoredAppearance, readAppearanceStorage, readStoredAppearance, validateStoredAppearance } from './modules/appearanceRuntime'
import { saveAppearanceColors } from './modules/appearancePreferences'

const fsModule = 'node:fs'
const vmModule = 'node:vm'
const { readFileSync } = await import(/* @vite-ignore */ fsModule) as { readFileSync: (url: URL, encoding: string) => string }
const { runInNewContext } = await import(/* @vite-ignore */ vmModule) as { runInNewContext: (code: string, context: Record<string, unknown>) => void }
const bootScript = readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<script>([\s\S]*?)<\/script>/)![1]
const semanticStylesheet = readFileSync(new URL('./styles/apple-tokens.css', import.meta.url), 'utf8')

// 直接核对界面实际使用的前景，防止缓存验证沿用已退役的灰阶。
function semanticTextColors(theme: string) {
  return ['primary', 'secondary', 'tertiary'].map((role) => {
    const declaration = semanticStylesheet.match(new RegExp(`--semantic-text-${role}:([^;]+);`))![1]
    const colors = declaration.match(/light-dark\(\s*(#[\da-f]{6}),\s*(#[\da-f]{6})\s*\)/i)!
    return colors[theme === 'dark' ? 2 : 1]
  })
}

// 独立 WCAG 亮度 oracle；不以生产算法的结果验证生产算法本身。
function contrast(first: string, second: string) {
  const lum = (hex: string) => {
    const rgb = hex.slice(1).match(/../g)!.map((part) => parseInt(part, 16) / 255)
    const linear = rgb.map((value) => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4))
    return linear.reduce((value, channel, index) => value + channel * [0.2126, 0.7152, 0.0722][index], 0)
  }
  const values = [lum(first), lum(second)].sort((a, b) => a - b)
  return (values[1] + 0.05) / (values[0] + 0.05)
}

afterEach(() => vi.unstubAllGlobals())

describe('user appearance palette', () => {
  it('keeps the default preview and editable seed aligned with the product semantic palette', () => {
    const stylesheet = readFileSync(new URL('./styles/apple-tokens.css', import.meta.url), 'utf8')
    const roles = { accent: 'action-primary', 'accent-hover': 'action-hover', 'accent-pressed': 'action-pressed', selected: 'selected', 'selected-soft': 'selected-bg', surface: 'surface' }
    for (const [alias, role] of Object.entries(roles)) {
      const declaration = stylesheet.match(new RegExp(`--semantic-${role}:([^;]+);`))![1]
      const pair = declaration.match(/light-dark\(\s*(#[\da-f]{6}),\s*(#[\da-f]{6})\s*\)/i)!
      expect(appearancePreviewStyle(null, 'light')[`--apple-${alias}`], role).toBe(pair[1])
      expect(appearancePreviewStyle(null, 'dark')[`--apple-${alias}`], role).toBe(pair[2])
    }
    expect(DEFAULT_APPEARANCE_COLORS.action).toBe(appearancePreviewStyle(null, 'light')['--apple-accent'])
    expect(DEFAULT_APPEARANCE_COLORS.selection).toBe(appearancePreviewStyle(null, 'light')['--apple-selected'])
  })

  it('keeps the default action fill unchanged when the default colours are explicitly applied', () => {
    const tokens = createAppearanceTokens(DEFAULT_APPEARANCE_COLORS)
    expect(tokens['--user-appearance-action-primary-light']).toBe(DEFAULT_APPEARANCE_COLORS.action)
    expect(contrast('#ffffff', tokens['--user-appearance-action-primary-light'])).toBeGreaterThanOrEqual(4.5)
  })

  it('normalizes only hex colours and rejects injected CSS', () => {
    expect(normalizeAppearanceColors({ action: ' #ABC ', selection: '#000000', tint: '#fff' })).toEqual({ action: '#aabbcc', selection: '#000000', tint: '#ffffff' })
    for (const value of [null, [], {}, { action: '#ffffff; color:red', selection: '#000', tint: '#fff' }, { action: 'url(test)', selection: '#000', tint: '#fff' }]) expect(normalizeAppearanceColors(value)).toBeNull()
  })

  it('calibrates content colours against short-hex and dark backgrounds without replacing readable colours', () => {
    for (const background of ['#ffffff', '#24292e', '#f0f0f2']) {
      for (const seed of ['#d73a49', '#e36209', '#6a737d', '#fff', '#000']) {
        expect(contrast(readableForegroundColor(seed, background), background)).toBeGreaterThanOrEqual(4.6)
      }
    }
    expect(readableForegroundColor('#d73a49', '#fff')).toBe(readableForegroundColor('#d73a49', '#ffffff'))
    expect(readableForegroundColor('#1d1d1f', '#ffffff')).toBe('#1d1d1f')
    expect(readableForegroundColor('var(--text)', '#ffffff')).toBe('var(--text)')
  })

  it('keeps extreme and sampled colours readable in both themes', () => {
    expect(contrast('#000000', '#ffffff')).toBe(21)
    const samples = new Set(['#000000', '#ffffff', '#777777', ...APPEARANCE_PRESETS.flatMap((preset) => preset.colors ? [preset.colors.action, preset.colors.selection, preset.colors.tint] : [])])
    for (let red = 0; red < 256; red += 51) for (let green = 0; green < 256; green += 51) for (let blue = 0; blue < 256; blue += 51) samples.add(`#${[red, green, blue].map((part) => part.toString(16).padStart(2, '0')).join('')}`)
    for (const seed of samples) {
      const tokens = createAppearanceTokens({ action: seed, selection: seed, tint: seed })
      expect(Object.keys(tokens)).toHaveLength(38)
      for (const theme of ['light', 'dark']) {
        const color = (role: string) => tokens[`--user-appearance-${role}-${theme}`]
        for (const role of ['action-primary', 'action-hover', 'action-pressed']) expect(contrast('#ffffff', color(role)), `${seed}/${theme}/${role}`).toBeGreaterThanOrEqual(4.5)
        for (const foreground of ['action-on-soft', 'selected', 'brand', 'focus-ring']) for (const background of ['canvas', 'canvas-raised', 'surface', 'surface-muted', 'action-soft', 'selected-bg']) expect(contrast(color(foreground), color(background)), `${seed}/${theme}/${foreground}/${background}`).toBeGreaterThanOrEqual(7)
        for (const foreground of semanticTextColors(theme)) for (const background of ['canvas', 'canvas-raised', 'surface', 'surface-muted', 'surface-sidebar', 'surface-toolbar', 'functional-glass', 'surface-popover']) expect(contrast(foreground, color(background)), `${seed}/${theme}/${foreground}/${background}`).toBeGreaterThanOrEqual(4.5)
        if (theme === 'dark') expect(contrast(color('action-primary'), color('canvas'))).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('persists, changes theme, restores defaults and handles storage failures without changing the applied palette', () => {
    const values = new Map<string, string>()
    const properties = new Map<string, string>()
    const root = { dataset: { theme: 'light', appearanceRevision: '' }, style: {
      get length() { return properties.size },
      [Symbol.iterator]: () => properties.keys(),
      getPropertyValue: (key: string) => properties.get(key) ?? '',
      setProperty: (key: string, value: string) => properties.set(key, value),
      removeProperty: (key: string) => properties.delete(key),
    } }
    const meta = { content: '' }
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) }
    vi.stubGlobal('window', { localStorage: storage, matchMedia: () => ({ matches: true }) })
    vi.stubGlobal('document', { documentElement: root, querySelectorAll: () => [meta] })
    const colors = APPEARANCE_PRESETS[2].colors!
    expect(saveAppearanceColors(colors)).toBe(true)
    expect(properties.size).toBe(19)
    expect(meta.content).toBe(createAppearanceTokens(colors)['--user-appearance-canvas-light'])
    const revision = root.dataset.appearanceRevision
    applyStoredAppearance()
    expect(root.dataset.appearanceRevision).toBe(revision)
    root.dataset.theme = 'dark'
    applyStoredAppearance()
    expect(meta.content).toBe(createAppearanceTokens(colors)['--user-appearance-canvas-dark'])
    const before = [...properties]
    storage.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
    expect(saveAppearanceColors(APPEARANCE_PRESETS[3].colors)).toBe(false)
    expect([...properties]).toEqual(before)
    expect(saveAppearanceColors(null)).toBe(true)
    expect(properties.size).toBe(0)
    expect(meta.content).toBe('#1f1f1f')
    for (const value of ['bad JSON', 'null', '[]', '{"version":2}', '{"version":1,"tokens":{"--bad":"red"}}']) {
      values.set(APPEARANCE_STORAGE_KEY, value)
      expect(readStoredAppearance()).toBeNull()
    }
    storage.getItem = () => { throw new DOMException('Denied', 'SecurityError') }
    expect(readStoredAppearance()).toBeNull()
    expect(() => applyStoredAppearance()).not.toThrow()
  })

  it('executes the real first-paint script and restores the same variables and browser chrome as runtime', () => {
    const colors = APPEARANCE_PRESETS[1].colors!
    const valid = { version: 1, colors, tokens: createAppearanceTokens(colors) }
    const invalidTokens = { ...valid, tokens: { ...valid.tokens, '--user-appearance-canvas-light': 'url(https://invalid.test)' } }
    for (const stored of [valid, invalidTokens, { ...valid, version: 2 }, null, []]) for (const mode of ['system', 'light', 'dark']) for (const systemDark of [false, true]) {
      const properties = new Map<string, string>()
      const root = { dataset: {} as Record<string, string>, getAttribute: () => root.dataset.theme ?? null,
        setAttribute: (_key: string, value: string) => { root.dataset.theme = value },
        style: { [Symbol.iterator]: () => properties.keys(), getPropertyValue: (key: string) => properties.get(key) ?? '',
          setProperty: (key: string, value: string) => properties.set(key, value), removeProperty: (key: string) => properties.delete(key) } }
      const metas = [{ content: '' }, { content: '' }]
      const browser = { localStorage: { getItem: (key: string) => JSON.stringify(key === APPEARANCE_STORAGE_KEY ? stored : mode) }, matchMedia: () => ({ matches: systemDark }) }
      const doc = { documentElement: root, querySelectorAll: () => metas }
      runInNewContext(bootScript, { window: browser, document: doc })
      const bootProperties = [...properties]
      const bootMeta = metas.map((meta) => meta.content)
      vi.stubGlobal('window', browser)
      vi.stubGlobal('document', doc)
      applyStoredAppearance()
      expect([...properties]).toEqual(bootProperties)
      expect(metas.map((meta) => meta.content)).toEqual(bootMeta)
      expect(properties.size).toBe(stored === valid ? 19 : 0)
      const dark = mode === 'dark' || (mode === 'system' && systemDark)
      expect(bootMeta[0]).toBe(stored === valid ? valid.tokens[`--user-appearance-canvas-${dark ? 'dark' : 'light'}`] : dark ? '#1f1f1f' : '#f5f5f7')
    }
  })

  it('rejects colour-shaped corrupted caches in runtime and the real first frame', () => {
    const colors = APPEARANCE_PRESETS[1].colors!
    const valid = { version: 1, colors, tokens: createAppearanceTokens(colors) }
    const whiteTokens = Object.fromEntries(Object.keys(valid.tokens).map((key) => [key, '#ffffff']))
    // 旧灰阶能通过的深色面，实际辅助文字只有约4:1；动作文字仍满足7:1以隔离本项校验。
    const unreadableMuted: Record<string, string> = { ...valid.tokens, '--user-appearance-surface-muted-dark': '#424242' }
    for (const role of ['action-on-soft', 'selected', 'brand', 'focus-ring']) unreadableMuted[`--user-appearance-${role}-dark`] = '#ffffff'
    expect(contrast(semanticTextColors('dark')[1], unreadableMuted['--user-appearance-surface-muted-dark'])).toBeLessThan(4.5)
    const cases = [
      JSON.stringify({ ...valid, tokens: whiteTokens }),
      JSON.stringify({ ...valid, tokens: unreadableMuted }),
      JSON.stringify({ ...valid, colors: { ...colors, action: [colors.action] } }),
      JSON.stringify({ ...valid, tokens: { ...valid.tokens, '--user-appearance-action-on-soft-light': '#ffffff' } }),
      JSON.stringify({ ...valid, tokens: { ...valid.tokens, '--user-appearance-canvas-dark': '#ffffff' } }),
      JSON.stringify({ ...valid, tokens: { ...valid.tokens, '--user-appearance-canvas-raised-light': valid.tokens['--user-appearance-canvas-light'] } }),
      JSON.stringify(valid).padEnd(8193, ' '),
    ]
    for (const raw of cases) {
      const properties = new Map<string, string>()
      const root = { dataset: {} as Record<string, string>, getAttribute: () => null,
        setAttribute: (_key: string, value: string) => { root.dataset.theme = value },
        style: { setProperty: (key: string, value: string) => properties.set(key, value) } }
      const browser = { localStorage: { getItem: (key: string) => key === APPEARANCE_STORAGE_KEY ? raw : '"light"' }, matchMedia: () => ({ matches: false }) }
      vi.stubGlobal('window', browser)
      expect(readStoredAppearance()).toBeNull()
      runInNewContext(bootScript, { window: browser, document: { documentElement: root, querySelectorAll: () => [] } })
      expect(properties.size).toBe(0)
    }
  })

  it('retains readable v1 products from 512 independent extreme combinations and the 216-colour grid', () => {
    const seeds = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff']
    const check = (colors: { action: string; selection: string; tint: string }) => {
      const stored = { version: 1, colors, tokens: createAppearanceTokens(colors) }
      expect(validateStoredAppearance(stored), JSON.stringify(colors)).toEqual(stored)
    }
    for (const action of seeds) for (const selection of seeds) for (const tint of seeds) check({ action, selection, tint })
    for (let red = 0; red < 256; red += 51) for (let green = 0; green < 256; green += 51) for (let blue = 0; blue < 256; blue += 51) {
      const seed = `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
      check({ action: seed, selection: seed, tint: seed })
    }
  })

  it('normalizes cached hex case, distinguishes unavailable storage, and bounds parsing at 8192 characters', () => {
    const colors = APPEARANCE_PRESETS[3].colors!
    const valid = { version: 1, colors, tokens: createAppearanceTokens(colors) }
    const uppercase = { ...valid, colors: Object.fromEntries(Object.entries(colors).map(([key, color]) => [key, color.toUpperCase()])),
      tokens: Object.fromEntries(Object.entries(valid.tokens).map(([key, color]) => [key, color.toUpperCase()])) }
    expect(validateStoredAppearance(uppercase)).toEqual(valid)
    const properties = new Map<string, string>()
    const root = { dataset: {} as Record<string, string>, getAttribute: () => 'light', setAttribute: () => undefined,
      style: { setProperty: (key: string, value: string) => properties.set(key, value) } }
    const browser = { localStorage: { getItem: () => JSON.stringify(uppercase) }, matchMedia: () => ({ matches: false }) }
    runInNewContext(bootScript, { window: browser, document: { documentElement: root, querySelectorAll: () => [] } })
    expect([...properties.values()]).toEqual(Object.entries(valid.tokens).filter(([key]) => key.endsWith('-light')).map(([, color]) => color))
    const raw = JSON.stringify(valid).padEnd(8192, ' ')
    vi.stubGlobal('window', { localStorage: { getItem: () => raw } })
    expect(readAppearanceStorage()).toEqual({ value: valid, unavailable: false })
    vi.stubGlobal('window', { localStorage: { getItem: () => `${raw} ` } })
    expect(readAppearanceStorage()).toEqual({ value: null, unavailable: false })
    vi.stubGlobal('window', { localStorage: { getItem: () => 'bad JSON' } })
    expect(readAppearanceStorage()).toEqual({ value: null, unavailable: false })
    vi.stubGlobal('window', { localStorage: { getItem: () => { throw new DOMException('Denied', 'SecurityError') } } })
    expect(readAppearanceStorage()).toEqual({ value: null, unavailable: true })
    expect(validateStoredAppearance({ get version() { throw new Error('Invalid record') } })).toBeNull()
  })
})