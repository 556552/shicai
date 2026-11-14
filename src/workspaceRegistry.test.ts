import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  WORKSPACE_MODULE_REGISTRY,
  normalizeWorkspaceModuleOrder,
  registeredWorkspaceModules,
  navigationHistoryCount,
  navigationMemoryDueCount,
  preloadWorkspaceModule,
  workspaceModuleAllowed,
  workspaceModuleDescription,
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

  it('deduplicates pending imports and retries a failed module through its alternate identity', async () => {
    const restored = { ready: true }
    const loader = vi.spyOn(workspaceRegistration('generator'), 'load')
      .mockImplementation((retry = false) => retry ? Promise.resolve(restored) : Promise.reject(new Error('offline chunk')))
    try {
      const first = preloadWorkspaceModule('generator')
      expect(preloadWorkspaceModule('generator')).toBe(first)
      await expect(first).rejects.toThrow('offline chunk')
      await expect(preloadWorkspaceModule('generator')).resolves.toBe(restored)
      await expect(preloadWorkspaceModule('generator')).resolves.toBe(restored)
      expect(loader.mock.calls).toEqual([[false], [true]])
    } finally { loader.mockRestore() }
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

  it('does not describe deferred history as zero records', () => {
    expect(navigationHistoryCount({
      deferredResources: ['history'],
      historyPage: { total: 0 },
    })).toBeUndefined()
    expect(navigationHistoryCount({
      historyCatalogTotal: 96,
      deferredResources: ['history'],
      historyPage: { total: 0 },
    })).toBe(96)
    expect(workspaceModuleDescription('history', {})).toBe('生成记录')
    expect(workspaceModuleDescription('history', { history: 96 })).toBe('96 条历史')
  })

  it('does not describe deferred memory as zero due items', () => {
    expect(navigationMemoryDueCount({
      deferredResources: ['memory'],
      memory: { dueReviews: [], summary: { dueCount: 0 } },
    })).toBeUndefined()
    expect(navigationMemoryDueCount({
      memory: { dueReviews: [], summary: { dueCount: 500 } },
    })).toBe(500)
    expect(workspaceModuleDescription('memory', {})).toBe('待学习项')
    expect(workspaceModuleDescription('memory', { memory: 12 })).toBe('12 项待学习')
    expect(workspaceModuleDescription('memory', { memory: 600 })).toBe('500+ 项待学习')
  })
})
