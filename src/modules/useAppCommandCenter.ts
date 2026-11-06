import { visibleMarkdownCopyText } from '../markdownUtils'
import {
  buildAppCommandPaletteItems,
  useCommandPaletteShortcuts,
} from './commandPalette'
import { errorMessage } from './appSupport'
import { navigationHistoryCount, navigationMemoryDueCount } from './workspaceRegistry'
import type { AppMaterialDomainController } from './useAppMaterialDomainController'
import type { AppShellFoundation, useAppFoundationNavigation } from './useAppShellFoundation'
import type { AppSystemFacade } from './useAppSystemFacade'
import type { AppWorkspaceState } from './useAppWorkspaceState'
import { useDesktopMenuCommands } from './useAppEnvironment'
import { useGlobalSearch, type GlobalSearchBackend } from './useGlobalSearch'
import type { useRandomGenerationRules } from './useRandomGenerationRules'
import type { WorkspaceDerivedView } from './useWorkspaceDerivedView'
import type { CurrentGenerationCommandContext } from './useCurrentGenerationCommand'

type AsyncAction = () => void | Promise<void>
type FoundationNavigation = ReturnType<typeof useAppFoundationNavigation>
type GenerationRules = ReturnType<typeof useRandomGenerationRules>
type WorkspaceDomains = AppWorkspaceState['domains']

export type AppGlobalSearchOptions = {
  backend: GlobalSearchBackend
  setNotice: (message: string) => void
  state: WorkspaceDomains
}

/** 全局搜索保持独立调用点，供 foundation navigation 在同一次渲染中消费。 */
export function useAppGlobalSearch({ backend, setNotice, state }: AppGlobalSearchOptions) {
  return useGlobalSearch(
    backend,
    Boolean(state.core.data?.status.ok),
    (error) => setNotice(errorMessage(error)),
  )
}

export type AppCommandCenterOptions = {
  accessUnlocked: boolean
  controllers: {
    material: AppMaterialDomainController
    system: AppSystemFacade
  }
  derived: WorkspaceDerivedView
  foundation: AppShellFoundation
  generationRules: Pick<GenerationRules, 'randomPoolRisk'>
  navigation: FoundationNavigation
  runtime: {
    busy: boolean
    copyResult: (text?: string) => void | Promise<void>
    generate: AsyncAction
    generationContext?: CurrentGenerationCommandContext | null
  }
  state: WorkspaceDomains
}

/**
 * 命令中心只消费已建立的壳层与导航 controller，避免重复注册导航 hook。
 * 生成与复制动作仅由命令或快捷键事件触发，允许 App 用闭包解开声明顺序。
 */
export function useAppCommandCenter({
  accessUnlocked,
  controllers,
  derived,
  foundation,
  generationRules,
  navigation,
  runtime,
  state,
}: AppCommandCenterOptions) {
  const { core, generation, overlays, queries, quote } = state
  const resultDraft = generation.result.draft
  const temporaryItems = generation.generation.source.temporaryItems
  const randomPoolError = temporaryItems !== null ? temporaryItems.length ? undefined : '请添加临时素材' : runtime.generationContext ? runtime.generationContext.disabledReason ?? undefined : generationRules.randomPoolRisk.errors[0]
  const randomCandidateSummary = temporaryItems !== null ? `${temporaryItems.length} 条临时素材` : runtime.generationContext?.summary ?? derived.randomCandidateSummary
  const statusOk = Boolean(core.data?.status.ok)
  const commandPaletteItems = !overlays.system.commandPaletteOpen
    ? []
    : buildAppCommandPaletteItems({
        busy: runtime.busy,
        currentQuoteValue: controllers.material.quotes.view.currentQuote?.value ?? '',
        fallbackResultCount: derived.fallbackResultItems.length,
        historyTotal: navigationHistoryCount(core.data) ?? (
          core.data?.deferredResources?.includes('history') ? undefined : queries.history.view.items.length
        ),
        materialGroups: derived.materialLibraryGroups,
        memoryDueCount: navigationMemoryDueCount(core.data) ?? 0,
        moduleOrder: foundation.experience.workspaceModuleOrder,
        onOpenWidgetPreview: () => overlays.system.setWidgetPreviewOpen(true),
        permissions: foundation.environment.workspacePermissions,
        randomCandidateSummary,
        randomPoolError,
        resultCount: resultDraft.resultCount,
        resultText: resultDraft.resultText,
        selectedGroup: queries.material.view.selectedGroup,
        selectedGroupId: core.selectedGroupId,
        selectedQuoteGroupName: controllers.material.quotes.view.selectedQuoteGroup?.name ?? '',
        statusMessage: derived.statusMessage,
        statusOk,
        onCopyCurrentQuote: controllers.material.quotes.workspace.copyCurrentQuote,
        onCopyResult: () => runtime.copyResult(visibleMarkdownCopyText(resultDraft.resultText)),
        onCreateStarterData: controllers.material.materialLibraryActions.createStarterExampleData,
        onGenerate: runtime.generate,
        onOpenDocumentImport: navigation.openDocumentImportCommand,
        onOpenGlobalSearch: () => navigation.openGlobalSearchCommand(),
        onOpenMaterialLibrary: async (groupId) => {
          await navigation.openMaterialLibrary(groupId)
        },
        onOpenPersonalizationSettings: navigation.openSystemSettingsPersonalization,
        onOpenQuoteManager: () => quote.workspace.setQuoteManagerOpen(true),
        onOpenSystemSettings: navigation.openSystemSettingsCommand,
        onOpenWorkspace: navigation.openWorkspaceModule,
        onRefreshData: controllers.system.actions.governance.refreshData,
        onToggleThemeMode: foundation.experience.toggleThemeMode,
      })

  useCommandPaletteShortcuts({
    accessUnlocked,
    busy: runtime.busy,
    canGenerate: (statusOk || temporaryItems !== null) && !randomPoolError,
    moduleOrder: foundation.experience.workspaceModuleOrder,
    resultText: resultDraft.resultText,
    selectedGroupId: core.selectedGroupId,
    statusOk,
    onCopyResult: () => runtime.copyResult(visibleMarkdownCopyText(resultDraft.resultText)),
    onGenerate: runtime.generate,
    onOpenDocumentImport: navigation.openDocumentImportCommand,
    onOpenGlobalSearch: () => navigation.openGlobalSearchCommand(),
    onOpenMaterialLibrary: async (groupId) => {
      await navigation.openMaterialLibrary(groupId)
    },
    onOpenWorkspace: navigation.openWorkspaceModule,
    onToggleThemeMode: foundation.experience.toggleThemeMode,
    onTogglePalette: () => overlays.system.setCommandPaletteOpen(),
  })

  useDesktopMenuCommands({
    onOpenCommandPalette: () => overlays.system.setCommandPaletteOpen(true),
    onOpenDiagnostics: navigation.openSystemDiagnosticsCommand,
    onOpenDocumentImport: navigation.openDocumentImportCommand,
    onOpenSettings: navigation.openSystemSettingsCommand,
    onToggleInspector: foundation.controllers.inspector.actions.toggle,
  })

  return { commandPaletteItems }
}

export type AppCommandCenter = ReturnType<typeof useAppCommandCenter>
