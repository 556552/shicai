import { useReducer, useState } from 'react'
import { savedAccessToken } from '../backend'
import type { MaterialGroupDisplayConfig } from '../displayEngine'
import type { ImageViewerState } from '../resultTypes'
import {
  type ConfirmAction,
  type MaterialDetailViewer,
  type MaterialGroup,
  type MobileView,
} from './appSupport'
import { mobileViewForWorkspace } from './appRuntime'
import type { LearningStartSource } from './learningTypes'
import type { MaterialHierarchyLibraryRequest } from './materialHierarchyTypes'
import { defaultOpenCapabilitySettings } from './openCapabilities'
import type { OpenCapabilitySettings } from './openCapabilitiesTypes'
import type { SystemSettingsLevel } from './systemSettingsDialog'
import type { WorkspaceModule } from './workspaceRegistry'

export type AppOverlayStateOptions = {
  initialWorkspaceModule: WorkspaceModule
}

/** 中文注释：统一承载全局弹层与导航面板状态，具体弹层行为仍由对应领域 controller 负责。 */
export function useAppOverlayState({ initialWorkspaceModule }: AppOverlayStateOptions) {
  const [groupDisplayConfigDraft, setGroupDisplayConfigDraft] = useState<{
    groupId: number
    config: MaterialGroupDisplayConfig
  } | null>(null)
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<MaterialGroup | null>(null)
  const [pendingBatchDeleteIds, setPendingBatchDeleteIds] = useState<number[]>([])
  const [pendingClearGroup, setPendingClearGroup] = useState<MaterialGroup | null>(null)
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)
  const [imageViewer, setImageViewer] = useState<ImageViewerState | null>(null)
  const [materialDetailViewer, setMaterialDetailViewer] = useState<MaterialDetailViewer | null>(null)
  const [pendingLearningSource, setPendingLearningSource] = useState<LearningStartSource | null>(null)
  const [mysqlSettingsOpen, setMysqlSettingsOpen] = useState(false)
  const [settingsPanelLevel, setSettingsPanelLevel] = useState<SystemSettingsLevel>('basic')
  const [systemSettingsInitialLevel, setSystemSettingsInitialLevel] = useState<SystemSettingsLevel>('basic')
  const [commandPaletteOpen, setCommandPaletteOpen] = useReducer(
    (open: boolean, next?: boolean) => next ?? !open,
    false,
  )
  const [widgetPreviewOpen, setWidgetPreviewOpen] = useState(false)
  const [conflictCenterOpen, setConflictCenterOpen] = useState(false)
  const [feedbackCenterOpen, setFeedbackCenterOpen] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('feedback') === '1',
  )
  const [topbarMoreOpen, setTopbarMoreOpen] = useState(false)
  const [systemTagSearchTerm, setSystemTagSearchTerm] = useState('')
  const [openApiToken, setOpenApiToken] = useState(() => savedAccessToken())
  const [openBookmarkToken, setOpenBookmarkToken] = useState('')
  const [openCapabilitySettings, setOpenCapabilitySettings] = useState<OpenCapabilitySettings>(
    defaultOpenCapabilitySettings,
  )
  const [materialLibraryDialogOpen, setMaterialLibraryDialogOpen] = useState(false)
  const [hierarchyLibraryRequest, setHierarchyLibraryRequest] = useState<MaterialHierarchyLibraryRequest | null>(null)
  const [mobileView, setMobileView] = useState<MobileView>(() =>
    mobileViewForWorkspace(initialWorkspaceModule),
  )

  return {
    confirmation: {
      action: confirmAction,
      pendingBatchDeleteIds,
      pendingClearGroup,
      pendingDeleteGroup,
      setAction: setConfirmAction,
      setPendingBatchDeleteIds,
      setPendingClearGroup,
      setPendingDeleteGroup,
    },
    material: {
      detailViewer: materialDetailViewer,
      displayConfigDraft: groupDisplayConfigDraft,
      imageViewer,
      libraryDialogOpen: materialLibraryDialogOpen,
      hierarchyLibraryRequest,
      setHierarchyLibraryRequest,
      pendingLearningSource,
      setDetailViewer: setMaterialDetailViewer,
      setDisplayConfigDraft: setGroupDisplayConfigDraft,
      setImageViewer,
      setLibraryDialogOpen: setMaterialLibraryDialogOpen,
      setPendingLearningSource,
    },
    navigation: {
      mobileView,
      setMobileView,
      setTopbarMoreOpen,
      topbarMoreOpen,
    },
    openCapabilities: {
      apiToken: openApiToken,
      bookmarkToken: openBookmarkToken,
      setApiToken: setOpenApiToken,
      setBookmarkToken: setOpenBookmarkToken,
      setSettings: setOpenCapabilitySettings,
      settings: openCapabilitySettings,
    },
    system: {
      commandPaletteOpen,
      conflictCenterOpen,
      feedbackCenterOpen,
      settingsInitialLevel: systemSettingsInitialLevel,
      settingsOpen: mysqlSettingsOpen,
      settingsPanelLevel,
      setCommandPaletteOpen,
      setConflictCenterOpen,
      setFeedbackCenterOpen,
      setSettingsInitialLevel: setSystemSettingsInitialLevel,
      setSettingsOpen: setMysqlSettingsOpen,
      setSettingsPanelLevel,
      setSystemTagSearchTerm,
      setWidgetPreviewOpen,
      systemTagSearchTerm,
      widgetPreviewOpen,
    },
  }
}

export type AppOverlayState = ReturnType<typeof useAppOverlayState>