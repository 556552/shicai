import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { downloadTextFileFromBrowser } from '../backend'
import {
  displayVisibleCopyText,
  type DisplayItem,
  type MaterialGroupDisplayConfig,
  type ResultDisplayMode,
} from '../displayEngine'
import type { ResultDensity } from '../resultTypes'
import {
  appendStoredDisplayFeedback,
  DISPLAY_DIAGNOSTICS_KEY,
  errorMessage,
  writeStoredBoolean,
  type AppData,
  type AppSettings,
  type ConfirmAction,
} from './appSupport'
import type { useDisplayBackend } from './backendHooks'
import {
  FEEDBACK_CLEAR_CONFIRMATION,
  type FeedbackActionRequest,
  type FeedbackCheckInContext,
} from './feedbackSystem'
import { performSensoryFeedback } from './sensoryFeedback'
import type { useFeedbackSystem } from './useFeedbackSystem'
import { workspaceModuleLabel, type UserThemeMode } from './userExperience'
import type { WorkspaceModule } from './workspaceRegistry'

type UseDisplayFeedbackActionsOptions = {
  activeGenerationFeedbackLoopId: string | null
  activeResultDisplayConfig: MaterialGroupDisplayConfig | null
  copyResult: (text: string) => Promise<boolean>
  data: AppData | null
  displayBackend: Pick<ReturnType<typeof useDisplayBackend>, 'recordDisplayObservation'>
  feedback: ReturnType<typeof useFeedbackSystem>
  openWorkspaceModule: (module: WorkspaceModule) => void
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  saveSettingsInOrder: (settings: AppSettings) => Promise<AppData | null>
  selectedGroupId: number | null
  setNotice: (message: string) => void
  setters: {
    setActiveGenerationFeedbackLoopId: Dispatch<SetStateAction<string | null>>
    setDisplayDiagnosticsVisible: Dispatch<SetStateAction<boolean>>
    setFeedbackCenterOpen: Dispatch<SetStateAction<boolean>>
    setResultDensity: Dispatch<SetStateAction<ResultDensity>>
    setResultDisplayMode: Dispatch<SetStateAction<ResultDisplayMode>>
  }
  settings: {
    allowRepeat: boolean
    autoDeduplicate: boolean
    includeIndex: boolean
    outputFormat: AppSettings['defaultOutputFormat']
  }
}

type DisplayObservationType = 'copy' | 'feedback' | 'expand' | 'low_quality'

