import type { MaterialCategory, MaterialGroup } from './appSupport'
import type { GenerationSourceScope } from './generationSource'
import type { MaterialNodeSource } from './materialHierarchyTypes'

export type GenerationNodeSelection = Extract<MaterialNodeSource, { kind: 'categories' | 'selection' }>
export const generationNodeLevelLabels = { category: '大类', library: '大素材库', module: '小素材库' } as const

export function initialGenerationNodeSelection(source: MaterialNodeSource | null | undefined, scope: GenerationSourceScope | null, groups: MaterialGroup[]): GenerationNodeSelection {
  if (source?.kind === 'categories' || source?.kind === 'selection') return source
  if (source?.kind === 'category' && source.categoryId !== null) return { kind: 'categories', categoryIds: [source.categoryId] }
  const groupId = source?.kind === 'library' ? source.groupId : scope?.kind === 'group' ? scope.groupId : null
  const group = groups.find((group) => group.id === groupId)
  return { kind: 'selection', target: group?.parentGroupId == null ? 'library' : 'module', groupIds: group ? [group.id] : [] }
}

export function generationNodeSelectionLabel(source: GenerationNodeSelection, groups: MaterialGroup[], categories: MaterialCategory[]) {
  const ids = source.kind === 'categories' ? source.categoryIds : source.groupIds
  const noun = generationNodeLevelLabels[source.kind === 'categories' ? 'category' : source.target]
  const entries = source.kind === 'categories' ? categories : groups
  return ids.length === 1 ? `${entries.find((entry) => entry.id === ids[0])?.name ?? '来源已失效'} · ${noun}` : `已选 ${ids.length} 个${noun}`
}