import { describe, expect, it } from 'vitest'
import { INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES } from './contracts/generatedCommands'
import domainControllerSource from './modules/useAppGenerationDomainController.ts?raw'
import sourceActionsSource from './modules/useGenerationSourceActions.ts?raw'

describe('generation source actions contract', () => {
  it('opens a group by switching the view without blocking on settings save', () => {
    const selectStart = sourceActionsSource.indexOf('async function selectGroup(')
    const activateIndex = sourceActionsSource.indexOf('activateGroup(groupId)', selectStart)
    const followIndex = sourceActionsSource.indexOf('setSingleGenerationGroup(groupId, false)', selectStart)
    const persistIndex = sourceActionsSource.indexOf('void persistSettings({', followIndex)

    expect(INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES).toContain('save_app_settings')
    expect(selectStart).toBeGreaterThan(-1)
    expect(activateIndex).toBeGreaterThan(selectStart)
    expect(followIndex).toBeGreaterThan(activateIndex)
    expect(persistIndex).toBeGreaterThan(followIndex)
    expect(sourceActionsSource.slice(selectStart, persistIndex + 280)).toContain('defaultGroupId: groupId')
    expect(sourceActionsSource.slice(selectStart, persistIndex + 280)).toContain('generationSourceScope:')
    expect(domainControllerSource).toContain('activateGroup: dataRuntime.activateGroup')
    expect(domainControllerSource).toContain('persistSettings: display.persistSettings')
  })
})
