import { describe, expect, it, vi } from 'vitest'
import { commitGenerationSource } from './modules/generationSourceActions'
import { INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES } from './contracts/generatedCommands'
import domainControllerSource from './modules/useAppGenerationDomainController.ts?raw'
import sourceActionsSource from './modules/useGenerationSourceActions.ts?raw'

describe('generation source actions contract', () => {
  it('keeps the old scope after a failed save and updates only after a retry succeeds', async () => {
    let finish!: () => void
    const pending = new Promise<void>(resolve => { finish = resolve })
    const options = {
      groups: [{ id: 1 }, { id: 2, categoryId: 7 }], categories: [{ id: 7 }], selectedGroupId: 1,
      persist: vi.fn().mockRejectedValueOnce(new Error('断线')).mockReturnValueOnce(pending), update: vi.fn(), onInvalid: vi.fn(),
    }
    const draft = { kind: 'group' as const, groupId: 2, categoryId: null }
    await expect(commitGenerationSource(draft, options)).rejects.toThrow('断线')
    expect(options.update).not.toHaveBeenCalled()
    const retry = commitGenerationSource(draft, options)
    expect(options.persist).toHaveBeenCalledTimes(2)
    expect(options.update).not.toHaveBeenCalled()
    finish()
    await expect(retry).resolves.toBe(true)
    expect(options.update).toHaveBeenCalledExactlyOnceWith({ kind: 'group', groupId: 2, categoryId: 7 })
  })

  it('reports an unavailable catalog before writing or changing the local scope', async () => {
    const options = { groups: [], categories: [], selectedGroupId: null, persist: vi.fn(), update: vi.fn(), onInvalid: vi.fn() }
    await expect(commitGenerationSource({ kind: 'group', groupId: 1, categoryId: null }, options)).resolves.toBe(false)
    expect(options.onInvalid).toHaveBeenCalledOnce()
    expect(options.persist).not.toHaveBeenCalled()
    expect(options.update).not.toHaveBeenCalled()
  })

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
