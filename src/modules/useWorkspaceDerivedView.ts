import { useEffect, useMemo } from 'react'
import { parseResultForFullscreen, type ExtendedOutputFormat } from '../random'
import { loadFullscreenPresentation } from './appLazyLoaders'
import {
  formatTextStats,
  timeValue,
  type AppData,
  type MaterialGroup,
  type MaterialItem,
  type MemoryReview,
} from './appSupport'
import { generationSourceName, isMixedGenerationSource, type GenerationSourceScope } from './generationSource'
import type { SmartView } from './smartViews'
import { resolvePinnedMaterialGroups } from './materialGroupPinPreference'
import { resolveRecentOpenEntries, type RecentOpenEntry } from './userExperience'

export type WorkspaceDerivedViewOptions = {
  complex: {
    editorText: string
    text: string
  }
  data: AppData | null
  generation: {
    activeMixedGroupIds: number[]
    availableUniqueValueCount: number
    includeIndex: boolean
    outputFormat: ExtendedOutputFormat
    resultText: string
    resultCount: number
    scope: GenerationSourceScope | null
    smartViews: SmartView[]
  }
  materials: {
    currentItemCount: number
    enabledItems: MaterialItem[]
    filteredItemCount: number
    selectedGroup: MaterialGroup | null
  }
  recentOpenEntries: RecentOpenEntry[]
}

/** 汇总工作区展示所需的计数、标签和文本预览，避免各视图重复推导。 */
export function useWorkspaceDerivedView({
  complex,
  data,
  generation,
  materials,
  recentOpenEntries,
}: WorkspaceDerivedViewOptions) {
  const materialLibraryGroups = useMemo(() => data?.groups ?? [], [data?.groups])
  const resolvedRecentOpenEntries = useMemo(
    () => resolveRecentOpenEntries(recentOpenEntries, materialLibraryGroups),
    [materialLibraryGroups, recentOpenEntries],
  )
  const resolvedPinnedMaterialGroups = useMemo(
    () => resolvePinnedMaterialGroups(data?.settings.pinnedMaterialGroupIds, materialLibraryGroups),
    [data?.settings.pinnedMaterialGroupIds, materialLibraryGroups],
  )
  const materialTotalCount = data?.materialPage?.total
    ?? materials.selectedGroup?.itemCount
    ?? materials.currentItemCount
  const { libraryMaterialTotalCount, enabledCountByGroup } = useMemo(() => {
    const enabledCountByGroup = new Map<number, number>()
    let libraryMaterialTotalCount = 0
    for (const group of materialLibraryGroups) {
      libraryMaterialTotalCount += group.itemCount
      const id = group.id
      if (!enabledCountByGroup.has(id)) enabledCountByGroup.set(id, group.enabledCount ?? 0)
    }
    return { libraryMaterialTotalCount, enabledCountByGroup }
  }, [materialLibraryGroups])
  const mixedEnabledCount = useMemo(() => generation.activeMixedGroupIds.reduce(
    (total, id) => total + (enabledCountByGroup.get(id) ?? 0), 0,
  ), [enabledCountByGroup, generation.activeMixedGroupIds])
  const materialLoadedCount = data?.materialPage
    ? materials.currentItemCount
    : materials.filteredItemCount
  const selectedGroupEnabledCount = materials.selectedGroup?.enabledCount
    ?? materials.enabledItems.length
  const canGenerateFromCurrentGroup = selectedGroupEnabledCount > 0
  const generationSourceLabel = generationSourceName(
    generation.scope,
    materialLibraryGroups,
    data?.categories ?? [],
    generation.activeMixedGroupIds.length,
    generation.smartViews,
  )
  const smartViewId = generation.scope?.kind === 'smartView' ? generation.scope.smartViewId : null
  const randomCandidateSummary = smartViewId !== null
    ? `${generationSourceLabel} · ${generation.smartViews.find((view) => view.id === smartViewId)?.itemCount ?? 0} 条动态素材`
    : isMixedGenerationSource(generation.scope)
      ? `${generationSourceLabel} · ${mixedEnabledCount} 条可用素材`
      : data?.materialPage
        ? `可用素材 ${selectedGroupEnabledCount} 条，已载入 ${materialLoadedCount} 条`
        : `可用素材 ${materials.enabledItems.length} 条，去重后 ${generation.availableUniqueValueCount} 条`

  const fallbackResultItems = useMemo(
    () => parseResultForFullscreen(
      generation.resultText,
      generation.outputFormat,
      generation.includeIndex,
      generation.resultCount,
    ),
    [generation.includeIndex, generation.outputFormat, generation.resultCount, generation.resultText],
  )
  useEffect(() => {
    if (generation.resultText) void loadFullscreenPresentation().catch(() => undefined)
  }, [generation.resultText])

  const complexTextSummary = useMemo(() => formatTextStats(complex.text), [complex.text])
  const complexEditorTextSummary = useMemo(
    () => formatTextStats(complex.editorText),
    [complex.editorText],
  )
  const memorySummary = data?.memory.summary
  const memoryHasPlans = (memorySummary?.totalPlans ?? 0) > 0
    || (data?.memory.dueReviews.length ?? 0) > 0
    || (data?.memory.upcomingReviews.length ?? 0) > 0
  const leechReviews = useMemo(() => {
    const reviews = [...(data?.memory.dueReviews ?? []), ...(data?.memory.upcomingReviews ?? [])]
    const uniqueReviews = new Map<number, MemoryReview>()
    reviews.forEach((review) => {
      if (review.lapseCount >= 5) uniqueReviews.set(review.planId, review)
    })
    return [...uniqueReviews.values()].sort(
      (left, right) => right.lapseCount - left.lapseCount
        || timeValue(left.effectiveDueAt) - timeValue(right.effectiveDueAt),
    )
  }, [data?.memory.dueReviews, data?.memory.upcomingReviews])

  return {
    canGenerateFromCurrentGroup,
    complexEditorTextSummary,
    complexTextSummary,
    fallbackResultItems,
    generationSourceLabel,
    leechReviews,
    libraryMaterialTotalCount,
    materialLibraryGroups,
    materialLoadedCount,
    materialTotalCount,
    memoryHasPlans,
    memorySummary,
    randomCandidateSummary,
    resolvedPinnedMaterialGroups,
    resolvedRecentOpenEntries,
    selectedGroupEnabledCount,
    statusMessage: data?.status.message ?? '正在读取配置',
    statusOk: data?.status.ok ?? false,
  }
}

export type WorkspaceDerivedView = ReturnType<typeof useWorkspaceDerivedView>
