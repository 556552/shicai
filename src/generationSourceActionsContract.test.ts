import { describe, expect, it } from 'vitest'
import { INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES } from './contracts/generatedCommands'
import domainControllerSource from './modules/useAppGenerationDomainController.ts?raw'
import sourceActionsSource from './modules/useGenerationSourceActions.ts?raw'

describe('generation source actions contract', () => {
  it('reloads the clicked group after invalidation settings save', () => {
    const selectStart = sourceActionsSource.indexOf('async function selectGroup(')
    const saveIndex = sourceActionsSource.indexOf('await saveSettingsInOrder(nextSettings)', selectStart)
    const loadIndex = sourceActionsSource.indexOf('await loadDataForGroup(groupId, true)', saveIndex)
    const failIndex = sourceActionsSource.indexOf('throw new Error(\'无法打开该素材库\')', loadIndex)

    expect(INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES).toContain('save_app_settings')
    expect(selectStart).toBeGreaterThan(-1)
    expect(saveIndex).toBeGreaterThan(selectStart)
    expect(loadIndex).toBeGreaterThan(saveIndex)
    expect(failIndex).toBeGreaterThan(loadIndex)
    expect(domainControllerSource).toContain('loadDataForGroup: dataRuntime.loadDataForGroup')
  })
})
