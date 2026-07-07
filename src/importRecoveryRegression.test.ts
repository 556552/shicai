import { describe, expect, it } from 'vitest'
import { buildImportPreviewRows, importAcceptedCount, type ImportPreviewState } from './importPreview'
import { IMPORT_PREVIEW_FIXTURES } from './importFixtures'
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
})
