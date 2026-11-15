export { canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex, materialContentGroupIds, normalizeMaterialGroupMode } from './materialGroupTree.mjs'
export type { MaterialGroupContentMode, MaterialGroupTreeIndex } from './materialGroupTree.mjs'

export type MaterialHierarchyGroup = {
  nodeKind?: undefined
  id: number
  parentGroupId?: number | null
  categoryId?: number | null
  contentMode?: 'direct' | 'modules' | 'mixed'
  archived?: boolean
  deletedAt?: string | null
  itemCount?: number
  enabledCount?: number
  moduleCount?: number
  availableModuleCount?: number
  aggregateItemCount?: number
  aggregateEnabledCount?: number
}

export type MaterialHierarchyCategoryNode = {
  nodeKind: 'category'
  id: number
  name: string
  parentId?: number | null
  sortOrder?: number
  createdAt?: string
  updatedAt?: string
}

export type MaterialHierarchySource =
  | { kind: 'category'; categoryId: number | null; includeDescendants?: boolean; contentMode?: 'direct' | 'modules' | 'mixed' | 'all' }
  | { kind: 'library'; groupId: number }
  | { kind: 'categories'; categoryIds: number[] }
  | { kind: 'selection'; target: 'library' | 'module'; groupIds: number[] }

export type MaterialHierarchyProjection = {
  categoryId: number | null | undefined
  moduleCount: number
  availableModuleCount: number
  aggregateItemCount: number
  aggregateEnabledCount: number
}

export function isMaterialGroupContainer(group: MaterialHierarchyGroup | null | undefined): boolean
export function isMaterialGroupUsable<T extends MaterialHierarchyGroup>(group: T | null | undefined, byId?: ReadonlyMap<number, T>): boolean
export function materialHierarchyAvailable(group: MaterialHierarchyGroup | null | undefined): boolean
export function materialHierarchyNodeAvailable(group: MaterialHierarchyGroup | MaterialHierarchyCategoryNode | null | undefined, target: 'category' | 'library' | 'module'): boolean
export function materialHierarchyLibraries<T extends MaterialHierarchyGroup>(groups: readonly T[], categoryIds: ReadonlySet<number> | null, mode?: 'direct' | 'modules' | 'mixed' | 'all'): T[]
export function materialHierarchyModules<T extends MaterialHierarchyGroup>(groups: readonly T[], parentId: number): T[]
export function materialHierarchySourceTarget(source: MaterialHierarchySource): 'category' | 'library' | 'module'
export function materialHierarchySourceCandidates<T extends MaterialHierarchyGroup>(groups: readonly T[], categories: readonly Omit<MaterialHierarchyCategoryNode, 'nodeKind'>[], source: MaterialHierarchySource): Array<T | MaterialHierarchyCategoryNode>
export function resolveMaterialHierarchySelection<T extends MaterialHierarchyGroup | MaterialHierarchyCategoryNode>(candidates: readonly T[], selectedIds?: readonly number[] | null, target?: 'category' | 'library' | 'module'): { nodes: T[]; unavailableIds: number[] }
export function projectMaterialGroupHierarchy<T extends MaterialHierarchyGroup>(groups: readonly T[]): Array<T & MaterialHierarchyProjection>