import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES,
  MATERIAL_SECTION_RANDOM_PREFERENCES_KEY,
  normalizeMaterialSectionRandomPreferences,
  readMaterialSectionRandomPreferences,
  writeMaterialSectionRandomPreferences,
} from './materialSectionRandomPreferences'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('material section random preferences', () => {
  it('normalizes invalid stored values to stable public defaults', () => {
    expect(normalizeMaterialSectionRandomPreferences({
      splitMode: 'unknown',
      smartMode: 'unsafe',
      generationCount: 99_999,
      separator: '',
      exportFormat: 'xml',
    })).toEqual({
      ...DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES,
      generationCount: 10_000,
    })
  })

  it('persists the last split mode, strength, count, and custom rules', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    })
    const preferences = normalizeMaterialSectionRandomPreferences({
      splitMode: 'all',
      smartMode: 'balanced',
      generationCount: 12,
      allowRepeat: true,
      customHeadingRuleText: '1|模块|^模块',
      exportFormat: 'json',
    })

    writeMaterialSectionRandomPreferences(preferences)

    expect(values.has(MATERIAL_SECTION_RANDOM_PREFERENCES_KEY)).toBe(true)
    expect(readMaterialSectionRandomPreferences()).toEqual(preferences)
  })
})
