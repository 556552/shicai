import { describe, expect, it } from 'vitest'
import { materialEditorHasChanges } from './materialEditorChanges'

function draft() {
  type Draft = Parameters<typeof materialEditorHasChanges>[0]
  const item: Draft['item'] = { id: 1, revision: 1, groupId: 1, itemType: 'mixed', title: '原题', value: '原文', enabled: true, weight: 1,
    contentHash: null, assetCount: 2, createdAt: '', updatedAt: '', customFields: { tags: ['甲', '乙'], count: 2 } }
  const assets: Draft['assets'] = [10, 20].map((id, sortOrder) => ({ id, itemId: 1, fileName: `${id}.png`, mimeType: 'image/png', fileSize: 1, sortOrder, dataUrl: null }))
  return { item, title: item.title!, text: item.value, enabled: true, weight: 1, assets,
    originalAssets: assets, newImages: [], customFields: { count: 2, tags: ['甲', '乙'] } } satisfies Draft
}

describe('素材编辑关闭保护', () => {
  it('不把字段对象顺序或相同的多选值误认为修改', () => {
    expect(materialEditorHasChanges(draft())).toBe(false)
  })

  it('识别正文、附件顺序、追加图片和自定义字段修改，并允许恢复原值后直接关闭', () => {
    const original = draft()
    expect(materialEditorHasChanges({ ...original, text: '未保存末尾' })).toBe(true)
    expect(materialEditorHasChanges({ ...original, assets: [...original.assets].reverse() })).toBe(true)
    expect(materialEditorHasChanges({ ...original, newImages: [new File(['png'], 'added.png', { type: 'image/png' })] })).toBe(true)
    expect(materialEditorHasChanges({ ...original, customFields: { count: 2, tags: ['乙', '甲'] } })).toBe(true)
    expect(materialEditorHasChanges({ ...original, text: original.item.value })).toBe(false)
  })

  it('纯图片素材的空正文与初始化后的权重不触发误报', () => {
    const original = draft()
    expect(materialEditorHasChanges({ ...original, item: { ...original.item, itemType: 'image', title: null, weight: 1.23456 },
      title: '', text: '', weight: 1.235 })).toBe(false)
  })

  it('独立存储的标签删除也需要确认，原标签集合不因顺序或重复项误报', () => {
    const original = draft()
    const edited = { ...original, item: { ...original.item, tags: ['甲', '乙'] }, tags: [] as string[] }
    expect(materialEditorHasChanges(edited)).toBe(true)
    edited.tags = ['乙', '甲', '甲']
    expect(materialEditorHasChanges(edited)).toBe(false)
  })
})