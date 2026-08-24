import { describe, expect, it } from 'vitest'
import { normalizeDocumentImportPreset, readDocumentImportPresets, writeDocumentImportPresets } from './documentImportPresets'
import { normalizeAutomationState, normalizeAutomationTask } from './modules/automationTypes'
import {
  normalizeThemeMode,
  quickToggleThemeMode,
  rememberRecentOpenEntry,
  resolveRecentOpenEntries,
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
    })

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

  it('resolves recent material names and counts from current library data', () => {
    const openedAt = '2026-08-11T00:00:00.000Z'
    const resolved = resolveRecentOpenEntries([
      { id: 'material-group:7', kind: 'material_group', title: '旧名称', subtitle: '0 条素材', groupId: 7, openedAt },
      { id: 'module:history', kind: 'module', title: '历史', openedAt },
    ], [{ id: 7, name: '算法素材', itemCount: 3 }])

    expect(resolved[0]).toMatchObject({ title: '算法素材', subtitle: '3 条素材' })
    expect(resolved[1]?.title).toBe('历史')
  })

  it('dedupes recent material libraries by groupId even when entry ids differ', () => {
    const first = rememberRecentOpenEntry([], {
      id: 'global-search-result:material:9:4',
      kind: 'material_group',
      title: '随机抽取测试样本',
      groupId: 4,
      openedAt: '2026-08-24T00:00:00.000Z',
    })
    const next = rememberRecentOpenEntry(first, {
      id: 'material-group:4',
      kind: 'material_group',
      title: '新手示例素材库',
      groupId: 4,
      openedAt: '2026-08-24T00:01:00.000Z',
    })
    expect(next).toHaveLength(1)
    expect(next[0]?.id).toBe('material-group:4')
  })
})
