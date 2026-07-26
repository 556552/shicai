import { describe, expect, it } from 'vitest'
import appSource from './App.tsx?raw'
import commandPaletteDialogSource from './modules/commandPaletteDialog.tsx?raw'
import generatorInspectorSource from './modules/generatorInspector.tsx?raw'
import importsWorkspaceSource from './modules/importsWorkspacePage.tsx?raw'
import materialWorkspaceSource from './modules/materialLibraryWorkspace.tsx?raw'
import materialPanelsSource from './modules/materialPanels.tsx?raw'
import moduleInspectorsSource from './modules/moduleInspectors.tsx?raw'
import randomPanelsSource from './modules/randomPanels.tsx?raw'
import quoteManagerDialogSource from './modules/quoteManagerDialog.tsx?raw'
import quoteSpotlightSource from './modules/QuoteSpotlight.tsx?raw'
import systemSettingsSource from './modules/systemSettingsDialog.tsx?raw'
import workspaceShellSource from './modules/workspaceShell.tsx?raw'
import resultViewSource from './resultView.tsx?raw'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  normalizeWorkspaceModuleOrder,
} from './modules/userExperience'

describe('core experience contract', () => {
  it('keeps the configurable primary workspaces and migrates the former background entry', () => {
    // 中文注释：默认顺序遵循核心叙事（生成 → 素材库 → 历史），工具类模块（历法）排在末位。
    expect(DEFAULT_WORKSPACE_MODULE_ORDER).toEqual([
      'generator',
      'materials',
      'history',
      'memory',
      'imports',
      'bazi',
    ])
    expect(normalizeWorkspaceModuleOrder(['backgrounds', 'imports', 'generator'])).toEqual([
      'imports',
      'generator',
      'materials',
      'history',
      'memory',
      'bazi',
    ])
    expect(materialWorkspaceSource).toContain("<span>背景库 · {backgroundAssetTotalCount}</span>")
    expect(appSource).toContain("openWorkspaceModule('backgrounds')")
  })

  it('connects global search, saved searches, and recent opens in the workspace navigation', () => {
    expect(workspaceShellSource).toContain('className="global-search-panel"')
    expect(workspaceShellSource).toContain('globalSearchSaved.slice(0, 4)')
    expect(workspaceShellSource).toContain('globalSearchRecent.slice(0, 4)')
    expect(workspaceShellSource).toContain('visibleRecentOpenEntries.slice(0, 5)')
    expect(workspaceShellSource).toContain('onOpenGlobalSearchResult(item)')
  })

  it('keeps generation and system settings progressively disclosed', () => {
    expect(randomPanelsSource).toContain('data-settings-level={level}')
    expect(randomPanelsSource).toContain("{ value: 'basic', label: '基础' }")
    expect(randomPanelsSource).toContain("{ value: 'advanced', label: '高级', testId: 'generation-advanced-toggle' }")
    expect(appSource).toContain('<GeneratorInspector')
    expect(generatorInspectorSource).toContain('<GenerationSettingsLayers')
    expect(systemSettingsSource).toContain('data-settings-level={settingsLevel}')
    expect(systemSettingsSource).toContain("settingsLevel === 'basic'")
    expect(systemSettingsSource).toContain("settingsLevel === 'advanced'")
  })

  it('keeps low-frequency management views outside the startup component', () => {
    expect(appSource).toContain("import('./modules/commandPaletteDialog')")
    expect(appSource).toContain("import('./modules/quoteManagerDialog')")
    expect(appSource).toContain('<QuoteSpotlight')
    expect(appSource).not.toContain('className="quote-manager-overlay"')
    expect(commandPaletteDialogSource).toContain('export function CommandPaletteDialog')
    expect(quoteManagerDialogSource).toContain('export function QuoteManagerDialog')
    expect(quoteSpotlightSource).toContain('data-quote-action="detail"')
    expect(quoteSpotlightSource).toContain('data-quote-action="refresh"')
    expect(quoteSpotlightSource).toContain('data-quote-action="manage"')
  })

  it('keeps material governance and result actions progressively disclosed', () => {
    expect(appSource).toContain('className="material-add-disclosure"')
    expect(materialPanelsSource).toContain('筛选与库操作')
    expect(materialPanelsSource).toContain('export function MaterialRowActions')
    expect(appSource).toContain('<MaterialRowActions')
    expect(resultViewSource).toContain("compactContent ? 'compact-content' : ''")
    expect(resultViewSource).toContain('!rawTextAlreadyVisible')
  })

  it('keeps first-run actions singular, actionable, and truthful', () => {
    expect(appSource).toContain('添加第一批素材')
    expect(appSource).toContain('素材库还没有可用内容。先添加素材或导入文档')
    expect(importsWorkspaceSource).toContain('actions={firstRun ? null : (')
    expect(moduleInspectorsSource).toContain('从主区域导入文档后，这里会持续显示任务进度、报告和回滚入口。')
    expect(systemSettingsSource).toContain("dbConfig.driver === 'sqlite'")
    expect(systemSettingsSource).toContain("'SQLite 已连接'")
  })
})
