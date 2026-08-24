import { describe, expect, it } from 'vitest'
import materialControllerSource from './modules/useAppMaterialDomainController.ts?raw'
import itemActionsSource from './modules/useMaterialItemActions.ts?raw'
import starterExampleSource from './modules/createMaterialLibraryStarterExample.ts?raw'
import libraryActionsSource from './modules/useMaterialLibraryActions.ts?raw'

describe('material actions contract', () => {
  it('keeps item and library mutations outside the application shell', () => {
    expect(materialControllerSource).toContain('useMaterialItemActions({')
    expect(materialControllerSource).toContain('useMaterialLibraryActions({')
    expect(materialControllerSource).not.toContain('async function saveItem(')
    expect(materialControllerSource).not.toContain('async function createMaterialCategory(')
  })

  it('keeps material edits on one online and offline mutation path', () => {
    const mutationIndex = itemActionsSource.indexOf('await offlineEdits.runMutation({')
    const backendIndex = itemActionsSource.indexOf('await backend.updateItem(', mutationIndex)
    const onlineApplyIndex = itemActionsSource.indexOf('applyData(result.data)', backendIndex)
    const offlinePatchIndex = itemActionsSource.indexOf('patchOfflineMaterialItem(id,', onlineApplyIndex)

    expect(mutationIndex).toBeGreaterThan(-1)
    expect(backendIndex).toBeGreaterThan(mutationIndex)
    expect(onlineApplyIndex).toBeGreaterThan(backendIndex)
    expect(offlinePatchIndex).toBeGreaterThan(onlineApplyIndex)
  })

  it('persists material library pins through settings instead of a group column', () => {
    expect(libraryActionsSource).toContain('async function togglePinnedMaterialGroup(')
    expect(libraryActionsSource).toContain('await persistSettings({ pinnedMaterialGroupIds: result.ids })')
    expect(libraryActionsSource).toContain('const nextIds = currentIds.filter((id) => id !== deletedGroupId)')
    expect(libraryActionsSource).toContain('await persistSettings({ pinnedMaterialGroupIds: nextIds })')
  })

  it('keeps category deletion behind confirmation', () => {
    const confirmIndex = libraryActionsSource.indexOf('void requestConfirm({')
    const deleteIndex = libraryActionsSource.indexOf('await backend.deleteMaterialCategory(', confirmIndex)

    expect(confirmIndex).toBeGreaterThan(-1)
    expect(deleteIndex).toBeGreaterThan(confirmIndex)
  })

  it('loads starter materials before quotes and switches the current workspace onto them', () => {
    expect(libraryActionsSource).toContain('await loadMaterialLibraryStarterExample({')
    const materialIndex = starterExampleSource.indexOf('await backend.addComplexItems(')
    const quoteIndex = starterExampleSource.indexOf('await quoteBackend.addQuotes(', materialIndex)
    const applyIndex = starterExampleSource.indexOf('applyData({', quoteIndex)
    const scopeIndex = starterExampleSource.indexOf('setGenerationSourceScope(starterScope)', applyIndex)
    const quoteSelectIndex = starterExampleSource.indexOf('selectQuoteGroup(quoteGroup.id)', applyIndex)

    expect(materialIndex).toBeGreaterThan(-1)
    expect(quoteIndex).toBeGreaterThan(materialIndex)
    expect(applyIndex).toBeGreaterThan(quoteIndex)
    expect(scopeIndex).toBeGreaterThan(applyIndex)
    expect(quoteSelectIndex).toBeGreaterThan(applyIndex)
    expect(starterExampleSource).toContain('activeGroupId: materialGroup.id')
  })

  it('switches generation onto a newly created library', () => {
    const createStart = libraryActionsSource.indexOf('async function createMaterialGroup(')
    const applyIndex = libraryActionsSource.indexOf('applyData(result.data)', createStart)
    const scopeIndex = libraryActionsSource.indexOf('setGenerationSourceScope(scope)', applyIndex)

    expect(createStart).toBeGreaterThan(-1)
    expect(applyIndex).toBeGreaterThan(createStart)
    expect(scopeIndex).toBeGreaterThan(applyIndex)
    expect(libraryActionsSource.slice(createStart, scopeIndex + 200)).toContain('generationSourceScope: scope')
  })
})
