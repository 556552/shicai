import { afterEach, expect, it, vi } from 'vitest'
import { createGeneratorInspectorViewModel } from './generatorViewModels'

function fixture(applyPreset = vi.fn(() => Promise.resolve())) {
  const selectedPreset = { id: 1, name: '规则预设' }
  const setSelectedId = vi.fn()
  const common = {
    data: { presets: [selectedPreset], groups: [] },
    generation: {
      generation: { core: {}, feedback: {}, output: {}, preset: { setSelectedId }, source: { scope: null } },
      random: { advanced: {}, diagnostics: {}, exclusion: {}, policy: {} },
      result: { draft: {} },
    },
    rules: { randomPoolRisk: { errors: [] } },
  }
  const actions = { result: {}, presentation: {}, display: {}, presets: { applyPreset }, source: {}, random: {} }
  const view = createGeneratorInspectorViewModel(common as never, {} as never, actions as never)
  return { preset: view.preset, applyPreset, selectedPreset, setSelectedId }
}

afterEach(() => vi.unstubAllGlobals())

it('reports a rejected preset selection through the UI action error handler', async () => {
  const error = new Error('预设来源模块加载失败')
  const reportError = vi.fn()
  vi.stubGlobal('reportError', reportError)
  const f = fixture(vi.fn(() => Promise.reject(error)))
  f.preset.onPresetSelect(1)
  await Promise.resolve()
  await Promise.resolve()
  expect(f.applyPreset).toHaveBeenCalledExactlyOnceWith(f.selectedPreset)
  expect(reportError).toHaveBeenCalledExactlyOnceWith(error)
})

it('clears a missing preset without applying a different preset', () => {
  const f = fixture()
  f.preset.onPresetSelect(99)
  expect(f.setSelectedId).toHaveBeenCalledExactlyOnceWith(null)
  expect(f.applyPreset).not.toHaveBeenCalled()
})