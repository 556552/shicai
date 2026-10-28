import { useEffect, useMemo } from 'react'
import {
  DISPLAY_PRESETS,
  normalizeDisplayConfig,
  type MaterialGroupDisplayConfig,
} from '../displayEngine'
import { errorMessage } from './appSupport'
import { automationBackend } from './backendHooks'
import type {
  useAccessBackend,
  useAppBackend,
  useConfigTemplateBackend,
  useDisplayBackend,
  useFileBackend,
  useHistoryBackend,
  useMaterialBackend,
  useOpenCapabilitiesBackend,
  useOpsBackend,
  useTagBackend,
} from './backendHooks'
import { editableDisplayConfig, validateDisplayConfigDraft } from './displayConfigSupport'
import { createAutomationTaskRunner } from './automationTaskRunner'
import { createSystemDialogsProps, type SystemDialogsPresenterOptions } from './systemDialogsPresenter'
import type { AppDataController } from './useAppDataController'
import type { AppWorkspaceState } from './useAppWorkspaceState'
import { useAutomationCenter } from './useAutomationCenter'
import { useBackupActions } from './useBackupActions'
import type { useBackgroundLibrary } from './useBackgroundLibrary'
import { useConfigTemplateCenter } from './useConfigTemplateCenter'
import { useDisplayFeedbackActions } from './useDisplayFeedbackActions'
import type { useFeedbackSystem } from './useFeedbackSystem'
import { useMemoryLifecycle } from './useMemoryLifecycle'
import { useOpenCapabilityActions } from './useOpenCapabilityActions'
import { useOpsSettingsLifecycle } from './useOpsSettingsLifecycle'
import { useSystemGovernanceActions } from './useSystemGovernanceActions'
import { useTagCenterActions } from './useTagCenterActions'

type AccessBackend = ReturnType<typeof useAccessBackend>
type AppBackend = ReturnType<typeof useAppBackend>
type BackgroundController = ReturnType<typeof useBackgroundLibrary>
type ConfigTemplateBackend = ReturnType<typeof useConfigTemplateBackend>
type ConfigTemplateOptions = Parameters<typeof useConfigTemplateCenter>[0]
type DisplayBackend = ReturnType<typeof useDisplayBackend>
type DisplayFeedbackOptions = Parameters<typeof useDisplayFeedbackActions>[0]
type FeedbackController = ReturnType<typeof useFeedbackSystem>
type FileBackend = ReturnType<typeof useFileBackend>
type HistoryBackend = ReturnType<typeof useHistoryBackend>
type MaterialBackend = ReturnType<typeof useMaterialBackend>
type OpenCapabilitiesBackend = ReturnType<typeof useOpenCapabilitiesBackend>
type OpsBackend = ReturnType<typeof useOpsBackend>
type SystemGovernanceOptions = Parameters<typeof useSystemGovernanceActions>[0]
type TagBackend = ReturnType<typeof useTagBackend>
type AutomationRunnerOptions = Parameters<typeof createAutomationTaskRunner>[0]

type SystemDialogsViewOptions = {
  commandPalette: SystemDialogsPresenterOptions['commandPalette']
  common: Pick<SystemDialogsPresenterOptions['common'], 'browserAddress' | 'onDeferredReady'>
  feedback: Pick<SystemDialogsPresenterOptions['feedback'], 'openHistory'>
  preferences: {
    actions: SystemDialogsPresenterOptions['actions']['preferences']
    closeSettings: SystemDialogsPresenterOptions['settings']['close']
    themeMode: SystemDialogsPresenterOptions['settings']['themeMode']
    workspaceModuleOrder: SystemDialogsPresenterOptions['settings']['workspaceModuleOrder']
  }
  result: {
    actions: Pick<SystemDialogsPresenterOptions['result']['actions'],
      'copy' | 'export' | 'loadMore' | 'openImage' | 'toggleExpanded'
    >
    view: Pick<SystemDialogsPresenterOptions['result']['view'],
      'fallbackItems' | 'hasStructuredResult' | 'hiddenResultCount' | 'resultPageSize'
    >
  }
}

