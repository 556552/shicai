import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  WORKSPACE_MODULE_REGISTRY,
  normalizeWorkspaceModuleOrder,
  registeredWorkspaceModules,
  workspaceModuleAllowed,
  workspaceRegistration,
} from './modules/workspaceRegistry'

describe('workspace module registry', () => {
  it('keeps identity, command, permission and loader metadata in one unique registry', () => {
    const ids = WORKSPACE_MODULE_REGISTRY.map((module) => module.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const module of WORKSPACE_MODULE_REGISTRY) {
      expect(module.commandTitle).toBeTruthy()
      expect(module.permission).toBe(`workspace.${module.id}.view`)
      expect(module.load).toBeTypeOf('function')
      expect(workspaceRegistration(module.id)).toBe(module)
    }
  })

  it('normalizes configurable navigation without duplicates or missing primary modules', () => {
    expect(normalizeWorkspaceModuleOrder(['memory', 'memory', 'materials', 'unknown'])).toEqual([
      'memory',
      'materials',
      ...DEFAULT_WORKSPACE_MODULE_ORDER.filter((module) => !['memory', 'materials'].includes(module)),
    ])
    expect(registeredWorkspaceModules({ primary: true })).toEqual(DEFAULT_WORKSPACE_MODULE_ORDER)
  })

  it('applies the same permission capability to every registry consumer', () => {
    expect(workspaceModuleAllowed('history', new Set(['workspace.history.view']))).toBe(true)
    expect(workspaceModuleAllowed('history', new Set(['workspace.materials.view']))).toBe(false)
    expect(workspaceModuleAllowed('history', new Set(['*']))).toBe(true)
  })
})
