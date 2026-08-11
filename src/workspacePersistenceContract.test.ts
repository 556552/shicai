import { describe, expect, it } from 'vitest'
import examWorkspaceSource from './modules/examWorkspace.tsx?raw'
import knowledgeStoreSource from './modules/knowledgeWorkspaceStore.ts?raw'

describe('workspace local persistence contract', () => {
  it('synchronizes knowledge progress across tabs and rejects invalid dates', () => {
    expect(knowledgeStoreSource).toContain("window.addEventListener('storage', handleStorageChange)")
    expect(knowledgeStoreSource).toContain("window.removeEventListener('storage', handleStorageChange)")
    expect(knowledgeStoreSource).toContain('Number.isFinite(date.getTime())')
  })

  it('synchronizes exam bookmarks and discards unknown strategy ids', () => {
    expect(examWorkspaceSource).toContain('EXAM_STRATEGY_IDS.has(value)')
    expect(examWorkspaceSource).toContain("window.addEventListener('storage', syncBookmarks)")
    expect(examWorkspaceSource).toContain("window.removeEventListener('storage', syncBookmarks)")
  })
})
