import { describe, expect, it } from 'vitest'
import {
  complexDraftTitle,
  complexDraftTooltip,
  displayConfigStringList,
  displayFieldSourceDetail,
  editableDisplayConfig,
  errorMessage,
  formatFieldMappings,
  formatFileSize,
  formatQuoteSaveNotice,
  formatSaveNotice,
  formatTextStats,
  formatValuePreview,
  historyCardTitle,
  historySourceName,
  imageFileExtension,
  importCellValue,
  importSessionOcrQuality,
  importSessionWithFallbackItems,
  mergeImportReportSessionFromList,
  isComplexMaterial,
  materialAssetImageSrc,
  historyListFormattedPreview,
  materialListFormattedPreview,
  previewNeedsRichMarkdown,
  materialListPreview,
  materialListTooltip,
  materialDetailCacheByteSize,
  materialDetailCacheKey,
  type MaterialDetail,
  materialPayloadFromItem,
  materialRandomCandidates,
  materialsTextForGroup,
  materialTags,
  materialTypeLabel,
  materialValuePreview,
  memorySourceName,
  nextMaterialComposerDraft,
  preferredQuoteGroupId,
  applyDeferredAppResourcePatches,
  settleDeferredResources,
  SAMPLE_TEXT,
  normalizeImportedText,
  normalizeEditableFieldMappings,
  normalizedWeight,
  normalizeTagInput,
  rememberMaterialDetail,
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
import { generationHistoryGroupId, generationSourceGroupIds, normalizeGenerationSourceScope, resolveGenerationSourceScopeOnApply, sourceCategoryDescendantIds } from './generationSource'

describe('app support random helpers', () => {
  it('evaluates only the active candidate schemas and keeps each material independent', () => {
    const groups = [
      { id: 1, fieldSchema: { fields: [
        { id: 'base', name: '底数', type: 'number' },
        { id: 'double', name: '加倍', type: 'formula', formula: '{base} * 2' },
        { id: 'sum', name: '合计', type: 'formula', formula: '{double} + {加倍}' },
      ] } },
      { id: 2, get fieldSchema() { throw new Error('unrelated group') } },
    ]
    const items = [2, 3].map((base) => ({ id: base, groupId: 1, value: String(base), customFields: { base } }))
    expect(materialRandomCandidates(items as never, groups as never).map((item) => item.customFields))
      .toEqual([{ base: 2, double: 4, sum: 8 }, { base: 3, double: 6, sum: 12 }])
    expect(items[0].customFields).toEqual({ base: 2 })
  })

  it('normalizes generation scopes against the current material catalog', () => {
    const groups = [
      { id: 11, name: '甲库', categoryId: 3 },
      { id: 12, name: '乙库', categoryId: null },
    ] as never
    const categories = [{ id: 3, name: '核心' }] as never

    expect(normalizeGenerationSourceScope({ kind: 'group', groupId: 11 }, groups, categories, 12)).toEqual({
      kind: 'group', categoryId: 3, groupId: 11,
    })
    expect(normalizeGenerationSourceScope({ kind: 'category', categoryId: 3 }, groups, categories)).toEqual({
      kind: 'category', categoryId: 3,
    })
    expect(normalizeGenerationSourceScope({ kind: 'custom', groupIds: [12, 999, 11, 12] }, groups, categories)).toEqual({
      kind: 'custom', groupIds: [12, 11],
    })
    expect(normalizeGenerationSourceScope({ kind: 'category', categoryId: 999 }, groups, categories, 12)).toEqual({
      kind: 'group', categoryId: null, groupId: 12,
    })
  })

  it('resolves a category source through all descendants and keeps custom choices cross-branch', () => {
    const groups = [
      { id: 1, categoryId: 10, enabledCount: 1 },
      { id: 2, categoryId: 20, enabledCount: 1 },
      { id: 3, categoryId: 30, enabledCount: 1 },
    ]
    const categories = [
      { id: 10, name: '根', parentId: null },
      { id: 20, name: '子', parentId: 10 },
      { id: 30, name: '另一分支', parentId: null },
    ]
    expect(generationSourceGroupIds({ kind: 'category', categoryId: 10 }, groups, categories, {}, new Set())).toEqual([1, 2])
    expect(generationSourceGroupIds({ kind: 'custom', groupIds: [2, 3] }, groups, categories, {}, new Set())).toEqual([2, 3])
    expect(generationSourceGroupIds({ kind: 'group', categoryId: null, groupId: 2 }, groups, categories, {}, new Set([1]))).toEqual([2])
    expect(generationHistoryGroupId({ kind: 'group', categoryId: null, groupId: 2 }, 1, false)).toBe(2)
    expect(generationHistoryGroupId({ kind: 'custom', groupIds: [1, 2] }, 1, true)).toBeNull()
  })

  it('walks a deep category source in one catalog pass regardless of input order', () => {
    const deepCategories = Array.from({ length: 2_000 }, (_, index) => ({
      id: index + 1,
      name: `分类 ${index + 1}`,
      parentId: index === 0 ? null : index,
    })).reverse()
    let catalogPasses = 0
    const observedCategories = new Proxy(deepCategories, {
      get(target, property, receiver): unknown {
        if (property !== Symbol.iterator) return Reflect.get(target, property, receiver) as unknown
        return function* iterateCategories() {
          catalogPasses += 1
          yield* target
        }
      },
    })

    expect(sourceCategoryDescendantIds(observedCategories, 1).size).toBe(2_000)
    expect(catalogPasses).toBe(1)
  })

  it('leaves an empty quote library for the first group that has lines', () => {
    const groups = [
      { id: 1, itemCount: 0 },
      { id: 4, itemCount: 4 },
    ]
    expect(preferredQuoteGroupId(1, groups)).toBe(4)
    expect(preferredQuoteGroupId(4, groups)).toBe(4)
    expect(preferredQuoteGroupId(null, groups)).toBe(4)
    expect(preferredQuoteGroupId(1, [{ id: 1, itemCount: 0 }])).toBe(1)
    expect(preferredQuoteGroupId(4, [], false)).toBe(4)
    expect(preferredQuoteGroupId(4, [])).toBeNull()
  })

  it('keeps arrived deferred resources when later patches are missing', () => {
    const current = {
      quoteGroups: [] as Array<{ id: number; name: string }>,
      quoteItems: [] as unknown[],
      history: [] as unknown[],
      deferredResources: ['history', 'memory', 'quotes', 'tags'] as Array<'history' | 'memory' | 'quotes' | 'tags'>,
    }
    const next = applyDeferredAppResourcePatches(current, {
      quotes: { quoteGroups: [{ id: 4, name: '常用' }], quoteItems: [] },
    })
    expect(next?.quoteGroups).toEqual([{ id: 4, name: '常用' }])
    expect(next?.deferredResources).toEqual(['history', 'memory', 'tags'])
    expect(settleDeferredResources(next!, { quotes: true }).deferredResources).toEqual(['history', 'memory', 'tags'])
  })

  it('keeps mixed generation scopes and follows a persisted single-group scope', () => {
    const groups = [
      { id: 1, categoryId: null },
      { id: 4, categoryId: null },
    ]
    expect(resolveGenerationSourceScopeOnApply(
      { kind: 'custom', groupIds: [1, 4] },
      { kind: 'group', groupId: 1 },
      groups,
      [],
      4,
    )).toEqual({ kind: 'custom', groupIds: [1, 4] })
    expect(resolveGenerationSourceScopeOnApply(
      { kind: 'group', categoryId: null, groupId: 1 },
      { kind: 'group', groupId: 4 },
      groups,
      [],
      4,
    )).toEqual({ kind: 'group', categoryId: null, groupId: 4 })
  })

  it('keeps only unsaved add-box drafts and never reloads the whole library', () => {
    expect(nextMaterialComposerDraft('新草稿', '旧快照', false)).toBe('新草稿')
    expect(nextMaterialComposerDraft('已写入', '已写入', false)).toBe('')
    expect(nextMaterialComposerDraft('还在编辑', '快照', true)).toBe('')
    expect(nextMaterialComposerDraft(SAMPLE_TEXT, '', false)).toBe('')
  })

  it('normalizes material weights into a bounded finite range', () => {
    expect(normalizedWeight(1.23456)).toBe(1.235)
    expect(normalizedWeight(Number.POSITIVE_INFINITY)).toBe(0)
    expect(normalizedWeight(Number.NaN)).toBe(0)
    expect(normalizedWeight(-1)).toBe(0)
    expect(normalizedWeight(2_000_000)).toBe(1_000_000)
    expect(normalizedWeight(Symbol('bad-weight'))).toBe(0)
    expect(normalizedWeight({ valueOf: () => { throw new Error('bad weight') } })).toBe(0)
  })

  it('keeps material list previews formatted and truncates only at complete fenced blocks', () => {
    const nested = [
      '```text',
      '```mermaid',
      'flowchart TD',
      '  A["开始"] --> B["完成"]',
      '```',
      '```',
      '',
      '后续正文',
    ].join('\n')
    const multipleBlocks = [
      '# 数据链路',
      '```mermaid',
      'flowchart TD',
      '  A --> B',
      '```',
      '首个图表后的说明。',
      '```sql',
      'select * from demo;',
      '```',
    ].join('\n')

    expect(materialListFormattedPreview({ itemType: 'text', title: '', value: nested })).toBe([
      '```mermaid',
      'flowchart TD',
      '  A["开始"] --> B["完成"]',
      '```',
      '',
      '后续正文',
    ].join('\n'))
    const bounded = materialListFormattedPreview({ itemType: 'text', title: '', value: multipleBlocks })
    expect(bounded).toContain('flowchart TD')
    expect(bounded).toContain('首个图表后的说明。')
    expect(bounded).not.toContain('select * from demo')
    expect(bounded).toMatch(/…$/)
  })

  it('keeps history list previews on complete markdown fences after the server 500-char cut', () => {
    const completeFence = [
      '## 规则',
      '',
      '- 基本信息',
      '- 关联信息',
      '',
      '```sql',
      'SHOW COLUMNS FROM sys_post;',
      '```',
    ].join('\n')
    const unclosedFence = [
      '## 规则',
      '',
      '- 基本信息',
      '',
      '```sql',
      'SHOW COLUMNS FROM sys_post;',
    ].join('\n')

    expect(historyListFormattedPreview(completeFence, completeFence.length)).toBe(completeFence)
    expect(historyListFormattedPreview(`${completeFence}...`, 800)).toBe(completeFence)
    expect(historyListFormattedPreview(`${unclosedFence}...`, 800)).toBe('## 规则\n\n- 基本信息\n\n…')
    expect(historyListFormattedPreview('', 0)).toBe('> 内容较长，点击查看完整内容。')
  })

  it('keeps plain list previews off the markdown path and titles history cards by source', () => {
    expect(previewNeedsRichMarkdown('1111')).toBe(false)
    expect(previewNeedsRichMarkdown('普通一句说明')).toBe(false)
    expect(previewNeedsRichMarkdown('## 规则\n\n- 基本信息')).toBe(true)
    expect(previewNeedsRichMarkdown('> 内容较长，点击查看完整内容。')).toBe(true)
    expect(historyCardTitle({
      sourceLabel: '默认素材库',
      groupName: '默认素材库',
      countRequested: 1,
      resultName: '728-1条-20260823223331',
    })).toBe('默认素材库 · 1 条')
    expect(historyCardTitle({
      sourceLabel: null,
      groupName: null,
      countRequested: 0,
      resultName: '728-1条-20260823223331',
    })).toBe('728-1条-20260823223331')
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
    }).maxChars).toBe(1600)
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
      get thumbnailUrl() {
        throw new Error('bad asset source')
      },
    } as never, 'thumbnail')).toBe('')
  })

  it('keeps unsafe runtime text helpers from crashing', () => {
    const unsafeValue = {
      toString() {
        throw new Error('bad text')
      },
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
    expect(materialRandomCandidates([null, { id: 1, groupId: 1, itemType: unsafeValue, value: unsafeValue }] as never)[0]?.uniqueKey).toBe('1:id:1')
    expect(materialsTextForGroup(null as never, 1)).toBe('')
    expect(materialsTextForGroup([null, { groupId: 1, itemType: 'text', value: unsafeValue }] as never, 1)).toBe('')
    expect(materialTypeLabel(null as never)).toBe('文本')
    expect(isComplexMaterial(null as never)).toBe(true)
    expect(materialListFormattedPreview(null as never)).toBe('文本')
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
    expect(historyCardTitle(null as never)).toBe('未命名来源')
    expect(previewNeedsRichMarkdown(null as never)).toBe(false)
    expect(memorySourceName(null as never)).toBe('未知来源')
  })

  it('keeps the canonical outline mode when preparing display config edits', () => {
    expect(editableDisplayConfig({ reader: { outlineMode: 'auto' } }).reader).toMatchObject({ outlineMode: 'auto' })
    expect(editableDisplayConfig({ reader: { outlineMode: 'off' } }).reader).toMatchObject({ outlineMode: 'off', showOutline: false })
    expect(editableDisplayConfig({ reader: { showOutline: true } }).reader).toMatchObject({ outlineMode: 'always', showOutline: true })
    expect(editableDisplayConfig({ reader: {} }).reader).toMatchObject({ linkify: true })
    expect(editableDisplayConfig({ reader: { linkify: false } }).reader).toMatchObject({ linkify: false })
  })

  it('echoes only text material values for the active library', () => {
    const items = [
      { id: 5, groupId: 1, itemType: 'text', value: '第二条文字' },
      { id: 4, groupId: 1, itemType: 'gallery', value: 'gallery.webp' },
      { id: 3, groupId: 1, itemType: 'mixed', value: '图文说明' },
      { id: 2, groupId: 1, itemType: 'image', value: 'image.png' },
      { id: 1, groupId: 1, itemType: 'text', value: '第一条文字' },
      { id: 6, groupId: 2, itemType: 'text', value: '其他素材库文字' },
    ]

    expect(materialsTextForGroup(items as never, 1)).toBe('第一条文字\n第二条文字')
  })

  it('keeps legacy mixed text and image references unchanged in detail payloads', () => {
    const source = '您好！ 😊\n\n# **黑白球图形的对称性**'
    const payload = materialPayloadFromItem({
      id: 3,
      groupId: 1,
      itemType: 'mixed',
      title: '您好！😊',
      value: source,
    } as never, [{ id: 8, itemId: 3 }] as never)

    expect(payload.items['3']).toMatchObject({
      itemType: 'mixed',
      title: '您好！😊',
      text: source,
      assetIds: [8],
    })
  })

  it('invalidates cached detail when a metadata receipt advances revision without changing timestamps', () => {
    const item = { id: 1, revision: 1, updatedAt: '2026-11-16 12:00:00', assetCount: 0, contentHash: 'same' }
    expect(materialDetailCacheKey({ ...item, revision: 2 })).not.toBe(materialDetailCacheKey(item))
  })

  it('bounds material detail cache by entry count and estimated bytes', () => {
    const detail = (id: number, value: string) => ({
      item: { id, groupId: 1, itemType: 'text', value },
      assets: [],
    }) as unknown as MaterialDetail
    const cache = new Map<string, MaterialDetail>()

    rememberMaterialDetail(cache, 'one', detail(1, 'first'), { maxEntries: 2, maxBytes: 1_000, maxEntryBytes: 500 })
    rememberMaterialDetail(cache, 'two', detail(2, 'second'), { maxEntries: 2, maxBytes: 1_000, maxEntryBytes: 500 })
    rememberMaterialDetail(cache, 'three', detail(3, 'third'), { maxEntries: 2, maxBytes: 1_000, maxEntryBytes: 500 })
    expect([...cache.keys()]).toEqual(['two', 'three'])

    const byteBoundedCache = new Map<string, MaterialDetail>()
    const equalSize = detail(1, 'same')
    const twoEntryBudget = materialDetailCacheByteSize(equalSize) * 2
    rememberMaterialDetail(byteBoundedCache, 'one', equalSize, { maxEntries: 10, maxBytes: twoEntryBudget, maxEntryBytes: 500 })
    rememberMaterialDetail(byteBoundedCache, 'two', detail(2, 'same'), { maxEntries: 10, maxBytes: twoEntryBudget, maxEntryBytes: 500 })
    rememberMaterialDetail(byteBoundedCache, 'three', detail(3, 'same'), { maxEntries: 10, maxBytes: twoEntryBudget, maxEntryBytes: 500 })
    expect([...byteBoundedCache.keys()]).toEqual(['two', 'three'])

    const oversized = detail(4, 'x'.repeat(300))
    expect(materialDetailCacheByteSize(oversized)).toBeGreaterThan(500)
    rememberMaterialDetail(cache, 'oversized', oversized, { maxEntries: 2, maxBytes: 1_000, maxEntryBytes: 500 })
    expect(cache.has('oversized')).toBe(false)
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

describe('errorMessage', () => {
  it('maps connection failures to driver-neutral library language without leaking MySQL/credentials', () => {
    const mapped = errorMessage(new Error('connect ECONNREFUSED 127.0.0.1:3306'))
    expect(mapped).toBe('素材库暂时无法连接，请稍后重试或在系统设置检查连接')
    expect(mapped).not.toMatch(/MySQL|数据库|地址|账号|密码/)
  })

  it('keeps the access-session expiry message', () => {
    expect(errorMessage(new Error('登录已过期'))).toBe('登录已过期，请重新输入访问密码')
  })

  it('passes through unknown messages and falls back for empty input', () => {
    expect(errorMessage(new Error('自定义失败原因'))).toBe('自定义失败原因')
    expect(errorMessage(null)).toBe('操作失败')
  })
})
