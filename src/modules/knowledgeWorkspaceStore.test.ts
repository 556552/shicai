import { describe, expect, it } from 'vitest'
import * as knowledgeStore from './knowledgeWorkspaceStore'
import type { KnowledgeEntry } from './knowledgeWorkspaceStore'
import { referenceKnowledgeSearch } from '../__fixtures__/knowledgeSearchBaseline'

// 旧实现没有快照工厂，回退到同一旧搜索函数以证明缓存回归会真实失败。
const createKnowledgeSearch = (knowledgeStore as typeof knowledgeStore & { createKnowledgeSearch?: (entries: readonly KnowledgeEntry[], maxBytes?: number) => (query: string, include?: (entry: KnowledgeEntry) => boolean) => readonly KnowledgeEntry[] }).createKnowledgeSearch
  ?? ((entries: readonly KnowledgeEntry[]) => (query: string, include?: (entry: KnowledgeEntry) => boolean) => knowledgeStore.searchKnowledgeEntries(include ? entries.filter(include) : entries, query))
import {
  knowledgeEntries,
  normalizeKnowledgeWorkspaceState,
  searchKnowledgeEntries,
  validateCustomKnowledgeDraft,
} from './knowledgeWorkspaceStore'

const VALID_DRAFT = {
  body: '所有事实声明都必须附带可定位到原文片段的引用，并在证据不足时明确说明未知。',
  category: '业务 RAG',
  sourceLabel: '团队规范',
  sourceUrl: 'https://example.com/rag',
  summary: '约束客服 RAG 回答中的证据与引用格式。',
  tags: ['RAG', '引用', 'RAG'],
  title: '客服 RAG 引用规范',
} as const

describe('AI knowledge repository state', () => {
  it('validates and normalizes extensible custom knowledge fields', () => {
    const result = validateCustomKnowledgeDraft(VALID_DRAFT)
    expect(result.valid).toBe(true)
    expect(result.value.tags).toEqual(['RAG', '引用'])
    const invalid = validateCustomKnowledgeDraft({ ...VALID_DRAFT, title: '', sourceUrl: 'javascript:alert(1)' })
    expect(invalid.errors.title).toBeTruthy()
    expect(invalid.errors.sourceUrl).toBeTruthy()
  })

  it('keeps valid custom entries and rejects malformed persisted data', () => {
    const state = normalizeKnowledgeWorkspaceState({
      customEntries: [
        { ...VALID_DRAFT, createdAt: '2026-08-11T00:00:00.000Z', id: 'custom:rag-policy', updatedAt: '2026-08-11T01:00:00.000Z' },
        { ...VALID_DRAFT, createdAt: '2026-08-11T00:00:00.000Z', id: 'custom:rag-policy', title: '重复 ID', updatedAt: '2026-08-11T01:00:00.000Z' },
        { ...VALID_DRAFT, id: 'invalid-id' },
      ],
      selectedEntryId: 'custom:rag-policy',
      version: 1,
    })
    expect(state.customEntries).toHaveLength(1)
    expect(state.customEntries[0]?.title).toBe(VALID_DRAFT.title)
    expect(state.selectedEntryId).toBe('custom:rag-policy')
  })

  it('searches built-in and custom knowledge through one index', () => {
    const state = normalizeKnowledgeWorkspaceState({
      customEntries: [{ ...VALID_DRAFT, createdAt: '2026-08-11T00:00:00.000Z', id: 'custom:rag-policy', updatedAt: '2026-08-11T01:00:00.000Z' }],
      selectedEntryId: 'custom:rag-policy',
      version: 1,
    })
    const entries = knowledgeEntries(state)
    expect(searchKnowledgeEntries(entries, '客服 引用')[0]?.id).toBe('custom:rag-policy')
    expect(searchKnowledgeEntries(entries, 'function calling').some((entry) => entry.id === 'tool-contract')).toBe(true)
  })
})


