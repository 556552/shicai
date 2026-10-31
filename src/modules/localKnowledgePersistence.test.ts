import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CustomKnowledgeEntry } from './knowledgeWorkspaceStore'
import type { CustomExamKnowledge } from './examKnowledgeStore'
import { localKnowledgeTestDatabase } from '../../tests/helpers/localKnowledgeDatabase'

const hooks = vi.hoisted(() => ({ subscribe: null as null | ((listener: () => void) => () => void) }))
vi.mock('react', () => ({ useSyncExternalStore: (subscribe: typeof hooks.subscribe, get: () => unknown) => { hooks.subscribe = subscribe; return get() } }))
const AI_KEY = 'random-token-studio:ai-knowledge-entries:v1'
const EXAM_KEY = 'random-token-studio:exam-knowledge:v1'
const aiDraft = { title: '知识', body: '完整正文', category: '分类', summary: '摘要', sourceLabel: '', sourceUrl: '', tags: [] }
const examDraft = { title: '知识', summary: '摘要', categoryId: 'simulation', steps: ['步骤'], aliases: [], keywords: [], formats: ['通用'] as const, boundary: '', rationale: '', sourceNote: '' }

async function setup() {
  vi.resetModules()
  const values = new Map<string, string>()
  const events = new Map<string, (event: { key: string | null }) => void>()
  const database = localKnowledgeTestDatabase()
  vi.stubGlobal('indexedDB', database.indexedDB)
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    },
    addEventListener: (name: string, listener: (event: { key: string | null }) => void) => events.set(name, listener),
    removeEventListener: (name: string) => events.delete(name),
  })
  const ai = await import('./knowledgeWorkspaceStore')
  const exam = await import('./examKnowledgeStore')
  return { ai, exam, values, events, database, fail: database.failWrites }
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('local user knowledge durability', () => {
  it('rejects quota failures without publishing success or changing durable data', async () => {
    const { ai, exam, values, database, fail } = await setup()
    const original = await ai.addCustomKnowledgeEntry(aiDraft)
    const originalExam = await exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats] })
    const before = new Map(values)
    const storedBefore = structuredClone(database.records)
    fail()
    await expect(ai.updateCustomKnowledgeEntry(original.id, { ...aiDraft, title: '未保存' }, original)).rejects.toThrow('本次修改未保存')
    await expect(exam.deleteCustomExamKnowledge(originalExam.id, originalExam)).rejects.toThrow('本次修改未保存')
    expect(values).toEqual(before)
    expect(database.records).toEqual(storedBefore)
    expect(ai.useKnowledgeWorkspaceState().customEntries[0].title).toBe(original.title)
    expect(exam.useCustomExamKnowledge()).toHaveLength(1)
  })

  it('refreshes after unsubscribe and merges writes with other tabs instead of replacing the collection', async () => {
    const { ai, database } = await setup()
    const first = await ai.addCustomKnowledgeEntry(aiDraft)
    ai.useKnowledgeWorkspaceState()
    hooks.subscribe!(() => {})()
    const external = { ...first, id: 'custom:external', title: '另一标签页新增' }
    database.records.set(AI_KEY, { version: 1, customEntries: [external, first], selectedEntryId: first.id })
    const unsubscribe = hooks.subscribe!(() => {})
    await vi.waitFor(() => expect(ai.useKnowledgeWorkspaceState().customEntries).toHaveLength(2))
    expect(ai.useKnowledgeWorkspaceState().customEntries.map((entry) => entry.id)).toContain(external.id)
    await ai.addCustomKnowledgeEntry({ ...aiDraft, title: '返回后新增' })
    expect((await ai.exportCustomKnowledge()).entries).toHaveLength(3)
    unsubscribe()
  })

  it('serializes simultaneous additions and rejects stale edits and deletes', async () => {
    const { ai, database } = await setup()
    const [first] = await Promise.all([ai.addCustomKnowledgeEntry(aiDraft), ai.addCustomKnowledgeEntry({ ...aiDraft, title: '并发新增' })])
    expect((await ai.exportCustomKnowledge()).entries).toHaveLength(2)
    const persisted = structuredClone(database.records.get(AI_KEY)) as { customEntries: CustomKnowledgeEntry[] }
    persisted.customEntries = persisted.customEntries.map((entry) => entry.id === first.id ? { ...first, title: '外部修改' } : entry)
    database.records.set(AI_KEY, persisted)
    await expect(ai.updateCustomKnowledgeEntry(first.id, aiDraft, first)).rejects.toThrow('其他页面修改')
    await expect(ai.deleteCustomKnowledgeEntry(first.id, first)).rejects.toThrow('其他页面修改')
    expect((database.records.get(AI_KEY) as { customEntries: CustomKnowledgeEntry[] }).customEntries.some((entry: { title: string }) => entry.title === '外部修改')).toBe(true)
  })

  it('refuses the 501st exam entry while retaining all existing entries and allowing edits', async () => {
    const { exam, database } = await setup()
    const first = await exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats] })
    const entries = Array.from({ length: exam.MAX_CUSTOM_EXAM_ITEMS }, (_, index) => ({ ...first, id: `custom-${index}` }))
    database.records.set(EXAM_KEY, { version: 1, items: entries })
    await expect(exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats] })).rejects.toThrow('最多可保存')
    expect((database.records.get(EXAM_KEY) as { items: CustomExamKnowledge[] }).items.map((entry: { id: string }) => entry.id)).toEqual(entries.map((entry) => entry.id))
    await exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats], title: '可编辑' }, entries[0].id, entries[0])
    expect((await exam.exportCustomExamKnowledge()).entries).toHaveLength(exam.MAX_CUSTOM_EXAM_ITEMS)
  })

  it('rejects overlong input without trimming user content or writing storage', async () => {
    const { ai, exam, values, database } = await setup()
    const body = '文'.repeat(80_001)
    const checked = ai.validateCustomKnowledgeDraft({ ...aiDraft, body })
    expect(checked.valid).toBe(false)
    expect(checked.value.body).toBe(body)
    await expect(ai.addCustomKnowledgeEntry({ ...aiDraft, body })).rejects.toThrow('80000')
    await expect(exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats], steps: Array.from({ length: 21 }, (_, index) => `步骤 ${index}`) })).rejects.toThrow('最多 20 条')
    expect(values.size).toBe(0)
    expect(database.records.size).toBe(0)
  })

  it('round-trips typed backups, skips identical entries, and rejects conflicts atomically', async () => {
    const { ai, exam, database } = await setup()
    await ai.addCustomKnowledgeEntry(aiDraft)
    const backup = JSON.parse(JSON.stringify(await ai.exportCustomKnowledge())) as { entries: CustomKnowledgeEntry[] }
    database.records.delete(AI_KEY)
    expect(await ai.importCustomKnowledge(backup)).toBe(1)
    expect(await ai.importCustomKnowledge(backup)).toBe(0)
    const before = structuredClone(database.records.get(AI_KEY))
    backup.entries.push({ ...backup.entries[0], id: 'custom:new' })
    backup.entries[0].title = '冲突'
    await expect(ai.importCustomKnowledge(backup)).rejects.toThrow('其他页面修改')
    expect(database.records.get(AI_KEY)).toEqual(before)
    await expect(exam.importCustomExamKnowledge(backup)).rejects.toThrow('类型或版本不匹配')
    await exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats] })
    const examBackup: unknown = JSON.parse(JSON.stringify(await exam.exportCustomExamKnowledge()))
    database.records.delete(EXAM_KEY)
    expect(await exam.importCustomExamKnowledge(examBackup)).toBe(1)
  })

  it('rejects lossy imported identities and metadata before writing any entries', async () => {
    const { ai, exam, database } = await setup()
    const first = await ai.addCustomKnowledgeEntry(aiDraft)
    const firstExam = await exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats] })
    const before = structuredClone(database.records)
    await expect(ai.importCustomKnowledge({ format: 'shicai-local-knowledge', version: 1, kind: 'ai',
      entries: [{ ...first, id: `custom:${'a'.repeat(130)}` }] })).rejects.toThrow('无效')
    await expect(exam.importCustomExamKnowledge({ format: 'shicai-local-knowledge', version: 1, kind: 'exam',
      entries: [{ ...firstExam, id: 'custom-import', formats: ['未知考试形式'] }] })).rejects.toThrow('无效')
    expect(database.records).toEqual(before)
  })

  it('uses the same exact UTF-8 budget for exports without truncating multibyte content', async () => {
    const { serializeLocalKnowledgeBackup } = await import('./localKnowledgeStorage')
    const value = { value: '中文' }
    expect(serializeLocalKnowledgeBackup(value, 18)).toBe('{"value":"中文"}')
    expect(() => serializeLocalKnowledgeBackup(value, 17)).toThrow('未生成文件')
    expect(value).toEqual({ value: '中文' })
  })

  it('does not overwrite valid JSON with a damaged collection or silently export a partial collection', async () => {
    const { ai, exam, values, database } = await setup()
    for (const [key, value, add, exportData] of [
      [AI_KEY, { version: 1, customEntries: { recoverable: aiDraft } }, () => ai.addCustomKnowledgeEntry(aiDraft), ai.exportCustomKnowledge],
      [EXAM_KEY, { version: 1, items: [{ ...examDraft, id: 'custom-old', title: '' }] }, () => exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats] }), exam.exportCustomExamKnowledge],
    ] as const) {
      values.set(key, JSON.stringify(value))
      await expect(add()).rejects.toThrow('原有本机知识')
      expect(database.records.has(key)).toBe(false)
      database.records.set(key, structuredClone(value))
      await expect(exportData()).rejects.toThrow('原有本机知识')
      await expect(add()).rejects.toThrow('原有本机知识')
      expect(database.records.get(key)).toEqual(value)
    }
  })

  it('keeps supported legacy arrays, optional defaults, whitespace cleanup and list deduplication', async () => {
    const { ai, exam, values } = await setup()
    values.set(AI_KEY, JSON.stringify({ customEntries: [{ ...aiDraft, id: 'custom:legacy', title: '  旧知识  ', tags: [' 标签 ', '标签'] }] }))
    values.set(EXAM_KEY, JSON.stringify([{ ...examDraft, id: 'custom-legacy', title: '  旧应试  ', steps: [' 步骤 ', '步骤'] }]))
    const first = await ai.exportCustomKnowledge()
    const firstExam = await exam.exportCustomExamKnowledge()
    expect(first.entries[0]).toMatchObject({ id: 'custom:legacy', title: '旧知识', tags: ['标签'] })
    expect(firstExam.entries[0]).toMatchObject({ id: 'custom-legacy', title: '旧应试', steps: ['步骤'] })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(await exam.exportCustomExamKnowledge()).toEqual(firstExam)
    const entry = first.entries[0] as CustomKnowledgeEntry
    const examEntry = firstExam.entries[0] as CustomExamKnowledge
    await ai.updateCustomKnowledgeEntry(entry.id, { ...aiDraft, title: '新知识' }, entry)
    await exam.saveCustomExamKnowledge({ ...examDraft, formats: [...examDraft.formats] }, examEntry.id, examEntry)
    expect((await ai.exportCustomKnowledge()).entries).toHaveLength(1)
    expect((await exam.exportCustomExamKnowledge()).entries).toHaveLength(1)
  })

  it('preserves non-object states, duplicate identities and unsupported versions instead of rewriting them', async () => {
    const { ai, database } = await setup()
    const original = await ai.addCustomKnowledgeEntry(aiDraft)
    for (const value of [false, 'broken', { version: 2, customEntries: [original] },
      { version: 1, customEntries: [original, { ...original, body: '另一个不可丢弃的正文' }] },
      { version: 1, customEntries: [{ ...original, body: '文'.repeat(80_001) }] }]) {
      database.records.set(AI_KEY, structuredClone(value))
      await expect(ai.addCustomKnowledgeEntry(aiDraft)).rejects.toThrow('原有本机知识')
      await expect(ai.exportCustomKnowledge()).rejects.toThrow('原有本机知识')
      expect(database.records.get(AI_KEY)).toEqual(value)
    }
  })

  it('does not replace unreadable persisted data or silently downgrade when IndexedDB is unavailable', async () => {
    const { ai, values } = await setup()
    values.set(AI_KEY, '{broken')
    await expect(ai.addCustomKnowledgeEntry(aiDraft)).rejects.toThrow('未覆盖已有内容')
    expect(values.get(AI_KEY)).toBe('{broken')
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('indexedDB', undefined)
    await expect(ai.addCustomKnowledgeEntry(aiDraft)).rejects.toThrow('无法安全保存')
  })
})