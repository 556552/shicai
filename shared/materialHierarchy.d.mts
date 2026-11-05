export type MaterialHierarchyGroup = {
  id: number
  parentGroupId?: number | null
  categoryId?: number | null
  contentMode?: 'direct' | 'modules'
  archived?: boolean
  deletedAt?: string | null
  itemCount?: number
  enabledCount?: number
  moduleCount?: number
  availableModuleCount?: number
  aggregateItemCount?: number
  aggregateEnabledCount?: number
}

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
export function materialHierarchyNodeAvailable(group: MaterialHierarchyGroup | null | undefined, target: 'library' | 'module'): boolean
export function materialHierarchyLibraries<T extends MaterialHierarchyGroup>(groups: readonly T[], categoryIds: ReadonlySet<number> | null, mode?: 'direct' | 'modules' | 'all'): T[]
export function materialHierarchyModules<T extends MaterialHierarchyGroup>(groups: readonly T[], parentId: number): T[]
export function resolveMaterialHierarchySelection<T extends MaterialHierarchyGroup>(candidates: readonly T[], selectedIds?: readonly number[] | null, target?: 'library' | 'module'): { nodes: T[]; unavailableIds: number[] }
export function projectMaterialGroupHierarchy<T extends MaterialHierarchyGroup>(groups: readonly T[]): Array<T & MaterialHierarchyProjection>