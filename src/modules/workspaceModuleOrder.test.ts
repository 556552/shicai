import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  readStoredWorkspaceModuleOrder,
  reorderWorkspaceModuleInOrder,
  writeStoredWorkspaceModuleOrder,
} from './userExperience'

afterEach(() => vi.unstubAllGlobals())

describe('workspace module drag order', () => {
  it('inserts in either direction without losing modules or mutating the original order', () => {
    const order = [...DEFAULT_WORKSPACE_MODULE_ORDER]
    const first = order[0]
    const last = order.at(-1)!
    const moved = reorderWorkspaceModuleInOrder(order, last, first, 'before')
    expect(moved).toEqual([last, ...order.slice(0, -1)])
    expect(reorderWorkspaceModuleInOrder(moved, last, order.at(-2)!, 'after')).toEqual(order)
    expect(order).toEqual(DEFAULT_WORKSPACE_MODULE_ORDER)
    expect(reorderWorkspaceModuleInOrder(order, first, first, 'after')).toEqual(order)
  })

  it('restores the saved drag order and can reset to the registered defaults', () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('window', { localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    } })
    const order = DEFAULT_WORKSPACE_MODULE_ORDER
    const reordered = reorderWorkspaceModuleInOrder(order, order.at(-1)!, order[0], 'before')
    writeStoredWorkspaceModuleOrder(reordered)
    expect(readStoredWorkspaceModuleOrder()).toEqual(reordered)
    writeStoredWorkspaceModuleOrder(DEFAULT_WORKSPACE_MODULE_ORDER)
    expect(readStoredWorkspaceModuleOrder()).toEqual(DEFAULT_WORKSPACE_MODULE_ORDER)
  })
})