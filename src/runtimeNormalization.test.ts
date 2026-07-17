import { describe, expect, it } from 'vitest'
import { normalizeDocumentImportPreset, readDocumentImportPresets, writeDocumentImportPresets } from './documentImportPresets'
import { normalizeAutomationState, normalizeAutomationTask } from './modules/automationTypes'
import {
  normalizeThemeMode,
  quickToggleThemeMode,
  rememberRecentOpenEntry,
  resolveThemeMode,
  writeRecentOpenEntries,
} from './modules/userExperience'

describe('runtime normalization guards', () => {
  it('keeps automation task settings stable with unsafe runtime values', () => {
    const unsafeValue = {
      toString() {
        throw new Error('bad text')
      },
      valueOf() {
        throw new Error('bad number')
      },
    }
    const taskSource = {
      enabled: true,
      intervalMinutes: unsafeValue,
      lastMessage: unsafeValue,
      historyRetentionDays: unsafeValue,
    }
    const stateSource = {
      get tasks() {
        throw new Error('bad tasks')
      },
    }

    expect(normalizeAutomationTask('generate', taskSource as never).intervalMinutes).toBe(1440)
    expect(normalizeAutomationTask('bad-kind' as never, taskSource as never).kind).toBe('generate')
    expect(normalizeAutomationTask('toString' as never, taskSource as never).kind).toBe('generate')
    expect(normalizeAutomationTask('history_cleanup', taskSource as never).historyRetentionDays).toBe(90)
    expect(normalizeAutomationState(stateSource).tasks.generate.intervalMinutes).toBe(1440)
  })

  it('keeps document import presets stable with unsafe nested config values', () => {
    const unsafeValue = {
      toString() {
        throw new Error('bad preset text')
      },
      valueOf() {
        throw new Error('bad preset number')
      },
    }
    const splitOptions = {
      get mode() {
        throw new Error('bad mode')
      },
      separator: unsafeValue,
      minChars: unsafeValue,
      maxChars: unsafeValue,
    }

    const preset = normalizeDocumentImportPreset({
      id: unsafeValue,
      name: unsafeValue,
      splitOptions,
      renderScale: unsafeValue,
      imageQuality: unsafeValue,
      autoSliceHeight: unsafeValue,
      titleTemplate: unsafeValue,
      version: unsafeValue,
    } as never)

    expect(preset?.name).toBe('文档拆分预设')
    expect(preset?.splitOptions.mode).toBe('auto')
    expect(preset?.renderScale).toBe(1.55)
    expect(readDocumentImportPresets()).toEqual([])
    expect(() => writeDocumentImportPresets([])).not.toThrow()
  })

  it('keeps local user preferences stable with unsafe runtime values', () => {
    const unsafeValue = {
      toString() {
        throw new Error('bad preference text')
      },
      valueOf() {
        throw new Error('bad preference number')
      },
    }

    expect(normalizeThemeMode(unsafeValue)).toBe('system')
    expect(resolveThemeMode('system', true)).toBe('dark')
    expect(resolveThemeMode('system', false)).toBe('light')
    expect(quickToggleThemeMode('system', true)).toBe('light')
    expect(quickToggleThemeMode('system', false)).toBe('dark')
    expect(rememberRecentOpenEntry(null as never, { id: '1', title: '素材库', kind: 'module' } as never)).toHaveLength(1)
    expect(rememberRecentOpenEntry(null as never, unsafeValue as never)).toEqual([])
    expect(() => writeRecentOpenEntries(null as never)).not.toThrow()
  })
})