export type AppSystemFacadeOptions = {
  accessUnlocked: boolean
  automation: Pick<AutomationRunnerOptions['actions'], 'clearResultMedia' | 'generate'>
  backends: {
    access: AccessBackend
    app: AppBackend
    configTemplate: ConfigTemplateBackend
    display: DisplayBackend
    file: FileBackend
    history: HistoryBackend
    material: MaterialBackend
    openCapabilities: OpenCapabilitiesBackend
    ops: OpsBackend
    tag: TagBackend
  }
  controllers: {
    background: BackgroundController
    data: AppDataController
    feedback: FeedbackController
  }
  runtime: {
    busy: boolean
    copyResult: DisplayFeedbackOptions['copyResult']
    getActiveWorkspaceModule: SystemGovernanceOptions['getActiveWorkspaceModule']
    notice: string
    openDocumentImport: ConfigTemplateOptions['openDocumentImport']
    openWorkspaceModule: DisplayFeedbackOptions['openWorkspaceModule']
    requestConfirm: DisplayFeedbackOptions['requestConfirm']
    selectGroup: ConfigTemplateOptions['selectGroup']
    setNotice: (message: string) => void
    updateActiveWorkspaceModule: SystemGovernanceOptions['updateActiveWorkspaceModule']
  }
  template: {
    currentRandomConfig: ConfigTemplateOptions['currentRandomConfig']
    setGenerationSource: ConfigTemplateOptions['random']['setGenerationSource']
  }
  workspace: AppWorkspaceState
}

/**
 * 系统设置领域总入口：保留原 hooks 的相对顺序，同时让 App 只消费稳定的分组输出。
 * 事件桥接允许生成与导航 controller 稍后声明；桥接函数只会在用户动作或自动化任务中执行。
 */
