import type { CategoryOutlineNode } from './categoryOutlineModel'
import { useReorderableList, type ReorderList } from './useReorderableList'

export type CategoryOutlineReorder = ReorderList

export function useCategoryOutlineReorder(
  nodes: readonly CategoryOutlineNode[],
  onReorder?: CategoryOutlineReorder,
  canReorder?: (sourceKey: string, targetKey: string) => boolean,
  disabled = false,
) {
  const reorder = useReorderableList(nodes, onReorder, canReorder, disabled)
  return {
    ...reorder,
    // 保留分类节点标识供树导航、已有浏览器回归和调用方使用。
    rowProps: (node: CategoryOutlineNode) => ({ ...reorder.rowProps(node), 'data-category-key': node.key }),
  }
}