import { afterEach, describe, expect, it, vi } from 'vitest'
import { localKnowledgeTestDatabase } from '../../tests/helpers/localKnowledgeDatabase'
import type { PersonalKnowledgeResponse } from './personalKnowledgeTypes'

const remote = vi.hoisted(() => ({
  scope: 'workspace-a', serial: 0,
  rows: new Map<string, PersonalKnowledgeResponse>(),
  load: vi.fn(), save: vi.fn(),
  events: new Set<() => void>(),
}))
vi.mock('./offlineQueueScope', () => ({ offlineQueueScope: () => remote.scope, OFFLINE_QUEUE_SCOPE_CHANGED_EVENT: 'scope-changed' }))
vi.mock('./backendHooks', () => ({ loadPersonalKnowledge: remote.load, savePersonalKnowledge: remote.save }))
vi.mock('../serverEvents', () => ({ subscribeServerChanges: (_resources: string[], listener: () => void) => {
  remote.events.add(listener)
  return () => remote.events.delete(listener)
} }))
vi.mock('react', () => ({ useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read() }))

const AI_KEY = 'random-token-studio:ai-knowledge-entries:v1'
const EXAM_KEY = 'random-token-studio:exam-knowledge:v1'
const draft = { title: '知识', body: '完整正文', category: '分类', summary: '摘要', sourceLabel: '', sourceUrl: '', tags: [] }
const examDraft = { title: '个人方法', summary: '摘要', categoryId: 'simulation', steps: ['步骤'], aliases: [], keywords: [], formats: ['通用' as const], boundary: '', rationale: '', sourceNote: '' }

