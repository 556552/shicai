import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { materialHierarchyAvailable, materialHierarchyLibraries as selectLibraries, materialHierarchyModules, resolveMaterialHierarchySelection } from '../../shared/materialHierarchy.mjs'

export { materialHierarchyAvailable, materialHierarchyModules, resolveMaterialHierarchySelection }
import type { MaterialCategory, MaterialGroup } from './appSupport'
import type { MaterialHierarchyTrace, MaterialNodeContentMode, MaterialNodeDrawResult } from './materialHierarchyTypes'

export type MaterialHierarchyStage = {
  /** null 是全部动态候选，[] 是明确空选择。 */
  selectedIds: number[] | null
  count: string
  seed: string
  allowRepeat: boolean
  result: MaterialNodeDrawResult | null
}

export function createMaterialHierarchyStage(): MaterialHierarchyStage {
  return { selectedIds: null, count: '1', seed: '', allowRepeat: false, result: null }
}

export function materialHierarchyLibraries(
  groups: MaterialGroup[], categories: MaterialCategory[], categoryId: number | null,
  includeDescendants: boolean, mode: MaterialNodeContentMode,
) {
  const categoryIds = categoryId === null ? null : includeDescendants
    ? createMaterialCategoryIndex(categories).descendantIds(categoryId)
    : new Set([categoryId])
  return selectLibraries(groups, categoryIds, mode)
}

export function toggleMaterialHierarchyCandidate(stage: MaterialHierarchyStage, candidates: MaterialGroup[], id: number) {
  const selected = new Set(stage.selectedIds ?? resolveMaterialHierarchySelection(candidates).nodes.map((group) => group.id))
  if (selected.has(id)) selected.delete(id)
  else selected.add(id)
  return { ...stage, selectedIds: [...selected], result: null }
}

export function materialHierarchyTrace(
  categoryId: number | null, libraryId: number, stage?: MaterialHierarchyStage,
  moduleId?: number, moduleStage?: MaterialHierarchyStage,
): MaterialHierarchyTrace {
  const libraryMeta = stage?.result?.meta
  const moduleMeta = moduleStage?.result?.meta
  return {
    categoryId, libraryId,
    librarySelection: libraryMeta ? 'random' : 'manual',
    ...(libraryMeta ? {
      librarySeed: libraryMeta.seed, libraryPoolHash: libraryMeta.poolHash,
      libraryDrawnIds: stage.result?.nodes.map((node) => node.id),
      libraryCount: Number(stage.count), libraryAllowRepeat: stage.allowRepeat,
      ...(stage.selectedIds === null ? {} : { libraryCandidateIds: stage.selectedIds }),
    } : {}),
    ...(moduleId === undefined ? {} : { moduleId, moduleSelection: moduleMeta ? 'random' as const : 'manual' as const }),
    ...(moduleMeta ? {
      moduleSeed: moduleMeta.seed, modulePoolHash: moduleMeta.poolHash,
      moduleDrawnIds: moduleStage.result?.nodes.map((node) => node.id),
      moduleCount: Number(moduleStage.count), moduleAllowRepeat: moduleStage.allowRepeat,
      ...(moduleStage.selectedIds === null ? {} : { moduleCandidateIds: moduleStage.selectedIds }),
    } : {}),
  }
}