import { describe, expect, it } from 'vitest'
import generationControllerSource from './modules/useAppGenerationDomainController.ts?raw'
import historySource from './modules/useHistoryActions.ts?raw'
import presetSource from './modules/useGenerationPresetActions.ts?raw'

describe('history and preset actions contract', () => {
  it('keeps history and preset mutations outside the application shell', () => {
    expect(generationControllerSource).toContain('useHistoryActions({')
    expect(generationControllerSource).toContain('useGenerationPresetActions({')
    expect(generationControllerSource).not.toContain('async function toggleHistoryFavorite')
    expect(generationControllerSource).not.toContain('async function savePreset')
  })

  it('keeps online history favorites and offline fallback on the same mutation path', () => {
    const mutationIndex = historySource.indexOf('await offlineEdits.runMutation({')
    const backendIndex = historySource.indexOf('await backend.toggleHistoryFavorite(', mutationIndex)
    const onlineStateIndex = historySource.indexOf('applyFavoriteState()', backendIndex)
    const offlinePatchIndex = historySource.indexOf('patchOfflineHistoryEntry(entry.id, nextFavorite)', onlineStateIndex)

    expect(mutationIndex).toBeGreaterThan(-1)
    expect(backendIndex).toBeGreaterThan(mutationIndex)
    expect(onlineStateIndex).toBeGreaterThan(backendIndex)
    expect(offlinePatchIndex).toBeGreaterThan(onlineStateIndex)
  })

  it('resolves a preset source before changing controls and persists the resulting settings', () => {
    const countIndex = presetSource.indexOf('setGenerationCount(preset.countRequested)')
    const sourceIndex = presetSource.indexOf('await changeGenerationSource(presetScope)')
    const persistIndex = presetSource.indexOf('void persistSettings({', sourceIndex)

    expect(countIndex).toBeGreaterThan(-1)
    expect(sourceIndex).toBeGreaterThan(-1)
    expect(countIndex).toBeGreaterThan(sourceIndex)
    expect(persistIndex).toBeGreaterThan(countIndex)
  })
})
