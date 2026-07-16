import { describe, expect, it } from 'vitest'
import appSource from './App.tsx?raw'
import generatorInspectorSource from './modules/generatorInspector.tsx?raw'
import materialWorkspaceSource from './modules/materialLibraryWorkspace.tsx?raw'
import randomPanelsSource from './modules/randomPanels.tsx?raw'
import systemSettingsSource from './modules/systemSettingsDialog.tsx?raw'
import workspaceShellSource from './modules/workspaceShell.tsx?raw'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  normalizeWorkspaceModuleOrder,
} from './modules/userExperience'

describe('core experience contract', () => {
  it('keeps exactly five configurable primary workspaces and migrates the former background entry', () => {
    expect(DEFAULT_WORKSPACE_MODULE_ORDER).toEqual([
      'generator',
      'materials',
      'history',
      'memory',
      'imports',
    ])
    expect(normalizeWorkspaceModuleOrder(['backgrounds', 'imports', 'generator'])).toEqual([
      'imports',
      'generator',
      'materials',
      'history',
      'memory',
    ])
    expect(materialWorkspaceSource).toContain("<span>背景库 · {backgroundAssetTotalCount}</span>")
    expect(appSource).toContain("openWorkspaceModule('backgrounds')")
  })

  it('connects global search, saved searches, and recent opens in the workspace navigation', () => {
    expect(workspaceShellSource).toContain('className="global-search-panel"')
    expect(workspaceShellSource).toContain('globalSearchSaved.slice(0, 4)')
    expect(workspaceShellSource).toContain('globalSearchRecent.slice(0, 4)')
    expect(workspaceShellSource).toContain('recentOpenEntries.slice(0, 5)')
    expect(workspaceShellSource).toContain('onOpenGlobalSearchResult(item)')
  })

  it('keeps generation and system settings progressively disclosed', () => {
    expect(randomPanelsSource).toContain('data-settings-level={level}')
    expect(randomPanelsSource).toContain("{ value: 'basic', label: '基础' }")
    expect(randomPanelsSource).toContain("{ value: 'advanced', label: '高级' }")
    expect(appSource).toContain('<GeneratorInspector')
    expect(generatorInspectorSource).toContain('<GenerationSettingsLayers')
    expect(systemSettingsSource).toContain('data-settings-level={settingsLevel}')
    expect(systemSettingsSource).toContain("settingsLevel === 'basic'")
    expect(systemSettingsSource).toContain("settingsLevel === 'advanced'")
  })
})
