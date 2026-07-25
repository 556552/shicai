import type { ReactNode } from 'react'

export type CategoryOutlineNode = {
  key: string
  parentKey: string | null
  depth: number
  expanded: boolean
  hasChildren: boolean
  label: string
  path?: string
  description?: string
  meta?: ReactNode
  content?: ReactNode
  actions?: ReactNode
}

export function visibleCategoryOutlineNodes(nodes: readonly CategoryOutlineNode[]) {
  const visible: CategoryOutlineNode[] = []
  let hiddenBelowDepth: number | null = null
  for (const node of nodes) {
    if (hiddenBelowDepth !== null && node.depth > hiddenBelowDepth) continue
    if (hiddenBelowDepth !== null && node.depth <= hiddenBelowDepth) hiddenBelowDepth = null
    visible.push(node)
    if (node.hasChildren && !node.expanded) hiddenBelowDepth = node.depth
  }
  return visible
}
