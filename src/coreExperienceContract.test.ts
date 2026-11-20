import { describe, expect, it } from 'vitest'
import appGeneratorRouteSource from './modules/appGeneratorRoute.tsx?raw'
import appLibraryDialogsSource from './modules/appLibraryDialogs.tsx?raw'
import appLazyComponentsSource from './modules/appLazyComponents.tsx?raw'
import appMaterialsRouteSource from './modules/appMaterialsRoute.tsx?raw'
import appMaterialsRoutePresenterSource from './modules/appMaterialsRoutePresenter.tsx?raw'
import appWorkspaceInspectorSource from './modules/appWorkspaceInspector.tsx?raw'
import appWorkspaceViewPresenterSource from './modules/appWorkspaceViewPresenter.ts?raw'
import appWorkspaceViewSource from './modules/AppWorkspaceView.tsx?raw'
import commandPaletteDialogSource from './modules/commandPaletteDialog.tsx?raw'
import generatorEmptyGuideSource from './modules/generatorEmptyGuide.tsx?raw'
import generatorInspectorSource from './modules/generatorInspector.tsx?raw'
import historyPanelSource from './modules/historyPanel.tsx?raw'
import importTaskPanelSource from './modules/importTaskPanel.tsx?raw'
import importTasksSheetSource from './modules/importTasksSheet.tsx?raw'
import learningWorkspaceSource from './modules/learningWorkspace.tsx?raw'
import materialComposerSource from './modules/materialComposerPanel.tsx?raw'
import materialLinesInputSource from './modules/MaterialLinesInput.tsx?raw'
import materialWorkspaceSource from './modules/materialLibraryWorkspace.tsx?raw'
import materialListRowSource from './modules/materialListRow.tsx?raw'
import materialPanelsSource from './modules/materialPanels.tsx?raw'
import randomPanelsSource from './modules/randomPanels.tsx?raw'
import resultFullscreenDialogSource from './modules/resultFullscreenDialog.tsx?raw'
import deferredDialogLoadingSource from './modules/deferredDialogLoading.tsx?raw'
import dialogA11ySource from './modules/dialogA11y.ts?raw'
import memoryDialogsSource from './modules/memoryDialogs.tsx?raw'
import quoteManagerDialogSource from './modules/quoteManagerDialog.tsx?raw'
import quoteSpotlightSource from './modules/QuoteSpotlight.tsx?raw'
import systemSettingsSource from './modules/systemSettingsDialog.tsx?raw'
import systemSettingsLoadingSource from './modules/systemSettingsLoadingDialog.tsx?raw'
import workspaceShellSource from './modules/workspaceShell.tsx?raw'
import workspaceNavigationActionsSource from './modules/useWorkspaceNavigationActions.ts?raw'
import mobileWorkspaceNavigationSource from './modules/MobileWorkspaceNavigation.tsx?raw'
import workspaceTopbarSource from './modules/workspaceTopbar.tsx?raw'
import bufferedSearchSource from './ui/BufferedSearchField.tsx?raw'
import bufferedInputSource from './ui/useBufferedInputValue.ts?raw'
import nativeDialogSource from './ui/NativeDialog.tsx?raw'
import resultViewSource from './resultView.tsx?raw'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  normalizeWorkspaceModuleOrder,
} from './modules/userExperience'

