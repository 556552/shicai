import { afterEach, expect, it, vi } from 'vitest'
import { APPEARANCE_PRESETS, createAppearanceTokens } from './modules/appearancePalette'
import { APPEARANCE_STORAGE_KEY, applyStoredAppearance, readStoredAppearance, subscribeAppearancePreferences } from './modules/appearanceRuntime'
import { readAppearanceColors, saveAppearanceColors } from './modules/appearancePreferences'

afterEach(() => vi.unstubAllGlobals())

const fsModule = 'node:fs'
const vmModule = 'node:vm'
const { readFileSync } = await import(/* @vite-ignore */ fsModule) as { readFileSync: (url: URL, encoding: string) => string }
const { runInNewContext } = await import(/* @vite-ignore */ vmModule) as { runInNewContext: (code: string, context: Record<string, unknown>) => void }
const bootScript = readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<script>([\s\S]*?)<\/script>/)![1]

function environment() {
  const values = new Map<string, string>()
  const properties = new Map<string, string>()
  const root = { dataset: { theme: 'light', appearanceRevision: '' }, getAttribute: () => root.dataset.theme,
    setAttribute: (_key: string, value: string) => { root.dataset.theme = value }, style: {
    [Symbol.iterator]: () => properties.keys(),
    getPropertyValue: (key: string) => properties.get(key) ?? '',
    setProperty: (key: string, value: string) => properties.set(key, value),
    removeProperty: (key: string) => properties.delete(key),
  } }
  const flags = { readDenied: false, removeDenied: false }
  const meta = { content: '' }
  const browser = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }), localStorage: {
    getItem: (key: string) => {
      if (flags.readDenied) throw new DOMException('Denied', 'SecurityError')
      return values.get(key) ?? null
    },
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => {
      if (flags.removeDenied) throw new DOMException('Denied', 'SecurityError')
      values.delete(key)
    },
  } })
  vi.stubGlobal('window', browser)
  const doc = { documentElement: root, querySelectorAll: () => [meta] }
  vi.stubGlobal('document', doc)
  applyStoredAppearance(null)
  return { values, properties, root, flags, meta, browser, doc }
}

it('hands the real first-frame palette to runtime when storage becomes unreadable before mounting', () => {
  const env = environment()
  const colors = APPEARANCE_PRESETS[3].colors!
  const tokens = createAppearanceTokens(colors)
  env.values.set(APPEARANCE_STORAGE_KEY, JSON.stringify({ version: 1, colors, tokens }))
  env.values.set('random-token-studio:theme-mode:v1', JSON.stringify('dark'))
  runInNewContext(bootScript, { window: env.browser, document: env.doc })
  const before = [...env.properties]
  env.flags.readDenied = true
  applyStoredAppearance()
  expect([...env.properties]).toEqual(before)
  expect(readAppearanceColors()).toEqual(colors)
  expect('__rtsAppearanceAtBoot' in env.browser).toBe(false)
  env.root.dataset.theme = 'light'
  applyStoredAppearance()
  expect(env.properties.get('--user-appearance-action-primary')).toBe(tokens['--user-appearance-action-primary-light'])
  env.flags.readDenied = false
  saveAppearanceColors(null)
})

it('applies the successful write directly and retains both theme profiles during temporary read failures', () => {
  const env = environment()
  const first = APPEARANCE_PRESETS[2].colors!
  const next = APPEARANCE_PRESETS[3].colors!
  expect(saveAppearanceColors(first)).toBe(true)
  env.flags.readDenied = true
  expect(saveAppearanceColors(next)).toBe(true)
  expect(readAppearanceColors()).toEqual(next)
  const tokens = createAppearanceTokens(next)
  expect(env.properties.get('--user-appearance-action-primary')).toBe(tokens['--user-appearance-action-primary-light'])
  env.root.dataset.theme = 'dark'
  applyStoredAppearance()
  expect(env.properties.get('--user-appearance-action-primary')).toBe(tokens['--user-appearance-action-primary-dark'])
  expect(env.meta.content).toBe(tokens['--user-appearance-canvas-dark'])
  env.flags.readDenied = false
  expect(readStoredAppearance()?.colors).toEqual(next)
  env.values.delete(APPEARANCE_STORAGE_KEY)
  applyStoredAppearance()
  expect(readStoredAppearance()).toBeNull()
  expect(env.properties.size).toBe(0)
})

it('keeps failed resets unchanged, discards actually invalid caches, and cleans up preference subscribers', () => {
  const env = environment()
  const onChange = vi.fn()
  const release = subscribeAppearancePreferences(onChange)
  const colors = APPEARANCE_PRESETS[1].colors!
  expect(saveAppearanceColors(colors)).toBe(true)
  expect(onChange).toHaveBeenCalledTimes(1)
  const before = [...env.properties]
  env.flags.removeDenied = true
  expect(saveAppearanceColors(null)).toBe(false)
  expect([...env.properties]).toEqual(before)
  expect(onChange).toHaveBeenCalledTimes(1)
  env.properties.set('--test-unrelated', '12px')
  env.values.set(APPEARANCE_STORAGE_KEY, 'invalid-json')
  applyStoredAppearance()
  expect([...env.properties]).toEqual([['--test-unrelated', '12px']])
  expect(readStoredAppearance()).toBeNull()
  expect(onChange).toHaveBeenCalledTimes(2)
  release()
  expect(saveAppearanceColors(colors)).toBe(true)
  expect(onChange).toHaveBeenCalledTimes(2)
  env.flags.removeDenied = false
  saveAppearanceColors(null)
})