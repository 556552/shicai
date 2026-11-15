import { isMaterialGenerationPathUsable } from '../../shared/materialGenerationPath.mjs'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { isMaterialGroupUsable, materialHierarchyAvailable, materialHierarchyLibraries as selectLibraries, materialHierarchyModules, resolveMaterialHierarchySelection } from '../../shared/materialHierarchy.mjs'

export { materialHierarchyAvailable, materialHierarchyModules, resolveMaterialHierarchySelection }
import { DEFAULT_GENERATION_COUNT, type MaterialCategory, type MaterialGroup } from './appSupport'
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
  return { selectedIds: null, count: String(DEFAULT_GENERATION_COUNT), seed: '', allowRepeat: true, result: null }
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

/** 一份目录只建立一次索引，卡片和当前步骤共用与服务端一致的来源关系校验。 */
export function createMaterialHierarchyPathValidator(groups: MaterialGroup[], categories: MaterialCategory[]) {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const categoryIds = new Set(categories.map((category) => category.id))
  const categoryIndex = createMaterialCategoryIndex(categories)
  const matchesCategory = (categoryId: number | null | undefined, libraryCategoryId: number | null | undefined, includeDescendants = true) => categoryId == null
    ? libraryCategoryId == null
    : categoryIds.has(categoryId) && libraryCategoryId != null && (includeDescendants
      ? categoryIndex.hasDescendant(categoryId, libraryCategoryId) : categoryId === libraryCategoryId)
  return (trace?: MaterialHierarchyTrace, groupId?: number) => {
    if (!trace) return true
    const library = byId.get(trace.libraryId)
    if (!library || library.parentGroupId != null || !isMaterialGroupUsable(library, byId)) return false
    if (!matchesCategory(trace.categoryId, library.categoryId)) return false
    if (Object.hasOwn(trace, 'libraryCategoryId') && !matchesCategory(trace.libraryCategoryId, library.categoryId, trace.libraryIncludeDescendants !== false)) return false
    if (trace.version === 2) return isMaterialGenerationPathUsable(trace, groups, groupId)
    if (trace.moduleId != null) {
      const module = byId.get(trace.moduleId)
      if (!module || !isMaterialGroupUsable(module, byId)) return false
      return module.parentGroupId === library.id && (groupId === undefined || groupId === module.id)
    }
    return groupId === undefined || groupId === library.id
  }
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