/** 中文注释：展示偏好与反馈观测共用同一行为边界，统一处理本地降级和感官反馈。 */
export function useDisplayFeedbackActions({
  activeGenerationFeedbackLoopId,
  activeResultDisplayConfig,
  copyResult,
  data,
  displayBackend,
  feedback,
  openWorkspaceModule,
  requestConfirm,
  saveSettingsInOrder,
  selectedGroupId,
  setNotice,
  setters,
  settings,
}: UseDisplayFeedbackActionsOptions) {
  const {
    setActiveGenerationFeedbackLoopId,
    setDisplayDiagnosticsVisible,
    setFeedbackCenterOpen,
    setResultDensity,
    setResultDisplayMode,
  } = setters

  const persistSettings = useCallback(async (partial: Partial<AppSettings>) => {
    if (!data?.status.ok) return
    const nextSettings: AppSettings = {
      ...data.settings,
      autoDeduplicate: settings.autoDeduplicate,
      defaultAllowRepeat: settings.allowRepeat,
      defaultOutputFormat: settings.outputFormat,
      includeIndex: settings.includeIndex,
      defaultGroupId: selectedGroupId,
      ...partial,
    }
    try {
      await saveSettingsInOrder(nextSettings)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }, [data, saveSettingsInOrder, selectedGroupId, setNotice, settings])

  const updateThemeModeSetting = useCallback((mode: UserThemeMode) => {
    void persistSettings({ theme: mode })
  }, [persistSettings])

  const setUndoableBatchNotice = useCallback((message: string) => {
    setNotice(`${message}。可在设置 / 运维的数据治理中心查看操作日志并撤销或恢复。`)
  }, [setNotice])

  const updateResultDisplayMode = useCallback((mode: ResultDisplayMode) => {
    setResultDisplayMode(mode)
    void persistSettings({ resultDisplayMode: mode })
  }, [persistSettings, setResultDisplayMode])

  const updateResultDensity = useCallback((density: ResultDensity) => {
    setResultDensity(density)
    void persistSettings({ resultDensity: density })
  }, [persistSettings, setResultDensity])

  const updateDisplayDiagnosticsVisible = useCallback((visible: boolean) => {
    setDisplayDiagnosticsVisible(visible)
    writeStoredBoolean(DISPLAY_DIAGNOSTICS_KEY, visible)
  }, [setDisplayDiagnosticsVisible])

  const recordDisplayObservation = useCallback(async (eventType: DisplayObservationType, display: DisplayItem) => {
    const payload = {
      eventType,
      itemKey: display.id,
      kind: display.kind,
      preferredMode: display.preferredMode,
      layoutHint: display.layoutHint,
      qualityScore: display.quality.score,
      riskFlags: display.riskFlags,
      rules: display.rules,
      diagnostics: display.diagnostics,
      createdAt: new Date().toISOString(),
    }
    try {
      await displayBackend.recordDisplayObservation(payload)
    } catch {
      appendStoredDisplayFeedback(payload)
    }
  }, [displayBackend])

  const copyDisplayItem = useCallback(async (display: DisplayItem) => {
    await copyResult(displayVisibleCopyText(display, activeResultDisplayConfig))
    void recordDisplayObservation('copy', display)
  }, [activeResultDisplayConfig, copyResult, recordDisplayObservation])

  const reportDisplayProblem = useCallback(async (display: DisplayItem) => {
    await recordDisplayObservation('feedback', display)
    setNotice('已记录这条展示问题，后续会用于优化算法')
  }, [recordDisplayObservation, setNotice])

  const assessCurrentGeneration = useCallback((value: string, reason?: string) => {
    if (!activeGenerationFeedbackLoopId) return
    feedback.assessGeneration(activeGenerationFeedbackLoopId, value, reason)
    performSensoryFeedback(value === 'irrelevant' ? 'warning' : 'selection')
  }, [activeGenerationFeedbackLoopId, feedback])

  const recordFeedbackCheckIn = useCallback((context: FeedbackCheckInContext, value: string) => {
    feedback.recordCheckIn(context, value)
    performSensoryFeedback('selection')
  }, [feedback])

  const assessFeedbackLoop = useCallback((loopId: string, value: string) => {
    feedback.assessGeneration(loopId, value)
    performSensoryFeedback('selection')
  }, [feedback])

  const reflectFeedbackLoop = useCallback((loopId: string, value: string, note?: string) => {
    feedback.reflectOnLoop(loopId, value, note)
    performSensoryFeedback('success')
  }, [feedback])

  const followFeedbackAction = useCallback((request: FeedbackActionRequest) => {
    feedback.recordFeedbackAction(request)
    setFeedbackCenterOpen(false)
    openWorkspaceModule(request.action.target)
    setNotice(`已采纳反馈建议，打开${workspaceModuleLabel(request.action.target)}`)
    performSensoryFeedback('selection')
  }, [feedback, openWorkspaceModule, setFeedbackCenterOpen, setNotice])

  const exportFeedbackData = useCallback(async (password?: string) => {
    const date = new Date().toISOString().slice(0, 10)
    const exportedName = downloadTextFileFromBrowser(`蓍蔡反馈-${date}.json`, await feedback.exportPayload(password))
    setNotice(`已导出反馈：${exportedName}`)
  }, [feedback, setNotice])

  const clearFeedbackData = useCallback(async () => {
    const confirmed = await requestConfirm({ ...FEEDBACK_CLEAR_CONFIRMATION, onConfirm: () => true })
    if (!confirmed) return
    try {
      await feedback.clear()
      setActiveGenerationFeedbackLoopId(null)
      setNotice('反馈记录已清空')
      performSensoryFeedback('success')
    } catch (error) {
      setNotice(`反馈记录清空失败：${errorMessage(error)}`)
      performSensoryFeedback('warning')
    }
  }, [feedback, requestConfirm, setActiveGenerationFeedbackLoopId, setNotice])

  return {
    assessCurrentGeneration,
    assessFeedbackLoop,
    clearFeedbackData,
    copyDisplayItem,
    exportFeedbackData,
    followFeedbackAction,
    persistSettings,
    recordDisplayObservation,
    recordFeedbackCheckIn,
    reflectFeedbackLoop,
    reportDisplayProblem,
    setUndoableBatchNotice,
    updateDisplayDiagnosticsVisible,
    updateResultDensity,
    updateResultDisplayMode,
    updateThemeModeSetting,
  }
}
