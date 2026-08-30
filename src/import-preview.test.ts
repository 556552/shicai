import { describe, expect, it } from 'vitest'
import {
  buildImportPreviewRows,
  importAcceptedCount,
  importPreviewCounts,
  mergeTaggedText,
  parseQuoteLibraryArchive,
  type ImportPreviewState,
} from './importPreview'
import { IMPORT_PREVIEW_FIXTURES } from './importFixtures'

describe('import preview helpers', () => {
  it.each(IMPORT_PREVIEW_FIXTURES)('matches import fixture: $name', (fixture) => {
    const rows = buildImportPreviewRows(fixture.values, fixture.existing)
    const preview = (strategy: ImportPreviewState['strategy']): ImportPreviewState => ({
      target: 'materials',
      fileName: `${fixture.name}.txt`,
      rows,
      strategy,
    })

    expect(rows.map((row) => row.status)).toEqual(fixture.expectedStatuses)
    expect(importAcceptedCount(preview('skip'))).toBe(fixture.expectedAccepted.skip)
    expect(importAcceptedCount(preview('keep'))).toBe(fixture.expectedAccepted.keep)
    expect(importAcceptedCount(preview('merge'))).toBe(fixture.expectedAccepted.merge)
    expect(importAcceptedCount(preview('replace'))).toBe(fixture.expectedAccepted.replace)
  })

  it('matches existing rows by text identity while allowing new tags', () => {
    const rows = buildImportPreviewRows(
      ['甲 #新标签', '乙', '乙 #重复'],
      [{ id: 7, value: '甲', enabled: false, weight: 2.5, pinned: true, revision: 9 }],
    )

    expect(rows.map((row) => row.status)).toEqual(['existing', 'new', 'duplicate'])
    expect(rows[0]).toMatchObject({
      existingId: 7,
      existingEnabled: false,
      existingWeight: 2.5,
      existingPinned: true,
      existingRevision: 9,
    })
  })

  it('parses tab metadata for tags, weight and enabled state', () => {
    const rows = buildImportPreviewRows(['甲\t#新\tweight=2.5\tenabled=false'], [
      { id: 7, value: '甲' },
    ])

    expect(rows[0]).toMatchObject({
      value: '甲 #新',
      status: 'existing',
      existingId: 7,
      weight: 2.5,
      enabled: false,
    })
  })

  it('round-trips multiline quote archive metadata without flattening it into text lines', () => {
    const archived = parseQuoteLibraryArchive(JSON.stringify({
      format: 'shicai.quote-library',
      version: 1,
      items: [{
        value: '第一行\n第二行',
        tags: ['完整', 'export'],
        enabled: false,
        weight: 0,
        pinned: true,
        revision: 7,
      }],
    }), 'quotes.json')

    expect(archived).toEqual([{
      value: '第一行\n第二行',
      tags: ['完整', 'export'],
      enabled: false,
      weight: 0,
      pinned: true,
    }])
    expect(buildImportPreviewRows(archived ?? [], [{
      id: 9,
      value: '第一行\n第二行',
      tags: ['旧'],
      enabled: true,
      weight: 2,
      pinned: false,
      revision: 4,
    }])[0]).toMatchObject({
      status: 'existing',
      tags: ['完整', 'export'],
      existingTags: ['旧'],
      pinned: true,
    })
  })

  it('rejects incompatible or malformed quote-library archives', () => {
    expect(() => parseQuoteLibraryArchive(JSON.stringify({
      format: 'shicai.quote-library', version: 2, items: [],
    }), 'quotes.json')).toThrow('不支持')
    expect(() => parseQuoteLibraryArchive(JSON.stringify({
      format: 'shicai.quote-library', version: 1, items: [{ value: '甲', tags: ['bad tag'] }],
    }), 'quotes.json')).toThrow('标签')
    expect(parseQuoteLibraryArchive('{"items":[{"value":"普通 JSON"}]}', 'data.json')).toBeNull()
  })

  it('enforces archive entry, text and tag budgets before building a large preview', () => {
    const archive = (items: unknown[]) => JSON.stringify({
      format: 'shicai.quote-library', version: 1, items,
    })

    expect(() => parseQuoteLibraryArchive(archive([
      { value: '甲' }, { value: '乙' },
    ]), 'quotes.json', { maxEntries: 1 })).toThrow('条目超过上限')
    expect(() => parseQuoteLibraryArchive(archive([
      { value: '甲', tags: ['一', '二'] },
    ]), 'quotes.json', { maxTagsPerItem: 1 })).toThrow('标签超过上限')
    expect(() => parseQuoteLibraryArchive(archive([
      { value: '四个汉字' },
    ]), 'quotes.json', { maxTextBytes: 11 })).toThrow('超过上限')
  })

  it('merges only missing tags into current text', () => {
    expect(mergeTaggedText('甲 #旧', '甲 #旧 #新')).toBe('甲 #旧 #新')
    expect(mergeTaggedText('甲 #旧', '甲 #旧')).toBe('甲 #旧')
  })

  it('counts accepted rows by conflict strategy', () => {
    const rows = buildImportPreviewRows(['甲 #新', '乙', '乙'], [{ id: 1, value: '甲' }])
    const preview = (strategy: ImportPreviewState['strategy']): ImportPreviewState => ({
      target: 'materials',
      fileName: 'items.txt',
      rows,
      strategy,
    })

    expect(importAcceptedCount(preview('skip'))).toBe(1)
    expect(importAcceptedCount(preview('keep'))).toBe(3)
    expect(importAcceptedCount(preview('merge'))).toBe(2)
    expect(importAcceptedCount(preview('replace'))).toBe(2)
  })

  it('keeps unsafe runtime import preview inputs from crashing helpers', () => {
    const throwingValue = {
      toString() {
        throw new Error('bad preview text')
      },
    }
    const rows = buildImportPreviewRows([
      throwingValue,
      '甲\t#新\tweight=2\tenabled=true',
      '甲 #重复',
    ] as never, [null, { id: 1, value: throwingValue }] as never)

    expect(rows.map((row) => row.status)).toEqual(['new', 'duplicate'])
    expect(rows[0]).toMatchObject({ value: '甲 #新', weight: 2, enabled: true })
    expect(mergeTaggedText(throwingValue as never, '甲 #新')).toBe('#新')
    expect(importAcceptedCount(null as never)).toBe(0)
  })

  it('bounds unsafe preview counts and metadata', () => {
    const rows = buildImportPreviewRows(['甲\tweight=9999999999'], [{ id: Symbol('bad-id'), value: '甲' }] as never)

    expect(rows[0]).toMatchObject({
      status: 'existing',
      existingId: undefined,
      existingValue: '甲',
      weight: 1_000_000,
    })
    expect(importPreviewCounts([null, { status: 'new' }, { status: 'bad' }] as never)).toEqual({
      newCount: 1,
      existingCount: 0,
      duplicateCount: 0,
    })
    expect(importAcceptedCount({
      target: 'materials',
      fileName: 'items.txt',
      rows,
      strategy: Symbol('bad-strategy'),
    } as never, {
      newCount: -1,
      existingCount: '2.9',
      duplicateCount: Symbol('bad-count'),
    } as never)).toBe(0)
  })
})
