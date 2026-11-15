import type { MouseEvent as ReactMouseEvent } from 'react'
import type {
  MaterialGroup,
  MaterialItem,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialWeightFilter,
  MobileView,
  QuoteStatusFilter,
} from './appSupport'
import type { GlobalSearchResponse, GlobalSearchResult } from './globalSearchTypes'
import { mobileViewForWorkspace } from './appRuntime'
import { useWorkspaceBrowserHistory } from './useWorkspaceBrowserHistory'
import { requestWorkspaceLeave } from './workspaceLeaveGuard'
import type { QuoteSpotlightPreference } from './quoteSpotlightPreferences'
import type { SystemSettingsLevel } from './systemSettingsDialog'
import { workspaceModuleLabel, type RecentOpenEntry } from './userExperience'
import {
  preloadWorkspaceModule,
  workspaceRegistration,
  type WorkspaceModule,
} from './workspaceRegistry'

type WorkspaceDependencies = {
  activeModule: WorkspaceModule
  mobileView: MobileView
  permissions?: ReadonlySet<string>
  rememberRecentOpen: (entry: Omit<RecentOpenEntry, 'openedAt'>) => void
  setMobileView: (view: MobileView) => void
  updateActiveModule: (module: WorkspaceModule) => void
  viewportWidth: number
}

type OverlayDependencies = {
  closeBackgroundLibrary: () => void
  closeCommandPalette: () => void
  closeMemoryStudy: () => void
  closeResultFullscreen: () => void
  setMaterialLibraryOpen: (open: boolean) => void
  requestHierarchyLibrary: (id: number) => void
}

type GlobalSearchDependencies = {
  blurInput: () => void
  focusInput: (options?: FocusOptions) => void
  query: string
  result: GlobalSearchResponse | null
  setQuery: (query: string) => void
}

type MaterialNavigationDependencies = {
  currentItemCount: number
  getBulkInputReloadGroup: () => number | null
  groups: MaterialGroup[]
  openDetail: (item: MaterialItem) => void
  reloadPage: () => void
  selectedGroupId: number | null
  selectGroup: (groupId: number, options?: { syncGenerationSource?: boolean }) => Promise<boolean>
  setBulkInputReloadGroup: (groupId: number | null) => void
  setLibraryTrigger: (trigger: HTMLElement | null) => void
  setPageLoading: (loading: boolean) => void
  setSearchImmediate: (query: string) => void
  setSourceFilter: (source: string) => void
  setCreatedWithinDays: (days: number | null) => void
  setStatusFilter: (status: MaterialStatusFilter) => void
  setTagFilter: (tag: string) => void
  setTypeFilter: (type: MaterialTypeFilter) => void
  setWeightFilter: (weight: MaterialWeightFilter) => void
  statusOk: boolean
}

type QuoteNavigationDependencies = {
  selectGroup: (groupId: number | null) => void
  setCurrentQuoteId: (id: number | null) => void
  setManagerOpen: (open: boolean) => void
  setSearchTerm: (query: string) => void
  setStatusFilter: (status: QuoteStatusFilter) => void
  setTagFilter: (tag: string) => void
  updateSpotlightPreference: (
    partial: Partial<Pick<QuoteSpotlightPreference, 'fixedQuoteId' | 'mode' | 'visibility'>>,
  ) => void
}

type HistoryNavigationDependencies = {
  setDateFilter: (date: string) => void
  setFavoriteOnly: (favoriteOnly: boolean) => void
  setGroupFilter: (group: string) => void
  setSearchImmediate: (query: string) => void
}

type ImportNavigationDependencies = {
  openDocumentImport: () => void
  setTaskSearch: (query: string) => void
  setTasksSheetOpen: (open: boolean) => void
}

type SettingsNavigationDependencies = {
  setInitialLevel: (level: SystemSettingsLevel) => void
  setOpen: (open: boolean) => void
  setTagSearchTerm: (query: string) => void
}

