import { describe, expect, it } from 'vitest'
import {
  complexDraftTitle,
  complexDraftTooltip,
  displayConfigStringList,
  displayFieldSourceDetail,
  editableDisplayConfig,
  formatFieldMappings,
  formatFileSize,
  formatQuoteSaveNotice,
  formatSaveNotice,
  formatTextStats,
  formatValuePreview,
  historySourceName,
  imageFileExtension,
  importCellValue,
  importSessionOcrQuality,
  isComplexMaterial,
  materialAssetImageSrc,
  materialListPreview,
  materialListTooltip,
  materialRandomCandidates,
  materialTags,
  materialTypeLabel,
  materialValuePreview,
  materialsTextForGroup,
  memorySourceName,
  normalizeImportedText,
  normalizeEditableFieldMappings,
  normalizedWeight,
  normalizeSmartSeparatorSettings,
  normalizeTagInput,
  parseFieldMappings,
  parseMaterialLines,
  quoteTags,
  repeatedValues,
  splitDisplayConfigList,
  taggedWords,
  templatePlaceholders,
  timeValue,
  uniqueTags,
  uniqueValues,
  updateDisplayFieldSourceDetail,
} from './appSupport'

describe('app support random helpers', () => {
  it('normalizes material weights into a bounded finite range', () => {
    expect(normalizedWeight(1.23456)).toBe(1.235)
    expect(normalizedWeight(Number.POSITIVE_INFINITY)).toBe(0)
    expect(normalizedWeight(Number.NaN)).toBe(0)
    expect(normalizedWeight(-1)).toBe(0)
    expect(normalizedWeight(2_000_000)).toBe(1_000_000)
    expect(normalizedWeight(Symbol('bad-weight'))).toBe(0)
    expect(normalizedWeight({ valueOf: () => { throw new Error('bad weight') } })).toBe(0)
  })

  it('keeps unsafe runtime settings and metadata from crashing helpers', () => {
    const unsafeValue = {
      toString() {
        throw new Error('bad text')
      },
      valueOf() {
        throw new Error('bad number')
      },
    }

    expect(normalizeSmartSeparatorSettings({
      maxChars: unsafeValue,
      minChars: unsafeValue,
      separator: unsafeValue,
    } as never).maxChars).toBe(1600)
    expect(displayConfigStringList([unsafeValue, ' 可用 '], 5)).toEqual(['可用'])
    const mappings = normalizeEditableFieldMappings([
      { index: unsafeValue, label: '坏字段' },
      { index: 0, label: '编号', maxLines: unsafeValue },
    ] as never)
    expect(mappings).toHaveLength(1)
    expect(mappings[0]).toMatchObject({ index: 0, label: '编号', visible: true })

    const ocrSummary = importSessionOcrQuality([
      { sourceMeta: { ocr: { imageCount: 1_000_000_000_000, status: 'recognized' } } },
    ] as never)
    expect(ocrSummary.ocrItems).toBe(1)
    expect(materialAssetImageSrc({ thumbnailUrl: Symbol('bad-src') } as never, 'thumbnail')).toBe('')
    expect(materialAssetImageSrc({
      get thumbnailUrl() {
        throw new Error('bad asset source')
      },
    } as never, 'thumbnail')).toBe('')
  })
})
