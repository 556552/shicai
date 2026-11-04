import { createMaterialCategoryIndex } from '../materialLibraryCategories'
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
  return groups.filter((group) => group.parentGroupId == null && !group.archived
    && (categoryIds === null ? group.categoryId == null : group.categoryId != null && categoryIds.has(group.categoryId))
    && (mode === 'all' || (group.contentMode ?? 'direct') === mode))
}

export function materialHierarchyModules(groups: MaterialGroup[], libraryId: number) {
  return groups.filter((group) => group.parentGroupId === libraryId && !group.archived && group.contentMode !== 'modules')
}

export function materialHierarchyAvailable(group: MaterialGroup) {
  return group.contentMode === 'modules'
    ? (group.aggregateEnabledCount ?? 0) > 0 && (group.availableModuleCount ?? 0) > 0
    : (group.enabledCount ?? 0) > 0
}

export function materialHierarchyCandidateIds(stage: MaterialHierarchyStage, candidates: MaterialGroup[]) {
  if (stage.selectedIds === null) return undefined
  const available = new Set(candidates.filter(materialHierarchyAvailable).map((group) => group.id))
  return stage.selectedIds.filter((id) => available.has(id))
}

export function toggleMaterialHierarchyCandidate(stage: MaterialHierarchyStage, candidates: MaterialGroup[], id: number) {
  const selected = new Set(stage.selectedIds ?? candidates.filter(materialHierarchyAvailable).map((group) => group.id))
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