export function useAppSystemFacade({
  accessUnlocked,
  automation,
  backends,
  controllers,
  runtime,
  template,
  workspace,
}: AppSystemFacadeOptions) {
  const core = workspace.domains.core
  const generation = workspace.domains.generation
  const importsMemory = workspace.domains.importsMemory
  const overlays = workspace.domains.overlays
  const queries = workspace.domains.queries
  const selectedGroup = queries.material.view.selectedGroup
  const statusOk = core.data?.status.ok ?? false
  const browserMode = controllers.data.browserMode
  const recordSystemNotice = controllers.feedback.recordSystemNotice
  const setNotice = runtime.setNotice
  const settingsOpen = overlays.system.settingsOpen
  const setOpenCapabilitySettings = overlays.openCapabilities.setSettings

  useEffect(() => {
    recordSystemNotice(runtime.notice)
  }, [recordSystemNotice, runtime.notice])

  useMemoryLifecycle({
    notification: {
      browserMode,
      memory: core.data?.memory,
      settings: core.data?.settings,
      statusOk,
      onNotice: setNotice,
    },
    navigation: {
      openMemory: () => runtime.updateActiveWorkspaceModule('memory'),
    },
  })
  useOpsSettingsLifecycle({
    active: {
      accessUnlocked,
      busy: runtime.busy,
      settingsOpen,
      statusOk,
    },
    backend: backends.ops,
    setters: {
      setOperationJournal: core.setOperationJournal,
      setOpsStatus: core.setOpsStatus,
      setRecycleBin: core.setRecycleBin,
    },
  })

  const activeGroupDisplayConfig = useMemo(
    () => selectedGroup
      ? overlays.material.displayConfigDraft?.groupId === selectedGroup.id
        ? editableDisplayConfig(overlays.material.displayConfigDraft.config)
        : editableDisplayConfig(selectedGroup.displayConfig)
      : null,
    [overlays.material.displayConfigDraft, selectedGroup],
  )
  const activeResultDisplayConfig = activeGroupDisplayConfig ?? selectedGroup?.displayConfig ?? null
  const effectiveDisplayDiagnosticsVisible = generation.result.displayDiagnosticsVisible
    || Boolean(activeResultDisplayConfig?.featureFlags?.diagnostics)
  const activeDisplayConfigIssues = useMemo(
    () => activeGroupDisplayConfig ? validateDisplayConfigDraft(activeGroupDisplayConfig) : [],
    [activeGroupDisplayConfig],
  )
  const groupDisplayConfigs = useMemo(() => {
    const configs = new Map(
      (core.data?.groups ?? []).map((group) => [group.id, normalizeDisplayConfig(group.displayConfig)]),
    )
    if (selectedGroup && activeGroupDisplayConfig) {
      configs.set(selectedGroup.id, normalizeDisplayConfig(activeGroupDisplayConfig))
    }
    return configs
  }, [activeGroupDisplayConfig, core.data?.groups, selectedGroup])

  function updateGroupDisplayConfigDraft(
    updater: (config: MaterialGroupDisplayConfig) => MaterialGroupDisplayConfig,
  ) {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    overlays.material.setDisplayConfigDraft({
      groupId: selectedGroup.id,
      config: editableDisplayConfig(updater(activeGroupDisplayConfig)),
    })
  }
  function applySelectedDisplayPreset() {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    const presetId = activeGroupDisplayConfig.presetId ?? 'default'
    const preset = DISPLAY_PRESETS.find((item) => item.id === presetId) ?? DISPLAY_PRESETS[0]
    overlays.material.setDisplayConfigDraft({
      groupId: selectedGroup.id,
      config: editableDisplayConfig({ ...preset.config, presetId }),
    })
  }

  useEffect(() => {
    if (!browserMode || !settingsOpen || !statusOk) return
    let cancelled = false
    backends.openCapabilities.loadOpenCapabilities()
      .then((result) => {
        if (!cancelled) setOpenCapabilitySettings(result.settings)
      })
      .catch((error) => {
        if (!cancelled) setNotice(errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [backends.openCapabilities, browserMode, setNotice, setOpenCapabilitySettings, settingsOpen, statusOk])

  const random = generation.random
  const generationConfig = generation.generation
  const templateCenter = useConfigTemplateCenter({
    active: settingsOpen,
    activeGroupDisplayConfig,
    backend: backends.configTemplate,
    currentRandomConfig: template.currentRandomConfig,
    groups: core.data?.groups ?? [],
    loadGroupData: (groupId) => controllers.data.loadDataForGroup(groupId, true),
    openDocumentImport: runtime.openDocumentImport,
    random: {
      allowRepeat: generationConfig.core.allowRepeat,
      generationCount: generationConfig.core.count,
      includeIndex: generationConfig.core.includeIndex,
      outputFormat: generationConfig.output.format,
      outputTemplate: generationConfig.output.template,
      randomCooldownRounds: random.policy.cooldownRounds,
      randomExcludeScope: random.exclusion.scope,
      randomFairnessMode: random.policy.fairnessMode,
      randomLongMissedBoost: random.policy.longMissedBoost,
      randomMaxBoost: random.policy.maxBoost,
      randomPityAfterMisses: random.policy.pityAfterMisses,
      randomRecentPenalty: random.policy.recentPenalty,
      randomWeightMode: random.policy.weightMode,
      useMixedGroups: generationConfig.source.usesMixedGroups,
      setAllowRepeat: generationConfig.core.setAllowRepeat,
      setExcludePreviousResult: random.exclusion.setExcludePreviousResult,
      setGenerationCount: generationConfig.core.setCount,
      setGenerationSource: template.setGenerationSource,
      setGroupQuotas: random.advanced.setGroupQuotas,
      setGroupRatios: generationConfig.source.setGroupRatios,
      setIncludeIndex: generationConfig.core.setIncludeIndex,
      setOutputFormat: generationConfig.output.setFormat,
      setOutputTemplate: generationConfig.output.setTemplate,
      setRandomCooldownRounds: random.policy.setCooldownRounds,
      setRandomExcludeScope: random.exclusion.setScope,
      setRandomFairnessMode: random.policy.setFairnessMode,
      setRandomLongMissedBoost: random.policy.setLongMissedBoost,
      setRandomMaxBoost: random.policy.setMaxBoost,
      setRandomPityAfterMisses: random.policy.setPityAfterMisses,
      setRandomRecentPenalty: random.policy.setRecentPenalty,
      setRandomSeed: random.policy.setSeed,
      setRandomTagFilter: random.advanced.setRandomTagFilter,
      setRandomTagQuotaText: random.advanced.setRandomTagQuotaText,
      setRandomTypeFilter: random.advanced.setRandomTypeFilter,
      setRandomTypeQuotaText: random.advanced.setRandomTypeQuotaText,
      setRandomWeightMode: random.policy.setWeightMode,
      setRecentHistoryExcludeCount: random.advanced.setRecentHistoryExcludeCount,
      setSelectedMixedGroupIds: generationConfig.source.setSelectedMixedGroupIds,
    },
    runAction: controllers.data.runAction,
    sceneBackend: {
      addComplexItems: backends.material.addComplexItems,
      createGroup: backends.material.createGroup,
      saveGroupDisplayConfig: backends.material.saveGroupDisplayConfig,
      updateAutomationTask: automationBackend.updateTask,
    },
    selectedGroup,
    selectedGroupId: core.selectedGroupId,
    selectGroup: runtime.selectGroup,
    setMobileView: overlays.navigation.setMobileView,
    setNotice: runtime.setNotice,
    statusOk,
    updateActiveWorkspaceModule: runtime.updateActiveWorkspaceModule,
    applyData: controllers.data.applyData,
  })

  // 自动化中心当前由服务端入队，runner 参数仅保留兼容签名；实际领域 runner 在下方统一构建并导出。
  const automationCenter = useAutomationCenter(statusOk, () => Promise.resolve(), runtime.setNotice)
  const governance = useSystemGovernanceActions({
    accessBackend: backends.access,
    appBackend: backends.app,
    applyData: controllers.data.applyData,
    dbConfig: core.dbConfig,
    getActiveWorkspaceModule: runtime.getActiveWorkspaceModule,
    getBackgroundLibraryOpen: () => controllers.background.libraryOpen,
    loadDataForGroup: controllers.data.loadDataForGroup,
    mobileView: overlays.navigation.mobileView,
    opsBackend: backends.ops,
    runAction: controllers.data.runAction,
    selectedGroupId: core.selectedGroupId,
    setBackgroundLibraryOpen: controllers.background.setLibraryOpen,
    setNotice: runtime.setNotice,
    setters: {
      setDataDiagnostics: core.setDataDiagnostics,
      setMediaConsistencyReport: core.setMediaConsistencyReport,
      setMobileView: overlays.navigation.setMobileView,
      setOperationJournal: core.setOperationJournal,
      setOpsStatus: core.setOpsStatus,
      setRecycleBin: core.setRecycleBin,
    },
    statusOk,
    updateActiveWorkspaceModule: runtime.updateActiveWorkspaceModule,
  })
  const tags = useTagCenterActions({
    applyData: controllers.data.applyData,
    backend: backends.tag,
    removeConfigTemplate: templateCenter.remove,
    requestConfirm: runtime.requestConfirm,
    runAction: controllers.data.runAction,
    selectedGroupId: core.selectedGroupId,
    setNotice: runtime.setNotice,
  })
  const openCapabilities = useOpenCapabilityActions({
    applyData: controllers.data.applyData,
    browserMode,
    configTemplateBackend: backends.configTemplate,
    data: core.data,
    fileBackend: backends.file,
    materialBackend: backends.material,
    openCapabilitiesBackend: backends.openCapabilities,
    openCapabilitySettings: overlays.openCapabilities.settings,
    runAction: controllers.data.runAction,
    selectedGroupId: core.selectedGroupId,
    setLastSave: generation.save.setLast,
    setNotice: runtime.setNotice,
    setters: {
      setOpenApiToken: overlays.openCapabilities.setApiToken,
      setOpenBookmarkToken: overlays.openCapabilities.setBookmarkToken,
      setOpenCapabilitySettings: overlays.openCapabilities.setSettings,
    },
    tagBackend: backends.tag,
    templateCenter: { refresh: templateCenter.refresh, templates: templateCenter.templates },
  })
  const displayFeedback = useDisplayFeedbackActions({
    activeGenerationFeedbackLoopId: generationConfig.feedback.activeFeedbackLoopId,
    activeResultDisplayConfig,
    copyResult: runtime.copyResult,
    data: core.data,
    displayBackend: backends.display,
    feedback: controllers.feedback,
    openWorkspaceModule: runtime.openWorkspaceModule,
    requestConfirm: runtime.requestConfirm,
    saveSettingsInOrder: controllers.data.saveSettingsInOrder,
    selectedGroupId: core.selectedGroupId,
    setNotice: runtime.setNotice,
    setters: {
      setActiveGenerationFeedbackLoopId: generationConfig.feedback.setActiveFeedbackLoopId,
      setDisplayDiagnosticsVisible: generation.result.setDisplayDiagnosticsVisible,
      setFeedbackCenterOpen: overlays.system.setFeedbackCenterOpen,
      setResultDensity: generation.result.draft.setResultDensity,
      setResultDisplayMode: generation.result.draft.setResultDisplayMode,
    },
    settings: {
      allowRepeat: generationConfig.core.allowRepeat,
      autoDeduplicate: generationConfig.core.autoDeduplicate,
      includeIndex: generationConfig.core.includeIndex,
      outputFormat: generationConfig.output.format,
    },
  })
  const backup = useBackupActions({
    applyData: controllers.data.applyData,
    background: controllers.background,
    browserMode,
    data: core.data,
    fileBackend: backends.file,
    opsBackend: backends.ops,
    requestConfirm: runtime.requestConfirm,
    runAction: controllers.data.runAction,
    setNotice: runtime.setNotice,
  })

  // 纯工厂仅保存动作；自动化中心触发时本次渲染已经完成。
  const automationTaskRunner = createAutomationTaskRunner({
    actions: {
      applyAutoTagRules: tags.applyAutoTagRules,
      clearResultMedia: automation.clearResultMedia,
      exportBackup: backup.exportBackup,
      generate: automation.generate,
      openDocumentImport: runtime.openDocumentImport,
      runMediaConsistencyCheck: governance.runMediaConsistencyCheck,
    },
    data: core.data,
    history: {
      clear: backends.history.clearHistory,
      query: queries.history.payload,
    },
    runtime: {
      applyData: controllers.data.applyData,
      busy: runtime.busy,
      runAction: controllers.data.runAction,
      selectGroup: runtime.selectGroup,
      setMemoryNotice: importsMemory.memory.setActionNotice,
      setMobileView: overlays.navigation.setMobileView,
      setNotice: runtime.setNotice,
      setResultSource: generation.result.draft.setResultSource,
      statusOk,
      updateWorkspaceModule: runtime.updateActiveWorkspaceModule,
    },
  })

  async function installPwa() {
    const prompt = controllers.data.connectivity.pwaPrompt
    if (!prompt) {
      runtime.setNotice('当前浏览器暂时没有提供安装入口，可在浏览器菜单中选择添加到主屏幕')
      return
    }
    await prompt.prompt()
    const choice = await prompt.userChoice
    controllers.data.connectivity.clearPwaPrompt()
    runtime.setNotice(choice.outcome === 'accepted' ? '已开始安装应用' : '已取消安装')
  }

  function createDialogs(options: SystemDialogsViewOptions) {
    return createSystemDialogsProps({
      common: {
        ...options.common,
        browserMode,
        busy: runtime.busy,
        data: core.data,
        onNotice: runtime.setNotice,
        selectedGroupId: core.selectedGroupId,
        statusOk,
      },
      controllers: {
        automation: automationCenter,
        background: controllers.background,
        data: controllers.data,
        feedback: controllers.feedback,
        generation,
        overlays,
        templates: templateCenter,
      },
      commandPalette: options.commandPalette,
      feedback: {
        assess: displayFeedback.assessFeedbackLoop,
        checkIn: displayFeedback.recordFeedbackCheckIn,
        clear: displayFeedback.clearFeedbackData,
        exportData: displayFeedback.exportFeedbackData,
        followAction: displayFeedback.followFeedbackAction,
        openHistory: options.feedback.openHistory,
        reflect: displayFeedback.reflectFeedbackLoop,
      },
      settings: {
        close: options.preferences.closeSettings,
        dbConfig: core.dbConfig,
        dataDiagnostics: core.dataDiagnostics,
        mediaConsistencyReport: core.mediaConsistencyReport,
        operationJournal: core.operationJournal,
        opsStatus: core.opsStatus,
        recycleBin: core.recycleBin,
        themeMode: options.preferences.themeMode,
        workspaceModuleOrder: options.preferences.workspaceModuleOrder,
      },
      result: {
        view: {
          ...options.result.view,
          activeDisplayConfig: activeResultDisplayConfig,
          diagnosticsVisible: effectiveDisplayDiagnosticsVisible,
          groupDisplayConfigs,
        },
        actions: {
          ...options.result.actions,
          copyDisplay: displayFeedback.copyDisplayItem,
          feedback: displayFeedback.reportDisplayProblem,
          updateDensity: displayFeedback.updateResultDensity,
          updateDiagnosticsVisible: displayFeedback.updateDisplayDiagnosticsVisible,
          updateDisplayMode: displayFeedback.updateResultDisplayMode,
        },
      },
      actions: {
        access: {
          loadAudit: governance.loadAccessAudit,
          revokeSessions: governance.revokeAccessSessions,
          saveMode: governance.saveAccessMode,
        },
        backup: backup,
        database: {
          initialize: governance.initializeDb,
          setConfig: core.setDbConfig,
          test: governance.testDb,
        },
        governance: {
          exportDiagnosticBundle: governance.exportDiagnosticBundle,
          filterOperationJournal: governance.filterOperationJournal,
          refresh: governance.refreshGovernanceData,
          refreshOpsStatus: governance.refreshOpsStatus,
          restoreRecycleEntry: governance.restoreRecycleEntry,
          runDataDiagnostics: governance.runDataDiagnostics,
          runMediaConsistencyCheck: governance.runMediaConsistencyCheck,
          undoOperationEntry: governance.undoOperationEntry,
        },
        openCapabilities: {
          copyText: openCapabilities.copyOpenCapabilityText,
          exportCapability: openCapabilities.exportOpenCapability,
          importCapability: openCapabilities.importOpenCapability,
          issueApiToken: openCapabilities.issueOpenApiToken,
          saveSettings: openCapabilities.saveOpenCapabilitySettings,
          testWebhook: openCapabilities.testOpenWebhook,
        },
        preferences: options.preferences.actions,
        tags: {
          applyAutoRules: tags.applyAutoTagRules,
          cleanupUnused: tags.cleanupUnusedTags,
          deleteAutoRule: tags.requestDeleteAutoTagRule,
          deleteTag: tags.deleteTag,
          listAutoRules: tags.listAutoTagRules,
          loadCenter: tags.loadTagCenter,
          loadSuggestions: tags.loadTagSuggestions,
          merge: tags.mergeTags,
          rename: tags.renameTag,
          saveAutoRule: tags.saveAutoTagRule,
          updateMeta: tags.updateTagMeta,
        },
        templates: { deleteTemplate: tags.requestDeleteConfigTemplate },
      },
    })
  }

  return {
    actions: { backup, displayFeedback, governance, openCapabilities, tags },
    automationCenter,
    automationTaskRunner,
    createDialogs,
    display: {
      actions: { applySelectedDisplayPreset, updateGroupDisplayConfigDraft },
      view: {
        activeDisplayConfigIssues,
        activeGroupDisplayConfig,
        activeResultDisplayConfig,
        effectiveDisplayDiagnosticsVisible,
        groupDisplayConfigs,
      },
    },
    installPwa,
    templateCenter,
  }
}

export type AppSystemFacade = ReturnType<typeof useAppSystemFacade>
