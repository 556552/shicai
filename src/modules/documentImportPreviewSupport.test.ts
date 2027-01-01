import { describe, expect, it } from 'vitest'
import {
  mergeNearbySliceRects,
  normalizeCropRect,
  scaleCropRect,
  type PdfPageImage,
} from './documentImportCropGeometry'
import {
  duplicatePreviewKeys,
  estimateImportItems,
  gallerySourceMeta,
  matchesPreviewFilter,
  normalizePageRange,
  renderImportTitle,
  resolveTargetGroupId,
  smartSplitSignature,
  visiblePreviewTargetGroups,
  type DocumentPreviewItem,
} from './documentImportPreviewSupport'

function previewItem(overrides: Partial<DocumentPreviewItem> = {}): DocumentPreviewItem {
  return {
    id: 'item-1',
    order: 1,
    kind: 'text',
    title: '标题',
    text: '正文',
    images: [],
    selected: true,
    sourceLabel: '文档.txt',
    ...overrides,
  }
}

function pdfPage(width: number, height: number): PdfPageImage {
  return {
    id: 'page-1',
    sourceId: 'source-1',
    sourceFileName: 'source.pdf',
    file: {} as File,
    pageNumber: 1,
    previewUrl: 'blob:page-1',
    width,
    height,
  }
}

describe('document import preview support', () => {
  it('normalizes reversed page ranges within the document bounds', () => {
    expect(normalizePageRange(12, -4, 8)).toEqual({ from: 1, to: 8 })
  })

  it('keeps smart split signatures stable and ignores non-smart modes', () => {
    const options = {
      mode: 'smart' as const,
      separator: '---',
      minChars: 20,
      maxChars: 1000,
      smartMode: 'balanced' as const,
      sourceType: 'markdown' as const,
    }
    expect(smartSplitSignature('相同正文', options)).toBe(smartSplitSignature('相同正文', { ...options }))
    expect(smartSplitSignature('相同正文', { ...options, mode: 'auto' })).toBe('')
  })

  it('detects normalized duplicate text and composes filters with search', () => {
    const first = previewItem({ id: 'first', text: '重复   正文' })
    const second = previewItem({ id: 'second', text: '重复 正文', selected: false })
    const keys = duplicatePreviewKeys([first, second])

    expect(matchesPreviewFilter(first, 'duplicate', '标题', keys)).toBe(true)
    expect(matchesPreviewFilter(second, 'selected', '', keys)).toBe(false)
    expect(matchesPreviewFilter(first, 'all', '不存在', keys)).toBe(false)
  })

  it('pages and searches target groups only after the preview menu opens', () => {
    const groups = Array.from({ length: 120 }, (_, index) => ({
      id: index + 1,
      name: index === 99 ? '专项档案库' : `素材库 ${index + 1}`,
    }))
    const firstPage = visiblePreviewTargetGroups(groups, '', '', 80)
    expect(firstPage.groups).toHaveLength(80)
    expect(firstPage.truncated).toBe(true)
    // 同名库仍能通过分页全部到达，选中项不挤占搜索结果。
    const lastPage = visiblePreviewTargetGroups(groups, 1, '', 80, 1)
    expect(lastPage.groups.map((group) => group.id)).toEqual([1, ...groups.slice(80).map((group) => group.id)])
    expect(visiblePreviewTargetGroups(groups, 1, '100', 80, 1).groups.map((group) => group.id)).toEqual([1, 100])
    const searched = visiblePreviewTargetGroups(groups, 5, '专项', 80)
    expect(searched.groups.map((group) => group.name)).toEqual(['素材库 5', '专项档案库'])
  })

  it('includes UTF-8 text and request structure in import size estimates', () => {
    const estimate = estimateImportItems([
      previewItem({ title: '中文标题', text: '四个文本块不应显示为零字节' }),
    ])

    expect(estimate.textBytes).toBeGreaterThan(0)
    expect(estimate.estimatedRequestBytes).toBeGreaterThan(estimate.textBytes)
  })

  it('renders configurable titles and resolves target groups by priority', () => {
    expect(renderImportTitle('{文件名}-{页码}-{类型}-{序号}', '资料.pdf', 2, '切片', 3)).toBe('资料-2-切片-3')
    expect(resolveTargetGroupId('', 7, [{ id: 9, name: '备选' }])).toBe(7)
    expect(resolveTargetGroupId('', null, [{ id: 9, name: '备选' }])).toBe(9)
  })

  it('ignores structured source labels instead of rendering object placeholders', () => {
    expect(gallerySourceMeta([
      { fileName: '第一张.png' },
      { fileName: { nested: '第二张.png' } },
    ], '图片组').fileNames).toEqual(['第一张.png'])
  })
})

describe('document import crop geometry', () => {
  it('normalizes drag directions and clamps coordinates to the page', () => {
    expect(normalizeCropRect({ x: 120, y: 90 }, { x: -20, y: 10 }, pdfPage(100, 80))).toEqual({
      x: 0,
      y: 10,
      width: 100,
      height: 70,
    })
  })

  it('scales crop rectangles while retaining the minimum usable size', () => {
    expect(scaleCropRect({ x: 5, y: 10, width: 2, height: 3 }, pdfPage(100, 100), pdfPage(200, 300))).toEqual({
      x: 10,
      y: 30,
      width: 24,
      height: 24,
    })
  })

  it('merges only neighboring slices within the configured gap', () => {
    expect(mergeNearbySliceRects([
      { x: 0, y: 0, width: 100, height: 30 },
      { x: 0, y: 40, width: 100, height: 30 },
      { x: 0, y: 90, width: 100, height: 30 },
    ], 200, 12)).toEqual([
      { x: 0, y: 0, width: 100, height: 70 },
      { x: 0, y: 90, width: 100, height: 30 },
    ])
  })
})
