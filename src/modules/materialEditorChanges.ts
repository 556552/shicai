import type { MaterialAsset } from '../resultTypes'
import type { CustomFieldValue } from '../customFields'
import { materialTags, normalizedWeight, type MaterialItem } from './appSupport'

type MaterialEditorDraft = {
  item: MaterialItem
  title: string
  text: string
  enabled: boolean
  weight: number
  assets: readonly MaterialAsset[]
  originalAssets: readonly MaterialAsset[]
  newImages: readonly File[]
  customFields: Record<string, CustomFieldValue>
  tags?: readonly string[]
}

/** 按实际可编辑字段比较；附件只比顺序与身份，不读取文件内容或序列化长正文。 */
export function materialEditorHasChanges(draft: MaterialEditorDraft) {
  const { item } = draft
  if (draft.tags) {
    // 标签可独立于正文存储；只改标签也不能被当作未修改直接关闭。
    const tags = new Set(draft.tags)
    const originalTags = materialTags(item)
    if (tags.size !== originalTags.length || originalTags.some((tag) => !tags.has(tag))) return true
  }
  const originalText = item.itemType === 'image' || item.itemType === 'gallery' ? '' : item.value
  if (draft.title !== (item.title ?? '') || draft.text !== originalText
    || draft.enabled !== item.enabled || draft.weight !== normalizedWeight(item.weight)
    || draft.newImages.length || draft.assets.length !== draft.originalAssets.length
    || draft.assets.some((asset, index) => asset.id !== draft.originalAssets[index]?.id)) return true
  const originalFields = item.customFields ?? {}
  const keys = Object.keys(draft.customFields)
  if (keys.length !== Object.keys(originalFields).length) return true
  return keys.some((key) => {
    const value = draft.customFields[key]
    const original = originalFields[key]
    return Array.isArray(value)
      ? !Array.isArray(original) || value.length !== original.length || value.some((entry, index) => entry !== original[index])
      : value !== original
  })
}