// 当前工作区的不可变快照独占索引；搜索排序、locale 与跨字段匹配仍与旧实现比较。
describe('知识搜索快照索引', () => {
  function fixture() {
    return knowledgeEntries(normalizeKnowledgeWorkspaceState({ customEntries: [
      { ...VALID_DRAFT, createdAt: '2026-08-11T00:00:00.000Z', id: 'custom:cached', updatedAt: '2026-08-11T00:00:00.000Z' },
    ] }))
  }
  it('同一快照反复查询只读取一次正文，标题命中仍保持原评分', () => {
    const entries = fixture()
    const entry = entries[0]
    if (entry.kind !== 'custom') throw new Error('missing custom entry')
    let reads = 0
    const custom = { ...entry, entry: { ...entry.entry, get body() { reads++; return VALID_DRAFT.body } } }
    const search = createKnowledgeSearch([custom])
    expect(search('客服')).toEqual([custom])
    expect(search('未知')).toEqual([custom])
    expect(search('引用')).toEqual([custom])
    expect(reads).toBe(1)
  })
  it('小预算只跳过缓存，不能截断正文或结果；新快照不会复用旧正文', () => {
    const entries = fixture()
    const search = createKnowledgeSearch(entries, 1)
    for (const query of ['事实', '引用', 'RAG', '', '未知']) expect(search(query)).toEqual(referenceKnowledgeSearch(entries, query))
    const next = fixture()
    const entry = next[0]
    if (entry.kind !== 'custom') throw new Error('missing custom entry')
    const changed = { ...entry, entry: { ...entry.entry, body: '更新后的唯一关键字' } }
    const fresh = createKnowledgeSearch([changed])
    expect(fresh('唯一关键字')).toEqual([changed])
    expect(fresh('事实')).toEqual([])
  })
  it('不超过按 UTF-16 字节计费的缓存上限', () => {
    const entries = fixture().slice(0, 1)
    const entry = entries[0]
    if (entry.kind !== 'custom') throw new Error('missing custom entry')
    let reads = 0
    const custom = { ...entry, entry: { ...entry.entry, get body() { reads++; return VALID_DRAFT.body } } }
    const search = createKnowledgeSearch([custom], 1)
    search('不存在'); search('另一个不存在')
    expect(reads).toBe(2)
  })
  it('空查询不建立索引，多个条目共同遵守同一文本预算', () => {
    let reads = 0
    const entries = Array.from({ length: 2 }, (_, index) => ({ id: `custom:${index}`, title: 'a', category: '', summary: '', tags: [], updatedAt: '', kind: 'custom' as const, entry: { ...VALID_DRAFT, id: `custom:${index}`, createdAt: '', updatedAt: '', sourceLabel: '', get body() { reads++; return 'x' } } }))
    // 单项归一后 title='a'、haystack='   x '，共6个UTF-16代码单元=12字节。
    const search = createKnowledgeSearch(entries, 12)
    expect(search('')).toBe(entries)
    expect(reads).toBe(0)
    expect(search('x')).toEqual(entries)
    expect(search('x')).toEqual(entries)
    expect(reads).toBe(3)
  })
  it.each(Array.from({ length: 80 }, (_, seed) => seed))('保持旧搜索结果/顺序和过滤语义（%i）', (seed) => {
    const fragments = ['RAG', '引用', '中文', 'İ', 'Σ', 'ＡＩ', '🧠', 'function calling', 'a/b', 'É']
    const source = fixture()
    const custom = source[0]
    if (custom.kind !== 'custom') throw new Error('missing custom entry')
    const entries = [...Array.from({ length: 24 }, (_, index) => ({ ...custom, id: `custom:${index}`, title: fragments[(seed + index) % fragments.length], category: fragments[(seed * 3 + index) % fragments.length], tags: [fragments[(index * 7 + seed) % fragments.length]], entry: { ...custom.entry, body: `${fragments[(seed + index * 3) % fragments.length]} ${seed} ${index}`, sourceLabel: fragments[(seed + index * 9) % fragments.length] } })), ...source.slice(1)]
    const search = createKnowledgeSearch(entries)
    const include = (entry: (typeof entries)[number]) => seed % 2 === 0 || entry.kind === 'custom'
    const samples = ['RAG', '引用', 'function calling', '工具 调用', '不存在', 'Agent/LLM', 'ＡＩ', 'I İ Σ', '客服,引用，RAG', '', '   ']
    const query = samples[seed % samples.length]
    expect(search(query, include)).toEqual(referenceKnowledgeSearch(entries.filter(include), query))
  })
})