export type WorkspaceNavigationActionDependencies = {
  globalSearch: GlobalSearchDependencies
  history: HistoryNavigationDependencies
  imports: ImportNavigationDependencies
  materials: MaterialNavigationDependencies
  overlays: OverlayDependencies
  quotes: QuoteNavigationDependencies
  setNotice: (message: string) => void
  settings: SettingsNavigationDependencies
  workspace: WorkspaceDependencies
}

function materialStubFromSearchResult(result: GlobalSearchResult): MaterialItem {
  return {
    id: result.targetId,
    revision: 1,
    groupId: result.groupId ?? 0,
    itemType: 'text',
    title: result.title,
    value: result.snippet || result.title,
    enabled: true,
    weight: 1,
    contentHash: null,
    assetCount: 0,
    createdAt: result.createdAt ?? '',
    updatedAt: result.updatedAt ?? '',
  }
}

/**
 * 中文注释：统一编排工作区、搜索结果和弹层跳转；各业务域仅暴露必要的导航接口。
 * 输入焦点和 reload group 使用读写函数而非泄漏 ref，让 controller 保持可复用。
 */
export function useWorkspaceNavigationActions({
  globalSearch,
  history,
  imports,
  materials,
  overlays,
  quotes,
  setNotice,
  settings,
  workspace,
}: WorkspaceNavigationActionDependencies) {
  useWorkspaceBrowserHistory({
    activeModule: workspace.activeModule,
    permissions: workspace.permissions,
    onRestore: (module) => {
      // 返回只恢复目的地，不重新记录最近访问或改写素材范围、生成设置。
      void preloadWorkspaceModule(module)
      dismissTransientOverlays()
      workspace.updateActiveModule(module)
      workspace.setMobileView(mobileViewForWorkspace(module))
    },
  })

  function dismissTransientOverlays() {
    overlays.setMaterialLibraryOpen(false)
    overlays.closeBackgroundLibrary()
    overlays.closeResultFullscreen()
    overlays.closeCommandPalette()
    overlays.closeMemoryStudy()
    quotes.setManagerOpen(false)
    settings.setOpen(false)
  }

  function openWorkspaceModule(module: WorkspaceModule, afterOpen?: () => void) {
    const open = () => { commitWorkspaceModule(module); afterOpen?.() }
    if (module !== workspace.activeModule && requestWorkspaceLeave(open)) return
    open()
  }

  function commitWorkspaceModule(module: WorkspaceModule) {
    void preloadWorkspaceModule(module)
    workspace.updateActiveModule(module)
    dismissTransientOverlays()
    workspace.setMobileView(mobileViewForWorkspace(module))
    workspace.rememberRecentOpen({
      id: `module:${module}`,
      kind: 'module',
      title: workspaceModuleLabel(module),
      subtitle: workspaceRegistration(module).section,
      module,
    })
  }

  function openGlobalSearchCommand(query = '') {
    if (workspace.viewportWidth < 781 && workspace.mobileView === 'groups' && !query.trim()) {
      globalSearch.blurInput()
      workspace.setMobileView(mobileViewForWorkspace(workspace.activeModule))
      return
    }
    dismissTransientOverlays()
    workspace.setMobileView('groups')
    if (query.trim()) {
      const normalizedQuery = query.trim()
      globalSearch.setQuery(normalizedQuery)
      workspace.rememberRecentOpen({
        id: `global-search:${normalizedQuery}`,
        kind: 'global_search',
        title: normalizedQuery,
        subtitle: '全局搜索',
        query: normalizedQuery,
      })
    }
    window.requestAnimationFrame(() => globalSearch.focusInput({ preventScroll: true }))
  }

  function openSystemSettings(level: SystemSettingsLevel) {
    dismissTransientOverlays()
    settings.setInitialLevel(level)
    settings.setTagSearchTerm('')
    settings.setOpen(true)
  }

  function openSystemSettingsCommand() {
    openSystemSettings('basic')
  }

  /** 中文注释：素材库工具栏与命令面板的「背景库」入口直达个性化页签。 */
  function openSystemSettingsPersonalization() {
    openSystemSettings('personalization')
  }

  function openSystemDiagnosticsCommand() {
    openSystemSettings('advanced')
  }

  function openDocumentImportCommand() {
    openWorkspaceModule('materials', imports.openDocumentImport)
  }

  function globalSearchNavigationQuery(result: GlobalSearchResult) {
    const syntaxTerms = globalSearch.result?.syntax?.terms ?? []
    const rawQuery = syntaxTerms.length
      ? syntaxTerms.join(' ')
      : (globalSearch.result?.query || globalSearch.query || result.title)
    const cleaned = rawQuery
      .replace(/(^|\s)(tag|标签|type|类型|kind|module|模块):("[^"]+"|'[^']+'|\S+)/gi, ' ')
      .replace(/(^|\s)weight(?:>=|<=|>|<|=)-?\d+(?:\.\d+)?/gi, ' ')
      .trim()
      .replace(/^#/, '')
    return cleaned || result.title.replace(/^#/, '')
  }

  function openGlobalSearchResult(result: GlobalSearchResult) {
    const query = globalSearchNavigationQuery(result)
    const syntax = globalSearch.result?.syntax
    dismissTransientOverlays()
    // 素材详情覆盖在搜索现场之上；保留查询、结果与原素材库筛选，关闭后继续比较。
    if (result.kind !== 'material') globalSearch.setQuery('')
    const materialGroup = result.kind === 'material' && result.groupId
      ? materials.groups.find((item) => item.id === result.groupId)
      : undefined
    workspace.rememberRecentOpen({
      id: result.kind === 'material' && result.groupId
        ? `material-group:${result.groupId}`
        : `global-search-result:${result.kind}:${result.targetId}:${result.groupId ?? 'none'}`,
      kind: result.kind === 'material' && result.groupId ? 'material_group' : 'global_search',
      title: materialGroup?.name ?? result.title,
      subtitle: materialGroup ? `${materialGroup.itemCount} 条素材` : (result.sourceLabel || '全局搜索结果'),
      module: result.kind === 'material'
        ? 'materials'
        : result.kind === 'history'
          ? 'history'
          : undefined,
      groupId: result.groupId ?? undefined,
      query,
    })

    if (result.kind === 'material') {
      materials.openDetail(materialStubFromSearchResult(result))
      setNotice(`已打开素材：${result.title}`)
      return
    }

    if (result.kind === 'quote') {
      if (result.groupId) quotes.selectGroup(result.groupId)
      quotes.updateSpotlightPreference({ mode: 'random' })
      quotes.setCurrentQuoteId(result.targetId)
      quotes.setSearchTerm(query)
      quotes.setStatusFilter('all')
      quotes.setTagFilter(syntax?.tags[0] ?? '')
      quotes.setManagerOpen(true)
      setNotice(`已打开语录：${result.title}`)
      return
    }

    if (result.kind === 'history') {
      history.setSearchImmediate(query)
      history.setGroupFilter(result.groupId ? `group:${result.groupId}` : 'all')
      history.setDateFilter('')
      history.setFavoriteOnly(false)
      workspace.updateActiveModule('history')
      workspace.setMobileView('history')
      setNotice(`已定位到历史：${result.title}`)
      return
    }

    if (result.kind === 'import') {
      imports.setTaskSearch(query || String(result.targetId))
      openWorkspaceModule('materials')
      imports.setTasksSheetOpen(true)
      setNotice(`已定位到导入任务：${result.title}`)
      return
    }

    settings.setTagSearchTerm(query)
    settings.setOpen(true)
    setNotice(`已打开标签中心：${result.title}`)
  }

  async function openMaterialLibrary(groupId: number, event?: ReactMouseEvent<HTMLElement>) {
    if (!materials.statusOk) return false
    const group = materials.groups.find((item) => item.id === groupId)
    if (group?.contentMode === 'modules') {
      // 父容器只发布浏览请求，不切换可写素材库或持久化默认库。
      dismissTransientOverlays()
      void preloadWorkspaceModule('materials')
      workspace.updateActiveModule('materials')
      workspace.setMobileView('materials')
      overlays.requestHierarchyLibrary(groupId)
      workspace.rememberRecentOpen({ id: `material-group:${groupId}`, kind: 'material_group', title: group.name, subtitle: `${group.moduleCount ?? 0} 个模块`, module: 'materials', groupId })
      return true
    }
    materials.setLibraryTrigger(event?.currentTarget ?? (document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null))
    workspace.updateActiveModule('materials')
    workspace.setMobileView('materials')
    materials.setBulkInputReloadGroup(groupId)
    // 中文注释：从库卡片打开时清掉搜索定位留下的过滤，否则整库只剩上次点中的那一条。
    materials.setSearchImmediate('')
    materials.setStatusFilter('all')
    materials.setTypeFilter('all')
    materials.setWeightFilter('all')
    materials.setTagFilter('')
    materials.setSourceFilter('')
    materials.setCreatedWithinDays(null)
    const switchingGroup = groupId !== materials.selectedGroupId
    const missingCurrentPage = !switchingGroup && (group?.itemCount ?? 0) > 0 && materials.currentItemCount === 0
    if (switchingGroup || missingCurrentPage) materials.setPageLoading(true)
    // 中文注释：当前库直接开弹层；切库只等本地切视图，素材页由已有分页 effect 拉取。
    if (switchingGroup) {
      const selected = await materials.selectGroup(groupId, { syncGenerationSource: false })
      if (!selected) {
        materials.setPageLoading(false)
        if (materials.getBulkInputReloadGroup() === groupId) materials.setBulkInputReloadGroup(null)
        return false
      }
    } else if (missingCurrentPage) materials.reloadPage()
    overlays.setMaterialLibraryOpen(true)
    workspace.rememberRecentOpen({
      id: `material-group:${groupId}`,
      kind: 'material_group',
      title: group?.name ?? `素材库 ${groupId}`,
      subtitle: group ? `${group.itemCount} 条素材` : '素材库',
      module: 'materials',
      groupId,
    })
    return true
  }

  function openRecentEntry(entry: RecentOpenEntry) {
    if (entry.kind === 'material_group' && entry.groupId) {
      void openMaterialLibrary(entry.groupId)
      return
    }
    if (entry.kind === 'global_search') {
      openGlobalSearchCommand(entry.query || entry.title)
      return
    }
    if (entry.module) openWorkspaceModule(entry.module)
  }

  function showMobileView(view: MobileView) {
    const module = view === 'groups' ? 'materials' : view
    if (module !== 'mysql' && module !== workspace.activeModule && requestWorkspaceLeave(() => commitMobileView(view))) return
    commitMobileView(view)
  }

  function commitMobileView(view: MobileView) {
    if (view === 'mysql') {
      dismissTransientOverlays()
      settings.setTagSearchTerm('')
      settings.setOpen(true)
      return
    }
    dismissTransientOverlays()
    workspace.setMobileView(view)
    if (view === 'groups' || view === 'materials') {
      workspace.updateActiveModule('materials')
    }
    if (view === 'generator' || view === 'history' || view === 'memory' || view === 'exam' || view === 'knowledge' || view === 'bazi' || view === 'competition') {
      workspace.updateActiveModule(view)
    }
  }

  return {
    dismissTransientOverlays,
    globalSearchNavigationQuery,
    openDocumentImportCommand,
    openGlobalSearchCommand,
    openGlobalSearchResult,
    openMaterialLibrary,
    openRecentEntry,
    openSystemDiagnosticsCommand,
    openSystemSettingsCommand,
    openSystemSettingsPersonalization,
    openWorkspaceModule,
    showMobileView,
  }
}