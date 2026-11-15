import type { MaterialHierarchyGroup } from './materialHierarchy.mjs'
export type MaterialGenerationStep = {
  groupId: number
  parentGroupId: number | null
  selection: 'manual' | 'random'
  seed?: string
  poolHash?: string
  sourceSignature?: string
  candidateIds?: number[]
  drawnIds?: number[]
  count?: number
  allowRepeat?: boolean
}
export type MaterialGenerationPath = {
  version?: 2
  libraryId: number
  moduleId?: number
  steps?: MaterialGenerationStep[]
}
export function materialGenerationPathIds(path?: MaterialGenerationPath | null): number[]
export function isMaterialGenerationPathUsable(path: MaterialGenerationPath | null | undefined, groups: readonly MaterialHierarchyGroup[], groupId?: number): boolean