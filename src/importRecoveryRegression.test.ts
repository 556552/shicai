import { describe, expect, it } from 'vitest'
import { buildImportPreviewRows, importAcceptedCount, type ImportPreviewState } from './importPreview'
import { IMPORT_PREVIEW_FIXTURES } from './importFixtures'
import { createImportsRepository } from '../server/domain/imports.repository.mjs'
import browserImportsRepository from '../server/domain/imports.repository.mjs?raw'

function materialRetryPayload(preview: ImportPreviewState) {
  return preview.rows
    .filter((row) =>
      preview.strategy === 'keep' ||
      row.status === 'new' ||
      ((preview.strategy === 'merge' || preview.strategy === 'replace') && row.status === 'existing'),
    )
    .map((row) => row.value)
}

describe('failed import recovery regression', () => {
  it('keeps preview rows reusable after a failed save and produces stable retry payloads', () => {
    const fixture = IMPORT_PREVIEW_FIXTURES.find((item) => item.name === 'recovery retry preserves normalized identity')
    if (!fixture) throw new Error('missing recovery fixture')
    const rows = buildImportPreviewRows(fixture.values, fixture.existing)
    const failedPreview: ImportPreviewState = {
      target: 'materials',
      fileName: 'recovery.txt',
      rows,
      strategy: 'skip',
    }

    expect(importAcceptedCount(failedPreview)).toBe(1)
    expect(materialRetryPayload(failedPreview)).toEqual(['新恢复项'])

    const retryPreview: ImportPreviewState = {
      ...failedPreview,
      strategy: 'merge',
    }
    expect(importAcceptedCount(retryPreview)).toBe(3)
    expect(materialRetryPayload(retryPreview)).toEqual(['恢复项 #失败', '恢复项 #失败', '新恢复项'])
  })

  it('marks import content as seen only after the item is saved', () => {
    const duplicateCheckIndex = browserImportsRepository.indexOf('payload.autoDeduplicate !== false && seen.has(contentHash)')
    const savedUpdateIndex = browserImportsRepository.indexOf("UPDATE import_items SET status = 'saved'")
    const seenAddIndex = browserImportsRepository.indexOf('seen.add(contentHash)')

    expect(duplicateCheckIndex).toBeGreaterThan(-1)
    expect(savedUpdateIndex).toBeGreaterThan(duplicateCheckIndex)
    expect(seenAddIndex).toBeGreaterThan(savedUpdateIndex)
  })

  it('keeps the import item preview limit literal for MySQL prepared statements', async () => {
    let captured: { sql: string; params: unknown[] } | null = null
    const connection = {
      async query(_sql: string, _params: unknown[]) {
        return [[{ id: 7, total_count: 0 }]]
      },
      async execute(sql: string, params: unknown[]) {
        captured = { sql, params }
        return [[]]
      },
    }
    const repository = createImportsRepository({
      boundedPositiveInteger: (value: unknown, fallback: number) => Number(value) || fallback,
      importSessionFromRow: (row: { id: number; total_count: number }) => ({
        id: row.id,
        totalCount: row.total_count,
      }),
      importItemFromRow: (row: unknown) => row,
      withConfiguredConn: async (handler: (conn: typeof connection) => Promise<unknown>) => handler(connection),
    })

    await repository.list_import_sessions({ limit: 30, searchTerm: '' })

    expect(captured).not.toBeNull()
    expect(captured?.sql).not.toMatch(/\bLIMIT\s+\?/)
    expect(captured?.sql).toMatch(/\bLIMIT\s+\d+\s*$/)
    expect(captured?.params).toEqual([7])
  })
})
