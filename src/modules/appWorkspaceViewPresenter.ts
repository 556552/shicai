import { loadDeferredModule } from '../ui/deferredModule'
import { runUiAction, uiAction } from '../ui/asyncAction'
import type { AppDataController } from './useAppDataController'
import type { AppWorkspaceState } from './useAppWorkspaceState'
import type { AppWorkspaceViewProps } from './AppWorkspaceView'
import { loadSystemSettingsDialog } from './appLazyLoaders'
import { HISTORY_PAGE_SIZE } from './appStateHelpers'
import { navigationHistoryCount, navigationMemoryDueCount } from './workspaceRegistry'
import type { HistoryPanelProps } from './historyPanel'
import type { MemoryWorkspaceProps } from './memoryWorkspace'
import type { QuoteDomainController } from './useQuoteDomainController'
import type { WorkspaceDerivedView } from './useWorkspaceDerivedView'
import type { WorkspaceInspectorController } from './useWorkspaceInspectorController'
import type { useFeedbackSystem } from './useFeedbackSystem'
import type { useGlobalSearch } from './useGlobalSearch'
import type { useHistoryActions } from './useHistoryActions'
import type { useMemoryActions } from './useMemoryActions'
import type { useWorkspaceNavigationActions } from './useWorkspaceNavigationActions'

type FeedbackController = Pick<ReturnType<typeof useFeedbackSystem>, 'summary'>
type GlobalSearchController = ReturnType<typeof useGlobalSearch>
type HistoryActions = ReturnType<typeof useHistoryActions>
type MemoryActions = ReturnType<typeof useMemoryActions>
type NavigationController = ReturnType<typeof useWorkspaceNavigationActions>

export type AppWorkspacePresenterInput = {
  common: {
    busy: boolean
    derived: WorkspaceDerivedView
    experience: {
      resolvedThemeMode: AppWorkspaceViewProps['topbar']['resolvedThemeMode']
      workspaceModuleOrder: AppWorkspaceViewProps['workspace']['navigation']['moduleOrder']
      workspacePermissions: AppWorkspaceViewProps['workspace']['navigation']['permissions']
    }
    notice: string
    noticeTone?: AppWorkspaceViewProps['topbar']['statusNotice']['noticeTone']
    noticeId?: AppWorkspaceViewProps['topbar']['statusNotice']['noticeId']
    refs: {
      globalSearchInput: AppWorkspaceViewProps['workspace']['navigation']['globalSearchInputRef']
      systemSettingsTrigger: AppWorkspaceViewProps['workspace']['systemButton']['triggerRef']
    }
    viewportWidthBucket: number
    markdownConfig?: HistoryPanelProps['markdownConfig']
    views: {
      dialogs: {
        import: AppWorkspaceViewProps['dialogs']['import']
        library: AppWorkspaceViewProps['dialogs']['library']
        memory: AppWorkspaceViewProps['dialogs']['memory']
        onDeferredReady: AppWorkspaceViewProps['dialogs']['onDeferredReady']
        system: AppWorkspaceViewProps['dialogs']['system']
      }
      generatorRoute: AppWorkspaceViewProps['workspace']['routes']['generator']
      inspector: AppWorkspaceViewProps['workspace']['inspector']
      materialsRoute: AppWorkspaceViewProps['workspace']['routes']['materials']
    }
  }
  controllers: {
    data: AppDataController
    feedback: FeedbackController
    globalSearch: GlobalSearchController
    inspector: WorkspaceInspectorController
    navigation: NavigationController
    quotes: QuoteDomainController
  }
  actions: {
    cancelCurrentSave: () => void
    history: HistoryActions
    installPwa: () => void | Promise<unknown>
    loadMoreHistory: HistoryPanelProps['onLoadMore']
    memory: MemoryActions
    persistSettings: MemoryWorkspaceProps['onPersistSettings']
    refreshData: MemoryWorkspaceProps['onRefresh']
    togglePinnedMaterialGroup: (groupId: number) => void | Promise<unknown>
    reorderPinnedMaterialGroup: (sourceId: number, targetId: number, position: 'before' | 'after') => Promise<boolean>
    setNotice: (message: string) => void
    toggleThemeMode: () => void
  }
  state: AppWorkspaceState['domains']
}

