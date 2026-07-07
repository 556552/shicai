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
  importSessionWithFallbackItems,
  mergeImportReportSessionFromList,
  isComplexMaterial,
  materialAssetImageSrc,
  materialListPreview,
  materialListTooltip,
  materialRandomCandidates,
  materialsTextForGroup,
  materialTags,
  materialTypeLabel,
  materialValuePreview,
  memorySourceName,
  normalizeImportedText,
  normalizeEditableFieldMappings,
  normalizedWeight,
  normalizeTagInput,
  normalizeSmartSeparatorSettings,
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

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('app support random helpers', () => {
  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('normalizes material weights into a bounded finite range', () => {
    expect(normalizedWeight(1.23456)).toBe(1.235)
    expect(normalizedWeight(Number.POSITIVE_INFINITY)).toBe(0)
    expect(normalizedWeight(Number.NaN)).toBe(0)
    expect(normalizedWeight(-1)).toBe(0)
    expect(normalizedWeight(2_000_000)).toBe(1_000_000)
    expect(normalizedWeight(Symbol('bad-weight'))).toBe(0)
    // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    expect(normalizedWeight({ valueOf: () => { throw new Error('bad weight') } })).toBe(0)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps unsafe runtime settings and metadata from crashing helpers', () => {
    const unsafeValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('bad text')
      },
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    expect(displayConfigStringList(['可用'], Symbol('bad-limit') as never)).toEqual([])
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
    expect(importSessionOcrQuality(null as never).totalItems).toBe(0)
    expect(materialAssetImageSrc({ thumbnailUrl: Symbol('bad-src') } as never, 'thumbnail')).toBe('')
    expect(materialAssetImageSrc({
      // 中文注释：是什么：thumbnailUrl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 thumbnailUrl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      get thumbnailUrl() {
        throw new Error('bad asset source')
      },
    } as never, 'thumbnail')).toBe('')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps unsafe runtime text helpers from crashing', () => {
    const unsafeValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('bad text')
      },
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      valueOf() {
        throw new Error('bad number')
      },
    }

    expect(timeValue(unsafeValue as never)).toBe(0)
    expect(uniqueTags(null as never)).toEqual([])
    expect(taggedWords('#重点', unsafeValue)).toEqual(['重点'])
    expect(normalizeTagInput(unsafeValue as never)).toBe('')
    expect(splitDisplayConfigList(unsafeValue as never)).toEqual([])
    expect(templatePlaceholders(unsafeValue as never)).toEqual([])
    expect(repeatedValues(null as never)).toEqual([])
    expect(uniqueValues([unsafeValue, 'A', 'A'] as never)).toEqual(['A'])
    expect(parseFieldMappings(unsafeValue as never)).toEqual([])
    expect(formatFieldMappings(null as never)).toBe('')
    expect(displayFieldSourceDetail(null as never)).toBe('')
    expect(updateDisplayFieldSourceDetail(null as never, unsafeValue as never).fieldSource?.customSeparator).toBe('')
    expect(editableDisplayConfig(Symbol('bad-config') as never).presetId).toBe('default')
    expect(materialTags({ tags: [unsafeValue, '保留'], value: '#题目' } as never)).toContain('题目')
    expect(quoteTags(null as never)).toEqual([])
    expect(materialRandomCandidates(null as never)).toEqual([])
    expect(materialRandomCandidates([null, { id: 1, groupId: 1, itemType: unsafeValue, value: unsafeValue }] as never)[0]?.uniqueKey).toBe(':')
    expect(materialsTextForGroup(null as never, 1)).toBe('')
    expect(materialsTextForGroup([null, { groupId: 1, itemType: 'text', value: unsafeValue }] as never, 1)).toBe('')
    expect(materialTypeLabel(null as never)).toBe('文本')
    expect(isComplexMaterial(null as never)).toBe(true)
    expect(materialListPreview(null as never)).toBe('文本')
    expect(materialListTooltip(null as never)).toBe('文本')
    expect(materialValuePreview(unsafeValue as never)).toBe('未命名素材')
    expect(complexDraftTitle(null as never)).toBe('未命名素材')
    expect(complexDraftTooltip(null as never)).toBe('')
    expect(formatFileSize(Symbol('bad-size') as never)).toBe('0 B')
    expect(formatTextStats(Symbol('bad-text') as never)).toBe('0 行 / 0 字符')
    expect(imageFileExtension(Symbol('bad-mime') as never)).toBe('.png')
    expect(normalizeImportedText(unsafeValue as never, 'demo.json')).toBe('')
    expect(importCellValue(Symbol('bad-cell'))).toBe('')
    expect(parseMaterialLines(unsafeValue as never)).toEqual([])
    expect(formatSaveNotice(Symbol('bad-count') as never, null as never)).toBe('没有新增素材')
    expect(formatQuoteSaveNotice(null as never, null as never)).toBe('没有新增语录')
    expect(formatValuePreview([unsafeValue, '可用'] as never, Symbol('bad-limit') as never)).toBe('可用')
    expect(historySourceName(null as never)).toBe('未知来源')
    expect(memorySourceName(null as never)).toBe('未知来源')
  })

  it('keeps full import report items when list refresh returns only a preview window', () => {
    const fullSession = {
      id: 7,
      totalCount: 3,
      items: [
        { id: 1, sessionId: 7, status: 'saved' },
        { id: 2, sessionId: 7, status: 'failed' },
        { id: 3, sessionId: 7, status: 'saved' },
      ],
      itemsPartial: false,
    } as never
    const listPreview = {
      id: 7,
      totalCount: 3,
      items: [{ id: 2, sessionId: 7, status: 'failed' }],
      itemsPartial: true,
    } as never

    const merged = importSessionWithFallbackItems(listPreview, fullSession)

    expect(merged.items).toHaveLength(3)
    expect(merged.itemsPartial).toBe(false)
  })

  it('keeps the open import report when refreshed list omits or previews it', () => {
    const fullSession = {
      id: 7,
      totalCount: 3,
      items: [
        { id: 1, sessionId: 7, status: 'saved' },
        { id: 2, sessionId: 7, status: 'failed' },
        { id: 3, sessionId: 7, status: 'saved' },
      ],
      itemsPartial: false,
    } as never
    const listPreview = {
      id: 7,
      totalCount: 3,
      items: [{ id: 2, sessionId: 7, status: 'failed' }],
      itemsPartial: true,
    } as never

    expect(mergeImportReportSessionFromList(fullSession, [])).toBe(fullSession)
    expect(mergeImportReportSessionFromList(fullSession, [listPreview])?.items).toHaveLength(3)
  })
})
