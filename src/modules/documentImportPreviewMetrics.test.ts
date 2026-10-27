import { describe, expect, it, vi } from 'vitest'
import * as support from './documentImportPreviewSupport'
import type { DocumentPreviewItem } from './documentImportPreviewSupport'

function items(count = 500): DocumentPreviewItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index), order: index, kind: index % 4 ? 'text' : 'image',
    title: `标题${index}`, text: ['重复   正文', '重复 正文', '😀 Mixed 文本\n', ''][index % 4] + (index % 7 ? '' : '尾部'),
    sourceLabel: `文档${index % 3}.txt`, selected: index % 3 !== 0,
    images: index % 4 ? [] : [new File(['图片'.repeat(index % 13)], 'a.png', { type: 'image/png' })],
  }))
}

// 旧实现原样保留为参照；未改造的版本会走原聚合，成本断言必须失败。
function cache() {
  return support.DocumentPreviewMetricsCache ? new support.DocumentPreviewMetricsCache() : {
    textStats: (row: DocumentPreviewItem) => support.formatTextStats(row.text),
    summarize: (rows: DocumentPreviewItem[]) => ({
      totalImageBytes: support.estimateImportItems(rows).imageBytes,
      duplicateKeys: support.duplicatePreviewKeys(rows),
      estimate: support.estimateImportItems(rows.filter((row) => row.selected)),
      keysById: new Map(rows.map((row) => [row.id, support.previewDuplicateKey(row)])),
    }),
  }
}

describe('document preview content metrics cache', () => {
  it('matches the original estimates, duplicate keys and filters through selection, order, content and deletion changes', () => {
    const metrics = cache()
    let rows = items()
    for (let round = 0; round < 20; round += 1) {
      rows = rows.map((row, index) => index % 17 === round % 17
        ? { ...row, selected: !row.selected, targetGroupId: round + 1 } : row)
      if (round % 4 === 0) rows = rows.slice().reverse()
      if (round % 5 === 0) rows = rows.map((row, index) => index % 31 ? row : {
        ...row, title: `改标题${round}`, text: `${row.text} 变化${round}`, sourceLabel: '改来源',
        images: [new File(['extra'], 'b.webp', { type: 'image/webp' })],
      })
      if (round % 6 === 0) rows = rows.slice(1)
      const actual = metrics.summarize(rows)
      const expectedKeys = support.duplicatePreviewKeys(rows)
      expect(actual.duplicateKeys).toEqual(expectedKeys)
      expect(actual.estimate).toEqual(support.estimateImportItems(rows.filter((row) => row.selected)))
      expect(actual.totalImageBytes).toBe(support.estimateImportItems(rows).imageBytes)
      for (const row of rows) expect(metrics.textStats(row)).toBe(support.formatTextStats(row.text))
      for (const row of rows) for (const filter of ['all', 'selected', 'unselected', 'text', 'image', 'duplicate', 'warning'] as const) {
        expect(support.matchesPreviewFilter(row, filter, '文本', actual.duplicateKeys, actual.keysById.get(row.id)))
          .toBe(support.matchesPreviewFilter(row, filter, '文本', expectedKeys))
      }
    }
  })

  it('keeps visible text statistics accurate after edits and deletion', () => {
    const metrics = cache()
    const row = { ...items(1)[0], text: ' 第一行\r\n第二行\r第三行 ' }
    metrics.summarize([row])
    expect(metrics.textStats(row)).toBe('3 行 / 11 字符')
    const edited = { ...row, text: ' 单行 ' }
    metrics.summarize([edited])
    expect(metrics.textStats(edited)).toBe('1 行 / 2 字符')
    metrics.summarize([])
    expect(metrics.textStats(row)).toBe(support.formatTextStats(row.text))
  })

  it('does not re-encode unchanged content on toggle, reorder or target assignment; re-encodes edits and pruned rows', () => {
    const metrics = cache()
    const rows = items(100)
    const encode = vi.spyOn(TextEncoder.prototype, 'encode')
    try {
      metrics.summarize(rows)
      encode.mockClear()
      metrics.summarize(rows.map((row) => ({ ...row, selected: !row.selected, targetGroupId: 2 })).reverse())
      expect(encode).not.toHaveBeenCalled()
      metrics.summarize(rows.map((row, index) => index ? row : { ...row, text: '修改正文' }))
      expect(encode).toHaveBeenCalledTimes(1)
      metrics.summarize([])
      encode.mockClear()
      metrics.summarize(rows.slice(0, 1))
      expect(encode).toHaveBeenCalledOnce()
    } finally { encode.mockRestore() }
  })
})