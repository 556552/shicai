import type { MaterialHierarchyGroup } from './materialHierarchy.mjs'

export type MaterialGroupContentMode = 'direct' | 'modules' | 'mixed'
export type MaterialGroupTreeIndex<T extends MaterialHierarchyGroup> = {
  byId: ReadonlyMap<number, T>
  children: ReadonlyMap<number | null, T[]>
  roots: T[]
  order: T[]
  childrenOf: (id: number | null, usableOnly?: boolean) => T[]
  pathIds: (id: number) => number[]
  ancestorIds: (id: number) => number[]
  descendantIds: (id: number, options?: { includeSelf?: boolean; usableOnly?: boolean }) => Set<number>
  isUsable: (id: number) => boolean
  depthOf: (id: number) => number | null
  categoryIdOf: (id: number) => number | null | undefined
  canAttach: (id: number, parentId: number | null) => boolean
}
export function normalizeMaterialGroupMode(value: unknown): MaterialGroupContentMode | null
export function canStoreMaterialItems(group: Pick<MaterialHierarchyGroup, 'contentMode'> | null | undefined): boolean
export function canContainMaterialGroups(group: Pick<MaterialHierarchyGroup, 'contentMode'> | null | undefined): boolean
export function activeMaterialGroup(group: MaterialHierarchyGroup | null | undefined): boolean
export function createMaterialGroupIndex<T extends MaterialHierarchyGroup>(groups: readonly T[]): MaterialGroupTreeIndex<T>
export function materialContentGroupIds<T extends MaterialHierarchyGroup>(groups: readonly T[], rootIds: Iterable<number>, options?: { scope?: 'self' | 'children' | 'subtree'; includeSelf?: boolean }): number[]