import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export type CategoryOutlineNode = {
  key: string
  parentKey: string | null
  depth: number
  expanded: boolean
  hasChildren: boolean
  childNavigationLabel?: string
  selectable?: boolean
  label: string
  marker?: { icon: LucideIcon; expandedIcon?: LucideIcon; label: string }
  path?: string
  description?: string
  meta?: ReactNode
  content?: ReactNode
  actions?: ReactNode
  draggable?: boolean
}

export function categoryOutlineSiblingMetadata(nodes: readonly CategoryOutlineNode[]) {
  const sizes = new Map<string | null, number>()
  for (const node of nodes) sizes.set(node.parentKey, (sizes.get(node.parentKey) ?? 0) + 1)
  const positions = new Map<string | null, number>()
  const metadata = new Map<string, { position: number; size: number }>()
  for (const node of nodes) {
    const position = (positions.get(node.parentKey) ?? 0) + 1
    positions.set(node.parentKey, position)
    metadata.set(node.key, { position, size: sizes.get(node.parentKey) ?? 1 })
  }
  return metadata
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

/** 展开目标及完整祖先链，保留其他分支的折叠状态；目录和素材库共用同一父键关系。 */
export function expandCategoryOutlinePath(nodes: readonly Pick<CategoryOutlineNode, 'key' | 'parentKey'>[], expanded: ReadonlyMap<string, boolean>, key: string) {
  const parents = new Map(nodes.map((node) => [node.key, node.parentKey]))
  const next = new Map(expanded)
  const visited = new Set<string>()
  let current: string | null = key
  while (current !== null && !visited.has(current)) {
    visited.add(current)
    next.set(current, true)
    current = parents.get(current) ?? null
  }
  return next
}