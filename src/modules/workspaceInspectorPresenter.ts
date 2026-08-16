import type { AppWorkspaceInspectorProps } from './appWorkspaceInspector'
import type { AppData } from './appSupport'
import type { useMaterialComposerState } from './appStateHelpers'
import type { useHistoryActions } from './useHistoryActions'
import type { useMemoryActions } from './useMemoryActions'
import type { WorkspaceQueries } from './useWorkspaceQueries'
import type { WorkspaceModule } from './workspaceRegistry'

type HistoryActions = Pick<ReturnType<typeof useHistoryActions>,
  | 'exportFilteredHistory'
  | 'requestClearHistory'
>

type MemoryActions = Pick<ReturnType<typeof useMemoryActions>,
  | 'backfillMemory'
  | 'requestMemoryNotificationPermission'
  | 'undoLastMemoryReview'
>

type MaterialComposer = Pick<ReturnType<typeof useMaterialComposerState>, 'setMaterialInputMode'>

export type WorkspaceInspectorPresenterOptions = {
  shell: {
    activeModule: WorkspaceModule
    close: () => void
    visible: boolean
  }
  generator: AppWorkspaceInspectorProps['generator']
  runtime: {
    busy: boolean
    data: AppData | null
    selectedGroupId: number | null
  }
  queries: WorkspaceQueries
  materials: {
    activeGroupDisplayConfig: AppWorkspaceInspectorProps['materials']['activeGroupDisplayConfig']
    composer: MaterialComposer
    openDocumentImport: AppWorkspaceInspectorProps['materials']['onOpenDocumentImport']
    openLibrary: (groupId: number) => unknown
  }
  history: {
    actions: HistoryActions
    loadMore: AppWorkspaceInspectorProps['history']['onLoadMore']
  }
  memory: {
    actions: MemoryActions
    leechCount: number
  }
  navigation: {
    openWorkspaceModule: (module: WorkspaceModule) => unknown
    refresh: AppWorkspaceInspectorProps['materials']['onRefresh']
  }
}

/** 中文注释：统一将工作区查询与领域动作投影为右侧检查器 props。 */
export function createWorkspaceInspectorPresenter({
  shell,
  generator,
  runtime,
  queries,
  materials,
  history,
  memory,
  navigation,
}: WorkspaceInspectorPresenterOptions): AppWorkspaceInspectorProps {
  const { data } = runtime
  const materialView = queries.material.view
  const historyView = queries.history.view
  const historyFilters = queries.history.filters
  const selectedGroup = materialView.selectedGroup
  const selectedHistory = historyView.items
  const materialGroups = data?.groups ?? []
  const statusOk = data?.status.ok ?? false
  const materialTotalCount = data?.materialPage?.total
    ?? selectedGroup?.itemCount
    ?? materialView.currentItems.length
  const materialLoadedCount = data?.materialPage
    ? materialView.currentItems.length
    : materialView.filteredItems.length
  const libraryMaterialTotalCount = materialGroups.reduce(
    (total, group) => total + group.itemCount,
    0,
  )
  const historyTotalCount = data?.historyPage?.total ?? selectedHistory.length
  const memorySummary = data?.memory.summary ?? null
  const memoryHasPlans = (memorySummary?.totalPlans ?? 0) > 0
    || (data?.memory.dueReviews.length ?? 0) > 0
    || (data?.memory.upcomingReviews.length ?? 0) > 0

  return {
    activeModule: shell.activeModule,
    visible: shell.visible,
    onClose: shell.close,
    generator,
    materials: {
      selectedGroup,
      materialCategoryCount: data?.categories?.length ?? 0,
      materialLibraryGroupCount: materialGroups.length,
      libraryMaterialTotalCount,
      selectedGroupEnabledCount: selectedGroup?.enabledCount ?? materialView.enabledItems.length,
      materialTotalCount,
      materialLoadedCount,
      statusOk,
      busy: runtime.busy,
      selectedGroupId: runtime.selectedGroupId,
      activeGroupDisplayConfig: materials.activeGroupDisplayConfig,
      onOpenCurrentOrCreate: () => {
        if (runtime.selectedGroupId) void materials.openLibrary(runtime.selectedGroupId)
      },
      onRefresh: navigation.refresh,
      onOpenDocumentImport: materials.openDocumentImport,
      onUseComplexInput: () => materials.composer.setMaterialInputMode('complex'),
    },
    history: {
      totalCount: historyTotalCount,
      selectedCount: selectedHistory.length,
      favoriteCount: queries.history.favorites.ids.size,
      groupFilterLabel: historyFilters.group === 'all'
        ? '全部素材库'
        : historyFilters.group === 'current' ? '当前素材库' : historyFilters.group,
      sortLabel: historyFilters.sort === 'oldest' ? '最早优先' : '最新优先',
      busy: runtime.busy,
      hasMore: Boolean(data?.historyPage?.hasMore),
      loadingMore: queries.history.page.loading,
      firstRun: historyTotalCount === 0
        && !queries.history.search.value
        && !historyFilters.date
        && !historyFilters.favoriteOnly
        && historyFilters.group === 'current',
      onExportFiltered: history.actions.exportFilteredHistory,
      onRequestClear: history.actions.requestClearHistory,
      onLoadMore: history.loadMore,
      onRefresh: navigation.refresh,
      onOpenGenerator: () => { void navigation.openWorkspaceModule('generator') },
    },
    memory: {
      memorySummary,
      dueCount: data?.memory.dueReviews.length ?? 0,
      upcomingCount: data?.memory.upcomingReviews.length ?? 0,
      leechCount: memory.leechCount,
      hasPlans: memoryHasPlans,
      historyCount: historyTotalCount,
      autoAddEnabled: data?.settings.memoryAutoAddHistory ?? false,
      statusOk,
      busy: runtime.busy,
      onRequestNotificationPermission: memory.actions.requestMemoryNotificationPermission,
      onBackfillMemory: memory.actions.backfillMemory,
      onUndoLastReview: memory.actions.undoLastMemoryReview,
      onRefresh: navigation.refresh,
    },
  }
}
