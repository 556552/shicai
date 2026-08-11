import { describe, expect, it } from 'vitest'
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
