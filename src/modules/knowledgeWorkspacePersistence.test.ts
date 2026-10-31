import { afterEach, describe, expect, it, vi } from 'vitest'
import workspaceSource from './knowledgeWorkspace.tsx?raw'
import { localKnowledgeTestDatabase } from '../../tests/helpers/localKnowledgeDatabase'

const hooks = vi.hoisted(() => ({ subscribe: null as null | ((listener: () => void) => () => void) }))
vi.mock('react', () => ({
  useSyncExternalStore: (subscribe: (listener: () => void) => () => void, getSnapshot: () => unknown) => {
    hooks.subscribe = subscribe
    return getSnapshot()
  },
}))

const STORAGE_KEY = 'random-token-studio:ai-knowledge-entries:v1'
const SELECTION_KEY = `${STORAGE_KEY}:selection`
const draft = { body: '正文'.repeat(10_000), category: '测试', sourceLabel: '', sourceUrl: '', summary: '摘要', tags: [], title: '条目' }
const entries = [0, 1].map((index) => ({ ...draft, id: `custom:${index}`, createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z' }))
const legacy = { customEntries: entries, selectedEntryId: entries[0].id, version: 1 }

async function setup(selection?: string) {
  vi.resetModules()
  const values = new Map([[STORAGE_KEY, JSON.stringify(legacy)]])
  if (selection !== undefined) values.set(SELECTION_KEY, selection)
  const callbacks = new Map<string, (event: { key: string | null; newValue: string | null }) => void>()
  const setItem = vi.fn((key: string, value: string) => { values.set(key, value) })
  const database = localKnowledgeTestDatabase()
  vi.stubGlobal('indexedDB', database.indexedDB)
  vi.stubGlobal('window', {
    localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem },
    addEventListener: (name: string, callback: (event: { key: string | null; newValue: string | null }) => void) => callbacks.set(name, callback),
    removeEventListener: (name: string) => callbacks.delete(name),
  })
  const store = await import('./knowledgeWorkspaceStore')
  const snapshot = () => store.useKnowledgeWorkspaceState()
  snapshot()
  return { store, values, setItem, callbacks, snapshot, database }
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('knowledge selection persistence', () => {
  it('restores legacy snapshots and validates the independent selection preference', async () => {
    expect((await setup()).snapshot().selectedEntryId).toBe('custom:0')
    expect((await setup('custom:1')).snapshot().selectedEntryId).toBe('custom:1')
    expect((await setup('custom:missing')).snapshot().selectedEntryId).toBe('custom:0')
  })

  it('writes only a small preference when opening an entry and preserves content identity', async () => {
    const { store, values, setItem, snapshot } = await setup()
    const before = snapshot()
    const savedContents = values.get(STORAGE_KEY)
    store.selectKnowledgeEntry('custom:1')
    expect(snapshot().selectedEntryId).toBe('custom:1')
    expect(snapshot().customEntries).toBe(before.customEntries)
    expect(values.get(STORAGE_KEY) === savedContents).toBe(true)
    expect(setItem.mock.calls).toEqual([[SELECTION_KEY, 'custom:1']])
    store.selectKnowledgeEntry('custom:1')
    store.selectKnowledgeEntry('custom:missing')
    expect(setItem).toHaveBeenCalledTimes(1)
  })

  it('keeps content edits and deletion durable with a valid selection', async () => {
    const { store, values, snapshot, database } = await setup()
    const saved = () => database.records.get(STORAGE_KEY) as typeof legacy
    const added = await store.addCustomKnowledgeEntry({ ...draft, title: '新增' })
    expect(snapshot().selectedEntryId).toBe(added.id)
    expect(values.get(SELECTION_KEY)).toBe(added.id)
    expect(saved().customEntries[0].id).toBe(added.id)
    await store.updateCustomKnowledgeEntry(added.id, { ...draft, title: '修改' })
    expect(saved().customEntries[0].title).toBe('修改')
    await store.deleteCustomKnowledgeEntry(added.id)
    expect(snapshot().selectedEntryId).not.toBe(added.id)
    expect(values.get(SELECTION_KEY)).toBe(snapshot().selectedEntryId)
    expect(saved().customEntries).toHaveLength(2)
  })

  it('synchronizes selection, committed content edits, removed preferences and storage clears', async () => {
    const { store, values, callbacks, setItem, snapshot, database } = await setup()
    const changed = vi.fn()
    const unsubscribe = hooks.subscribe!(changed)
    const emit = async (key: string | null, newValue: string | null) => {
      if (key === null) { values.clear(); database.records.clear() }
      else if (key === STORAGE_KEY) database.records.set(key, JSON.parse(newValue ?? 'null') as unknown)
      else if (newValue === null) values.delete(key)
      else values.set(key, newValue)
      callbacks.get('storage')!({ key, newValue })
      await Promise.resolve()
      await database.idle()
      await Promise.resolve()
    }
    const contents = snapshot().customEntries
    await emit(SELECTION_KEY, 'custom:1')
    expect(snapshot().selectedEntryId).toBe('custom:1')
    expect(snapshot().customEntries).toBe(contents)
    await emit(STORAGE_KEY, JSON.stringify({ ...legacy, customEntries: entries.map((entry) => ({ ...entry, title: '旧标签页修改' })) }))
    expect(snapshot().selectedEntryId).toBe('custom:1')
    expect(snapshot().customEntries[0].title).toBe('旧标签页修改')
    await emit(SELECTION_KEY, 'custom:missing')
    expect(snapshot().selectedEntryId).toBe('custom:1')
    await emit(STORAGE_KEY, JSON.stringify({ ...legacy, customEntries: [entries[0]], selectedEntryId: 'custom:1' }))
    expect(snapshot().customEntries).toHaveLength(1)
    expect(snapshot().selectedEntryId).not.toBe('custom:1')
    await emit(SELECTION_KEY, 'custom:0')
    await emit(SELECTION_KEY, null)
    expect(snapshot().selectedEntryId).not.toBe('custom:0')
    await emit(null, null)
    expect(snapshot().customEntries).toHaveLength(0)
    expect(changed).toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    unsubscribe()
    expect(callbacks.has('storage')).toBe(false)
    // Selection remains validated after another tab clears the underlying data.
    store.selectKnowledgeEntry('custom:0')
    expect(setItem).not.toHaveBeenCalled()
  })

  it('matches the previous selection behavior across valid and unknown IDs', async () => {
    const { store, snapshot } = await setup()
    const { KNOWLEDGE_TOPIC_BY_ID } = await import('./knowledgeCatalog')
    let previous = snapshot()
    const ids = [...KNOWLEDGE_TOPIC_BY_ID.keys(), 'custom:1', 'custom:0', 'unknown', '', 'custom:missing']
    // 保留改造前的选择逻辑作参照；正文与选择结果必须保持一致。
    for (let index = 0; index < 400; index += 1) {
      const entryId = ids[(index * 37) % ids.length]
      if (KNOWLEDGE_TOPIC_BY_ID.has(entryId) || previous.customEntries.some((entry) => entry.id === entryId)) {
        if (previous.selectedEntryId !== entryId) previous = Object.freeze({ ...previous, selectedEntryId: entryId })
      }
      store.selectKnowledgeEntry(entryId)
      expect(snapshot()).toEqual(previous)
    }
  })

  it('keeps list and search memoization tied to contents instead of the selected entry', () => {
    expect(workspaceSource.match(/knowledgeEntries\(\{ customEntries: state\.customEntries \}\), \[state\.customEntries\]\)/g)).toHaveLength(2)
  })
})