describe('core experience contract', () => {
  it('builds the large parent-category selector only for the category being moved', () => {
    expect(materialWorkspaceSource).toContain('const [movingCategoryId, setMovingCategoryId]')
    expect(materialWorkspaceSource).toContain('const movingCategoryParentCandidates = useMemo(')
    expect(materialWorkspaceSource).toContain('const moving = movingCategoryId === category.id')
    expect(materialWorkspaceSource).toContain("runCategoryMenuAction('move')")
    expect(materialWorkspaceSource).not.toContain('{categories.filter((entry) => !categoryIndex.hasDescendant(category.id, entry.id)).map((entry) => (')
  })

  it('keeps the configurable primary workspaces and migrates retired module entries', () => {
    // 中文注释：默认顺序遵循核心叙事（生成 → 素材库 → 历史）；导入任务与背景库已按 IA 减法退出侧栏，
    // 旧配置中的 'imports' / 'backgrounds' 必须被静默降级而不是报错。
    expect(DEFAULT_WORKSPACE_MODULE_ORDER).toEqual([
      'generator',
      'materials',
      'history',
      'memory',
      'exam',
      'competition',
      'knowledge',
      'bazi',
    ])
    expect(normalizeWorkspaceModuleOrder(['backgrounds', 'imports', 'generator'])).toEqual([
      'generator',
      'materials',
      'history',
      'memory',
      'exam',
      'competition',
      'knowledge',
      'bazi',
    ])
    // 中文注释：背景库入口留在素材库工具栏，但目的地改为设置「个性化」页签；导入任务降级为工具栏动词。
    expect(materialWorkspaceSource).toContain('<span title={`${backgroundAssetTotalCount} 个背景`}>背景库</span>')
    expect(materialWorkspaceSource).toContain('data-import-tasks-trigger')
    expect(workspaceNavigationActionsSource).toContain('function openSystemSettingsPersonalization()')
    expect(workspaceNavigationActionsSource).toContain("openSystemSettings('personalization')")
    expect(workspaceNavigationActionsSource).toContain('function dismissTransientOverlays()')
    expect(workspaceNavigationActionsSource).toContain('overlays.closeResultFullscreen()')
    expect(workspaceNavigationActionsSource).toContain('overlays.closeCommandPalette()')
    expect(workspaceNavigationActionsSource).toContain('quotes.setManagerOpen(false)')
    expect(workspaceNavigationActionsSource).toContain('settings.setOpen(false)')
    expect(workspaceNavigationActionsSource).toContain('dismissTransientOverlays,')
    expect(quoteManagerDialogSource).toContain('data-leave-workspace-chrome')
    expect(systemSettingsSource).toContain('data-leave-workspace-chrome')
    expect(systemSettingsLoadingSource).toContain('leaveWorkspaceChrome={leaveWorkspaceChrome}')
    expect(materialPanelsSource).toContain('data-leave-workspace-chrome')
    expect(memoryDialogsSource).toContain('data-leave-workspace-chrome')
    expect(deferredDialogLoadingSource).toContain('leaveWorkspaceChrome={leaveWorkspaceChrome}')
    expect(nativeDialogSource).toContain("leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {}")
    expect(nativeDialogSource).toContain('aria-modal={!leaveWorkspaceChrome}')
    expect(workspaceNavigationActionsSource).toContain('overlays.closeMemoryStudy()')
    expect(workspaceNavigationActionsSource).toContain('syncGenerationSource: false')
    expect(commandPaletteDialogSource).toContain('leaveWorkspaceChrome={leaveWorkspaceChrome}')
    expect(learningWorkspaceSource).toContain("'去练习'")
    expect(learningWorkspaceSource).not.toContain('开始 15 分钟')
    expect(appWorkspaceViewPresenterSource).toContain('navigation.dismissTransientOverlays()')
    expect(appWorkspaceViewPresenterSource).toContain('actions.toggleThemeMode()')
    expect(resultFullscreenDialogSource).toContain('MOBILE_CHROME_QUERY')
    expect(resultFullscreenDialogSource).toContain('MOBILE_TAB_BAR_QUERY')
    expect(resultFullscreenDialogSource).toContain("document.querySelector<HTMLElement>('.topbar')")
    expect(resultFullscreenDialogSource).toContain('function useMobileChromeInset()')
    expect(resultFullscreenDialogSource).toContain('data-leave-workspace-chrome')
    expect(dialogA11ySource).toContain("root.hasAttribute('data-leave-workspace-chrome')")
    expect(dialogA11ySource).toContain("document.getElementById('root')")
    expect(mobileWorkspaceNavigationSource).toContain('mobileView === \'groups\'')
    expect(mobileWorkspaceNavigationSource).toContain('primaryModules.includes(activeModule)')
    expect(appLibraryDialogsSource).toContain('<ImportTasksSheet')
  })

  it('connects global search, saved searches, and recent opens in the workspace navigation', () => {
    expect(workspaceShellSource).toContain('className="global-search-panel"')
    expect(workspaceShellSource).toContain('globalSearchSaved.slice(0, 4)')
    expect(workspaceShellSource).toContain('globalSearchRecent.slice(0, 4)')
    expect(workspaceShellSource).toContain('visibleRecentOpenEntries.slice(0, 3)')
    expect(workspaceShellSource).toContain('aria-label="置顶"')
    expect(workspaceShellSource).toContain('className="pinned-open-row"')
    expect(workspaceShellSource).toContain('<Pin size={15} />')
    expect(workspaceShellSource).toMatch(/className="pinned-open-unpin(?:\s|")/)
    expect(workspaceShellSource).toContain('onOpenPinnedGroup(group.id)')
    expect(workspaceShellSource).toContain('onUnpinPinnedGroup(group.id)')
    expect(workspaceShellSource).toContain('onOpenGlobalSearchResult(item, event.currentTarget)')
    expect(materialWorkspaceSource).toContain('置顶素材库')
    expect(materialWorkspaceSource).toContain('取消置顶')
    // 浏览可藏空默认库；整理必须用完整 filteredGroups，否则空默认库选不中、删不掉。
    expect(materialWorkspaceSource).toContain('const listedGroups = organizing ? filteredGroups : catalogGroups')
  })

  it('buffers App-owned search terms across high-frequency workspaces', () => {
    expect(bufferedInputSource).toContain('composingRef.current')
    expect(bufferedInputSource).toContain('window.setTimeout(() => commit(nextValue)')
    expect(bufferedSearchSource).toContain('useBufferedInputValue')
    for (const source of [workspaceShellSource, materialPanelsSource, historyPanelSource, quoteManagerDialogSource, importTaskPanelSource]) {
      expect(source).toContain('<BufferedSearchField')
    }
    expect(randomPanelsSource.match(/<BufferedTextField/g)?.length).toBeGreaterThanOrEqual(12)
    expect(materialComposerSource.match(/<BufferedTextArea/g)).toHaveLength(1)
    expect(materialLinesInputSource).toContain('<BufferedTextArea')
    expect(materialComposerSource).toContain('<MaterialLinesInput')
  })

  it('keeps generation and system settings progressively disclosed', () => {
    expect(randomPanelsSource).toContain('data-settings-level={level}')
    expect(randomPanelsSource).toContain("{ value: 'basic', label: '基础' }")
    expect(randomPanelsSource).toContain("{ value: 'advanced', label: '高级', testId: 'generation-advanced-toggle' }")
    expect(appWorkspaceInspectorSource).toContain('<GeneratorInspector')
    expect(generatorInspectorSource).toContain('<GenerationSettingsLayers')
    expect(systemSettingsSource).toContain('data-settings-level={settingsLevel}')
    expect(systemSettingsSource).toContain("settingsLevel === 'basic'")
    expect(systemSettingsSource).toContain("settingsLevel === 'personalization'")
    expect(systemSettingsSource).toContain("settingsLevel === 'advanced'")
    expect(randomPanelsSource.match(/memo\([A-Z][A-Za-z]+PanelInner\)/g)).toHaveLength(9)
  })

  it('keeps low-frequency management views outside the startup component', () => {
    expect(appWorkspaceViewSource).toContain("from './appLazyComponents'")
    expect(appLazyComponentsSource).toContain("import('./commandPaletteDialog')")
    expect(appLazyComponentsSource).toContain("import('./quoteManagerDialog')")
    // 中文注释：语录聚光灯随顶栏抽离到 workspaceTopbar——工作区视图渲染顶栏、顶栏承载聚光灯，管理弹层保持懒加载。
    expect(appWorkspaceViewSource).toContain('<WorkspaceTopbar')
    expect(workspaceTopbarSource).toContain('<QuoteSpotlight')
    expect(workspaceTopbarSource).toContain("import('./ActionCounterWidget')")
    expect(workspaceTopbarSource).toContain('<ActionCounterWidget enabled={statusOk} scopeKey="topbar" scopeType="global" />')
    expect(appWorkspaceViewSource).not.toContain('className="quote-manager-overlay"')
    expect(commandPaletteDialogSource).toContain('export function CommandPaletteDialog')
    expect(quoteManagerDialogSource).toContain('export function QuoteManagerDialog')
    expect(quoteSpotlightSource).toContain('data-quote-action="detail"')
    expect(quoteSpotlightSource).toContain('data-quote-action="refresh"')
    expect(quoteSpotlightSource).toContain('data-quote-action="manage"')
    expect(quoteSpotlightSource).not.toContain('让这里出现一句话')
    expect(quoteSpotlightSource).toContain('正在选取语录…')
    expect(quoteSpotlightSource).toContain('quotesPending')
    expect(quoteSpotlightSource).toContain('enabledQuoteCount || quotesPending || currentQuote')
    // 蜘蛛侠点击特效只属于动作计数器；语录入口只打开详情并记录点击。
    expect(quoteSpotlightSource).not.toContain('useActionClickEffect')
    expect(quoteSpotlightSource).not.toContain('triggerActionEffect')
    expect(quoteSpotlightSource).not.toContain('actionEffectLayer')
    expect(appWorkspaceViewPresenterSource).toContain("deferredResources?.includes('quotes')")
    expect(appWorkspaceViewPresenterSource).toContain('quoteItemsTotal')
  })

  it('keeps material governance and result actions progressively disclosed', () => {
    expect(appMaterialsRouteSource).toContain('<MaterialComposerPanel')
    expect(materialComposerSource).toContain('className="material-add-disclosure"')
    expect(materialPanelsSource).toContain('筛选与库操作')
    expect(materialPanelsSource).toContain('MOBILE_CHROME_QUERY')
    expect(materialPanelsSource).toContain('className="material-tools-sheet"')
    expect(materialPanelsSource).toContain('export function MaterialRowActions')
    expect(appMaterialsRoutePresenterSource).toContain('<MaterialListRow')
    expect(materialListRowSource).toContain('<MaterialRowActions')
    expect(materialListRowSource).toContain('className="material-sequence"')
    expect(materialListRowSource).toContain('useState(item.value)')
    expect(appMaterialsRoutePresenterSource).not.toContain('setEditingValue')
    expect(resultViewSource).toContain("compactContent ? 'compact-content' : ''")
    expect(resultViewSource).toContain('!rawTextAlreadyVisible')
    expect(historyPanelSource).toContain('historyListFormattedPreview')
    expect(historyPanelSource).toContain('historyCardTitle')
    expect(historyPanelSource).toContain('previewNeedsRichMarkdown')
    expect(historyPanelSource).toContain('LazyMarkdownDisplay')
    expect(historyPanelSource).toContain('点击查看详情')
    expect(materialListRowSource).toContain('previewNeedsRichMarkdown')
    expect(workspaceShellSource).toContain('语义索引未启用')
  })

  it('keeps first-run actions singular, actionable, and truthful', () => {
    // 首启主操作进入场景选择；示例试用和自己添加保持次要入口，已有素材时说明生成与恢复行为。
    expect(appGeneratorRouteSource).toContain('<GeneratorEmptyGuide')
    expect(generatorEmptyGuideSource).toContain('还没有素材。可以先载入一组示例素材立即试用，或自己添加内容。')
    const guideActions = generatorEmptyGuideSource.slice(generatorEmptyGuideSource.indexOf('export function GeneratorEmptyGuide('), generatorEmptyGuideSource.indexOf('export type MaterialListEmptyStateProps'))
    expect(guideActions).toMatch(/className="native-action-button primary"[\s\S]*?onClick=\{\(\) => openWorkflowLauncher\(\)\}[\s\S]*?<span>选择使用场景<\/span>/)
    expect(guideActions).toMatch(/className="native-action-button quiet"[\s\S]*?onClick=\{\(\) => void onLoadSampleMaterials\(\)\}[\s\S]*?<span>快速体验示例<\/span>/)
    expect(guideActions).toContain("libraryEmpty ? 'native-action-button quiet' : 'native-action-button primary'")
    expect(generatorEmptyGuideSource).toContain('添加第一批素材')
    expect(generatorEmptyGuideSource).toContain('选择生成范围，点击右上方“生成”。')
    expect(generatorEmptyGuideSource).toContain('切换模块会保留本次结果；重新打开应用会显示上次历史。')
    expect(generatorEmptyGuideSource).not.toContain('页面顶部')
    // 中文注释：导入任务 Sheet 首启只有一个明确主操作（新建导入），空态文案如实描述后续会发生什么。
    expect(importTasksSheetSource).toMatch(/<NativeButton\s+className="native-action-button primary"[\s\S]*?onClick=\{onOpenDocumentImport\}[\s\S]*?>\s*新建导入\s*<\/NativeButton>/)
    expect(importTasksSheetSource).toContain('还没有导入任务')
    expect(importTasksSheetSource).toContain('点击“新建导入”添加文件或网页。')
    expect(systemSettingsSource).toContain("dbConfig.driver === 'sqlite'")
    expect(systemSettingsSource).toContain("'SQLite 已连接'")
  })
})