/** 中文注释：纯组装工作区视图契约，不读取 ref.current，也不触发任何业务副作用。 */
export function createAppWorkspaceViewProps({
  actions,
  common,
  controllers,
  state,
}: AppWorkspacePresenterInput): AppWorkspaceViewProps {
  const { busy, derived, experience, notice, noticeTone, noticeId, refs, viewportWidthBucket, views } = common
  const { data: dataController, feedback, globalSearch, inspector, navigation, quotes } = controllers
  const { core, importsMemory, overlays, queries } = state
  const { data, activeWorkspaceModule } = core
  const materialQuery = queries.material
  const historyQuery = queries.history
  const selectedGroup = materialQuery.view.selectedGroup
  const selectedHistory = historyQuery.view.items
  const quotePreference = quotes.preference
  const quoteState = quotes.state
  const quoteView = quotes.view
  const offlineEdits = dataController.offlineEdits
  const statusOk = derived.statusOk

  const topbar: AppWorkspaceViewProps['topbar'] = {
    browserMode: dataController.browserMode,
    busy,
    feedback: {
      closedToday: feedback.summary.closedToday,
      onOpen: () => {
        navigation.dismissTransientOverlays()
        overlays.system.setFeedbackCenterOpen(true)
      },
      pendingCount: feedback.summary.dueCount,
    },
    inspectorTriggerRef: inspector.refs.inspectorTriggerRef,
    inspectorVisible: inspector.view.visible,
    globalSearchOpen: viewportWidthBucket < 781 && overlays.navigation.mobileView === 'groups',
    module: activeWorkspaceModule,
    moreOpen: overlays.navigation.topbarMoreOpen,
    resolvedThemeMode: experience.resolvedThemeMode,
    // 素材库上下文只属于生成与素材页，其他模块保留自己的标题。
    selectedGroupName: activeWorkspaceModule === 'generator'
      ? derived.generationSourceLabel
      : activeWorkspaceModule === 'materials' ? selectedGroup?.name ?? null : null,
    setMoreOpen: overlays.navigation.setTopbarMoreOpen,
    statusOk,
    statusNotice: {
      notice,
      noticeTone,
      noticeId,
      onClose: () => actions.setNotice(''),
      statusMessage: derived.statusMessage,
      statusOk,
    },
    quoteSpotlight: {
      busy,
      currentQuote: quoteView.currentQuote,
      enabledQuoteCount: quoteView.selectableQuoteItems.length,
      fixedQuoteId: quotePreference.fixedQuoteId,
      groups: data?.quoteGroups ?? [],
      mode: quotePreference.mode,
      quotesPending: Boolean(data?.deferredResources?.includes('quotes'))
        || ((data?.quoteItemsTotal ?? 0) > 0 && !(data?.quoteItems?.length)),
      selectedGroupId: quoteState.selectedQuoteGroupId,
      selectedGroupName: quoteView.selectedQuoteGroup?.name ?? '',
      statusOk,
      visibility: quotePreference.visibility,
      onCopy: quotes.workspace.copyCurrentQuote,
      onFixedQuoteChange: quotes.spotlight.changeFixedQuote,
      onManage: () => {
        navigation.dismissTransientOverlays()
        quoteState.setQuoteManagerOpen(true)
      },
      onModeChange: quotes.spotlight.changeMode,
      onNext: uiAction(quotes.spotlight.refresh),
      onOpenCurrentQuote: quotes.workspace.recordCurrentQuoteClick,
      onSelectGroup: quotes.spotlight.selectGroup,
      onVisibilityChange: (visibility) => quotes.spotlight.updatePreference({ visibility }),
    },
    onInstallPwa: actions.installPwa,
    onOpenCommandPalette: () => {
      navigation.dismissTransientOverlays()
      overlays.system.setCommandPaletteOpen(true)
    },
    onOpenGlobalSearch: () => navigation.openGlobalSearchCommand(),
    onOpenQuoteManager: () => {
      navigation.dismissTransientOverlays()
      quoteState.setQuoteManagerOpen(true)
    },
    onOpenSystemSettings: navigation.openSystemSettingsCommand,
    onRefreshData: actions.refreshData,
    onToggleInspector: () => {
      navigation.dismissTransientOverlays()
      inspector.actions.toggle()
    },
    onToggleThemeMode: () => {
      navigation.dismissTransientOverlays()
      actions.toggleThemeMode()
    },
  }

  const historyRoute: HistoryPanelProps = {
    clockDriver: data?.dbConfig.driver ?? 'mysql',
    groups: data?.groups ?? [],
    histories: selectedHistory,
    favoriteHistoryIds: historyQuery.favorites.ids,
    totalCount: data?.historyPage?.total,
    searchTerm: historyQuery.search.value,
    groupFilter: historyQuery.filters.group,
    dateFilter: historyQuery.filters.date,
    sortMode: historyQuery.filters.sort,
    favoriteOnly: historyQuery.filters.favoriteOnly,
    hasMore: Boolean(data?.historyPage?.hasMore),
    loadingMore: historyQuery.page.loading,
    nextPageSize: Math.min(
      HISTORY_PAGE_SIZE,
      Math.max(0, (data?.historyPage?.total ?? 0) - selectedHistory.length),
    ),
    onSearchTermChange: historyQuery.search.setValue,
    onGroupFilterChange: historyQuery.setFilters.group,
    onDateFilterChange: historyQuery.setFilters.date,
    onSortModeChange: historyQuery.setFilters.sort,
    onFavoriteOnlyChange: historyQuery.setFilters.favoriteOnly,
    onExportFiltered: uiAction(actions.history.exportFilteredHistory),
    onClearHistory: actions.history.requestClearHistory,
    onToggleFavorite: actions.history.toggleHistoryFavorite,
    onApplyRule: actions.history.applyHistoryRule,
    onOpenHistory: actions.history.openHistory,
    onCopyHistory: actions.history.copyHistory,
    onExportHistory: actions.history.exportHistory,
    onDeleteHistory: actions.history.requestDeleteHistory,
    onLoadMore: actions.loadMoreHistory,
    onOpenGenerator: () => navigation.openWorkspaceModule('generator'),
    markdownConfig: common.markdownConfig,
    catalogLoading: Boolean(data?.deferredResources?.includes('history')),
  }

  const memoryRoute: MemoryWorkspaceProps = {
    data: data?.memory,
    settings: data?.settings ?? null,
    groups: data?.groups ?? [],
    tagOptions: materialQuery.view.tagOptions,
    summary: derived.memorySummary,
    hasPlans: derived.memoryHasPlans,
    leechReviews: derived.leechReviews,
    actionNotice: importsMemory.memory.actionNotice,
    statusOk,
    busy,
    onRefresh: actions.refreshData,
    onPersistSettings: actions.persistSettings,
    notificationChannel: dataController.browserMode ? 'web' : 'desktop',
    onRequestNotificationPermission: actions.memory.requestMemoryNotificationPermission,
    onSetNotificationEnabled: actions.memory.setMemoryNotificationEnabled,
    onSnoozeReminder: actions.memory.snoozeMemoryReminders,
    onBackfillMemory: actions.memory.backfillMemory,
    onUndoLastReview: actions.memory.undoLastMemoryReview,
    onExportReviews: actions.memory.exportMemoryReviews,
    onAdjustWeights: actions.memory.adjustMemoryWeights,
    onBatchHandleLeeches: actions.memory.batchHandleMemoryLeeches,
    onLoadTimeline: actions.memory.loadMemoryTimeline,
    onDismissNotice: () => importsMemory.memory.setActionNotice(''),
    onBeginReview: actions.memory.beginMemoryReview,
    onUpdateReview: actions.memory.updateMemoryReview,
    pendingLearningSource: overlays.material.pendingLearningSource,
    onConsumePendingLearningSource: () => overlays.material.setPendingLearningSource(null),
    resourcePending: Boolean(data?.deferredResources?.includes('memory')),
  }

  const workspaceNavigation: AppWorkspaceViewProps['workspace']['navigation'] = {
    activeModule: activeWorkspaceModule,
    randomCandidateSummary: derived.randomCandidateSummary,
    historyTotal: navigationHistoryCount(data) ?? (data?.deferredResources?.includes('history') ? undefined : selectedHistory.length),
    memoryDueCount: navigationMemoryDueCount(data),
    materialTotalCount: derived.libraryMaterialTotalCount,
    moduleOrder: experience.workspaceModuleOrder,
    permissions: experience.workspacePermissions,
    recentOpenEntries: derived.resolvedRecentOpenEntries,
    pinnedMaterialGroups: derived.resolvedPinnedMaterialGroups,
    globalSearchBusy: globalSearch.loading,
    globalSearchMode: globalSearch.mode,
    globalSearchIndex: globalSearch.indexOverview,
    globalSearchRebuilding: globalSearch.rebuildingIndex,
    globalSearchQuery: globalSearch.query,
    globalSearchResult: globalSearch.result,
    globalSearchRecent: globalSearch.recentSearches,
    globalSearchSaved: globalSearch.savedSearches,
    globalSearchInputRef: refs.globalSearchInput,
    onOpenModule: navigation.openWorkspaceModule,
    onOpenPinnedGroup: (groupId) => void navigation.openMaterialLibrary(groupId),
    onOpenRecentEntry: navigation.openRecentEntry,
    onUnpinPinnedGroup: actions.togglePinnedMaterialGroup,
    onReorderPinnedGroup: actions.reorderPinnedMaterialGroup,
    pinnedGroupsDisabled: busy || !statusOk,
    onGlobalSearchQueryChange: globalSearch.setQuery,
    onGlobalSearchModeChange: globalSearch.setMode,
    onRebuildGlobalSearchIndex: globalSearch.rebuildIndex,
    onSaveGlobalSearch: globalSearch.saveCurrentSearch,
    onRemoveSavedGlobalSearch: globalSearch.removeSavedSearch,
    onOpenGlobalSearchResult: (result) => runUiAction(() => navigation.openGlobalSearchResult(result)),
  }

  return {
    clipboard: { groups: data?.groups ?? [], enabled: statusOk, onSaved: actions.refreshData },
    shell: {
      activeModule: activeWorkspaceModule,
      busy,
      hasData: Boolean(data),
      mobileView: overlays.navigation.mobileView,
    },
    topbar,
    loading: data ? null : {
      errorMessage: dataController.library.libraryBootstrapError ?? undefined,
      onRetry: dataController.library.bootstrapLibrary,
    },
    connection: {
      browserMode: dataController.browserMode,
      busy,
      isOnline: dataController.connectivity.isOnline,
      offlineEdits,
      stats: offlineEdits.stats,
      onOpenConflictCenter: () => overlays.system.setConflictCenterOpen(true),
      onRefresh: actions.refreshData,
    },
    upload: importsMemory.imports.uploadProgress ? {
      progress: importsMemory.imports.uploadProgress,
      onCancel: actions.cancelCurrentSave,
    } : null,
    mobileNavigation: viewportWidthBucket < 1024 ? {
      activeModule: activeWorkspaceModule,
      permissions: experience.workspacePermissions,
      mobileView: overlays.navigation.mobileView,
      metrics: {
        history: data?.historyPage?.total ?? selectedHistory.length,
        materials: derived.libraryMaterialTotalCount,
        memory: navigationMemoryDueCount(data),
        random: derived.randomCandidateSummary,
      },
      onOpenSettings: navigation.openSystemSettingsCommand,
      onOpenWorkspace: navigation.openWorkspaceModule,
    } : null,
    workspace: {
      inspector: views.inspector,
      inspectorUsesSheet: inspector.view.usesSheet,
      navigation: workspaceNavigation,
      routes: {
        activeModule: activeWorkspaceModule,
        generator: {
          ...views.generatorRoute,
          onOpenHistory: () => navigation.openWorkspaceModule('history'),
          overview: {
            ...views.generatorRoute.overview,
            onLibrarySaved: actions.refreshData,
            onOpenRules: () => {
              navigation.dismissTransientOverlays()
              if (!inspector.view.visible) inspector.actions.toggle()
            },
          },
        },
        history: historyRoute,
        materials: views.materialsRoute,
        memory: memoryRoute,
      },
      systemButton: {
        busy,
        triggerRef: refs.systemSettingsTrigger,
        onOpen: navigation.openSystemSettingsCommand,
        onPreload: () => void loadDeferredModule(() => loadSystemSettingsDialog()).catch(() => undefined),
      },
    },
    workspaceRef: inspector.refs.workspaceScrollRef,
    dialogs: views.dialogs,
  }
}
