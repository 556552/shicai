import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import type { MaterialCategory } from './appSupport'

/** 拖动只调整同级、同置顶状态内的位置；跨层级移动沿用显式的父分类操作。 */
export function materialCategoryReorder(
  categories: MaterialCategory[],
  sourceId: number,
  targetId: number,
  position: 'before' | 'after',
  pinnedIds: ReadonlySet<number> = new Set(),
  categoryIndex = createMaterialCategoryIndex(categories, pinnedIds),
) {
  const source = categories.find((category) => category.id === sourceId)
  const target = categories.find((category) => category.id === targetId)
  if (!source || !target || source.id === target.id) return null
  const parentId = source.parentId ?? null
  if (parentId !== (target.parentId ?? null) || pinnedIds.has(sourceId) !== pinnedIds.has(targetId)) return null
  const siblings = (categoryIndex.children.get(parentId) ?? [])
    .filter((category) => pinnedIds.has(category.id) === pinnedIds.has(sourceId))
  const sourceIndex = siblings.findIndex((category) => category.id === sourceId)
  const remaining = siblings.filter((category) => category.id !== sourceId)
  const targetIndex = remaining.findIndex((category) => category.id === targetId)
  if (sourceIndex < 0 || targetIndex < 0) return null
  const insertionIndex = targetIndex + (position === 'after' ? 1 : 0)
  if (sourceIndex === insertionIndex) return null
  return { id: sourceId, parentId, beforeCategoryId: remaining[insertionIndex]?.id ?? null }
}