async function setup() {
  vi.resetModules()
  remote.rows.clear(); remote.events.clear(); remote.scope = 'workspace-a'; remote.serial = 0
  remote.load.mockReset().mockImplementation((kind: 'ai' | 'exam') => Promise.resolve(structuredClone(remote.rows.get(`${remote.scope}:${kind}`) ?? { kind, revision: '', entries: [], updatedAt: null })))
  remote.save.mockReset().mockImplementation((kind: 'ai' | 'exam', expectedRevision: string, entries: unknown[]) => {
    const key = `${remote.scope}:${kind}`
    if ((remote.rows.get(key)?.revision ?? '') !== expectedRevision) return Promise.reject(new Error('个人知识已在其他设备更新，本次修改未保存'))
    const result = { kind, revision: `revision-${++remote.serial}`, entries: structuredClone(entries), updatedAt: new Date().toISOString() }
    remote.rows.set(key, result)
    return Promise.resolve(structuredClone(result))
  })
  const values = new Map<string, string>()
  const callbacks = new Map<string, Set<(event: { key: string | null }) => void>>()
  const database = localKnowledgeTestDatabase()
  vi.stubGlobal('indexedDB', database.indexedDB)
  vi.stubGlobal('window', {
    localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) },
    addEventListener: (name: string, listener: (event: { key: string | null }) => void) => { const group = callbacks.get(name) ?? new Set(); group.add(listener); callbacks.set(name, group) },
    removeEventListener: (name: string, listener: (event: { key: string | null }) => void) => callbacks.get(name)?.delete(listener),
  })
  const ai = await import('./knowledgeWorkspaceStore')
  const exam = await import('./examKnowledgeStore')
  const emit = (name: string, key: string | null = null) => callbacks.get(name)?.forEach((listener) => listener({ key }))
  return { ai, exam, values, database, emit }
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('personal knowledge server storage', () => {
  it('keeps local mode private and merges both knowledge kinds only after opting in', async () => {
    const { ai, exam, database } = await setup()
    const local = await ai.addCustomKnowledgeEntry(draft)
    await exam.saveCustomExamKnowledge(examDraft)
    expect(remote.save).not.toHaveBeenCalled()
    const original = structuredClone(database.records)
    await ai.aiKnowledgeStorage.setMode('server')
    await exam.examKnowledgeStorage.setMode('server')
    expect(remote.rows.get('workspace-a:ai')?.entries).toHaveLength(1)
    expect(remote.rows.get('workspace-a:exam')?.entries).toHaveLength(1)
    expect(database.records).toEqual(original)
    expect(ai.useKnowledgeWorkspaceState().customEntries[0].id).toBe(local.id)
    expect((await exam.exportCustomExamKnowledge()).entries).toHaveLength(1)
  })

  it('preserves local originals when editing server entries and switching back', async () => {
    const { ai, database } = await setup()
    await ai.addCustomKnowledgeEntry(draft)
    const original = structuredClone(database.records.get(AI_KEY))
    await ai.aiKnowledgeStorage.setMode('server')
    const entry = ai.useKnowledgeWorkspaceState().customEntries[0]
    await ai.updateCustomKnowledgeEntry(entry.id, { ...draft, title: '服务端修改' }, entry)
    expect((await ai.exportCustomKnowledge()).entries[0]).toMatchObject({ title: '服务端修改' })
    expect(database.records.get(AI_KEY)).toEqual(original)
    await ai.aiKnowledgeStorage.setMode('local')
    expect(ai.useKnowledgeWorkspaceState().customEntries[0].title).toBe(draft.title)
    expect(remote.rows.get('workspace-a:ai')?.entries[0]).toMatchObject({ title: '服务端修改' })
    await expect(ai.aiKnowledgeStorage.setMode('server')).rejects.toThrow('不同版本')
    expect(ai.aiKnowledgeStorage.getStatus().mode).toBe('local')
    const writes = remote.save.mock.calls.length
    await ai.aiKnowledgeStorage.setMode('server', { mergeLocal: false })
    expect(remote.save).toHaveBeenCalledTimes(writes)
    expect(ai.useKnowledgeWorkspaceState().customEntries[0].title).toBe('服务端修改')
  })

  it('loads another device changes and refuses stale editors, including identical-content restore', async () => {
    const { ai } = await setup()
    await ai.addCustomKnowledgeEntry(draft)
    await ai.aiKnowledgeStorage.setMode('server')
    const old = ai.useKnowledgeWorkspaceState().customEntries[0]
    const row = remote.rows.get('workspace-a:ai')!
    remote.rows.set('workspace-a:ai', { ...row, revision: 'restored-revision' })
    await ai.aiKnowledgeStorage.refresh()
    const refreshed = ai.useKnowledgeWorkspaceState().customEntries[0]
    expect(refreshed).toEqual(old)
    expect(refreshed).not.toBe(old)
    await expect(ai.updateCustomKnowledgeEntry(old.id, { ...draft, title: '旧编辑稿' }, old)).rejects.toThrow('重新打开')
    await ai.updateCustomKnowledgeEntry(refreshed.id, { ...draft, title: '重新打开后保存' }, refreshed)
    expect(remote.rows.get('workspace-a:ai')?.entries[0]).toMatchObject({ title: '重新打开后保存' })
  })

  it('rejects concurrent writes at CAS without publishing success and preserves local copies', async () => {
    const { ai, database } = await setup()
    await ai.addCustomKnowledgeEntry(draft)
    await ai.aiKnowledgeStorage.setMode('server')
    const before = ai.useKnowledgeWorkspaceState()
    const original = structuredClone(database.records)
    remote.save.mockRejectedValueOnce(new Error('个人知识已在其他设备更新，本次修改未保存'))
    await expect(ai.updateCustomKnowledgeEntry(before.customEntries[0].id, { ...draft, title: '竞争写入' }, before.customEntries[0])).rejects.toThrow('其他设备')
    expect(ai.useKnowledgeWorkspaceState()).toBe(before)
    expect(database.records).toEqual(original)
    expect(ai.aiKnowledgeStorage.getStatus().error).toContain('其他设备')
  })

  it('does not fall back to local writes on network failures or malformed remote data', async () => {
    const { ai, database } = await setup()
    await ai.addCustomKnowledgeEntry(draft)
    await ai.aiKnowledgeStorage.setMode('server')
    const original = structuredClone(database.records)
    remote.load.mockRejectedValueOnce(new Error('网络连接失败'))
    await expect(ai.addCustomKnowledgeEntry({ ...draft, title: '断网新增' })).rejects.toThrow('网络')
    expect(database.records).toEqual(original)
    expect(ai.useKnowledgeWorkspaceState().customEntries).toHaveLength(1)
    remote.load.mockResolvedValueOnce({ kind: 'ai', revision: 'bad', entries: [{ id: 'custom:broken' }], updatedAt: null })
    await expect(ai.aiKnowledgeStorage.refresh()).rejects.toThrow('损坏')
    expect(ai.useKnowledgeWorkspaceState().customEntries).toHaveLength(1)
  })

  it('refreshes from SSE and clears previous workspace data after a missed identity change', async () => {
    const { ai } = await setup()
    await ai.addCustomKnowledgeEntry(draft)
    await ai.aiKnowledgeStorage.setMode('server')
    const unsubscribe = ai.aiKnowledgeStorage.subscribeStatus(() => {})
    await vi.waitFor(() => expect(remote.events.size).toBe(1))
    remote.rows.set('workspace-a:ai', { kind: 'ai', revision: 'deleted', entries: [], updatedAt: null })
    remote.events.forEach((listener) => listener())
    await vi.waitFor(() => expect(ai.useKnowledgeWorkspaceState().customEntries).toHaveLength(0))
    await ai.addCustomKnowledgeEntry(draft)
    unsubscribe()
    remote.scope = 'workspace-b'
    remote.load.mockRejectedValueOnce(new Error('新工作区未连接'))
    const stop = ai.aiKnowledgeStorage.subscribeStatus(() => {})
    expect(ai.useKnowledgeWorkspaceState().customEntries).toHaveLength(0)
    await vi.waitFor(() => expect(ai.aiKnowledgeStorage.getStatus().error).toContain('新工作区'))
    stop()
  })

  it('keeps local writes independent of backend identity and synchronizes exam modifications', async () => {
    const { exam, database } = await setup()
    const local = await exam.saveCustomExamKnowledge(examDraft)
    await exam.examKnowledgeStorage.setMode('server')
    const entry = exam.useCustomExamKnowledge()[0]
    await exam.saveCustomExamKnowledge({ ...examDraft, title: '云端应试条目' }, entry.id, entry)
    expect(exam.useCustomExamKnowledge()[0].title).toBe('云端应试条目')
    expect((database.records.get(EXAM_KEY) as { items: unknown[] }).items[0]).toEqual(local)
    await expect(exam.deleteCustomExamKnowledge(local.id, local)).rejects.toThrow('保存位置')
    await exam.deleteCustomExamKnowledge(entry.id, exam.useCustomExamKnowledge()[0])
    expect((await exam.exportCustomExamKnowledge()).entries).toHaveLength(0)
  })

  it('publishes the first populated refresh after a missed workspace change', async () => {
    const { ai } = await setup()
    await ai.addCustomKnowledgeEntry(draft)
    await ai.aiKnowledgeStorage.setMode('server')
    const original = remote.rows.get('workspace-a:ai')!
    remote.rows.set('workspace-b:ai', { ...original, revision: 'workspace-b-revision', entries: original.entries.map((entry) => ({ ...entry as object, title: '工作区 B' })) })
    remote.scope = 'workspace-b'
    await ai.aiKnowledgeStorage.refresh()
    expect(ai.useKnowledgeWorkspaceState().customEntries[0].title).toBe('工作区 B')
  })

  it('binds new editor and file-picker operations to their original destination', async () => {
    const { ai, values } = await setup()
    const sameTarget = ai.aiKnowledgeStorage.captureWriteGuard()
    expect(() => sameTarget()).not.toThrow()
    values.set(`${AI_KEY}:storage-mode`, 'server')
    expect(() => sameTarget()).toThrow('保存位置或工作区')
    const serverTarget = ai.aiKnowledgeStorage.captureWriteGuard()
    remote.scope = 'workspace-b'
    expect(() => serverTarget()).toThrow('保存位置或工作区')
    expect(remote.save).not.toHaveBeenCalled()
  })

  it('rejects late responses after switching workspace instead of publishing their data', async () => {
    const { ai } = await setup()
    await ai.addCustomKnowledgeEntry(draft)
    await ai.aiKnowledgeStorage.setMode('server')
    let finish!: (value: PersonalKnowledgeResponse) => void
    remote.load.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const refresh = ai.aiKnowledgeStorage.refresh()
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    remote.scope = 'workspace-b'
    finish(remote.rows.get('workspace-a:ai')!)
    await expect(refresh).rejects.toThrow('工作区已变化')
  })

})