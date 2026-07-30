import { describe, expect, it } from 'vitest'
import { validateCommandPayload } from '../shared/commandSchemas.mjs'
import historyRepositorySource from '../server/domain/history.repository.mjs?raw'
import materialsRepositorySource from '../server/domain/materials.repository.mjs?raw'
import quotesRepositorySource from '../server/domain/quotes.repository.mjs?raw'
import schemaSource from '../server/runtime/schema.mjs?raw'
import { expectedRevision, revisionConflict } from '../server/runtime/revisions.mjs'

describe('offline revision conflicts', () => {
  it('normalizes revision and request metadata at the shared command boundary', () => {
    expect(validateCommandPayload('update_item', {
      id: 7,
      value: '修改后',
      enabled: true,
      weight: 2,
      expectedRevision: '3',
      requestId: 'offline-update-0001',
    })).toMatchObject({
      expectedRevision: 3,
      requestId: 'offline-update-0001',
    })
    expect(validateCommandPayload('update_item_meta', {
      id: 7,
      favorite: true,
      expectedRevision: 3,
      requestId: 'offline-meta-0001',
    })).toEqual({
      id: 7,
      favorite: true,
      expectedRevision: 3,
      requestId: 'offline-meta-0001',
    })
  })

  it('returns a structured 409 conflict with the current server revision', () => {
    expect(expectedRevision('5')).toBe(5)
    expect(() => expectedRevision(0)).toThrow(/数据版本/)
    expect(revisionConflict('素材', 8)).toMatchObject({
      statusCode: 409,
      code: 'REVISION_CONFLICT',
      details: { currentRevision: 8 },
    })
  })

  it('validates batched conflict snapshot requests at the shared boundary', () => {
    expect(validateCommandPayload('load_sync_conflict_snapshots', {
      entries: [{ entityKey: 'material:7', target: 'material', id: '7' }],
    })).toEqual({
      entries: [{ entityKey: 'material:7', target: 'material', id: 7 }],
    })
    expect(() => validateCommandPayload('load_sync_conflict_snapshots', {
      entries: [{ entityKey: 'unknown:7', target: 'unknown', id: 7 }],
    })).toThrow(/冲突对象类型/)
  })

  it('guards queued material, quote, and history writes with optimistic locks', () => {
    for (const source of [materialsRepositorySource, quotesRepositorySource, historyRepositorySource]) {
      expect(source).toContain('revision = revision + 1')
      expect(source).toContain('revisionConflict')
    }
    expect(materialsRepositorySource).toContain("commandName: 'update_item'")
    expect(materialsRepositorySource).toContain("commandName: 'update_item_meta'")
    expect(quotesRepositorySource).toContain("commandName: 'update_quote'")
    expect(historyRepositorySource).toContain("commandName: 'toggle_history_favorite'")
  })

  it('adds revision columns through an append-only schema migration', () => {
    expect(schemaSource).toContain("name: 'offline_entity_revisions'")
    expect(schemaSource).toContain('ALTER TABLE material_items ADD COLUMN revision')
    expect(schemaSource).toContain('ALTER TABLE quote_items ADD COLUMN revision')
    expect(schemaSource).toContain('ALTER TABLE generation_history ADD COLUMN revision')
  })
})
