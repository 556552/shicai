import { ArrowRight, ListPlus, Pencil, RefreshCw, Save, X } from 'lucide-react'
import {
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import './styles/apple-system.css'
import {
  downloadTextFileFromBrowser,
  isBackendAbortError,
  isBrowserRuntime,
  loadOpsStatusFromBrowser,
  pickBinaryFileFromBrowser,
  pickTextFileFromBrowser,
  savedAccessToken,
  saveAccessToken,
} from './backend'
import {
  saveDocumentDraftBatches,
  type DocumentImportDraft,
} from './documentImport'
import {
  documentOcrQualitySummaryText,
} from './documentOcr'
import {
  buildImportPreviewRows,
  mergeTaggedText,
  type ImportPreviewState,
  type ImportTarget,
} from './importPreview'
import { parseResultForFullscreen, type ExtendedOutputFormat } from './random'
import { type RandomExcludeScope, type RandomFairnessMode, type RandomWeightMode } from './randomEngine'
import { createImageViewerState } from './imageViewerNavigation'
import {
  AppShell,
  ContentPane,
  InspectorPane,
  NativeButton,
  NativeTextField,
  Workspace
} from './ui/native'
import { uiAction } from './ui/asyncAction'
import { useDialogA11y } from './modules/dialogA11y'
import { runBoundedTasks } from './modules/runBoundedTasks'
import { LIBRARY_NOT_READY_NOTICE, LIBRARY_READY } from './modules/readinessCopy'
import { useLibraryBootstrap } from './modules/useLibraryBootstrap'
import { SystemSettingsLoadingDialog } from './modules/systemSettingsLoadingDialog'
import type { SystemSettingsLevel } from './modules/systemSettingsDialog'
import { DeferredDialogLoading } from './modules/deferredDialogLoading'
import type { MaterialDetailMode } from './modules/materialDetailDialog'
import { createMaterialSectionRandomActions } from './modules/materialSectionRandomActions'
import {
  DESKTOP_OPEN_MEMORY_EVENT,
  memoryReminderAllowedNow,
  showSystemNotification,
  syncDesktopMemoryNotifications,
} from './modules/desktopNotifications'
import { useQuoteWorkspaceData } from './modules/useQuoteWorkspaceData'
import { useQuoteWorkspaceActions } from './modules/useQuoteWorkspaceActions'
import { useQuoteSpotlightController } from './modules/useQuoteSpotlightController'
import { useGenerationPresetActions } from './modules/useGenerationPresetActions'
import { useHistoryActions } from './modules/useHistoryActions'
import { useMemoryActions } from './modules/useMemoryActions'
import { useBackupActions } from './modules/useBackupActions'
import { useRandomSimulation } from './modules/useRandomSimulation'
import { MaterialComposerPanel } from './modules/materialComposerPanel'
import { useMaterialItemActions } from './modules/useMaterialItemActions'
import { useMaterialLibraryActions } from './modules/useMaterialLibraryActions'
import { useBackgroundLibrary } from './modules/useBackgroundLibrary'
import {
  scheduleOfflineAppDataSnapshot,
} from './modules/offlineDatabase'
import { GeneratorEmptyGuide, generatorEmptyGuideText, MaterialListEmptyState } from './modules/generatorEmptyGuide'
import { GenerationFeedbackPanel, GenerationIntentPanel } from './modules/feedbackPanels'
import { FEEDBACK_CLEAR_CONFIRMATION, type FeedbackActionRequest, type FeedbackCheckInContext, type LearningConfidence } from './modules/feedbackSystem'
import { useFeedbackSystem } from './modules/useFeedbackSystem'
import { useCompletedImportSync } from './modules/useCompletedImportSync'
import { useImportTaskCreation } from './modules/useImportTaskCreation'
import { useImportSessionController } from './modules/useImportSessionController'
import { useSampleAutoGenerate } from './modules/useSampleAutoGenerate'
import { WorkspaceTopbar } from './modules/workspaceTopbar'
import { ComplexMaterialEditorDialog } from './modules/complexMaterialEditorDialog'
import { ResultActions, ResultDraftEditor } from './modules/resultActions'
import { clipboardImageFiles, pasteRichTextAtSelection } from './modules/materialRichPaste'
import { useComplexMaterialPaste } from './modules/useComplexMaterialPaste'
import { performSensoryFeedback } from './modules/sensoryFeedback'
import { DISPLAY_PRESETS, displayCopyText, displayModeLabel, normalizeDisplayConfig, type DisplayItem, type MaterialGroupDisplayConfig, type ResultDisplayMode } from './displayEngine'
import { type ImageViewerState, type PreviewImage, type ResultDensity, resultDensityLabel } from './resultTypes'
import { withCanonicalSourceText } from './sourceArtifact'
import {
  buildAppCommandPaletteItems,
  COMPACT_RESULT_PAGE_SIZE,
  DEFAULT_DB_CONFIG,
  DEFAULT_DOCUMENT_IMPORT_POLICY,
  DEFAULT_TEMPLATE,
  DISPLAY_DIAGNOSTICS_KEY,
  type AutomationTaskConfig,
  AuxiliaryWorkspaceSurface,
  type ConfigTemplate,
  type GlobalSearchResult,
  HISTORY_FAVORITES_KEY,
  HistoryInspector,
  IMPORT_FILE_ACCEPT,
  MAX_COMPLEX_MATERIAL_ITEMS,
  MAX_IMAGES_PER_MATERIAL,
  MaterialsInspector,
  MEDIA_RESULT_PAGE_SIZE,
  MEMORY_NOTICE_KEY,
  MemoryInspector,
  readQuoteSpotlightPreference,
  SAMPLE_TEXT,
  WorkspaceNavigation,
  WorkspaceModuleLoading,
  WorkspaceSystemButton,
  preloadWorkspaceModule,
  workspaceRegistration,
  appendStoredDisplayFeedback,
  automationBackend,
  copyTextWithTemporaryTextarea,
  createSmartSeparatorPreview,
  dateStamp,
  defaultOpenCapabilitySettings,
  editableDisplayConfig,
  errorMessage,
  exportAnkiTsv,
  exportNotionCsv,
  exportObsidianMarkdown,
  exportTemplatesRulesJson,
  focusableElements,
  formatSaveNotice,
  formatTextStats,
  historyFavorite,
  historySourceName,
  importResultMessage,
  importedValuesFromBinary,
  isComplexMaterial,
  matchesMaterialType,
  matchesWeight,
  materialDetailCacheKey,
  materialImagePayloads,
  MaterialGroupPanel,
  MaterialLibraryDialog,
  materialEntriesFromMarkdown,
  materialPayloadFromItem,
  materialSourceLabel,
  materialSourceSearchText,
  materialTags,
  MaterialToolsPanel,
  materialTypeLabel,
  materialsTextForGroup,
  BackgroundAssetDetailDialog,
  BackgroundLibraryPanel,
  AmbientSurface,
  AppInitialLoading,
  moveArrayItem,
  normalizeImportedText,
  normalizeSmartSeparatorSettings,
  normalizedWeight,
  openCapabilityFileName,
  type OperationJournalQuery,
  parseTemplatesRulesJson,
  parseMaterialLines,
  randomId,
  readStoredBoolean,
  readStoredNumberSet,
  rememberMaterialDetail,
  buildGroupAmbientVisual,
  smartSeparatorNotice,
  timeValue,
  trackProductEvent,
  uniqueTags,
  useAccessBackend,
  useAppBackend,
  useConfigTemplateBackend,
  useConfigTemplateCenter,
  useAutomationCenter,
  useCommandPaletteShortcuts,
  useDisplayBackend,
  useFileBackend,
  useGenerationBackend,
  useGlobalSearch,
  useHistoryBackend,
  useImportBackend,
  useMaterialBackend,
  useMemoryBackend,
  useOpsBackend,
  useOpenCapabilitiesBackend,
  useQuoteBackend,
  useRandomSelectionBackend,
  useSmartViewBackend,
  useTagBackend,
  useDelayedRefreshKey,
  useDesktopMenuCommands,
  useDialogAutofocus,
  useInspectorKeyboardControls,
  useStableEvent,
  useViewportWidth,
  validateDisplayConfigDraft,
  validateMaterialImages,
  writeSmartSeparatorSettings,
  writeStoredBoolean,
} from './modules'
import { MaterialListRow } from './modules/materialListRow'
import { useBrowserConnectivity, useOfflineEditQueue } from './modules/useOfflineEditQueue'
import { useLatestSaveQueue } from './modules/latestSaveQueue'
import { useExperiencePreferences } from './modules/useExperiencePreferences'
import { IMPORT_REPORT_OVERSCAN, MATERIAL_VIRTUAL_MOBILE_ROW_HEIGHT, MATERIAL_VIRTUAL_ROW_HEIGHT, MATERIAL_VIRTUAL_THRESHOLD } from './modules/appRuntimeConstants'
import { OPS_CHANGE_RESOURCES, useServerChangeRefresh, useServerEventsEnabled } from './modules/useServerChangeRefresh'
import {
  AppleWidgetPreviewDialog, CommandPaletteDialog, ConfirmDialog, CustomFieldManagerDialog,
  DocumentImportDialog, ExamWorkspace, FeedbackCenter, GeneratorInspector, GeneratorWorkspaceOverview,
  HistoryPanel, ImagePreviewViewer, ImportPreviewDialog, ImportReportDialog, ImportTasksSheet,
  LoadMoreButton, MaterialDetailDialog, MaterialLibraryWorkspace, MediaResultGrid, MemoryCardManagerDialog,
  MemoryStudyDialog, MemoryTimelineDialog, MemoryWorkspace, MobileWorkspaceNavigation, QuoteManagerDialog,
  ResultFullscreenDialog, SmartSeparatorPreviewDialog, SyncConflictCenter, SystemSettingsDialog,
  TextResultPreview,
} from './modules/appLazyComponents'
import { loadFullscreenPresentation, loadGenerationSourceActions, loadSystemSettingsDialog } from './modules/appLazyLoaders'
import { useAppDataResourceSync } from './modules/useAppDataResourceSync'
import { useRandomGenerationExecution } from './modules/useRandomGenerationExecution'
import { useRandomGenerationRules } from './modules/useRandomGenerationRules'
import {
  mobileViewForWorkspace,
  readLocalStorageItem,
  readStoredWorkspaceModule,
  useFocusAfterStateUpdate,
  writeLocalStorageItem,
  writeStoredWorkspaceModule,
  yieldToMainThread,
} from './modules/appRuntime'
import { VirtualFixedList } from './modules/VirtualFixedList'
import {
  DEFAULT_MATERIAL_DETAIL_VERSION_STATE,
  HISTORY_PAGE_SIZE,
  MATERIAL_LIBRARY_PAGE_SIZE,
  MATERIAL_PAGE_SIZE,
  defaultHistoryQueryKey,
  defaultMaterialQueryKey,
  generatedResultName,
  historyQueryKey,
  materialDetailVersionStateReducer,
  materialQueryKey,
  materialVersionRestoreText,
  resultDraftRowsFromSelections,
  useAdvancedRandomState,
  useComplexEditorState,
  useMaterialBatchState,
  useMaterialComposerState,
  useQuoteWorkspaceState,
  useResultDraftState,
  type ResultDraftRow,
} from './modules/appStateHelpers'
import {
  normalizeThemeMode,
  resolveRecentOpenEntries,
  workspaceModuleLabel,
  type RecentOpenEntry,
  type UserThemeMode,
} from './modules/userExperience'

import type {
  AppData,
  AppSettings,
  ConfirmAction,
  DataDiagnostics,
  DbConfig,
  GenerationHistory,
  GenerationSourceScope,
  HistoryQueryPayload,
  HistoryResultDetail,
  HistorySortMode,
  ImportCleanupScope,
  ImportReportFilter,
  ImportTaskSession,
  InvalidationMutationResult,
  LastSave,
  MaterialDetail,
  MaterialDetailViewer,
  MaterialGroup,
  MaterialQueryPayload,
  MaterialItem,
  MaterialSortMode,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialVersionEntry,
  MaterialWeightFilter,
  MediaConsistencyReport,
  MemoryCardCandidate,
  MemoryCardDetail,
  MemoryReview,
  MobileView,
  MutationResult,
  OperationJournalEntry,
  QuoteItem,
  RandomSimulationRow,
  RandomStatsRow,
  RecycleEntry,
  ServerOpsStatus,
  SmartSeparatorSettings,
  SmartView,
  SmartViewDraft,
  SmartViewPreview,
  AutoTagRuleDraft,
  TagCenterQuery,
  UploadProgress,
  OpenCapabilitySettings,
  OpenExportFormat,
  OpenImportKind,
  WorkspaceModule,
  LearningStartSource,
} from './modules'
import { generationSourceName, normalizeGenerationSourceScope } from './modules/generationSource'
import { findCustomField, parseCustomFieldFilterText, type CustomFieldValue } from './customFields'

const MATERIAL_LIST_VIEWPORT_BREAKPOINTS = [781] as const
const IMPORT_PREVIEW_UPDATE_CONCURRENCY = Math.min(8, Math.max(1, Math.trunc(Number(import.meta.env.VITE_IMPORT_PREVIEW_UPDATE_CONCURRENCY) || 4)))

function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [dbConfig, setDbConfig] = useState<DbConfig>(DEFAULT_DB_CONFIG)
  const [opsStatus, setOpsStatus] = useState<ServerOpsStatus | null>(null)
  const [recycleBin, setRecycleBin] = useState<RecycleEntry[]>([])
  const [operationJournal, setOperationJournal] = useState<OperationJournalEntry[]>([])
  const [mediaConsistencyReport, setMediaConsistencyReport] = useState<MediaConsistencyReport | null>(null)
  const [dataDiagnostics, setDataDiagnostics] = useState<DataDiagnostics | null>(null)
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null)
  const [groupDisplayConfigDraft, setGroupDisplayConfigDraft] = useState<{
    groupId: number
    config: MaterialGroupDisplayConfig
  } | null>(null)
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<MaterialGroup | null>(null)
  const [pendingBatchDeleteIds, setPendingBatchDeleteIds] = useState<number[]>([])
  const [pendingClearGroup, setPendingClearGroup] = useState<MaterialGroup | null>(null)
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)
  const [imageViewer, setImageViewer] = useState<ImageViewerState | null>(null)
  const [quoteSpotlightPreference, setQuoteSpotlightPreference] = useState(() => readQuoteSpotlightPreference())
  const {
    quoteManagerOpen,
    setQuoteManagerOpen,
    selectedQuoteGroupId,
    setSelectedQuoteGroupId,
    newQuoteGroupName,
    setNewQuoteGroupName,
    renamingQuoteGroupId,
    setRenamingQuoteGroupId,
    renameQuoteGroupValue,
    setRenameQuoteGroupValue,
    quoteInput,
    setQuoteInput,
    quoteSearchTerm,
    setQuoteSearchTerm,
    quoteStatusFilter,
    setQuoteStatusFilter,
    quoteTagFilter,
    setQuoteTagFilter,
    quoteSortMode,
    setQuoteSortMode,
    currentQuoteId,
    setCurrentQuoteId,
    editingQuoteId,
    setEditingQuoteId,
    editingQuoteValue,
    setEditingQuoteValue,
    editingQuoteWeight,
    setEditingQuoteWeight,
  } = useQuoteWorkspaceState(quoteSpotlightPreference.selectedGroupId)
  const {
    materialInputMode,
    setMaterialInputMode,
    bulkInput,
    setBulkInput,
    complexTitle, setComplexTitle,
    complexText, setComplexText,
    complexSourceArtifact, setComplexSourceArtifact,
    smartSeparatorSettings,
    setSmartSeparatorSettings,
    complexSeparator,
    setComplexSeparator,
    smartSeparatorPreview,
    setSmartSeparatorPreview,
    complexImages,
    setComplexImages,
    complexDrafts,
    setComplexDrafts,
    documentImportOpen,
    setDocumentImportOpen,
    expandedComplexDraftIds,
    setExpandedComplexDraftIds,
    isDraggingImages,
    setIsDraggingImages,
  } = useMaterialComposerState()
  const {
    complexEditorItem,
    setComplexEditorItem,
    complexEditorAssets,
    setComplexEditorAssets,
    complexEditorNewImages,
    setComplexEditorNewImages,
    complexEditorTitle,
    setComplexEditorTitle,
    complexEditorText,
    setComplexEditorText,
    complexEditorEnabled,
    setComplexEditorEnabled,
    complexEditorWeight,
    setComplexEditorWeight,
    complexEditorLoading,
    setComplexEditorLoading,
    isDraggingEditorImages,
    setIsDraggingEditorImages,
  } = useComplexEditorState()
  const [materialDetailViewer, setMaterialDetailViewer] = useState<MaterialDetailViewer | null>(null)
  const [pendingLearningSource, setPendingLearningSource] = useState<LearningStartSource | null>(null)
  const [materialDetailExpandedKeys, setMaterialDetailExpandedKeys] = useState<Set<string>>(() => new Set())
  const [materialDetailVersionState, dispatchMaterialDetailVersion] = useReducer(
    materialDetailVersionStateReducer,
    DEFAULT_MATERIAL_DETAIL_VERSION_STATE,
  )
  const materialDetailMode = materialDetailVersionState.mode
  const materialDetailVersions = materialDetailVersionState.versions
  const selectedMaterialVersionId = materialDetailVersionState.selectedVersionId
  const materialDetailVersionsLoading = materialDetailVersionState.loading
  const materialDetailVersionsError = materialDetailVersionState.errorMessage
  const restoringMaterialVersionId = materialDetailVersionState.restoringVersionId
  const [searchTerm, setSearchTerm] = useState('')
  const [materialSearchQuery, setMaterialSearchQuery] = useState('')
  const [materialStatusFilter, setMaterialStatusFilter] = useState<MaterialStatusFilter>('all')
  const [materialTypeFilter, setMaterialTypeFilter] = useState<MaterialTypeFilter>('all')
  const [materialWeightFilter, setMaterialWeightFilter] = useState<MaterialWeightFilter>('all')
  const [materialTagFilter, setMaterialTagFilter] = useState('')
  const [materialSourceFilter, setMaterialSourceFilter] = useState('')
  const [materialSortMode, setMaterialSortMode] = useState<MaterialSortMode>('updated_desc')
  const [customFieldFilterText, setCustomFieldFilterText] = useState('')
  const [customFieldFilterQuery, setCustomFieldFilterQuery] = useState('')
  const [customFieldSortKey, setCustomFieldSortKey] = useState('')
  const [customFieldGroupBy, setCustomFieldGroupBy] = useState('')
  const [customFieldsDialogOpen, setCustomFieldsDialogOpen] = useState(false)
  const [materialPageLoading, setMaterialPageLoading] = useState(false)
  const [materialReloadKey, setMaterialReloadKey] = useState(0)
  const [editingItemId, setEditingItemId] = useState<number | null>(null)
  const [complexEditorCustomFields, setComplexEditorCustomFields] = useState<Record<string, CustomFieldValue>>({})
  const {
    selectedItemIds,
    setSelectedItemIds,
    moveTargetGroupId,
    setMoveTargetGroupId,
    mergeTargetGroupId,
    setMergeTargetGroupId,
    batchTagValue,
    setBatchTagValue,
    batchReplaceFind,
    setBatchReplaceFind,
    batchReplaceValue,
    setBatchReplaceValue,
    batchWeightValue,
    setBatchWeightValue,
    moveNewGroupName,
    setMoveNewGroupName,
  } = useMaterialBatchState()
  const [lastSave, setLastSave] = useState<LastSave | null>(null)
  const [generationCount, setGenerationCount] = useState(1)
  const [generationProgress, setGenerationProgress] = useState<{
    current: number
    detail: string
    label: string
    total: number
  } | null>(null)
  const [allowRepeat, setAllowRepeat] = useState(true)
  const [includeIndex, setIncludeIndex] = useState(false)
  const [autoDeduplicate, setAutoDeduplicate] = useState(true)
  const [outputFormat, setOutputFormat] = useState<ExtendedOutputFormat>('lines')
  const [outputTemplate, setOutputTemplate] = useState(DEFAULT_TEMPLATE)
  const [generationSourceScope, setGenerationSourceScope] = useState<GenerationSourceScope | null>(null)
  const [smartViews, setSmartViews] = useState<SmartView[]>([])
  const isSmartViewSource = generationSourceScope?.kind === 'smartView'
  const useMixedGroups = generationSourceScope !== null && generationSourceScope.kind !== 'group'
  const [groupRatios, setGroupRatios] = useState<Record<number, number>>({})
  const {
    groupQuotas,
    randomTagFilter,
    randomTypeFilter,
    randomTagQuotaText,
    randomTypeQuotaText,
    randomCustomFieldFilterText,
    randomCustomFieldQuotaText,
    recentHistoryExcludeCount,
    setGroupQuotas,
    setRandomTagFilter,
    setRandomTypeFilter,
    setRandomTagQuotaText,
    setRandomTypeQuotaText,
    setRandomCustomFieldFilterText,
    setRandomCustomFieldQuotaText,
    setRecentHistoryExcludeCount,
  } = useAdvancedRandomState()
  const [selectedMixedGroupIds, setSelectedMixedGroupIds] = useState<Set<number>>(() => new Set())
  const [randomSeed, setRandomSeed] = useState('')
  const [randomWeightMode, setRandomWeightMode] = useState<RandomWeightMode>('item')
  const [randomFairnessMode, setRandomFairnessMode] = useState<RandomFairnessMode>('off')
  const [randomCooldownRounds, setRandomCooldownRounds] = useState(1)
  const [randomRecentPenalty, setRandomRecentPenalty] = useState(0.5)
  const [randomPityAfterMisses, setRandomPityAfterMisses] = useState(8)
  const [randomLongMissedBoost, setRandomLongMissedBoost] = useState(0.2)
  const [randomMaxBoost, setRandomMaxBoost] = useState(3)
  const [excludePreviousResult, setExcludePreviousResult] = useState(false)
  const [randomExcludeScope, setRandomExcludeScope] = useState<RandomExcludeScope>('itemId')
  const [randomStatsRows, setRandomStatsRows] = useState<RandomStatsRow[]>([])
  const [randomStatsLoading, setRandomStatsLoading] = useState(false)
  const [randomSimulationRows, setRandomSimulationRows] = useState<RandomSimulationRow[]>([])
  const [randomSimulationRunning, setRandomSimulationRunning] = useState(false)
  const [lastGeneratedItemIds, setLastGeneratedItemIds] = useState<Set<number>>(() => new Set())
  const [lastGeneratedUniqueKeys, setLastGeneratedUniqueKeys] = useState<Set<string>>(() => new Set())
  const {
    resultRows,
    resultEditMode,
    resultSetName,
    resultText,
    resultCount,
    resultDisplayFormat,
    resultDisplayIncludeIndex,
    resultMediaPayload,
    resultMediaAssets,
    resultRuleSnapshot,
    resultMediaVisibleLimit,
    resultSource,
    resultDensity,
    resultDisplayMode,
    setResultRows,
    setResultEditMode,
    setResultSetName,
    setResultText,
    setResultCount,
    setResultDisplayFormat,
    setResultDisplayIncludeIndex,
    setResultMediaPayload,
    setResultMediaAssets,
    setResultRuleSnapshot,
    setResultMediaVisibleLimit,
    setResultSource,
    setResultDensity,
    setResultDisplayMode,
  } = useResultDraftState()
  const [displayDiagnosticsVisible, setDisplayDiagnosticsVisible] = useState(() =>
    readStoredBoolean(DISPLAY_DIAGNOSTICS_KEY, false),
  )
  const activeWorkspaceModuleRef = useRef<WorkspaceModule>(readStoredWorkspaceModule())
  const [activeWorkspaceModule, setActiveWorkspaceModule] = useState<WorkspaceModule>(() => activeWorkspaceModuleRef.current)
  const [isResultFullscreen, setIsResultFullscreen] = useState(false)
  const [notice, setNotice] = useState('')
  const feedback = useFeedbackSystem()
  const recordSystemFeedbackNotice = feedback.recordSystemNotice
  const [feedbackCenterOpen, setFeedbackCenterOpen] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('feedback') === '1',
  )
  const [generationIntent, setGenerationIntent] = useState('decide')
  const [generationGoal, setGenerationGoal] = useState('')
  const [activeGenerationFeedbackLoopId, setActiveGenerationFeedbackLoopId] = useState<string | null>(null)
  const [mysqlSettingsOpen, setMysqlSettingsOpen] = useState(false)
  // 中文注释：镜像设置对话框当前页签；背景库并入「个性化」后，数据加载与弹层守卫依赖它。
  const [settingsPanelLevel, setSettingsPanelLevel] = useState<SystemSettingsLevel>('basic')
  // 中文注释：导入任务降级为素材库工具栏动词后，任务面板以 Sheet 呈现。
  const [importTasksSheetOpen, setImportTasksSheetOpen] = useState(false)
  const background = useBackgroundLibrary({
    personalizationActive: mysqlSettingsOpen && settingsPanelLevel === 'personalization',
    groupName: data?.groups.find((group) => group.id === selectedGroupId)?.name,
    isResultFullscreen,
    onNotice: setNotice,
    requestConfirm,
    resultCount,
    resultHistoryId: resultSource?.historyId ?? undefined,
    resultMediaAssets,
    resultMediaPayload,
    resultSourceLabel: resultSource?.label,
    resultText,
    statusOk: data?.status.ok ?? false,
  })
  const backgroundLibraryTriggerRef = background.libraryTriggerRef
  const setBackgroundDetailAsset = background.setDetailAsset
  const setBackgroundLibraryOpen = background.setLibraryOpen
  const backgroundAssetTotalCount = background.totalCount
  const [expandedResultKeys, setExpandedResultKeys] = useState<Set<string>>(() => new Set())
  const [topbarMoreOpen, setTopbarMoreOpen] = useState(false)
  // 中文注释：视口宽度桶（默认档位 0/1440/1680），仅在跨越断点时更新，避免 resize 逐像素重渲染。
  const viewportWidthBucket = useViewportWidth()
  const materialListViewportBucket = useViewportWidth(1440, MATERIAL_LIST_VIEWPORT_BREAKPOINTS)
  const materialVirtualRowHeight = materialListViewportBucket >= MATERIAL_LIST_VIEWPORT_BREAKPOINTS[0]
    ? MATERIAL_VIRTUAL_ROW_HEIGHT
    : MATERIAL_VIRTUAL_MOBILE_ROW_HEIGHT
  const [systemSettingsInitialLevel, setSystemSettingsInitialLevel] = useState<SystemSettingsLevel>('basic')
  const [commandPaletteOpen, setCommandPaletteOpen] = useReducer((open: boolean, next?: boolean) => next ?? !open, false)
  const [widgetPreviewOpen, setWidgetPreviewOpen] = useState(false)
  const [conflictCenterOpen, setConflictCenterOpen] = useState(false)
  const [systemTagSearchTerm, setSystemTagSearchTerm] = useState('')
  const [openApiToken, setOpenApiToken] = useState(() => savedAccessToken())
  const [openBookmarkToken, setOpenBookmarkToken] = useState('')
  const [openCapabilitySettings, setOpenCapabilitySettings] = useState<OpenCapabilitySettings>(defaultOpenCapabilitySettings)
  const [materialLibraryDialogOpen, setMaterialLibraryDialogOpen] = useState(false)
  const [historySearchTerm, setHistorySearchTerm] = useState('')
  const [historySearchQuery, setHistorySearchQuery] = useState('')
  const [historyGroupFilter, setHistoryGroupFilter] = useState('current')
  const [historyDateFilter, setHistoryDateFilter] = useState('')
  const [historyFavoriteOnly, setHistoryFavoriteOnly] = useState(false)
  const [historySortMode, setHistorySortMode] = useState<HistorySortMode>('newest')
  const [historyPageLoading, setHistoryPageLoading] = useState(false)
  const [historyReloadKey, setHistoryReloadKey] = useState(0)
  const [favoriteHistoryIds, setFavoriteHistoryIds] = useState<Set<number>>(() =>
    readStoredNumberSet(HISTORY_FAVORITES_KEY),
  )
  const [mobileView, setMobileView] = useState<MobileView>(() => mobileViewForWorkspace(activeWorkspaceModule))
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null)
  const [presetName, setPresetName] = useState('')
  const [memoryTimeline, setMemoryTimeline] = useState<MemoryReview[]>([])
  const [memoryTimelineTitle, setMemoryTimelineTitle] = useState('')
  const [memoryActionNotice, setMemoryActionNotice] = useState('')
  const [memoryCardManager, setMemoryCardManager] = useState<{
    historyId: number
    candidates: MemoryCardCandidate[]
  } | null>(null)
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreviewState | null>(null)
  const [importSessions, setImportSessions] = useState<ImportTaskSession[]>([])
  const [importTaskSearch, setImportTaskSearch] = useState('')
  const [importReportSession, setImportReportSession] = useState<ImportTaskSession | null>(null)
  const [importReportFilter, setImportReportFilter] = useState<ImportReportFilter>('all')
  const [importReportSearch, setImportReportSearch] = useState('')
  const [importCleanupScope, setImportCleanupScope] = useState<ImportCleanupScope>('finished')
  const [activeMemoryReview, setActiveMemoryReview] = useState<MemoryReview | null>(null)
  const [memoryReviewDetail, setMemoryReviewDetail] = useState<MemoryCardDetail | null>(null)
  const [memoryAnswerVisible, setMemoryAnswerVisible] = useState(false)
  const [memoryConfidence, setMemoryConfidence] = useState<LearningConfidence | ''>('')
  const [activeLearningFeedbackLoopId, setActiveLearningFeedbackLoopId] = useState<string | null>(null)
  const [memoryStudyError, setMemoryStudyError] = useState('')
  const [memoryNoteDraft, setMemoryNoteDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialogContentKey, refreshDialogContentKey] = useReducer((key: number) => key + 1, 0)
  const dialogStateKey = [
    activeMemoryReview ? `memory:${activeMemoryReview.id}` : '',
    memoryCardManager ? `memory-cards:${memoryCardManager.historyId}` : '',
    commandPaletteOpen ? 'command' : '',
    conflictCenterOpen ? 'sync-conflicts' : '',
    complexEditorItem ? `editor:${complexEditorItem.id}` : '',
    confirmAction ? `confirm:${confirmAction.title}` : '',
    documentImportOpen ? 'document-import' : '',
    feedbackCenterOpen ? 'feedback-center' : '',
    imageViewer ? `image:${imageViewer.index}` : '',
    importPreview ? `import-preview:${importPreview.fileName}` : '',
    importReportSession ? `import-report:${importReportSession.id}` : '',
    importTasksSheetOpen ? 'import-tasks' : '',
    background.detailAsset ? `background:${background.detailAsset.id}` : '',
    background.libraryOpen ? 'background-library' : '',
    isResultFullscreen ? 'fullscreen-result' : '',
    materialDetailViewer ? `material:${materialDetailViewer.item.id}` : '',
    materialLibraryDialogOpen ? 'material-library' : '',
    mysqlSettingsOpen ? 'settings' : '',
    memoryTimeline.length ? `memory-timeline:${memoryTimeline.length}` : '',
    pendingBatchDeleteIds.length ? `batch-delete:${pendingBatchDeleteIds.length}` : '',
    pendingClearGroup ? `clear:${pendingClearGroup.id}` : '',
    pendingDeleteGroup ? `delete:${pendingDeleteGroup.id}` : '',
    quoteManagerOpen ? 'quote-manager' : '',
    smartSeparatorPreview ? `separator:${smartSeparatorPreview.result.blockCount}` : '',
  ].filter(Boolean).join('|')
  const dialogA11yRefreshKey = useDelayedRefreshKey(dialogStateKey)
  const bulkTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexTextAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexEditorTextAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexImageInputRef = useRef<HTMLInputElement | null>(null)
  const complexEditorImageInputRef = useRef<HTMLInputElement | null>(null)
  const quoteInputRef = useRef<HTMLTextAreaElement | null>(null)
  const systemSettingsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const globalSearchInputRef = useRef<HTMLInputElement | null>(null)
  const workspaceScrollRef = useRef<HTMLElement | null>(null)
  const loadedMaterialQueryKeyRef = useRef('')
  const loadedHistoryQueryKeyRef = useRef('')
  const offlinePendingRef = useRef(0)
  const dataLoadRequestRef = useRef(0)
  const saveCancelRequestedRef = useRef(false)
  const confirmActionResolveRef = useRef<((confirmed: boolean) => void) | null>(null)
  const confirmDialogKeyboardRef = useRef({
    confirm: () => {},
    cancel: () => {},
  })
  const complexDraftGroupRef = useRef<number | null>(null)
  const bulkInputGroupRef = useRef<number | null>(null)
  const bulkInputReloadGroupRef = useRef<number | null>(null)
  const bulkInputSnapshotRef = useRef(SAMPLE_TEXT)
  const applyHistoryDetailRef = useRef<(
    entry: GenerationHistory,
    detail: HistoryResultDetail,
    fullscreen?: boolean,
  ) => void>(applyHistoryDetail)
  const accessBackend = useAccessBackend()
  const appBackend = useAppBackend()
  const configTemplateBackend = useConfigTemplateBackend()
  const displayBackend = useDisplayBackend()
  const fileBackend = useFileBackend()
  const generationBackend = useGenerationBackend()
  const historyBackend = useHistoryBackend()
  const importBackend = useImportBackend()
  const materialBackend = useMaterialBackend()
  const memoryBackend = useMemoryBackend()
  const opsBackend = useOpsBackend()
  const openCapabilitiesBackend = useOpenCapabilitiesBackend()
  const quoteBackend = useQuoteBackend()
  const randomSelectionBackend = useRandomSelectionBackend()
  const smartViewBackend = useSmartViewBackend()
  const tagBackend = useTagBackend()
  function updateActiveWorkspaceModule(module: WorkspaceModule) {
    activeWorkspaceModuleRef.current = module
    writeStoredWorkspaceModule(module)
    setActiveWorkspaceModule(module)
  }
  const autoLoadedHistoryGroupRef = useRef<number | null>(null)
  const currentImportSessionRef = useRef<ImportTaskSession | null>(null)
  const syncedCompletedImportRef = useRef<Set<string>>(new Set())
  const materialDetailCacheRef = useRef(new Map<string, MaterialDetail>())
  const materialDetailRequestRef = useRef<{ sequence: number; controller: AbortController | null }>({
    sequence: 0,
    controller: null,
  })
  const materialVersionRequestRef = useRef<{ sequence: number; controller: AbortController | null }>({
    sequence: 0,
    controller: null,
  })
  const materialDetailTriggerRef = useRef<HTMLElement | null>(null)
  const materialDetailDialogRef = useRef<HTMLDivElement | null>(null)
  const documentImportTriggerRef = useRef<HTMLElement | null>(null)
  const documentImportRestoreRef = useRef<HTMLElement | null>(null)
  const documentImportTriggerRegionRef = useRef<'inspector' | 'main' | null>(null)
  const materialLibraryTriggerRef = useRef<HTMLElement | null>(null)
  const inspectorTriggerRef = useRef<HTMLButtonElement | null>(null)
  const generationCancelRequestedRef = useRef(false)
  const generationAbortControllerRef = useRef<AbortController | null>(null)
  const invalidateMaterialDetailRequest = useCallback(() => {
    const current = materialDetailRequestRef.current
    current.controller?.abort()
    const sequence = current.sequence + 1
    materialDetailRequestRef.current = { sequence, controller: null }
    return sequence
  }, [])
  const invalidateMaterialVersionRequest = useCallback(() => {
    const current = materialVersionRequestRef.current
    current.controller?.abort()
    const sequence = current.sequence + 1
    materialVersionRequestRef.current = { sequence, controller: null }
    return sequence
  }, [])
  const browserMode = isBrowserRuntime()
  // 中文注释：只有 AccessGate 验证成功或确认存在离线快照后才会加载本组件，鉴权状态保持单一来源。
  const accessUnlocked = true
  const browserAddress = typeof window === 'undefined' ? '' : window.location.origin
  const themeMode = normalizeThemeMode(data?.settings.theme)
  useEffect(() => () => {
    materialDetailRequestRef.current.controller?.abort()
    materialVersionRequestRef.current.controller?.abort()
  }, [])
  const {
    inspectorModeFor,
    moveWorkspaceModulePreference,
    recentOpenEntries,
    rememberRecentOpen,
    resetWorkspaceModulePreference,
    resolvedThemeMode,
    toggleThemeMode,
    updateInspectorModePreference,
    updateThemeMode,
    workspaceModuleOrder,
  } = useExperiencePreferences({
    themeMode,
    onThemeModeChange: updateThemeModeSetting,
  })
  const inspectorMode = inspectorModeFor(activeWorkspaceModule)
  const inspectorVisible = inspectorMode === 'open' || (inspectorMode === 'auto' && viewportWidthBucket >= 1680)
  const inspectorUsesSheet = inspectorVisible && viewportWidthBucket < 1440

  const closeInspector = useCallback(() => {
    updateInspectorModePreference(activeWorkspaceModule, 'closed')
    window.requestAnimationFrame(() => inspectorTriggerRef.current?.focus())
  }, [activeWorkspaceModule, updateInspectorModePreference])

  const toggleInspector = useCallback(() => {
    updateInspectorModePreference(activeWorkspaceModule, inspectorVisible ? 'closed' : 'open')
  }, [activeWorkspaceModule, inspectorVisible, updateInspectorModePreference])

  useEffect(() => {
    if (viewportWidthBucket >= 781) return
    // 中文注释：移动端多个工作区复用同一个滚动容器；切换视图时回到顶部，避免搜索框等首屏入口被上一页滚动位置裁掉。
    const frame = window.requestAnimationFrame(() => workspaceScrollRef.current?.scrollTo({ left: 0, top: 0 }))
    return () => window.cancelAnimationFrame(frame)
  }, [mobileView, viewportWidthBucket])

  useInspectorKeyboardControls({
    closeInspector,
    inspectorUsesSheet,
    inspectorVisible,
    toggleInspector,
  })
  applyHistoryDetailRef.current = applyHistoryDetail

  confirmDialogKeyboardRef.current = {
    confirm: () => {
      if (confirmAction) void confirmRequestedAction()
      else if (pendingDeleteGroup) void confirmDeleteGroup()
      else if (pendingBatchDeleteIds.length) void confirmBatchDeleteItems()
      else if (pendingClearGroup) void confirmClearGroupItems()
    },
    cancel: () => {
      setPendingDeleteGroup(null)
      setPendingBatchDeleteIds([])
      setPendingClearGroup(null)
      cancelRequestedAction()
    },
  }
  const focusAfterStateUpdate = useFocusAfterStateUpdate()
  const closeMysqlSettingsDialog = useCallback(() => {
    setMysqlSettingsOpen(false)
    focusAfterStateUpdate(systemSettingsTriggerRef.current)
  }, [focusAfterStateUpdate])
  const openDocumentImport = useCallback((event?: ReactMouseEvent<HTMLElement>) => {
    documentImportTriggerRef.current = event?.currentTarget ?? (document.activeElement as HTMLElement | null)
    documentImportTriggerRegionRef.current = documentImportTriggerRef.current?.closest('.module-inspector')
      ? 'inspector'
      : documentImportTriggerRef.current?.closest('.workspace-module-page') ? 'main' : null
    setDocumentImportOpen(true)
  }, [setDocumentImportOpen])
  const resolveDocumentImportFocusTarget = useCallback(() => {
    const trigger = documentImportTriggerRef.current
    if (trigger?.isConnected && !trigger.matches(':disabled') && trigger.getClientRects().length) return trigger
    const triggerRegion = documentImportTriggerRegionRef.current === 'inspector'
      ? '.module-inspector [data-document-import-trigger]'
      : documentImportTriggerRegionRef.current === 'main'
        ? '.workspace-module-page [data-document-import-trigger]'
        : '.import-tasks-sheet [data-document-import-trigger]'
    const replacementTrigger = document.querySelector<HTMLElement>(`${triggerRegion}:not(:disabled)`)
    if (replacementTrigger?.getClientRects().length) return replacementTrigger
    return document.querySelector<HTMLElement>(
      '.import-tasks-sheet [data-document-import-trigger]:not(:disabled), .workspace-module-page .native-action-button.primary:not(:disabled), .workspace-module-page .generate-button:not(:disabled), [data-workspace-page-title], [data-workspace-module], [data-app-focus-root]',
    )
  }, [])
  const closeDocumentImport = useCallback(() => {
    documentImportRestoreRef.current = documentImportTriggerRef.current
    setDocumentImportOpen(false)
  }, [setDocumentImportOpen])
  useEffect(() => {
    if (documentImportOpen) return
    if (!documentImportRestoreRef.current && !documentImportTriggerRegionRef.current) return
    documentImportRestoreRef.current = null
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => focusAfterStateUpdate(resolveDocumentImportFocusTarget()))
    })
  }, [documentImportOpen, focusAfterStateUpdate, resolveDocumentImportFocusTarget])
  const resolveDialogRestoreFocusTarget = useCallback((root: HTMLElement) => {
    if (root.classList.contains('background-library-backdrop')) {
      const trigger = backgroundLibraryTriggerRef.current
      if (trigger?.isConnected && !trigger.matches(':disabled') && trigger.getClientRects().length) return trigger
      return document.querySelector<HTMLElement>('.background-workspace-page .native-action-button.primary:not(:disabled), [data-app-focus-root]')
    }
    if (root.classList.contains('material-library-dialog-overlay')) {
      const trigger = materialLibraryTriggerRef.current
      if (trigger?.isConnected && !trigger.matches(':disabled') && trigger.getClientRects().length) return trigger
      return document.querySelector<HTMLElement>('.material-library-page .native-action-button:not(:disabled), [data-app-focus-root]')
    }
    if (!root.classList.contains('document-import-overlay')) return undefined
    return resolveDocumentImportFocusTarget()
  }, [backgroundLibraryTriggerRef, resolveDocumentImportFocusTarget])
  const applyData = useCallback((next: AppData | null | undefined, loadRequestId?: number) => {
    // 增量写响应不再回传完整 AppData；其失效事件会通过统一订阅触发当前视图重载。
    if (!next) return false
    // 定时/联网刷新可能与切库或写操作交叠，只允许仍为最新的读取覆盖界面。
    if (loadRequestId !== undefined && loadRequestId !== dataLoadRequestRef.current) return false
    if (loadRequestId === undefined) dataLoadRequestRef.current += 1
    const groupChanged = bulkInputGroupRef.current !== next.activeGroupId
    const pagedMaterials = Boolean(next.materialPage)
    const shouldReloadBulkInput = bulkInputReloadGroupRef.current === next.activeGroupId
    const nextBulkInput = pagedMaterials && !shouldReloadBulkInput
      ? bulkInputSnapshotRef.current
      : materialsTextForGroup(next.items, next.activeGroupId)
    if (shouldReloadBulkInput) bulkInputReloadGroupRef.current = null
    bulkInputGroupRef.current = next.activeGroupId
    setBulkInput((current) => {
      // 打开素材库时以当前已载入的文字素材回显；常规刷新仍保留用户尚未保存的输入。
      if (pagedMaterials && !shouldReloadBulkInput) return current
      if (!shouldReloadBulkInput && !groupChanged && current !== bulkInputSnapshotRef.current && current !== SAMPLE_TEXT) {
        return current
      }
      bulkInputSnapshotRef.current = nextBulkInput
      return nextBulkInput
    })
    setData(next)
    setDbConfig(next.dbConfig)
    setAutoDeduplicate(next.settings.autoDeduplicate)
    setAllowRepeat(next.settings.defaultAllowRepeat)
    setIncludeIndex(next.settings.includeIndex)
    setOutputFormat(next.settings.defaultOutputFormat)
    setResultDisplayMode(next.settings.resultDisplayMode ?? 'auto')
    setResultDensity(next.settings.resultDensity ?? 'standard')
    setSelectedGroupId(next.activeGroupId)
    setGenerationSourceScope((current) => normalizeGenerationSourceScope(
      current ?? next.settings.generationSourceScope,
      next.groups,
      next.categories ?? [],
      next.activeGroupId,
    ))
    setSelectedItemIds(new Set())
    setMoveTargetGroupId(null)
    setMergeTargetGroupId(null)
    setMoveNewGroupName('')
    setGroupRatios((current) => {
      const nextRatios = { ...current }
      next.groups.forEach((group) => {
        nextRatios[group.id] ??= 1
      })
      return nextRatios
    })
    setGroupQuotas((current) => {
      const knownIds = new Set(next.groups.map((group) => group.id))
      return Object.fromEntries(
        Object.entries(current)
          .map(([groupId, count]) => [Number(groupId), Math.max(0, Math.floor(Number(count) || 0))] as const)
          .filter(([groupId, count]) => knownIds.has(groupId) && count > 0),
      )
    })
    setSelectedMixedGroupIds((current) => {
      const knownIds = new Set(next.groups.map((group) => group.id))
      const selected = new Set([...current].filter((id) => knownIds.has(id)))
      if (!current.size) {
        next.groups.forEach((group) => selected.add(group.id))
      }
      return selected
    })
    setSelectedQuoteGroupId((current) => {
      if (current && next.quoteGroups.some((group) => group.id === current)) {
        return current
      }
      return next.quoteGroups[0]?.id ?? null
    })
    loadedMaterialQueryKeyRef.current = defaultMaterialQueryKey(next.activeGroupId)
    loadedHistoryQueryKeyRef.current = defaultHistoryQueryKey(next.activeGroupId)
    setMaterialReloadKey((value) => value + 1)
    setHistoryReloadKey((value) => value + 1)
    return true
  }, [setGroupQuotas, setResultDensity, setResultDisplayMode, setSelectedQuoteGroupId, setMergeTargetGroupId, setMoveNewGroupName, setMoveTargetGroupId, setSelectedItemIds, setBulkInput])
  const saveSettingsInOrder = useLatestSaveQueue(appBackend.saveAppSettings, applyData)
  const loadDataForGroup = useCallback(async (groupId: number | null, requireExactGroup = false) => {
    const requestId = ++dataLoadRequestRef.current
    try {
      const next = await appBackend.loadAppData(groupId)
      return (!requireExactGroup || next.activeGroupId === groupId) && applyData(next, requestId)
    } catch (error) {
      if (requestId === dataLoadRequestRef.current) setNotice(errorMessage(error))
      return false
    }
  }, [appBackend, applyData])
  const { clearPwaPrompt, isOnline, pwaPrompt, setIsOnline } = useBrowserConnectivity({
    browserMode,
    loadDataForGroup,
    offlinePendingRef,
    selectedGroupId,
    setNotice,
  })
  const offlineEdits = useOfflineEditQueue({
    accessUnlocked,
    browserMode,
    clearUploadProgress: () => setUploadProgress(null),
    isOnline,
    loadDataForGroup,
    selectedGroupId,
    setBusy,
    setIsOnline,
    setNotice,
  })
  const offlineEditStats = offlineEdits.stats
  // 中文注释：ref 更新放进 effect，保持渲染阶段无副作用（并发渲染下 render 可能被丢弃重放）。
  useEffect(() => {
    offlinePendingRef.current = offlineEditStats.total
  }, [offlineEditStats.total])
  const loadInitialData = useCallback(
    () => appBackend.loadAppData(null, typeof navigator === 'undefined' || navigator.onLine !== false),
    [appBackend],
  )
  useServerEventsEnabled(accessUnlocked)
  const { libraryBootstrapError, bootstrapLibrary } = useLibraryBootstrap({
    accessUnlocked,
    hasData: Boolean(data),
    load: loadInitialData,
    applyData,
  })
  useEffect(() => {
    const timer = window.setTimeout(() => setMaterialSearchQuery(searchTerm), 250)
    return () => window.clearTimeout(timer)
  }, [searchTerm])
  useEffect(() => {
    const timer = window.setTimeout(() => setHistorySearchQuery(historySearchTerm), 250)
    return () => window.clearTimeout(timer)
  }, [historySearchTerm])
  useEffect(() => {
    const timer = window.setTimeout(() => setCustomFieldFilterQuery(customFieldFilterText), 250)
    return () => window.clearTimeout(timer)
  }, [customFieldFilterText])
  useEffect(() => {
    if (complexDraftGroupRef.current === selectedGroupId) return
    complexDraftGroupRef.current = selectedGroupId
    setComplexTitle('')
    setComplexText('')
    setComplexSourceArtifact(null)
    setComplexImages([])
    setComplexDrafts([])
    setExpandedComplexDraftIds(new Set())
    setIsDraggingImages(false)
    setComplexEditorItem(null)
    setCustomFieldFilterText('')
    setCustomFieldFilterQuery('')
    setCustomFieldSortKey('')
    setCustomFieldGroupBy('')
    setCustomFieldsDialogOpen(false)
  }, [selectedGroupId, setComplexEditorItem, setComplexDrafts, setComplexImages, setComplexSourceArtifact, setComplexText, setComplexTitle, setExpandedComplexDraftIds, setIsDraggingImages])
  const closeMaterialLibraryDialog = useCallback(() => {
    if (busy) return
    setMaterialLibraryDialogOpen(false)
    setSelectedItemIds(new Set())
    setEditingItemId(null)
    setMoveTargetGroupId(null)
    setBatchTagValue('')
    setMaterialInputMode('lines')
    setComplexTitle('')
    setComplexText('')
    setComplexSourceArtifact(null)
    setComplexImages([])
    setComplexDrafts([])
    setExpandedComplexDraftIds(new Set())
    setIsDraggingImages(false)
  }, [busy, setBatchTagValue, setComplexDrafts, setComplexImages, setComplexSourceArtifact, setComplexText, setComplexTitle, setExpandedComplexDraftIds, setIsDraggingImages, setMaterialInputMode, setMoveTargetGroupId, setSelectedItemIds])
  const closeTopDialog = useCallback((root: HTMLElement) => {
    if (root.classList.contains('sync-conflict-overlay')) {
      setConflictCenterOpen(false)
      return
    }
    if (root.querySelector('.command-palette-dialog')) {
      setCommandPaletteOpen(false)
      return
    }
    if (root.querySelector('.feedback-center-sheet')) {
      setFeedbackCenterOpen(false)
      return
    }
    if (root.classList.contains('import-tasks-sheet-overlay')) {
      setImportTasksSheetOpen(false)
      return
    }
    if (root.classList.contains('background-library-backdrop')) {
      setBackgroundLibraryOpen(false)
      return
    }
    if (root.classList.contains('background-detail-overlay')) {
      setBackgroundDetailAsset(null)
      return
    }
    if (root.classList.contains('document-import-overlay')) {
      closeDocumentImport()
      return
    }
    if (root.classList.contains('import-report-overlay')) {
      setImportReportSession(null)
      return
    }
    if (root.classList.contains('material-detail-overlay')) {
      const trigger = materialDetailTriggerRef.current
      invalidateMaterialDetailRequest()
      invalidateMaterialVersionRequest()
      setMaterialDetailViewer(null)
      setMaterialDetailExpandedKeys(new Set())
      dispatchMaterialDetailVersion({ type: 'reset' })
      materialDetailTriggerRef.current = null
      if (trigger?.isConnected) {
        window.requestAnimationFrame(() => trigger.focus({ preventScroll: true }))
      }
      return
    }
    if (root.classList.contains('material-library-dialog-overlay')) {
      closeMaterialLibraryDialog()
      return
    }
    if (root.classList.contains('material-editor-overlay')) {
      setComplexEditorItem(null)
      setComplexEditorAssets([])
      setComplexEditorNewImages([])
      setComplexEditorTitle('')
      setComplexEditorText('')
      setComplexEditorEnabled(true)
      setComplexEditorWeight(1)
      setComplexEditorLoading(false)
      setIsDraggingEditorImages(false)
      return
    }
    if (root.classList.contains('quote-manager-overlay')) {
      if (root.querySelector('.quote-item-row.editing')) {
        setEditingQuoteId(null)
        setEditingQuoteValue('')
        setEditingQuoteWeight(1)
        return
      }
      setQuoteManagerOpen(false)
      return
    }
    if (root.classList.contains('memory-study-overlay')) {
      setActiveMemoryReview(null)
      setMemoryReviewDetail(null)
      setMemoryAnswerVisible(false)
      setMemoryConfidence('')
      setActiveLearningFeedbackLoopId(null)
      setMemoryStudyError('')
      return
    }
    if (root.classList.contains('image-viewer-overlay')) {
      setImageViewer(null)
      return
    }
    if (root.classList.contains('result-fullscreen')) {
      setBackgroundLibraryOpen(false)
      setIsResultFullscreen(false)
      return
    }
    if (root.classList.contains('system-settings-overlay')) {
      closeMysqlSettingsDialog()
      return
    }
    if (!root.classList.contains('confirm-overlay')) return
    if (root.classList.contains('smart-separator-overlay')) {
      setSmartSeparatorPreview(null)
      return
    }
    if (root.querySelector('.import-preview-dialog')) {
      setImportPreview(null)
      return
    }
    if (root.querySelector('.memory-timeline-dialog')) {
      setMemoryTimeline([])
      setMemoryTimelineTitle('')
      return
    }
    if (root.querySelector('.memory-card-manager-dialog')) {
      setMemoryCardManager(null)
      return
    }
    if (confirmAction) {
      cancelRequestedAction()
      return
    }
    if (pendingDeleteGroup) {
      setPendingDeleteGroup(null)
      return
    }
    if (pendingBatchDeleteIds.length) {
      setPendingBatchDeleteIds([])
      return
    }
    if (pendingClearGroup) {
      setPendingClearGroup(null)
    }
  }, [
    closeDocumentImport,
    closeMaterialLibraryDialog,
    closeMysqlSettingsDialog,
    confirmAction,
    invalidateMaterialDetailRequest,
    invalidateMaterialVersionRequest,
    pendingBatchDeleteIds.length,
    pendingClearGroup,
    pendingDeleteGroup,
    setComplexEditorAssets,
    setComplexEditorEnabled,
    setComplexEditorItem,
    setComplexEditorLoading,
    setComplexEditorNewImages,
    setComplexEditorText,
    setComplexEditorTitle,
    setComplexEditorWeight,
    setEditingQuoteId,
    setEditingQuoteValue,
    setEditingQuoteWeight,
    setBackgroundDetailAsset,
    setBackgroundLibraryOpen,
    setIsDraggingEditorImages,
    setQuoteManagerOpen,
    setSmartSeparatorPreview,
  ])

  useDialogA11y({
    active: Boolean(dialogStateKey),
    activeKey: `${dialogStateKey}|${dialogA11yRefreshKey}|${dialogContentKey}`,
    onEscape: closeTopDialog,
    resolveRestoreFocusTarget: resolveDialogRestoreFocusTarget,
  })
  useEffect(() => {
    recordSystemFeedbackNotice(notice)
  }, [notice, recordSystemFeedbackNotice])
  useEffect(() => {
    if (!data?.status.ok || selectedGroupId === null || data.activeGroupId !== selectedGroupId) return
    if (autoLoadedHistoryGroupRef.current === selectedGroupId) return
    const latestHistory = data.history.find((entry) => entry.groupId === selectedGroupId)
    autoLoadedHistoryGroupRef.current = selectedGroupId
    if (!latestHistory) {
      let cancelled = false
      const timer = window.setTimeout(() => {
        if (cancelled) return
        setResultText('')
        setResultCount(0)
        setResultMediaPayload(null)
        setResultMediaAssets([])
        setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
        setResultSource(null)
        setActiveGenerationFeedbackLoopId(null)
      }, 0)
      return () => {
        cancelled = true
        window.clearTimeout(timer)
      }
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled || document.visibilityState === 'hidden') return
      historyBackend.loadHistoryDetail(latestHistory.id)
        .then((detail) => {
          if (cancelled) return
          applyHistoryDetailRef.current(latestHistory, detail)
          setResultSource({
            historyId: latestHistory.id,
            label: `当前素材库上次历史：${historySourceName(latestHistory)} · ${latestHistory.createdAt}`,
          })
        })
        .catch(() => {
          if (!cancelled) autoLoadedHistoryGroupRef.current = null
        })
    }, 1000)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    data?.activeGroupId,
    data?.history,
    data?.status.ok,
    historyBackend,
    selectedGroupId,
    setResultCount,
    setResultMediaAssets,
    setResultMediaPayload,
    setResultMediaVisibleLimit,
    setResultSource,
    setResultText,
  ])
  useEffect(() => {
    const summary = data?.memory.summary
    if (!summary?.shouldNotify || !summary.notificationDate || !summary.notificationText) return
    if (!data?.settings || !memoryReminderAllowedNow(data.settings)) return
    const notificationsEnabled = browserMode
      ? data.settings.memoryWebPushEnabled
      : data.settings.memoryDesktopNotificationsEnabled
    if (!notificationsEnabled) return
    if (readLocalStorageItem(MEMORY_NOTICE_KEY) === summary.notificationDate) return
    writeLocalStorageItem(MEMORY_NOTICE_KEY, summary.notificationDate)
    const timer = window.setTimeout(() => setNotice(summary.notificationText), 0)
    if (!browserMode) void showSystemNotification('蓍蔡复习提醒', summary.notificationText)
    return () => window.clearTimeout(timer)
  }, [browserMode, data?.memory.summary, data?.settings])
  useEffect(() => {
    if (!data?.status.ok) return
    void syncDesktopMemoryNotifications(data.settings, data.memory)
  }, [data?.memory, data?.settings, data?.status.ok])
  useEffect(() => {
    const openMemory = () => {
      activeWorkspaceModuleRef.current = 'memory'
      writeStoredWorkspaceModule('memory')
      setActiveWorkspaceModule('memory')
    }
    window.addEventListener(DESKTOP_OPEN_MEMORY_EVENT, openMemory)
    return () => window.removeEventListener(DESKTOP_OPEN_MEMORY_EVENT, openMemory)
  }, [])
  useEffect(() => {
    if (!mysqlSettingsOpen) return
    const timer = window.setTimeout(() => {
      loadOpsStatusFromBrowser<ServerOpsStatus>()
        .then(async (status) => {
          setOpsStatus(status)
          if (!data?.status.ok) return
          const [recycleEntries, operations] = await Promise.all([
            opsBackend.loadRecycleBin(160),
            opsBackend.loadOperationJournal(100),
          ])
          setRecycleBin(recycleEntries)
          setOperationJournal(operations)
        })
        .catch(() => undefined)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [data?.status.ok, mysqlSettingsOpen, opsBackend])
  useServerChangeRefresh({
    enabled: mysqlSettingsOpen && accessUnlocked && Boolean(data?.status.ok),
    fallbackMs: 0,
    onRefresh: () => Promise.all([
      loadOpsStatusFromBrowser<ServerOpsStatus>().then(setOpsStatus),
      opsBackend.loadRecycleBin(160).then(setRecycleBin),
      opsBackend.loadOperationJournal(100).then(setOperationJournal),
    ]).catch(() => undefined),
    resources: OPS_CHANGE_RESOURCES,
  })
  useEffect(() => {
    const hasConfirmDialog = Boolean(
      pendingDeleteGroup || pendingBatchDeleteIds.length || pendingClearGroup || confirmAction,
    )
    if (!hasConfirmDialog) return
    const handleConfirmKeyDown = (event: KeyboardEvent) => {
      if (busy || event.isComposing || event.repeat) return
      if (event.key === 'Escape') {
        event.preventDefault()
        confirmDialogKeyboardRef.current.cancel()
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        confirmDialogKeyboardRef.current.confirm()
      }
    }

    window.addEventListener('keydown', handleConfirmKeyDown)
    return () => window.removeEventListener('keydown', handleConfirmKeyDown)
  }, [
    busy,
    confirmAction,
    pendingBatchDeleteIds.length,
    pendingClearGroup,
    pendingDeleteGroup,
  ])
  async function runAction(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
      return true
    } catch (error) {
      setNotice(errorMessage(error))
      return false
    } finally {
      setUploadProgress(null)
      setBusy(false)
    }
  }
  function applyOfflineDataUpdate(update: (current: AppData) => AppData) {
    setData((current) => {
      if (!current) return current
      const next = update(current)
      if (browserMode) scheduleOfflineAppDataSnapshot(next)
      return next
    })
  }
  function patchOfflineMaterialItem(id: number, patch: Partial<MaterialItem>) {
    applyOfflineDataUpdate((current) => ({
      ...current,
      items: current.items.map((item) => item.id === id ? { ...item, ...patch } : item),
    }))
    setMaterialDetailViewer((current) => {
      if (!current || current.item.id !== id) return current
      return { ...current, item: { ...current.item, ...patch } }
    })
  }
  function patchOfflineQuoteItem(id: number, patch: Partial<QuoteItem>) {
    applyOfflineDataUpdate((current) => ({
      ...current,
      quoteItems: current.quoteItems.map((item) => item.id === id ? { ...item, ...patch } : item),
    }))
  }
  function patchOfflineHistoryEntry(id: number, favorite: boolean) {
    applyOfflineDataUpdate((current) => ({
      ...current,
      history: current.history.map((entry) => entry.id === id ? { ...entry, favorite } : entry),
    }))
  }
  function cancelCurrentSave() {
    saveCancelRequestedRef.current = true
    setNotice('正在取消保存，当前文件或批次处理完成后会停止')
  }
  function requestConfirm(action: ConfirmAction) {
    confirmActionResolveRef.current?.(false)
    setConfirmAction(action)
    return new Promise<boolean>((resolve) => {
      confirmActionResolveRef.current = resolve
    })
  }
  function openImageViewer(images: PreviewImage[], index: number) {
    const nextViewer = createImageViewerState(images, index)
    if (nextViewer) setImageViewer(nextViewer)
  }
  async function confirmRequestedAction() {
    const action = confirmAction
    if (!action) return
    let confirmed = false
    try {
      confirmed = (await action.onConfirm()) !== false
      if (confirmed && action.danger) performSensoryFeedback('warning')
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setConfirmAction(null)
      confirmActionResolveRef.current?.(confirmed)
      confirmActionResolveRef.current = null
    }
  }
  function cancelRequestedAction() {
    setConfirmAction(null)
    confirmActionResolveRef.current?.(false)
    confirmActionResolveRef.current = null
  }

  const selectedGroup = useMemo(
    () => data?.groups.find((group) => group.id === selectedGroupId) ?? null,
    [data?.groups, selectedGroupId],
  )

  const activeGroupDisplayConfig = useMemo(
    () =>
      selectedGroup
        ? groupDisplayConfigDraft?.groupId === selectedGroup.id
          ? editableDisplayConfig(groupDisplayConfigDraft.config)
          : editableDisplayConfig(selectedGroup.displayConfig)
        : null,
    [groupDisplayConfigDraft, selectedGroup],
  )
  const activeResultDisplayConfig = activeGroupDisplayConfig ?? selectedGroup?.displayConfig ?? null
  const effectiveDisplayDiagnosticsVisible =
    displayDiagnosticsVisible || Boolean(activeResultDisplayConfig?.featureFlags?.diagnostics)
  const activeDisplayConfigIssues = useMemo(
    () => activeGroupDisplayConfig ? validateDisplayConfigDraft(activeGroupDisplayConfig) : [],
    [activeGroupDisplayConfig],
  )
  function updateGroupDisplayConfigDraft(
    updater: (config: MaterialGroupDisplayConfig) => MaterialGroupDisplayConfig,
  ) {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    setGroupDisplayConfigDraft({
      groupId: selectedGroup.id,
      config: editableDisplayConfig(updater(activeGroupDisplayConfig)),
    })
  }
  function applySelectedDisplayPreset() {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    const presetId = activeGroupDisplayConfig.presetId ?? 'default'
    const preset = DISPLAY_PRESETS.find((item) => item.id === presetId) ?? DISPLAY_PRESETS[0]
    setGroupDisplayConfigDraft({
      groupId: selectedGroup.id,
      config: editableDisplayConfig({
        ...preset.config,
        presetId,
      }),
    })
  }
  const groupDisplayConfigs = useMemo(() => {
    const configs = new Map((data?.groups ?? []).map((group) => [group.id, normalizeDisplayConfig(group.displayConfig)]))
    if (selectedGroup && activeGroupDisplayConfig) {
      configs.set(selectedGroup.id, normalizeDisplayConfig(activeGroupDisplayConfig))
    }
    return configs
  }, [activeGroupDisplayConfig, data?.groups, selectedGroup])
  const materialDetailPayload = useMemo(
    () => materialDetailViewer ? materialPayloadFromItem(materialDetailViewer.item, materialDetailViewer.assets) : null,
    [materialDetailViewer],
  )
  useDialogAutofocus(Boolean(materialDetailViewer), materialDetailDialogRef)
  const materialQueryPayload = useMemo<MaterialQueryPayload>(() => {
    const [sortFieldId, sortDirection] = customFieldSortKey.split(':')
    return {
      groupId: selectedGroupId,
      searchTerm: materialSearchQuery,
      statusFilter: materialStatusFilter,
      typeFilter: materialTypeFilter,
      weightFilter: materialWeightFilter,
      tagFilter: materialTagFilter,
      sourceFilter: materialSourceFilter,
      sortMode: materialSortMode,
      customFieldFilters: parseCustomFieldFilterText(customFieldFilterQuery, selectedGroup?.fieldSchema),
      customFieldSort: findCustomField(selectedGroup?.fieldSchema, sortFieldId)
        ? { fieldId: sortFieldId, direction: sortDirection === 'desc' ? 'desc' : 'asc' }
        : null,
      customFieldGroupBy: findCustomField(selectedGroup?.fieldSchema, customFieldGroupBy)?.id ?? '',
      limit: MATERIAL_PAGE_SIZE,
      offset: 0,
    }
  }, [
    customFieldFilterQuery,
    customFieldGroupBy,
    customFieldSortKey,
    materialSortMode,
    materialStatusFilter,
    materialTagFilter,
    materialTypeFilter,
    materialWeightFilter,
    materialSourceFilter,
    materialSearchQuery,
    selectedGroup?.fieldSchema,
    selectedGroupId,
  ])
  const historyQueryPayload = useMemo<HistoryQueryPayload>(() => ({
    groupId: selectedGroupId,
    selectedGroupId,
    groupFilter: historyGroupFilter,
    searchTerm: historySearchQuery,
    date: historyDateFilter,
    favoriteOnly: historyFavoriteOnly,
    sortMode: historySortMode,
    limit: HISTORY_PAGE_SIZE,
    offset: 0,
  }), [
    historyDateFilter,
    historyFavoriteOnly,
    historyGroupFilter,
    historySearchQuery,
    historySortMode,
    selectedGroupId,
  ])
  const { applyRandomStats, loadAppResource, loadRandomStats } = useAppDataResourceSync({
    browserMode, enabled: accessUnlocked && Boolean(data?.status.ok), historyQueryPayload, materialQueryPayload, selectedGroupId,
    loaders: { loadAppResources: appBackend.loadAppResources, loadFullAppData: () => loadDataForGroup(selectedGroupId), loadRandomStats: () => generationBackend.loadRandomStats(selectedGroupId), loadSmartViews: () => smartViewBackend.listSmartViews() },
    refs: { bulkInputGroup: bulkInputGroupRef, bulkInputReloadGroup: bulkInputReloadGroupRef, bulkInputSnapshot: bulkInputSnapshotRef, dataLoadRequest: dataLoadRequestRef,
      setBulkInputGroup: (value) => { bulkInputGroupRef.current = value }, setBulkInputReloadGroup: (value) => { bulkInputReloadGroupRef.current = value }, setBulkInputSnapshot: (value) => { bulkInputSnapshotRef.current = value },
      setLoadedHistoryQueryKey: (value) => { loadedHistoryQueryKeyRef.current = value }, setLoadedMaterialQueryKey: (value) => { loadedMaterialQueryKeyRef.current = value } },
    setters: { setAllowRepeat, setAutoDeduplicate, setBulkInput, setData, setGenerationSourceScope, setGroupQuotas, setGroupRatios, setIncludeIndex, setNotice, setOutputFormat, setRandomStatsLoading, setRandomStatsRows, setResultDensity, setResultDisplayMode, setSelectedGroupId, setSelectedItemIds, setSelectedMixedGroupIds, setSelectedQuoteGroupId, setSmartViews },
  })
  const deferredResources = data?.deferredResources
  useEffect(() => {
    if (!data?.status.ok || !isOnline || !deferredResources?.length) return
    const requestId = dataLoadRequestRef.current
    let cancelled = false
    let retryTimer = 0
    let retryCount = 0
    const controller = new AbortController()
    const loadDeferredResources = () => {
      void appBackend.loadAppResources({
        resources: deferredResources,
        versions: {},
        groupId: data.activeGroupId,
        includeMaterialPage: false,
        historyQuery: historyQueryPayload,
      }, { signal: controller.signal }).then((response) => {
        if (cancelled || requestId !== dataLoadRequestRef.current) return
        const { history, memory, quotes, tags } = response.resources
        setData((current) => {
          if (!current || requestId !== dataLoadRequestRef.current || !current.deferredResources?.length) return current
          const next = {
            ...current,
            ...history,
            ...memory,
            ...quotes,
            ...tags,
            deferredResources: undefined,
          }
          if (browserMode) scheduleOfflineAppDataSnapshot(next)
          return next
        })
        if (history) loadedHistoryQueryKeyRef.current = historyQueryKey(historyQueryPayload)
        if (quotes) {
          setSelectedQuoteGroupId((current) => current && quotes.quoteGroups.some((group) => group.id === current)
            ? current
            : quotes.quoteGroups[0]?.id ?? null)
        }
      }).catch((error) => {
        if (cancelled || requestId !== dataLoadRequestRef.current || isBackendAbortError(error)) return
        retryCount += 1
        if (retryCount === 1) setNotice(`${errorMessage(error)}，正在重试延迟资源`)
        retryTimer = window.setTimeout(loadDeferredResources, Math.min(30_000, 2_000 * 2 ** (retryCount - 1)))
      })
    }
    loadDeferredResources()
    return () => {
      cancelled = true
      window.clearTimeout(retryTimer)
      controller.abort()
    }
  }, [
    appBackend,
    browserMode,
    data?.activeGroupId,
    data?.status.ok,
    deferredResources,
    historyQueryPayload,
    isOnline,
    setSelectedQuoteGroupId,
  ])
  const selectedHistory = useMemo(() => {
    if (data?.historyPage) return data.history
    const date = historyDateFilter.trim()
    const entries = data?.history ?? []
    return entries
      .filter((entry) => {
        if (historyGroupFilter === 'current' && entry.groupId !== selectedGroupId) return false
        if (historyGroupFilter === 'mixed' && !entry.sourceLabel) return false
        if (historyGroupFilter.startsWith('group:')) {
          const groupId = Number(historyGroupFilter.slice(6))
          if (entry.groupId !== groupId) return false
        }
        if (historyFavoriteOnly && !historyFavorite(entry, favoriteHistoryIds)) return false
        if (date && !entry.createdAt.startsWith(date)) return false
        return true
      })
      .sort((left, right) => {
        const favoriteDelta =
          Number(historyFavorite(right, favoriteHistoryIds)) -
          Number(historyFavorite(left, favoriteHistoryIds))
        if (favoriteDelta) return favoriteDelta
        if (historySortMode === 'oldest') return timeValue(left.createdAt) - timeValue(right.createdAt)
        if (historySortMode === 'count_desc') return right.countRequested - left.countRequested
        if (historySortMode === 'length_desc') return right.resultLength - left.resultLength
        return timeValue(right.createdAt) - timeValue(left.createdAt)
      })
  }, [
    data?.history,
    data?.historyPage,
    favoriteHistoryIds,
    historyDateFilter,
    historyFavoriteOnly,
    historyGroupFilter,
    historySortMode,
    selectedGroupId,
  ])
  const currentItems = useMemo(() => {
    if (!data || selectedGroupId === null) return []
    return data.items.filter((item) => item.groupId === selectedGroupId)
  }, [data, selectedGroupId])

  const materialTagOptions = useMemo(
    () => data?.tagStats?.length
      ? uniqueTags(data.tagStats.filter((tag) => tag.materialCount > 0).map((tag) => tag.name))
      : uniqueTags(currentItems.flatMap(materialTags)),
    [currentItems, data?.tagStats],
  )

  const materialSourceOptions = useMemo(
    () => uniqueTags(currentItems.map(materialSourceLabel).filter(Boolean)),
    [currentItems],
  )
  const filteredItems = useMemo(() => {
    if (data?.materialPage) return currentItems
    const keyword = searchTerm.trim().toLowerCase()
    return currentItems
      .filter((item) => {
        if (materialStatusFilter === 'enabled' && !item.enabled) return false
        if (materialStatusFilter === 'disabled' && item.enabled) return false
        if (!matchesMaterialType(item, materialTypeFilter)) return false
        if (!matchesWeight(item.weight, materialWeightFilter)) return false
        const tags = materialTags(item)
        if (materialTagFilter && !tags.includes(materialTagFilter)) return false
        if (materialSourceFilter && !materialSourceLabel(item).toLowerCase().includes(materialSourceFilter.toLowerCase())) return false
        if (!keyword) return true
        return (
          item.value.toLowerCase().includes(keyword) ||
          item.title?.toLowerCase().includes(keyword) ||
          materialSourceSearchText(item).toLowerCase().includes(keyword) ||
          materialTypeLabel(item).toLowerCase().includes(keyword) ||
          tags.some((tag) => tag.includes(keyword.replace(/^#/, '')))
        )
      })
      .sort((left, right) => {
        if (materialSortMode === 'created_desc') return timeValue(right.createdAt) - timeValue(left.createdAt)
        if (materialSortMode === 'weight_desc') return normalizedWeight(right.weight) - normalizedWeight(left.weight)
        if (materialSortMode === 'weight_asc') return normalizedWeight(left.weight) - normalizedWeight(right.weight)
        if (materialSortMode === 'type_asc') return materialTypeLabel(left).localeCompare(materialTypeLabel(right), 'zh-Hans-CN')
        return timeValue(right.updatedAt) - timeValue(left.updatedAt)
      })
  }, [
    currentItems,
    data?.materialPage,
    materialSortMode,
    materialStatusFilter,
    materialTagFilter,
    materialTypeFilter,
    materialWeightFilter,
    materialSourceFilter,
    searchTerm,
  ])

  const enabledItems = useMemo(
    () => currentItems.filter((item) => item.enabled),
    [currentItems],
  )
  const {
    activeMixedGroupIds,
    availableUniqueValueCount,
    effectiveSelectedMixedGroupIds,
    generationWeightMode,
    randomBaseFilters,
    randomFairnessRule,
    randomPoolRisk,
    randomQuotaRules,
    randomQuotaSummary,
  } = useRandomGenerationRules({
    allowRepeat,
    data,
    enabledItems,
    excludePreviousResult,
    generationCount,
    generationSourceScope,
    groupQuotas,
    groupRatios,
    lastGeneratedItemIds,
    lastGeneratedUniqueKeys,
    randomCooldownRounds,
    randomCustomFieldFilterText,
    randomCustomFieldQuotaText,
    randomExcludeScope,
    randomFairnessMode,
    randomLongMissedBoost,
    randomMaxBoost,
    randomPityAfterMisses,
    randomRecentPenalty,
    randomTagFilter,
    randomTagQuotaText,
    randomTypeFilter,
    randomTypeQuotaText,
    randomWeightMode,
    recentHistoryExcludeCount,
    selectedGroupFieldSchema: selectedGroup?.fieldSchema,
    selectedMixedGroupIds,
    smartViews,
  })
  const materialTotalCount = data?.materialPage?.total ?? selectedGroup?.itemCount ?? currentItems.length
  const materialLibraryGroups = useMemo(() => data?.groups ?? [], [data?.groups])
  const resolvedRecentOpenEntries = useMemo(
    () => resolveRecentOpenEntries(recentOpenEntries, materialLibraryGroups),
    [materialLibraryGroups, recentOpenEntries],
  )
  const libraryMaterialTotalCount = materialLibraryGroups.reduce((total, group) => total + group.itemCount, 0)
  const materialLoadedCount = data?.materialPage ? currentItems.length : filteredItems.length
  const selectedGroupEnabledCount = selectedGroup?.enabledCount ?? enabledItems.length
  const canGenerateFromCurrentGroup = selectedGroupEnabledCount > 0
  const generationSourceLabel = generationSourceName(
    generationSourceScope, materialLibraryGroups, data?.categories ?? [], activeMixedGroupIds.length, smartViews,
  )
  const randomCandidateSummary = isSmartViewSource
    ? `${generationSourceLabel} · ${smartViews.find((view) => view.id === generationSourceScope.smartViewId)?.itemCount ?? 0} 条动态素材`
    : useMixedGroups
    ? `${generationSourceLabel} · ${activeMixedGroupIds.reduce((total, groupId) => total + (data?.groups.find((group) => group.id === groupId)?.enabledCount ?? 0), 0)} 条可用素材`
    : data?.materialPage
      ? `可用素材 ${selectedGroupEnabledCount} 条，已载入 ${materialLoadedCount} 条`
      : `可用素材 ${enabledItems.length} 条，去重后 ${availableUniqueValueCount} 条`

  const selectedPreset = useMemo(
    () => data?.presets.find((preset) => preset.id === selectedPresetId) ?? null,
    [data?.presets, selectedPresetId],
  )

  const {
    currentQuote,
    enabledQuoteItems,
    quoteItemsForGroup,
    selectedQuoteGroup,
  } = useQuoteWorkspaceData({
    data,
    currentQuoteId,
    selectedQuoteGroupId,
  })
  const {
    changeFixedQuote,
    changeMode: changeQuoteSpotlightMode,
    refresh: refreshQuote,
    selectGroup: selectQuoteGroup,
    updatePreference: updateQuoteSpotlightPreference,
  } = useQuoteSpotlightController({
    currentQuote,
    currentQuoteId,
    appSettings: data?.settings ?? null,
    enabledQuoteItems,
    onNotice: setNotice,
    pickQuote: quoteBackend.pickSpotlightQuote,
    preference: quoteSpotlightPreference,
    savePreference: quoteBackend.saveSpotlightPreference,
    selectedGroupId: selectedQuoteGroupId,
    setAppData: setData,
    setCurrentQuoteId,
    setPreference: setQuoteSpotlightPreference,
    setSelectedGroupId: setSelectedQuoteGroupId,
  })
  const {
    addQuotes,
    copyCurrentQuote,
    createQuoteGroup,
    exportQuoteGroup,
    importQuotes,
    recordCurrentQuoteClick,
    renameQuoteGroup,
    requestDeleteQuoteGroup,
    requestDeleteQuoteItem,
    saveEditingQuote,
    startEditQuote,
    updateQuoteItem,
  } = useQuoteWorkspaceActions({
    applyData,
    backend: quoteBackend,
    copyText: copyResult,
    exportTextFile: fileBackend.exportTextFile,
    offlineEdits,
    openImportPreview: () => openImportPreview('quotes'),
    patchOfflineQuoteItem,
    requestConfirm,
    runAction,
    selectQuoteGroup,
    setData,
    setNotice,
    setters: {
      setCurrentQuoteId,
      setEditingQuoteId,
      setEditingQuoteValue,
      setEditingQuoteWeight,
      setNewQuoteGroupName,
      setQuoteInput,
      setRenamingQuoteGroupId,
      setRenameQuoteGroupValue,
    },
    state: {
      browserMode,
      currentQuote,
      currentQuoteId,
      editingQuoteValue,
      editingQuoteWeight,
      newQuoteGroupName,
      quoteInput,
      quoteItemsForGroup,
      renameQuoteGroupValue,
      renamingQuoteGroupId,
      selectedMaterialGroupId: selectedGroupId,
      selectedQuoteGroup,
      selectedQuoteGroupId,
      statusOk: data?.status.ok ?? false,
    },
  })
  const {
    batchReplaceItems,
    batchUpdateItems,
    batchUpdateItemWeights,
    confirmBatchDeleteItems,
    confirmClearGroupItems,
    moveSelectedItems,
    moveSelectedItemsToNewGroup,
    requestBatchDeleteItems,
    requestClearGroupItems,
    requestDeleteItem,
    saveItem,
    selectAllFilteredItems,
    tagSelectedItems,
    toggleItem,
    toggleSelectItem,
    updateMaterialMeta,
  } = useMaterialItemActions({
    applyData,
    backend: materialBackend,
    offlineEdits,
    patchOfflineMaterialItem,
    requestConfirm,
    runAction,
    setNotice,
    setUndoableBatchNotice,
    setters: {
      setBatchReplaceFind,
      setBatchReplaceValue,
      setBatchTagValue,
      setBatchWeightValue,
      setEditingItemId,
      setMaterialDetailViewer,
      setMoveNewGroupName,
      setPendingBatchDeleteIds,
      setPendingClearGroup,
      setSelectedItemIds,
    },
    state: {
      batchReplaceFind,
      batchReplaceValue,
      batchTagValue,
      batchWeightValue,
      browserMode,
      currentItems,
      filteredItems,
      isOnline,
      moveNewGroupName,
      moveTargetGroupId,
      pendingBatchDeleteIds,
      pendingClearGroup,
      selectedGroup,
      selectedGroupId,
      selectedItemIds,
    },
  })
  const {
    assignMaterialGroups,
    confirmDeleteGroup,
    copyMaterialGroup,
    createMaterialCategory,
    createMaterialGroup,
    createStarterExampleData,
    exportCurrentGroupCustomFields,
    importCustomFieldEntries,
    moveMaterialCategory,
    renameMaterialCategory,
    renameMaterialGroup,
    requestArchiveGroup,
    requestDeleteMaterialCategory,
    requestMergeSelectedGroup,
    saveGroupDisplayConfig,
    saveGroupFieldSchema,
  } = useMaterialLibraryActions({
    applyData,
    backend: materialBackend,
    quoteBackend,
    requestConfirm,
    runAction,
    setNotice,
    setters: {
      setCustomFieldsDialogOpen,
      setGroupDisplayConfigDraft,
      setMaterialLibraryDialogOpen,
      setMobileView,
      setPendingDeleteGroup,
    },
    state: {
      activeGroupDisplayConfig,
      autoDeduplicate,
      data,
      materialLibraryGroups,
      mergeTargetGroupId,
      pendingDeleteGroup,
      selectedGroup,
    },
    statusOk: data?.status.ok ?? false,
    updateActiveWorkspaceModule,
  })

  const fallbackResultItems = useMemo(
    () => parseResultForFullscreen(resultText, resultDisplayFormat, resultDisplayIncludeIndex),
    [resultText, resultDisplayFormat, resultDisplayIncludeIndex],
  )
  useEffect(() => { if (resultText) void loadFullscreenPresentation().catch(() => undefined) }, [resultText])
  const complexTextSummary = useMemo(() => formatTextStats(complexText), [complexText])
  const complexEditorTextSummary = useMemo(
    () => formatTextStats(complexEditorText),
    [complexEditorText],
  )

  const memorySummary = data?.memory.summary
  const memoryHasPlans = (memorySummary?.totalPlans ?? 0) > 0
    || (data?.memory.dueReviews.length ?? 0) > 0
    || (data?.memory.upcomingReviews.length ?? 0) > 0
  const leechReviews = useMemo(() => {
    const reviews = [...(data?.memory.dueReviews ?? []), ...(data?.memory.upcomingReviews ?? [])]
    const uniqueReviews = new Map<number, MemoryReview>()
    reviews.forEach((review) => {
      if (review.lapseCount >= 5) uniqueReviews.set(review.planId, review)
    })
    return [...uniqueReviews.values()].sort(
      (left, right) => right.lapseCount - left.lapseCount || timeValue(left.effectiveDueAt) - timeValue(right.effectiveDueAt),
    )
  }, [data?.memory.dueReviews, data?.memory.upcomingReviews])
  const statusOk = data?.status.ok ?? false
  const statusMessage = data?.status.message ?? '正在读取配置'
  const smartViewGroupKey = data?.groups.map((group) => group.id).join(',') ?? ''
  const {
    applyDraftRows,
    cancelGeneration,
    drawRandomBatch,
    drawRandomSelections,
    formatGeneratedRows,
    generate,
    randomRuleSnapshot,
  } = useRandomGenerationExecution({
    applyData,
    backend: {
      generateServerRandomSelection: randomSelectionBackend.generateServerRandomSelection,
      getMaterialDetail: materialBackend.getMaterialDetail,
      loadHistoryDetail: historyBackend.loadHistoryDetail,
      saveGenerationHistory: generationBackend.saveGenerationHistory,
    },
    feedback,
    refs: {
      abortController: generationAbortControllerRef,
      cancelRequested: generationCancelRequestedRef,
    },
    requestConfirm,
    runAction,
    setters: {
      setActiveFeedbackLoopId: setActiveGenerationFeedbackLoopId,
      setExpandedResultKeys,
      setGenerationProgress,
      setLastGeneratedItemIds,
      setLastGeneratedUniqueKeys,
      setNotice,
      setResultCount,
      setResultDisplayFormat,
      setResultDisplayIncludeIndex,
      setResultEditMode,
      setResultMediaAssets,
      setResultMediaPayload,
      setResultMediaVisibleLimit,
      setResultRows,
      setResultRuleSnapshot,
      setResultSetName,
      setResultSource,
      setResultText,
    },
    state: {
      activeMixedGroupIds,
      allowRepeat,
      data,
      enabledItems,
      excludePreviousResult,
      generationCount,
      generationGoal,
      generationIntent,
      generationSourceLabel,
      generationSourceScope,
      generationWeightMode,
      groupQuotas,
      groupRatios,
      includeIndex,
      lastGeneratedItemIds,
      lastGeneratedUniqueKeys,
      outputFormat,
      outputTemplate,
      randomBaseFilters,
      randomCustomFieldFilterText,
      randomCustomFieldQuotaText,
      randomExcludeScope,
      randomFairnessMode,
      randomFairnessRule,
      randomPoolRisk,
      randomQuotaRules,
      randomSeed,
      randomTagFilter,
      randomTagQuotaText,
      randomTypeFilter,
      randomTypeQuotaText,
      randomWeightMode,
      recentHistoryExcludeCount,
      resultDisplayFormat,
      resultDisplayIncludeIndex,
      resultRuleSnapshot,
      selectedGroupId,
      smartViews,
    },
    updateActiveWorkspaceModule,
  })
  const activeGenerationFeedbackLoop = activeGenerationFeedbackLoopId
    ? feedback.loops.find((loop) => loop.id === activeGenerationFeedbackLoopId)
    : undefined
  useEffect(() => {
    if (!browserMode || !mysqlSettingsOpen || !statusOk) return
    let cancelled = false
    openCapabilitiesBackend.loadOpenCapabilities()
      .then((result) => {
        if (!cancelled) setOpenCapabilitySettings(result.settings)
      })
      .catch((error) => {
        if (!cancelled) setNotice(errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [browserMode, mysqlSettingsOpen, openCapabilitiesBackend, statusOk])
  useEffect(() => {
    if (!statusOk) return
    let cancelled = false
    smartViewBackend.listSmartViews()
      .then((views) => {
        if (!cancelled) setSmartViews(views)
      })
      .catch((error) => {
        if (!cancelled) setNotice(errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [smartViewBackend, smartViewGroupKey, statusOk])
  const templateCenter = useConfigTemplateCenter({
    active: mysqlSettingsOpen,
    activeGroupDisplayConfig,
    backend: configTemplateBackend,
    currentRandomConfig: () => ({
      version: 1,
      ...randomRuleSnapshot(generationCount, useMixedGroups ? null : selectedGroupId, randomSeed.trim()),
    }),
    groups: data?.groups ?? [], loadGroupData: (groupId) => loadDataForGroup(groupId, true),
    openDocumentImport,
    random: {
      allowRepeat,
      generationCount,
      includeIndex,
      outputFormat,
      outputTemplate,
      randomCooldownRounds,
      randomExcludeScope,
      randomFairnessMode,
      randomLongMissedBoost,
      randomMaxBoost,
      randomPityAfterMisses,
      randomRecentPenalty,
      randomWeightMode,
      useMixedGroups,
      setAllowRepeat,
      setExcludePreviousResult,
      setGenerationCount,
      setGenerationSource: setTemplateGenerationSource,
      setGroupQuotas,
      setGroupRatios,
      setIncludeIndex,
      setOutputFormat,
      setOutputTemplate,
      setRandomCooldownRounds,
      setRandomExcludeScope,
      setRandomFairnessMode,
      setRandomLongMissedBoost,
      setRandomMaxBoost,
      setRandomPityAfterMisses,
      setRandomRecentPenalty,
      setRandomSeed,
      setRandomTagFilter,
      setRandomTagQuotaText,
      setRandomTypeFilter,
      setRandomTypeQuotaText,
      setRandomWeightMode,
      setRecentHistoryExcludeCount,
      setSelectedMixedGroupIds,
    },
    runAction,
    sceneBackend: {
      addComplexItems: materialBackend.addComplexItems,
      createGroup: materialBackend.createGroup,
      saveGroupDisplayConfig: materialBackend.saveGroupDisplayConfig,
      updateAutomationTask: automationBackend.updateTask,
    },
    selectedGroup,
    selectedGroupId,
    selectGroup,
    setMobileView,
    setNotice,
    statusOk,
    updateActiveWorkspaceModule,
    applyData,
  })
  const automationCenter = useAutomationCenter(statusOk, runAutomationTask, setNotice)
  const globalSearch = useGlobalSearch(appBackend, statusOk, (error) => setNotice(errorMessage(error)))
  const {
    cancelSession: cancelImportSession,
    cleanupSessions: cleanupImportSessions,
    exportSessionReport: exportImportSessionReport,
    openSessionReport: openImportSessionReport,
    pauseSession: pauseImportSession,
    recentSessions: recentImportSessions,
    refreshSessions: refreshImportSessions,
    reportCounts: importReportCounts,
    reportItems: importReportItems,
    reportOcrQuality: importReportOcrQuality,
    retryFailedSession: retryFailedImportSession,
    retryItem: retryImportItem,
    rollbackSession: rollbackImportSession,
    runningSessions: runningImportSessions,
    resumeSession: resumeImportSession,
    updateSessionPriority: updateImportSessionPriority,
    visibleSessions: visibleImportSessions,
  } = useImportSessionController({
    applyData,
    backend: importBackend,
    documentImportOpen,
    requestConfirm,
    runAction,
    setNotice,
    state: {
      cleanupScope: importCleanupScope,
      reportFilter: importReportFilter,
      reportSearch: importReportSearch,
      reportSession: importReportSession,
      sessions: importSessions,
      taskSearch: importTaskSearch,
      tasksSheetOpen: importTasksSheetOpen,
      setReportSession: setImportReportSession,
      setSessions: setImportSessions,
    },
    statusOk,
  })
  const { saveComplexDraftEntries } = useImportTaskCreation({
    backend: importBackend,
    cancelRequestedRef: saveCancelRequestedRef,
    currentSessionRef: currentImportSessionRef,
    refreshSessions: refreshImportSessions,
    runAction,
    setNotice,
    setSessions: setImportSessions,
    setUploadProgress,
  })
  useCompletedImportSync({
    appBackend, automationCenter, browserMode, importSessions, materialQueryPayload, selectedGroupId, smartViewBackend, statusOk,
    refs: { bulkInputGroup: bulkInputGroupRef, bulkInputSnapshot: bulkInputSnapshotRef, loadedMaterialQueryKey: loadedMaterialQueryKeyRef, synchronizedImports: syncedCompletedImportRef },
    setters: { setBulkInput, setData, setNotice, setSelectedItemIds, setSmartViews },
  })
  useEffect(() => {
    if (!statusOk || selectedGroupId === null) return
    const queryKey = materialQueryKey(materialQueryPayload)
    if (data?.activeGroupId === selectedGroupId && data.materialPage && loadedMaterialQueryKeyRef.current === queryKey) {
      return
    }
    let cancelled = false
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setMaterialPageLoading(true)
      materialBackend.loadMaterialPage(materialQueryPayload, { signal: controller.signal })
        .then((page) => {
          if (cancelled) return
          loadedMaterialQueryKeyRef.current = queryKey
          setData((current) => {
            if (!current || current.activeGroupId !== selectedGroupId) return current
            return {
              ...current,
              items: [
                ...current.items.filter((item) => item.groupId !== selectedGroupId),
                ...page.items,
              ],
              materialPage: {
                total: page.total,
                limit: page.limit,
                offset: page.offset,
                hasMore: page.hasMore,
                nextCursor: page.nextCursor,
              },
            }
          })
          setSelectedItemIds(new Set())
        })
        .catch((error) => {
          if (!cancelled && !isBackendAbortError(error)) setNotice(errorMessage(error))
        })
        .finally(() => {
          if (!cancelled) setMaterialPageLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [data?.activeGroupId, data?.materialPage, materialBackend, materialQueryPayload, materialReloadKey, selectedGroupId, statusOk, setSelectedItemIds])
  useEffect(() => {
    if (!statusOk || activeWorkspaceModule !== 'history') return
    const queryKey = historyQueryKey(historyQueryPayload)
    if (data?.historyPage && loadedHistoryQueryKeyRef.current === queryKey) {
      return
    }
    let cancelled = false
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setHistoryPageLoading(true)
      const request = historyBackend.loadHistoryPage(historyQueryPayload, { signal: controller.signal })
      request
        .then((history) => {
          if (cancelled) return
          loadedHistoryQueryKeyRef.current = queryKey
          setData((current) => {
            if (!current) return current
            return {
              ...current,
              history: history.items,
              historyPage: {
                total: history.total,
                limit: history.limit,
                offset: history.offset,
                hasMore: history.hasMore,
                nextCursor: history.nextCursor,
              },
            }
          })
        })
        .catch((error) => {
          if (!cancelled && !isBackendAbortError(error)) setNotice(errorMessage(error))
        })
        .finally(() => {
          if (!cancelled) setHistoryPageLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [activeWorkspaceModule, data?.historyPage, historyBackend, historyQueryPayload, historyReloadKey, statusOk])
  async function loadMoreMaterials() {
    if (!data?.materialPage || !data.materialPage.hasMore || selectedGroupId === null) return
    const nextOffset = currentItems.length
    const requestedQueryKey = materialQueryKey(materialQueryPayload)
    setMaterialPageLoading(true)
    try {
      const page = await materialBackend.loadMaterialPage({
        ...materialQueryPayload,
        offset: nextOffset,
        ...(data.materialPage.nextCursor ? { cursor: data.materialPage.nextCursor } : {}),
      })
      setData((current) => {
        if (!current || current.activeGroupId !== selectedGroupId || loadedMaterialQueryKeyRef.current !== requestedQueryKey) {
          return current
        }
        const existing = current.items.filter((item) => item.groupId === selectedGroupId)
        const seen = new Set(existing.map((item) => item.id))
        const merged = [...existing, ...page.items.filter((item) => !seen.has(item.id))]
        return {
          ...current,
          items: [
            ...current.items.filter((item) => item.groupId !== selectedGroupId),
            ...merged,
          ],
          materialPage: {
            total: page.total,
            limit: page.limit,
            offset: page.offset,
            hasMore: page.hasMore,
            nextCursor: page.nextCursor,
          },
        }
      })
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setMaterialPageLoading(false)
    }
  }
  async function loadMoreHistory() {
    if (!data?.historyPage || !data.historyPage.hasMore) return
    const nextOffset = data.history.length
    const requestedQueryKey = historyQueryKey(historyQueryPayload)
    setHistoryPageLoading(true)
    try {
      const page = await historyBackend.loadHistoryPage({
        ...historyQueryPayload,
        offset: nextOffset,
        ...(data.historyPage.nextCursor ? { cursor: data.historyPage.nextCursor } : {}),
      })
      setData((current) => {
        if (!current || loadedHistoryQueryKeyRef.current !== requestedQueryKey) return current
        const seen = new Set(current.history.map((entry) => entry.id))
        return {
          ...current,
          history: [...current.history, ...page.items.filter((entry) => !seen.has(entry.id))],
          historyPage: {
            total: page.total,
            limit: page.limit,
            offset: page.offset,
            hasMore: page.hasMore,
            nextCursor: page.nextCursor,
          },
        }
      })
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setHistoryPageLoading(false)
    }
  }

  const hasStructuredResult = Boolean(resultMediaPayload)
  const resultDisplayTotal = resultMediaPayload?.sequence.length ?? fallbackResultItems.length
  const visibleResultCount = Math.min(resultMediaVisibleLimit, resultDisplayTotal)
  const resultPageSize =
    resultDensity === 'compact'
      ? COMPACT_RESULT_PAGE_SIZE
      : resultDensity === 'presentation'
        ? Math.floor(MEDIA_RESULT_PAGE_SIZE / 2)
        : MEDIA_RESULT_PAGE_SIZE
  const hiddenResultCount = Math.max(0, resultDisplayTotal - visibleResultCount)
  const groupAmbientVisual = useMemo(
    () => buildGroupAmbientVisual(selectedGroup, {
      itemCount: materialTotalCount,
      enabledCount: selectedGroupEnabledCount,
    }),
    [materialTotalCount, selectedGroup, selectedGroupEnabledCount],
  )
  const activeResultAmbientVisual = background.resultAmbientVisual
  const activeAmbientVisual = resultText ? activeResultAmbientVisual : groupAmbientVisual
  function loadMoreResults() {
    setResultMediaVisibleLimit((current) =>
      Math.min(resultDisplayTotal, current + resultPageSize),
    )
  }
  async function openResultFullscreen() {
    try { await loadFullscreenPresentation() }
    catch (error) { setNotice(`全屏预览载入失败：${errorMessage(error)}`); return }
    // 中文注释：控制条显隐/更多菜单/图片信息已下放到 ResultFullscreenDialog 内部，随挂载自动重置。
    setIsResultFullscreen(true)
  }
  function clearResultMedia() {
    setResultMediaPayload(null)
    setResultMediaAssets([])
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
  }
  function toggleResultExpanded(key: string, display?: DisplayItem) {
    const expanding = !expandedResultKeys.has(key)
    if (expanding && display) void recordDisplayObservation('expand', display)
    setExpandedResultKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }
  function toggleMaterialDetailExpanded(key: string) {
    setMaterialDetailExpandedKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  function resetMaterialDetailVersionState() {
    invalidateMaterialVersionRequest()
    dispatchMaterialDetailVersion({ type: 'reset' })
  }
  function applyHistoryDetail(entry: GenerationHistory, detail: HistoryResultDetail, fullscreen = false) {
    setActiveGenerationFeedbackLoopId(null)
    const historyUniqueKeys = detail.payload?.sequence
      .map((id) => {
        const item = detail.payload?.items[String(id)]
        const text = item?.text.trim()
        return item && text ? `${item.itemType}:${text}` : ''
      })
      .filter(Boolean) ?? []
    setExpandedResultKeys(new Set())
    setResultText(detail.text)
    setResultRows([])
    setResultEditMode(false)
    setResultSetName(entry.resultName || generatedResultName(historySourceName(entry), entry.countRequested))
    setResultCount(detail.payload?.sequence.length ?? entry.countRequested)
    setResultDisplayFormat(entry.outputFormat)
    setResultDisplayIncludeIndex(entry.includeIndex)
    setResultMediaPayload(detail.payload)
    setResultMediaAssets(detail.payload ? detail.assets : [])
    setResultRuleSnapshot(entry.ruleSnapshot ?? null)
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
    setLastGeneratedItemIds(new Set(detail.payload?.sequence ?? []))
    setLastGeneratedUniqueKeys(new Set(historyUniqueKeys))
    setResultSource({
      historyId: entry.id,
      label: `${entry.resultSet ? '结果集' : '历史记录'}：${entry.resultName || historySourceName(entry)} · ${entry.createdAt}`,
    })
    if (fullscreen) void openResultFullscreen()
  }
  async function refreshData() {
    const workspaceModule = activeWorkspaceModuleRef.current
    const currentMobileView = mobileView
    const backgroundLibraryWasOpen = background.libraryOpen
    const loaded = await loadDataForGroup(selectedGroupId)
    if (!loaded) return
    updateActiveWorkspaceModule(workspaceModule)
    setMobileView(currentMobileView)
    background.setLibraryOpen(backgroundLibraryWasOpen)
  }
  async function initializeDb() {
    await runAction(async () => {
      const next = await appBackend.initializeDatabase(dbConfig)
      applyData(next)
      setNotice(LIBRARY_READY)
    })
  }
  async function testDb() {
    await runAction(async () => {
      const status = await appBackend.testConnection(dbConfig)
      setNotice(status.message)
    })
  }
  async function refreshOpsStatus() {
    await runAction(async () => {
      const status = await loadOpsStatusFromBrowser<ServerOpsStatus>()
      setOpsStatus(status)
      await loadGovernanceData()
      setNotice(status.ok ? '数据服务状态正常' : '数据服务状态需要检查')
    })
  }
  async function loadGovernanceData() {
    if (!statusOk) return
    const [recycleEntries, operations] = await Promise.all([
      opsBackend.loadRecycleBin(160),
      opsBackend.loadOperationJournal(100),
    ])
    setRecycleBin(recycleEntries)
    setOperationJournal(operations)
  }
  const filterOperationJournal = useCallback(async (query: OperationJournalQuery) => {
    if (!statusOk) return
    const operations = await opsBackend.loadOperationJournal(query)
    setOperationJournal(operations)
  }, [opsBackend, statusOk])
  async function refreshGovernanceData() {
    await runAction(async () => {
      await loadGovernanceData()
      setNotice('数据治理状态已刷新')
    })
  }

  async function loadTagCenter(query: TagCenterQuery) {
    return tagBackend.loadTagCenter(query)
  }

  async function loadTagSuggestions(searchTerm: string) {
    return tagBackend.loadTagSuggestions(searchTerm, 40)
  }

  async function renameTag(name: string, newName: string) {
    return runAction(async () => {
      const result = await tagBackend.renameTag(name, newName, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function mergeTags(sourceName: string, targetName: string) {
    return runAction(async () => {
      const result = await tagBackend.mergeTags(sourceName, targetName, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function deleteTag(name: string) {
    return runAction(async () => {
      const result = await tagBackend.deleteTag(name, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function updateTagMeta(name: string, color: string | null, groupName: string | null) {
    return runAction(async () => {
      const result = await tagBackend.updateTagMeta(name, color, groupName, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function cleanupUnusedTags() {
    return runAction(async () => {
      const result = await tagBackend.cleanupUnusedTags(selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function listAutoTagRules() {
    return tagBackend.listAutoTagRules()
  }

  async function saveAutoTagRule(rule: AutoTagRuleDraft) {
    return runAction(async () => {
      const result = await tagBackend.saveAutoTagRule(rule, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function deleteAutoTagRule(id: number) {
    return runAction(async () => {
      const result = await tagBackend.deleteAutoTagRule(id, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function requestDeleteAutoTagRule(id: number) {
    const confirmed = await requestConfirm({
      eyebrow: '删除自动标签规则',
      title: `规则 #${id}`,
      description: '确认删除这条自动标签规则？已写入素材的标签不会自动撤回。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteAutoTagRule(id),
    })
    return confirmed
  }

  async function requestDeleteConfigTemplate(template: ConfigTemplate) {
    const confirmed = await requestConfirm({
      eyebrow: '删除配置模板',
      title: template.name,
      description: '确认删除这个配置模板？删除后不会影响已经应用到素材库或导入流程的配置。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => templateCenter.remove(template),
    })
    return confirmed
  }

  async function applyAutoTagRules() {
    return runAction(async () => {
      const result = await tagBackend.applyAutoTagRules(selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function copyOpenCapabilityText(value: string) {
    if (!value || value === '<API_TOKEN>' || value === '<BOOKMARK_TOKEN>') {
      setNotice('请先签发 API token')
      return
    }
    setNotice(copyTextWithTemporaryTextarea(value) ? '已复制到剪贴板' : '剪贴板拒绝了复制请求')
  }

  async function issueOpenApiToken() {
    if (!browserMode) {
      setNotice('HTTP API token 仅浏览器服务模式可用')
      return
    }
    await runAction(async () => {
      const result = await openCapabilitiesBackend.issueApiToken()
      saveAccessToken(result.token)
      setOpenApiToken(result.token)
      setOpenBookmarkToken(result.bookmarkToken ?? '')
      setNotice(result.message)
    })
  }

  async function saveOpenCapabilitySettings() {
    if (!browserMode) {
      setNotice('Webhook 设置仅浏览器服务模式可用')
      return
    }
    await runAction(async () => {
      const result = await openCapabilitiesBackend.saveOpenCapabilities(openCapabilitySettings)
      setOpenCapabilitySettings(result.settings)
      setNotice(result.message)
    })
  }

  async function testOpenWebhook() {
    if (!browserMode) {
      setNotice('Webhook 测试仅浏览器服务模式可用')
      return
    }
    await runAction(async () => {
      const result = await openCapabilitiesBackend.testOpenWebhook(openCapabilitySettings)
      setNotice(result.message)
    })
  }

  async function exportOpenCapability(format: OpenExportFormat) {
    if (!data) {
      setNotice(LIBRARY_NOT_READY_NOTICE)
      return
    }
    await runAction(async () => {
      const content = format === 'obsidian'
        ? exportObsidianMarkdown(data)
        : format === 'notion'
          ? exportNotionCsv(data)
          : format === 'anki'
            ? exportAnkiTsv(data)
            : exportTemplatesRulesJson(templateCenter.templates, await tagBackend.listAutoTagRules())
      const fileName = openCapabilityFileName(format)
      if (browserMode) {
        const exportedName = downloadTextFileFromBrowser(fileName, content)
        setNotice(`已导出 ${exportedName}`)
        return
      }
      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) setNotice(`已导出到 ${exportedPath}`)
    })
  }

  async function readOpenCapabilityImportFile(kind: OpenImportKind) {
    if (browserMode) {
      return pickTextFileFromBrowser(
        kind === 'markdown_frontmatter'
          ? '.md,.markdown,.txt,text/markdown,text/plain'
          : '.json,application/json,text/plain',
      )
    }
    return fileBackend.importTextFile()
  }

  async function importOpenCapability(kind: OpenImportKind) {
    await runAction(async () => {
      const imported = await readOpenCapabilityImportFile(kind)
      if (!imported) return
      if (kind === 'markdown_frontmatter') {
        if (selectedGroupId === null) throw new Error('请先选择要导入的素材库')
        const entries = materialEntriesFromMarkdown(imported.content, imported.fileName)
        if (!entries.length) throw new Error('Markdown 文件中没有可导入内容')
        const result = await materialBackend.addComplexItems(selectedGroupId, entries, true)
        applyData(result.data)
        setNotice(`已导入 ${entries.length} 条 Markdown 素材`)
        return
      }

      const bundle = parseTemplatesRulesJson(imported.content)
      for (const template of bundle.templates) {
        await configTemplateBackend.saveConfigTemplate(
          template.templateType,
          template.name,
          template.description,
          template.config,
          template.sourceGroupId,
        )
      }
      let latestData: AppData | null = null
      for (const rule of bundle.autoTagRules) {
        const draft: AutoTagRuleDraft = {
          name: rule.name,
          sourceType: rule.sourceType,
          matchMode: rule.matchMode,
          pattern: rule.pattern,
          targetTags: rule.targetTags,
          enabled: rule.enabled,
          priority: rule.priority,
        }
        const result = await tagBackend.saveAutoTagRule(draft, selectedGroupId)
        if (result.data) latestData = result.data
      }
      if (latestData) applyData(latestData)
      await templateCenter.refresh()
      setNotice(`已导入模板 ${bundle.templates.length} 个，自动打标签规则 ${bundle.autoTagRules.length} 条`)
    })
  }
  async function restoreRecycleEntry(entry: RecycleEntry) {
    await runAction(async () => {
      const result = await opsBackend.restoreRecycleEntry(entry.targetType, entry.targetId, selectedGroupId)
      applyData(result.data)
      await loadGovernanceData()
      setNotice(result.message)
    })
  }
  async function undoOperationEntry(entry: OperationJournalEntry) {
    await runAction(async () => {
      const result = await opsBackend.undoOperation(entry.id, selectedGroupId)
      applyData(result.data)
      await loadGovernanceData()
      setNotice(result.message)
    })
  }
  async function runMediaConsistencyCheck() {
    await runAction(async () => {
      const report = await opsBackend.runMediaConsistencyCheck()
      setMediaConsistencyReport(report)
      const status = await loadOpsStatusFromBrowser<ServerOpsStatus>()
      setOpsStatus(status)
      setNotice(`媒体巡检完成：缺失 ${report.missingCount}，孤儿 ${report.orphanCount}`)
    })
  }

  async function runDataDiagnostics() {
    await runAction(async () => {
      const report = await opsBackend.loadDataDiagnostics(60)
      setDataDiagnostics(report)
      setNotice(`数据体检完成：${report.quality.score} 分，重复组 ${report.duplicates.totalGroups}`)
    })
  }

  async function exportDiagnosticBundle() {
    await runAction(async () => {
      const exported = await opsBackend.exportDiagnosticBundle()
      const exportedName = downloadTextFileFromBrowser(exported.fileName, exported.content)
      setNotice(`已下载诊断包：${exportedName}`)
    })
  }

  async function loadAccessAudit() {
    return accessBackend.loadAccessAudit()
  }

  async function revokeAccessSessions(mode: 'others' | 'session', sessionId?: string) {
    return runAction(async () => {
      const result = await accessBackend.revokeAccessSessions(mode, sessionId)
      setNotice(result.message)
    })
  }

  async function saveAccessMode(readOnly: boolean) {
    return runAction(async () => {
      const result = await accessBackend.saveAccessMode(readOnly)
      setNotice(result.message)
    })
  }
  async function persistSettings(partial: Partial<AppSettings>) {
    if (!data?.status.ok) return
    const nextSettings: AppSettings = {
      ...data.settings,
      autoDeduplicate,
      defaultAllowRepeat: allowRepeat,
      defaultOutputFormat: outputFormat,
      includeIndex,
      defaultGroupId: selectedGroupId,
      ...partial,
    }
    try {
      await saveSettingsInOrder(nextSettings)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  function updateThemeModeSetting(mode: UserThemeMode) {
    void persistSettings({ theme: mode })
  }

  function setUndoableBatchNotice(message: string) {
    setNotice(`${message}。可在设置 / 运维的数据治理中心查看操作日志并撤销或恢复。`)
  }
  function updateResultDisplayMode(mode: ResultDisplayMode) {
    setResultDisplayMode(mode)
    void persistSettings({ resultDisplayMode: mode })
  }
  function updateResultDensity(density: ResultDensity) {
    setResultDensity(density)
    void persistSettings({ resultDensity: density })
  }
  function updateDisplayDiagnosticsVisible(visible: boolean) {
    setDisplayDiagnosticsVisible(visible)
    writeStoredBoolean(DISPLAY_DIAGNOSTICS_KEY, visible)
  }
  async function copyDisplayItem(display: DisplayItem) {
    await copyResult(displayCopyText(display, activeResultDisplayConfig))
    void recordDisplayObservation('copy', display)
  }
  async function reportDisplayProblem(display: DisplayItem) {
    await recordDisplayObservation('feedback', display)
    setNotice('已记录这条展示问题，后续会用于优化算法')
  }
  function assessCurrentGeneration(value: string, reason?: string) {
    if (!activeGenerationFeedbackLoopId) return
    feedback.assessGeneration(activeGenerationFeedbackLoopId, value, reason)
    performSensoryFeedback(value === 'irrelevant' ? 'warning' : 'selection')
  }
  function recordFeedbackCheckIn(context: FeedbackCheckInContext, value: string) {
    feedback.recordCheckIn(context, value)
    performSensoryFeedback('selection')
  }
  function assessFeedbackLoop(loopId: string, value: string) {
    feedback.assessGeneration(loopId, value)
    performSensoryFeedback('selection')
  }
  function reflectFeedbackLoop(loopId: string, value: string, note?: string) {
    feedback.reflectOnLoop(loopId, value, note)
    performSensoryFeedback('success')
  }
  function followFeedbackAction(request: FeedbackActionRequest) {
    feedback.recordFeedbackAction(request)
    setFeedbackCenterOpen(false)
    openWorkspaceModule(request.action.target)
    setNotice(`已采纳反馈建议，打开${workspaceModuleLabel(request.action.target)}`)
    performSensoryFeedback('selection')
  }
  async function exportFeedbackData(password?: string) {
    const date = new Date().toISOString().slice(0, 10)
    const exportedName = downloadTextFileFromBrowser(`蓍蔡反馈-${date}.json`, await feedback.exportPayload(password))
    setNotice(`已导出反馈：${exportedName}`)
  }
  async function clearFeedbackData() {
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
  }
  async function recordDisplayObservation(eventType: 'copy' | 'feedback' | 'expand' | 'low_quality', display: DisplayItem) {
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
  }
  async function selectGroup(groupId: number) {
    if (groupId === selectedGroupId) return true
    if (!data?.status.ok || busy) return false
    return runAction(async () => {
      const settings: AppSettings = {
        ...data.settings,
        autoDeduplicate,
        defaultAllowRepeat: allowRepeat,
        defaultOutputFormat: outputFormat,
        includeIndex,
        defaultGroupId: groupId,
      }
      await saveSettingsInOrder(settings)
    })
  }
  async function changeGenerationSource(nextScope: GenerationSourceScope) {
    const { commitGenerationSource } = await loadGenerationSourceActions()
    return commitGenerationSource(nextScope, {
      groups: materialLibraryGroups, categories: data?.categories ?? [], selectedGroupId, selectGroup,
      onInvalid: () => setNotice('当前没有可用的生成范围'),
      update: (scope) => {
        setGenerationSourceScope(scope)
        if (scope.kind === 'custom') setSelectedMixedGroupIds(new Set(scope.groupIds))
      },
      persist: (scope) => void persistSettings({
        generationSourceScope: scope,
        ...(scope.kind === 'group' ? { defaultGroupId: scope.groupId } : {}),
      }),
    })
  }
  async function saveSmartView(draft: SmartViewDraft) {
    const saved = await smartViewBackend.saveSmartView(draft)
    setSmartViews((current) => [saved, ...current.filter((view) => view.id !== saved.id)])
    setNotice(`智能集合“${saved.name}”已保存，当前匹配 ${saved.itemCount} 条素材`)
    return saved
  }
  async function previewSmartView(draft: SmartViewDraft): Promise<SmartViewPreview> {
    return smartViewBackend.previewSmartView(draft.rule)
  }
  async function deleteSmartView(id: number) {
    const deleted = smartViews.find((view) => view.id === id)
    const result = await smartViewBackend.deleteSmartView(id)
    setSmartViews((current) => current.filter((view) => view.id !== id))
    if (generationSourceScope?.kind === 'smartView' && generationSourceScope.smartViewId === id) {
      const fallback = selectedGroup
        ? { kind: 'group' as const, categoryId: selectedGroup.categoryId ?? null, groupId: selectedGroup.id }
        : null
      setGenerationSourceScope(fallback)
      if (fallback) void persistSettings({ generationSourceScope: fallback })
    }
    setNotice(deleted ? `已删除智能集合“${deleted.name}”` : result.message)
  }
  async function updateGenerationMixedMode(enabled: boolean) {
    const { generationMixedScope } = await loadGenerationSourceActions()
    const scope = generationMixedScope(enabled, generationSourceScope, activeMixedGroupIds, selectedGroup)
    if (!scope) {
      setNotice('请先选择一个素材库')
      return
    }
    void changeGenerationSource(scope)
  }
  function setSingleGenerationGroup(groupId: number, persist = true) {
    const scope: GenerationSourceScope = {
      kind: 'group',
      groupId,
      categoryId: data?.groups.find((group) => group.id === groupId)?.categoryId ?? null,
    }
    setSelectedMixedGroupIds(new Set([groupId]))
    setGenerationSourceScope(scope)
    if (persist) void persistSettings({ generationSourceScope: scope, defaultGroupId: groupId })
  }
  function setTemplateGenerationSource(mixed: boolean, groupIds: number[], targetGroupId?: number, persist = true) {
    if (!mixed) {
      const groupId = targetGroupId ?? selectedGroupId
      if (groupId) setSingleGenerationGroup(groupId, persist)
      return
    }
    const scope: GenerationSourceScope = {
      kind: 'custom',
      groupIds: [...new Set(groupIds.filter((groupId) => groupId > 0))],
    }
    setSelectedMixedGroupIds(new Set(scope.groupIds))
    setGenerationSourceScope(scope)
    if (persist) void persistSettings({ generationSourceScope: scope })
  }
  async function updateCustomGenerationGroup(groupId: number, selected: boolean) {
    const { toggleGenerationSourceGroup } = await loadGenerationSourceActions()
    const scope = toggleGenerationSourceGroup(generationSourceScope, effectiveSelectedMixedGroupIds, groupId, selected)
    setSelectedMixedGroupIds(new Set(scope.groupIds))
    setGenerationSourceScope(scope)
    void persistSettings({ generationSourceScope: scope })
  }
  async function openImportTargetGroup(session: ImportTaskSession) {
    const groupId = session.targetGroupId
    if (!groupId) {
      setNotice('这个导入任务没有记录目标素材库，请打开报告查看详情')
      return
    }
    setImportTasksSheetOpen(false)
    setImportTaskSearch('')
    setSearchTerm('')
    setMaterialSearchQuery('')
    setMaterialStatusFilter('all')
    setMaterialTypeFilter('all')
    setMaterialWeightFilter('all')
    const opened = await openMaterialLibrary(groupId)
    if (!opened) return
    setNotice(`已打开${session.targetGroupName ?? `素材库 ${groupId}`}，可查看本次导入的 ${session.savedCount} 条素材`)
  }
  async function addMaterials() {
    if (selectedGroupId === null) {
      setNotice('请先选择素材库')
      focusAfterStateUpdate(bulkTextareaRef.current)
      return
    }

    const inputValue = bulkTextareaRef.current?.value ?? bulkInput
    const lines = parseMaterialLines(inputValue)
    if (!lines.length) {
      setNotice('没有可保存的素材')
      focusAfterStateUpdate(bulkTextareaRef.current)
      return
    }
    const existingValues = new Set(currentItems.map((item) => item.value))
    const seenInInput = new Set<string>()
    const duplicateValues: string[] = []
    const duplicateValueSet = new Set<string>()
    const valuesToSave: string[] = []

    for (const line of lines) {
      if (existingValues.has(line) || seenInInput.has(line)) {
        if (!duplicateValueSet.has(line)) {
          duplicateValueSet.add(line)
          duplicateValues.push(line)
        }
        continue
      }
      seenInInput.add(line)
      valuesToSave.push(line)
    }

    if (!valuesToSave.length) {
      setNotice(formatSaveNotice(0, duplicateValues))
      focusAfterStateUpdate(bulkTextareaRef.current)
      return
    }
    const previousItemIds = new Set(currentItems.map((item) => item.id))
    const activeGroupId = selectedGroupId

    await offlineEdits.runQueueableSave(async (requestId) => {
      const result = await materialBackend.addItems(activeGroupId, valuesToSave.join('\n'), true, requestId)
      const insertedItems = result.data.items.filter(
        (item) => item.groupId === activeGroupId && !previousItemIds.has(item.id),
      )
      if (insertedItems.length) {
        setLastSave({
          groupId: activeGroupId,
          itemIds: insertedItems.map((item) => item.id),
          values: insertedItems.map((item) => item.value),
        })
      }
      bulkInputSnapshotRef.current = inputValue
      applyData(result.data)
      setNotice(formatSaveNotice(insertedItems.length || valuesToSave.length, duplicateValues))
      focusAfterStateUpdate(bulkTextareaRef.current)
    }, async (requestId) => {
      await offlineEdits.enqueue({
        target: 'material',
        groupId: activeGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
      }, valuesToSave.length, duplicateValues, requestId)
      focusAfterStateUpdate(bulkTextareaRef.current)
    })
  }
  function addComplexImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setNotice(warning)
    setComplexImages((current) => {
      const next = [...current]
      const existing = new Set(
        current.map((file) => `${file.name}:${file.size}:${file.lastModified}`),
      )
      for (const file of accepted) {
        const key = `${file.name}:${file.size}:${file.lastModified}`
        if (!existing.has(key) && next.length < MAX_IMAGES_PER_MATERIAL) {
          existing.add(key)
          next.push(file)
        }
      }
      if (accepted.length && next.length >= MAX_IMAGES_PER_MATERIAL) {
        setNotice(`单条素材最多选择 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
      }
      return next
    })
  }
  function handleComplexPaste(event: ClipboardEvent) {
    const files = clipboardImageFiles(event, 'pasted-image')
    if (!files.length) return
    event.preventDefault()
    addComplexImages(files)
    setNotice(`已粘贴 ${files.length} 张图片`)
  }
  const { handleBulkMaterialPaste, handleComplexTextPaste, sourceArtifactRef: complexSourceArtifactRef, waitForPendingPaste } = useComplexMaterialPaste({
    bulkInput, complexText, bulkTextareaRef, complexTextAreaRef, setBulkInput, setComplexText,
    sourceArtifact: complexSourceArtifact, setSourceArtifact: setComplexSourceArtifact,
    addImages: addComplexImages, switchToComplex: () => setMaterialInputMode('complex'), setNotice,
    focusComplex: () => window.requestAnimationFrame(() => focusAfterStateUpdate(complexTextAreaRef.current)),
  })
  function closeComplexMaterialEditor() {
    setComplexEditorItem(null)
    setComplexEditorAssets([])
    setComplexEditorNewImages([])
    setComplexEditorTitle('')
    setComplexEditorText('')
    setComplexEditorEnabled(true)
    setComplexEditorWeight(1)
    setComplexEditorCustomFields({})
    setComplexEditorLoading(false)
    setIsDraggingEditorImages(false)
  }
  function closeMaterialDetailViewer(restoreFocus = true) {
    const trigger = materialDetailTriggerRef.current
    invalidateMaterialDetailRequest()
    setMaterialDetailViewer(null)
    setMaterialDetailExpandedKeys(new Set())
    resetMaterialDetailVersionState()
    materialDetailTriggerRef.current = null
    if (restoreFocus && trigger?.isConnected) {
      window.requestAnimationFrame(() => focusAfterStateUpdate(trigger))
    }
  }

  function startLearningFromMaterial() {
    const item = materialDetailViewer?.item
    if (!item) return
    setPendingLearningSource({
      sourceType: 'material',
      sourceId: item.id,
      sourceTitle: item.title?.trim() || item.value.trim().slice(0, 120) || `素材 #${item.id}`,
    })
    closeMaterialDetailViewer(false)
    openWorkspaceModule('memory')
  }
  async function openMaterialDetailViewer(item: MaterialItem, trigger: HTMLElement | null) {
    // 中文注释：素材 ID 相同的重试也必须用独立代次；只比较 ID 会让较早请求覆盖较新的正文或错误状态。
    const requestSequence = invalidateMaterialDetailRequest()
    materialDetailTriggerRef.current = trigger
    resetMaterialDetailVersionState()
    const cacheKey = materialDetailCacheKey(item)
    const cached = materialDetailCacheRef.current.get(cacheKey)
    if (cached) {
      setMaterialDetailViewer({ ...cached, loading: false, errorMessage: undefined })
      setMaterialDetailExpandedKeys(new Set())
      return
    }

    // 纯文本详情同样需要服务端返回不可变来源快照，不能只在存在附件时加载详情。
    setMaterialDetailViewer({ item, assets: [], loading: true, errorMessage: undefined })
    setMaterialDetailExpandedKeys(new Set())

    const controller = new AbortController()
    materialDetailRequestRef.current = { sequence: requestSequence, controller }
    try {
      const detail = await materialBackend.getMaterialDetail(item.id, { signal: controller.signal })
      if (controller.signal.aborted || materialDetailRequestRef.current.sequence !== requestSequence) return
      rememberMaterialDetail(materialDetailCacheRef.current, cacheKey, detail)
      setMaterialDetailViewer({ ...detail, loading: false, errorMessage: undefined })
    } catch (error) {
      if (
        controller.signal.aborted
        || materialDetailRequestRef.current.sequence !== requestSequence
        || isBackendAbortError(error)
      ) return
      const message = errorMessage(error)
      setMaterialDetailViewer((current) =>
        current?.item.id === item.id ? { ...current, loading: false, errorMessage: message } : current,
      )
    } finally {
      if (materialDetailRequestRef.current.sequence === requestSequence) {
        materialDetailRequestRef.current = { sequence: requestSequence, controller: null }
      }
    }
  }
  function retryMaterialDetailViewer() {
    const item = materialDetailViewer?.item
    if (!item) return
    void openMaterialDetailViewer(item, materialDetailTriggerRef.current)
  }
  const materialSectionRandomActions = createMaterialSectionRandomActions({
    browserMode,
    applyData,
    setNotice,
    exportTextFile: fileBackend.exportTextFile,
    saveGenerationHistory: generationBackend.saveGenerationHistory,
    generateServerCandidateSelection: randomSelectionBackend.generateServerCandidateSelection,
    loadMaterialDetail: materialBackend.getMaterialDetail,
    openMaterialDetail: (item) => openMaterialDetailViewer(item, null),
    openRandomMode: () => dispatchMaterialDetailVersion({ type: 'setMode', mode: 'random' }),
  })
  async function loadMaterialDetailVersions(itemId = materialDetailViewer?.item.id) {
    if (!itemId) return
    const requestSequence = invalidateMaterialVersionRequest()
    const controller = new AbortController()
    materialVersionRequestRef.current = { sequence: requestSequence, controller }
    dispatchMaterialDetailVersion({ type: 'loadStart' })
    try {
      const versions = await materialBackend.loadMaterialVersions(itemId, 30, { signal: controller.signal })
      if (controller.signal.aborted || materialVersionRequestRef.current.sequence !== requestSequence) return
      dispatchMaterialDetailVersion({ type: 'loadSuccess', versions })
    } catch (error) {
      if (
        controller.signal.aborted
        || materialVersionRequestRef.current.sequence !== requestSequence
        || isBackendAbortError(error)
      ) return
      dispatchMaterialDetailVersion({ type: 'loadError', message: errorMessage(error) })
    } finally {
      if (materialVersionRequestRef.current.sequence === requestSequence) {
        materialVersionRequestRef.current = { sequence: requestSequence, controller: null }
      }
    }
  }
  function changeMaterialDetailMode(mode: MaterialDetailMode) {
    dispatchMaterialDetailVersion({ type: 'setMode', mode })
    if (mode === 'versions' && materialDetailViewer && !materialDetailVersions.length && !materialDetailVersionsLoading) {
      void loadMaterialDetailVersions(materialDetailViewer.item.id)
    }
  }
  function materialVersionRestoreDisabledReason(version: MaterialVersionEntry) {
    const snapshot = version.before
    if (!snapshot) return '这条记录没有变更前快照，不能恢复'
    if (snapshot.deletedAt) return '这个快照来自已删除状态，不能直接恢复'
    if (!materialDetailViewer) return '素材详情未打开'
    if (materialDetailViewer.loading) return '素材详情仍在读取'
    if (snapshot.id !== materialDetailViewer.item.id) return '版本记录和当前素材不一致'
    const restoreAssetIds = (snapshot.assets ?? []).map((asset) => Number(asset.id)).filter(Boolean)
    const currentAssetIds = new Set(materialDetailViewer.assets.map((asset) => asset.id))
    const missingAssetCount = restoreAssetIds.filter((assetId) => !currentAssetIds.has(assetId)).length
    if (missingAssetCount) return `旧版本引用的 ${missingAssetCount} 张图片已不在当前素材中，不能安全恢复`
    if (!materialVersionRestoreText(snapshot).trim() && !restoreAssetIds.length) return '旧版本没有可恢复内容'
    return null
  }
  async function restoreMaterialVersion(version: MaterialVersionEntry) {
    const reason = materialVersionRestoreDisabledReason(version)
    if (reason) {
      setNotice(reason)
      return
    }
    const snapshot = version.before
    if (!snapshot) return
    const detailRequestSequence = invalidateMaterialDetailRequest()
    dispatchMaterialDetailVersion({ type: 'restoreStart', versionId: version.id })
    try {
      await runAction(async () => {
        const result = await materialBackend.restoreMaterialVersion(
	          version.id,
	          snapshot.id,
	          materialDetailViewer?.item.groupId ?? snapshot.groupId ?? selectedGroupId ?? null,
	        )
        applyData(result.data)
        materialDetailCacheRef.current.clear()
        const nextItem = result.data.items.find((item) => item.id === snapshot.id)
        if (!nextItem) {
          if (materialDetailRequestRef.current.sequence === detailRequestSequence) setMaterialDetailViewer(null)
          setNotice('版本已恢复，但素材已不在当前列表中')
          return
        }
        if (materialDetailRequestRef.current.sequence !== detailRequestSequence) return
        // 恢复成功后立即换成新条目，避免详情回读期间继续展示恢复前的旧正文。
        setMaterialDetailViewer({ item: nextItem, assets: [], loading: true, errorMessage: undefined })
        const controller = new AbortController()
        materialDetailRequestRef.current = { sequence: detailRequestSequence, controller }
        let detail: MaterialDetail
        try {
          detail = await materialBackend.getMaterialDetail(nextItem.id, { signal: controller.signal })
        } catch (error) {
          if (
            controller.signal.aborted
            || materialDetailRequestRef.current.sequence !== detailRequestSequence
            || isBackendAbortError(error)
          ) return
          setMaterialDetailViewer({ item: nextItem, assets: [], loading: false, errorMessage: errorMessage(error) })
          setMaterialDetailExpandedKeys(new Set())
          setNotice(`已恢复到 ${version.createdAt} 之前的版本，但详情读取失败，请重试`)
          return
        } finally {
          if (materialDetailRequestRef.current.sequence === detailRequestSequence) {
            materialDetailRequestRef.current = { sequence: detailRequestSequence, controller: null }
          }
        }
        if (materialDetailRequestRef.current.sequence !== detailRequestSequence) return
        setMaterialDetailViewer({ ...detail, loading: false, errorMessage: undefined })
        setMaterialDetailExpandedKeys(new Set())
        dispatchMaterialDetailVersion({ type: 'setMode', mode: 'versions' })
        await loadMaterialDetailVersions(nextItem.id)
        setNotice(`已恢复到 ${version.createdAt} 之前的版本`)
      })
    } finally {
      dispatchMaterialDetailVersion({ type: 'restoreEnd' })
    }
  }
  function editMaterialFromDetail() {
    const item = materialDetailViewer?.item
    if (!item) return
    closeMaterialDetailViewer(false)
    beginMaterialEdit(item)
  }
  function beginMaterialEdit(item: MaterialItem) {
    if (isComplexMaterial(item) || Boolean(data?.groups.find((group) => group.id === item.groupId)?.fieldSchema?.fields.length)) {
      void openComplexMaterialEditor(item)
      return
    }
    setEditingItemId(item.id)
  }
  function handleMaterialDetailKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      closeMaterialDetailViewer()
      return
    }
    if (event.key !== 'Tab') return

    const dialog = materialDetailDialogRef.current
    const focusable = dialog ? focusableElements(dialog) : []
    if (!dialog || !focusable.length) {
      event.preventDefault()
      dialog?.focus()
      return
    }

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (event.shiftKey && (!active || active === first || !dialog.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }
  async function openComplexMaterialEditor(item: MaterialItem) {
    setComplexEditorItem(item)
    setComplexEditorAssets([])
    setComplexEditorNewImages([])
    setComplexEditorTitle(item.title ?? '')
    setComplexEditorText(item.itemType === 'text' ? item.value : '')
    setComplexEditorEnabled(item.enabled)
    setComplexEditorWeight(normalizedWeight(item.weight))
    setComplexEditorCustomFields(item.customFields ?? {})
    setComplexEditorLoading(true)
    try {
      const detail = await materialBackend.getMaterialDetail(item.id)
      setComplexEditorItem(detail.item)
      setComplexEditorAssets(detail.assets)
      setComplexEditorTitle(detail.item.title ?? '')
      setComplexEditorText(detail.item.itemType === 'image' || detail.item.itemType === 'gallery' ? '' : detail.item.value)
      setComplexEditorEnabled(detail.item.enabled)
      setComplexEditorWeight(normalizedWeight(detail.item.weight))
      setComplexEditorCustomFields(detail.item.customFields ?? {})
    } catch (error) {
      closeComplexMaterialEditor()
      setNotice(errorMessage(error))
    } finally {
      setComplexEditorLoading(false)
    }
  }
  function addComplexEditorImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setNotice(warning)
    setComplexEditorNewImages((current) => {
      const available = Math.max(0, MAX_IMAGES_PER_MATERIAL - complexEditorAssets.length)
      const next = [...current]
      const existing = new Set(
        current.map((file) => `${file.name}:${file.size}:${file.lastModified}`),
      )
      for (const file of accepted) {
        const key = `${file.name}:${file.size}:${file.lastModified}`
        if (!existing.has(key) && next.length < available) {
          existing.add(key)
          next.push(file)
        }
      }
      if (accepted.length && next.length >= available) {
        setNotice(`单条素材最多保留 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
      }
      return next
    })
  }
  function moveComplexEditorAsset(index: number, direction: -1 | 1) {
    setComplexEditorAssets((current) => moveArrayItem(current, index, index + direction))
  }
  function moveComplexEditorNewImage(index: number, direction: -1 | 1) {
    setComplexEditorNewImages((current) => moveArrayItem(current, index, index + direction))
  }
  function handleComplexEditorPaste(event: ClipboardEvent) {
    const files = clipboardImageFiles(event, 'pasted-edit-image')
    if (!files.length) return
    event.preventDefault()
    addComplexEditorImages(files)
    setNotice(`已粘贴 ${files.length} 张图片`)
  }
  function handleComplexEditorTextPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    void pasteRichTextAtSelection(event, { currentValue: complexEditorText, imagePrefix: 'pasted-edit-image', targetRef: complexEditorTextAreaRef, update: setComplexEditorText, onImages: addComplexEditorImages, onNotice: setNotice })
  }
  async function saveComplexMaterialEditor() {
    if (!complexEditorItem) return
    if (!complexEditorText.trim() && !complexEditorAssets.length && !complexEditorNewImages.length) {
      setNotice('素材必须包含文本或图片')
      return
    }

    const itemId = complexEditorItem.id
    await runAction(async () => {
      const newImages = await materialImagePayloads(complexEditorNewImages, (done, total, label) =>
        setUploadProgress({ done, total, label }),
      )
      const result = await materialBackend.updateComplexItem({
        id: itemId,
        title: complexEditorTitle,
        text: complexEditorText,
        enabled: complexEditorEnabled,
        weight: normalizedWeight(complexEditorWeight),
        keepAssetIds: complexEditorAssets.map((asset) => asset.id),
        newImages,
        customFields: complexEditorCustomFields,
        autoDeduplicate, expectedRevision: complexEditorItem.revision, requestId: randomId(),
      })
      closeComplexMaterialEditor()
      applyData(result.data)
      setNotice(result.message)
      setUploadProgress(null)
    })
  }
  async function addCurrentComplexDraft() {
    await waitForPendingPaste()
    const text = complexTextAreaRef.current?.value ?? complexText
    if (!text.trim() && !complexImages.length) {
      setNotice('请输入文本或选择图片')
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }
    if (complexDrafts.length >= MAX_COMPLEX_MATERIAL_ITEMS) {
      setNotice(`一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材`)
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }
    setComplexDrafts((current) => [
      ...current,
      {
        id: randomId(),
        title: complexTitle.trim(),
        text,
        images: complexImages,
        sourceArtifact: withCanonicalSourceText(complexSourceArtifactRef.current, text, complexImages),
      },
    ])
    setComplexTitle('')
    setComplexText('')
    complexSourceArtifactRef.current = null
    setComplexSourceArtifact(null)
    setComplexImages([])
    setNotice('已加入待保存列表')
    focusAfterStateUpdate(complexTextAreaRef.current)
  }
  function smartSeparateComplexText() {
    const sourceText = complexTextAreaRef.current?.value ?? complexText
    if (!sourceText.trim()) {
      setNotice('请输入需要智能分隔的文本')
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }

    const settings = normalizeSmartSeparatorSettings({
      ...smartSeparatorSettings,
      separator: complexSeparator,
    })
    setSmartSeparatorPreview(createSmartSeparatorPreview(sourceText, settings))
  }
  function updateSmartSeparatorPreview(partial: Partial<SmartSeparatorSettings>) {
    setSmartSeparatorPreview((current) => {
      if (!current) return current
      const settings = normalizeSmartSeparatorSettings({ ...current.settings, ...partial })
      return createSmartSeparatorPreview(current.sourceText, settings)
    })
  }
  function saveSmartSeparatorSettings(settings: SmartSeparatorSettings) {
    const normalized = normalizeSmartSeparatorSettings(settings)
    setSmartSeparatorSettings(normalized)
    setComplexSeparator(normalized.separator)
    writeSmartSeparatorSettings(normalized)
    setNotice('已保存智能分隔配置')
  }
  function applySmartSeparatorPreview() {
    const preview = smartSeparatorPreview
    if (!preview) return
    saveSmartSeparatorSettings(preview.settings)
    setComplexText(preview.result.text)
    setSmartSeparatorPreview(null)
    setNotice(smartSeparatorNotice(
      preview.result,
      complexDrafts.length + preview.result.blockCount > MAX_COMPLEX_MATERIAL_ITEMS,
    ))
    focusAfterStateUpdate(complexTextAreaRef.current)
  }
  function splitComplexTextIntoDrafts() {
    const separator = complexSeparator
    if (!separator) {
      setNotice('请输入分隔符')
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }
    if (complexImages.length) {
      setNotice('批量拆分文本时请先将当前图片组加入待保存列表')
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }

    const blocks = (complexTextAreaRef.current?.value ?? complexText)
      .split(separator)
      .map((block) => block.trim())
      .filter(Boolean)
    if (!blocks.length) {
      setNotice('没有可以拆分的文本块')
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }
    if (complexDrafts.length + blocks.length > MAX_COMPLEX_MATERIAL_ITEMS) {
      setNotice(`一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材`)
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }
    setComplexDrafts((current) => [
      ...current,
      ...blocks.map((text) => ({
        id: randomId(),
        title: blocks.length === 1 ? complexTitle.trim() : '',
        text,
        images: [],
      })),
    ])
    setComplexTitle('')
    setComplexText('')
    setComplexSourceArtifact(null)
    setNotice(`已加入 ${blocks.length} 条文本块`)
    focusAfterStateUpdate(complexTextAreaRef.current)
  }
  function updateComplexDraftTitle(draftId: string, title: string) {
    setComplexDrafts((current) =>
      current.map((draft) =>
        draft.id === draftId ? { ...draft, title: title.slice(0, 200) } : draft,
      ),
    )
  }
  function toggleComplexDraftPreview(draftId: string) {
    setExpandedComplexDraftIds((current) => {
      const next = new Set(current)
      if (next.has(draftId)) {
        next.delete(draftId)
      } else {
        next.add(draftId)
      }
      return next
    })
  }
  function removeComplexDraft(draftId: string) {
    setExpandedComplexDraftIds((current) => {
      const next = new Set(current)
      next.delete(draftId)
      return next
    })
    setComplexDrafts((current) => current.filter((draft) => draft.id !== draftId))
  }
  async function saveComplexMaterials() {
    if (selectedGroupId === null) {
      setNotice('请先选择素材库')
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }
    if (!complexDrafts.length) {
      setNotice('请先把素材加入待保存列表')
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }

    const activeGroupId = selectedGroupId
    const saveResult = await saveComplexDraftEntries(complexDrafts, activeGroupId)
    const acceptedCount = saveResult.savedCount + (saveResult.queuedCount ?? 0)
    if (!acceptedCount) return
    setComplexDrafts((current) => current.slice(acceptedCount))
    setExpandedComplexDraftIds(new Set())
    if (saveResult.ok) {
      setComplexTitle('')
      setComplexText('')
      setComplexSourceArtifact(null)
      setComplexImages([])
    }
    focusAfterStateUpdate(complexTextAreaRef.current)
  }
  function addDocumentDrafts(drafts: DocumentImportDraft[]) {
    if (!drafts.length) {
      setNotice('没有可加入的文档块')
      return false
    }
    const available = Math.max(0, MAX_COMPLEX_MATERIAL_ITEMS - complexDrafts.length)
    if (drafts.length > available) {
      setNotice(`待保存列表最多 ${MAX_COMPLEX_MATERIAL_ITEMS} 条，当前还能加入 ${available} 条；可在文档弹窗中直接保存`)
      return false
    }
    setComplexDrafts((current) => [
      ...current,
      ...drafts.map((draft) => ({
        id: randomId(),
        title: draft.title,
        text: draft.text,
        images: draft.images,
        tags: draft.tags,
        sourceLabel: draft.sourceLabel,
        pageNumber: draft.pageNumber,
        targetGroupId: draft.targetGroupId,
        sourceMeta: draft.sourceMeta,
      })),
    ])
    setMaterialInputMode('complex')
    setNotice(`已加入 ${drafts.length} 个文档块到待保存列表`)
    focusAfterStateUpdate(complexTextAreaRef.current)
    return true
  }
  async function saveDocumentDrafts(drafts: DocumentImportDraft[]) {
    if (selectedGroupId === null) {
      setNotice('请先选择素材库')
      return { ok: false, savedCount: 0, failedMessage: '请先选择素材库' }
    }
    // 中文注释：文档切片数量不设硬上限，保存时按稳定的单任务容量分批提交后台队列。
    return saveDocumentDraftBatches(drafts, MAX_COMPLEX_MATERIAL_ITEMS, (batch, savedBeforeBatch, totalCount) =>
      saveComplexDraftEntries(batch, selectedGroupId, totalCount > batch.length
        ? `已从文档分批暂存 ${savedBeforeBatch + batch.length}/${totalCount} 条素材`
        : `已从文档直接保存 ${totalCount} 条素材`), yieldToMainThread)
  }
  function handleComplexTitleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!statusOk || busy || event.nativeEvent.isComposing || event.key !== 'Enter') return
    event.preventDefault()
    void addCurrentComplexDraft()
  }
  function handleComplexTextKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!statusOk || busy || event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      void addCurrentComplexDraft()
    }
  }
  function handleComplexSeparatorKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!statusOk || busy || event.nativeEvent.isComposing || event.key !== 'Enter') return
    event.preventDefault()
    splitComplexTextIntoDrafts()
  }
  function handleComplexDraftListKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!statusOk || busy || event.nativeEvent.isComposing) return
    const target = event.target instanceof HTMLElement ? event.target : null
    if (event.key === 'Enter') {
      if (target?.closest('button')) return
      event.preventDefault()
      void saveComplexMaterials()
    }
    if (event.key === 'Delete') {
      if (target?.closest('input, textarea, [contenteditable="true"]')) return
      const row = target?.closest<HTMLElement>('[data-complex-draft-id]')
      const draftId = row?.dataset.complexDraftId
      if (!draftId) return
      event.preventDefault()
      removeComplexDraft(draftId)
    }
  }
  async function undoLastSave() {
    if (!lastSave?.itemIds.length) return
    await runAction(async () => {
      const result = await materialBackend.batchDeleteItems(lastSave.itemIds, lastSave.groupId)
      setLastSave(null)
      bulkInputSnapshotRef.current = bulkTextareaRef.current?.value ?? bulkInput
      applyData(result.data)
      setNotice(`已撤回上次保存，删除 ${lastSave.itemIds.length} 条素材`)
    })
  }
  async function openImportPreview(target: ImportTarget) {
    if (target === 'materials' && selectedGroupId === null) {
      setNotice('请先选择素材库')
      return
    }
    if (target === 'quotes' && selectedQuoteGroupId === null) {
      setNotice('请先选择语录库')
      return
    }
    await runAction(async () => {
      const imported = await readImportFile()
      if (!imported) return
      const existingEntries =
        target === 'materials'
          ? currentItems
              .filter((item) => item.itemType === 'text')
              .map((item) => ({ id: item.id, value: item.value }))
          : quoteItemsForGroup.map((item) => ({ id: item.id, value: item.value }))
      const rows = buildImportPreviewRows(imported.values, existingEntries)
      if (!rows.length) {
        setNotice('导入文件中没有可用内容')
        return
      }
      setImportPreview({
        target,
        fileName: imported.fileName,
        rows,
        strategy: 'skip',
      })
    })
  }
  async function readImportFile() {
    const imported = await pickBinaryFileFromBrowser(IMPORT_FILE_ACCEPT)
    if (!imported) {
      if (browserMode) return null
      const textImport = await fileBackend.importTextFile()
      if (!textImport) return null
      return {
        fileName: textImport.fileName,
        values: parseMaterialLines(normalizeImportedText(textImport.content, textImport.fileName)),
      }
    }
    return {
      fileName: imported.fileName,
      values: await importedValuesFromBinary(imported),
    }
  }
  async function confirmImportPreview() {
    if (!importPreview) return
    const preview = importPreview
    const values = preview.rows
      .filter((row) => preview.strategy === 'keep' || row.status === 'new')
      .map((row) => row.value)
    const updates = preview.rows.filter(
      (row) =>
        (preview.strategy === 'merge' || preview.strategy === 'replace') &&
        row.status === 'existing' &&
        row.existingId,
    )
    if (!values.length && !updates.length) {
      setNotice('没有内容需要导入或更新')
      setImportPreview(null)
      return
    }
    await runAction(async () => {
      let result: MutationResult | InvalidationMutationResult | null = null
      let updatedCount = 0
      if (preview.target === 'materials') {
        if (selectedGroupId === null) throw new Error('请先选择素材库')
        const itemById = new Map(currentItems.map((item) => [item.id, item]))
        const changed = (await runBoundedTasks(updates, IMPORT_PREVIEW_UPDATE_CONCURRENCY, async (row) => {
          const item = row.existingId ? itemById.get(row.existingId) : null
          if (!item) return null
          const nextValue =
            preview.strategy === 'merge' ? mergeTaggedText(item.value, row.value) : row.value
          const nextEnabled = row.enabled ?? item.enabled
          const nextWeight = row.weight ?? item.weight
          if (
            nextValue.trim() === item.value.trim() &&
            nextEnabled === item.enabled &&
            nextWeight === item.weight
          ) return null
          return materialBackend.updateItem(item.id, nextValue, nextEnabled, nextWeight)
        })).filter((value) => value !== null)
        updatedCount += changed.length
        if (changed.length) result = changed[changed.length - 1]
        if (values.length) {
          result = await materialBackend.addItems(selectedGroupId, values.join('\n'), preview.strategy !== 'keep')
        }
        if (!result) {
          result = {
            message: '没有内容需要更新',
            data: await appBackend.loadAppData(selectedGroupId),
          }
        }
        applyData(result.data)
        setNotice(importResultMessage(preview, values.length, updatedCount, result.message))
      } else {
        if (selectedQuoteGroupId === null) throw new Error('请先选择语录库')
        const quoteById = new Map(quoteItemsForGroup.map((quote) => [quote.id, quote]))
        const changed = (await runBoundedTasks(updates, IMPORT_PREVIEW_UPDATE_CONCURRENCY, async (row) => {
          const quote = row.existingId ? quoteById.get(row.existingId) : null
          if (!quote) return null
          const nextValue =
            preview.strategy === 'merge' ? mergeTaggedText(quote.value, row.value) : row.value
          const nextEnabled = row.enabled ?? quote.enabled
          const nextWeight = row.weight ?? quote.weight
          if (
            nextValue.trim() === quote.value.trim() &&
            nextEnabled === quote.enabled &&
            nextWeight === quote.weight
          ) return null
          return quoteBackend.updateQuote(quote.id, nextValue, nextEnabled, nextWeight, quote.pinned, selectedGroupId)
        })).filter((value) => value !== null)
        updatedCount += changed.length
        if (changed.length) result = changed[changed.length - 1]
        if (values.length) {
          result = await quoteBackend.addQuotes(selectedQuoteGroupId, values.join('\n'), preview.strategy !== 'keep', selectedGroupId)
        }
        if (!result) {
          result = {
            message: '没有内容需要更新',
            data: await appBackend.loadAppData(selectedGroupId),
          }
        }
        applyData(result.data)
        setNotice(importResultMessage(preview, values.length, updatedCount, result.message))
      }
      setImportPreview(null)
    })
  }
  function importText() {
    openDocumentImport()
  }

  function updateResultRows(nextRows: ResultDraftRow[]) {
    setResultRows(nextRows)
    setResultText(formatGeneratedRows(
      nextRows,
      resultDisplayFormat,
      resultDisplayIncludeIndex,
      resultRuleSnapshot?.outputTemplate ?? outputTemplate,
    ))
    setResultCount(nextRows.length)
  }

  function toggleResultRowLock(index: number) {
    setResultRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, locked: !row.locked } : row))
  }

  function setAllResultRowLocks(locked: boolean) {
    setResultRows((current) => current.map((row) => ({ ...row, locked })))
  }

  function editResultRowValue(index: number, value: string) {
    const nextRows = resultRows.map((row, rowIndex) => rowIndex === index ? { ...row, value } : row)
    updateResultRows(nextRows)
  }

  async function rerollResultRow(index: number) {
    if (!resultRows[index]) return
    await runAction(async () => {
      const previous = {
        selectedItemIds: resultRows.map((row) => Number(row.selection.item.id)).filter(Boolean),
        selectedUniqueKeys: resultRows.map((row) => row.selection.uniqueKey),
      }
      const drawn = await drawRandomBatch({
        count: 1,
        filters: randomBaseFilters,
        seed: randomSeed.trim() ? `${randomSeed.trim()}:reroll:${index}:${Date.now()}` : undefined,
        previous,
      })
      const replacement = resultDraftRowsFromSelections(drawn.selections)[0]
      if (!replacement) throw new Error('没有可替换的素材')
      const nextRows = resultRows.map((row, rowIndex) => rowIndex === index ? replacement : row)
      await applyDraftRows(nextRows, { ...drawn.meta, filters: randomBaseFilters }, '当前结果：已重抽')
      setNotice(`已重抽第 ${index + 1} 条`)
    })
  }

  async function refillUnlockedResults() {
    if (!resultRows.length) return
    const lockedRows = resultRows.filter((row) => row.locked)
    const targetCount = Math.max(lockedRows.length, Math.max(1, Math.floor(Number(generationCount) || resultRows.length)))
    const refillCount = targetCount - lockedRows.length
    if (!refillCount) {
      setNotice('已锁定全部结果，无需补抽')
      return
    }

    await runAction(async () => {
      const previous = {
        selectedItemIds: resultRows.map((row) => Number(row.selection.item.id)).filter(Boolean),
        selectedUniqueKeys: resultRows.map((row) => row.selection.uniqueKey),
      }
      const drawn = await drawRandomSelections(refillCount, randomSeed.trim() ? `${randomSeed.trim()}:refill:${Date.now()}` : '', previous)
      const replacements = resultDraftRowsFromSelections(drawn.selections)
      const nextRows: ResultDraftRow[] = []
      for (const row of resultRows) {
        nextRows.push(row.locked ? row : replacements.shift() as ResultDraftRow)
      }
      nextRows.push(...replacements)
      const compactRows = nextRows.filter(Boolean).slice(0, targetCount)
      await applyDraftRows(compactRows, drawn.meta, `当前结果：锁定 ${lockedRows.length} 条后补抽`)
      setNotice(`已保留 ${lockedRows.length} 条，补抽 ${refillCount} 条`)
    })
  }

  async function saveCurrentResultSet() {
    if (!resultText.trim()) return
    const name = resultSetName.trim() || generatedResultName(resultSource?.label ?? selectedGroup?.name ?? '结果集', resultCount)
    const resultItemIds = resultRows.map((row) => Number(row.selection.item.id)).filter(Boolean)
    const resultMeta = resultMediaPayload?.meta ?? { generatedAt: new Date().toISOString() }
    const historyGroupId: number | null = useMixedGroups ? null : selectedGroupId
    await runAction(async () => {
      const saved = await generationBackend.saveGenerationHistory({
        groupId: historyGroupId,
        sourceLabel: useMixedGroups ? generationSourceLabel : null,
        resultName: name,
        resultSet: true,
        favorite: true,
        countRequested: resultCount || resultItemIds.length || 1,
        allowRepeat,
        outputFormat: resultDisplayFormat,
        includeIndex: resultDisplayIncludeIndex,
        result: resultText,
        resultItemIds,
        resultMeta,
        ruleSnapshot: resultRuleSnapshot ?? randomRuleSnapshot(resultCount || resultItemIds.length || 1, historyGroupId, randomSeed.trim()),
      })
      if (saved.data) applyData(saved.data)
      setResultSetName(name)
      setResultSource({ historyId: saved.historyId, label: `结果集：${name}` })
      if (resultItemIds.length) {
        const detail = await historyBackend.loadHistoryDetail(saved.historyId)
        setResultMediaPayload(detail.payload ?? resultMediaPayload)
        setResultMediaAssets(detail.assets)
      }
      setNotice(`已保存结果集：${name}`)
    })
  }

  const sampleAutoGenerate = useSampleAutoGenerate({
    busy,
    canGenerate: isSmartViewSource
      ? (smartViews.find((view) => view.id === generationSourceScope.smartViewId)?.itemCount ?? 0) > 0
      : useMixedGroups ? activeMixedGroupIds.length > 0 : canGenerateFromCurrentGroup,
    onGenerate: generate,
    statusOk,
  })

  /** 中文注释：首启一键路径——把既有 SAMPLE_TEXT 直接入库，随后自动生成一次，让第一次点击就能看到结果。 */
  async function loadSampleMaterials() {
    await runAction(async () => {
      let groupId = selectedGroupId
      if (!groupId) {
        const created = await materialBackend.createGroup('示例素材库')
        groupId = created.data.activeGroupId
        if (!groupId) throw new Error('素材库创建失败')
      }
      const saved = await materialBackend.addItems(groupId, SAMPLE_TEXT, true)
      applyData(saved.data)
      // 中文注释：仅首启（整库为空）自动生成一次；老用户给空素材库补样例时不打断、不跳页。
      setNotice(libraryMaterialTotalCount === 0 ? '已载入示例素材，正在生成第一组结果' : '已载入示例素材，现在可以直接生成')
      if (libraryMaterialTotalCount === 0) sampleAutoGenerate.arm()
    })
  }

  async function createMaterialLibraryFromResult() {
    const values = parseResultForFullscreen(resultText, resultDisplayFormat, resultDisplayIncludeIndex)
      .map((value) => value.trim())
      .filter(Boolean)
    if (!values.length) {
      setNotice('当前结果没有可写入素材库的文本内容')
      return
    }
    const name = `${resultSetName.trim() || generatedResultName('结果素材库', values.length)} 素材库`
    await runAction(async () => {
      const created = await materialBackend.createGroup(name)
      const groupId = created.data.activeGroupId
      if (!groupId) throw new Error('素材库创建失败')
      const saved = await materialBackend.addItems(groupId, values.join('\n'), true)
      applyData(saved.data)
      setNotice(`已从结果创建素材库：${name}`)
    })
  }
  async function copyResult(text = resultText) {
    if (!text.trim()) return false
    try {
      await navigator.clipboard.writeText(text)
      setNotice('已复制')
      return true
    } catch {
      const copied = copyTextWithTemporaryTextarea(text)
      setNotice(copied ? '已复制' : '剪贴板拒绝了复制请求')
      return copied
    }
  }
  async function copyGeneratedResult(text = resultText, historyId = resultSource?.historyId) {
    if (!await copyResult(text)) return
    trackProductEvent('generation_copied', { correlationId: historyId })
  }
  async function shareGeneratedResult() {
    if (!resultText.trim()) return
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: resultText, title: resultSetName || '生成结果' })
        trackProductEvent('generation_shared', {
          correlationId: resultSource?.historyId,
          outcome: 'shared',
        })
        setNotice('已分享')
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    if (await copyResult(resultText)) {
      trackProductEvent('generation_shared', {
        correlationId: resultSource?.historyId,
        outcome: 'copied_fallback',
      })
      setNotice('当前环境不支持系统分享，已复制结果')
    }
  }
  async function exportResult(text = resultText) {
    if (!text.trim()) return
    const fileName = `random-results-${dateStamp()}.txt`
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, text)
      setNotice(`已下载：${exportedName}`)
      return
    }
    await runAction(async () => {
      const exportedPath = await fileBackend.exportTextFile(fileName, text)
      if (exportedPath) {
        setNotice(`已导出：${exportedPath}`)
      }
    })
  }
  const { exportRandomStats, requestClearRandomStats, runRandomSimulation } = useRandomSimulation({
    applyRandomStats,
    backend: {
      clearRandomStats: generationBackend.clearRandomStats,
      exportTextFile: fileBackend.exportTextFile,
      loadItemsForGroups: materialBackend.loadItemsForGroups,
      loadRandomStats: generationBackend.loadRandomStats,
      loadSmartViewItems: smartViewBackend.loadSmartViewItems,
    },
    requestConfirm,
    runAction,
    setNotice,
    setters: {
      setRandomSimulationRows,
      setRandomSimulationRunning,
    },
    state: {
      activeMixedGroupIds,
      allowRepeat,
      browserMode,
      data,
      enabledItems,
      excludePreviousResult,
      generationSourceScope,
      generationWeightMode,
      groupRatios,
      lastGeneratedItemIds,
      lastGeneratedUniqueKeys,
      randomExcludeScope,
      randomFairnessRule,
      randomSeed,
      randomSimulationRunning,
      randomStatsRows,
      selectedGroup,
      selectedGroupId,
      statusOk,
      useMixedGroups,
    },
  })
  const { applyPreset, requestDeletePreset, savePreset } = useGenerationPresetActions({
    applyData,
    backend: generationBackend,
    changeGenerationSource,
    persistSettings,
    requestConfirm,
    runAction,
    setNotice,
    setters: {
      setAllowRepeat,
      setGenerationCount,
      setIncludeIndex,
      setOutputFormat,
      setOutputTemplate,
      setPresetName,
      setSelectedPresetId,
    },
    state: {
      allowRepeat,
      data,
      generationCount,
      generationSourceScope,
      includeIndex,
      materialLibraryGroups,
      outputFormat,
      outputTemplate,
      presetName,
      selectedGroupId,
      selectedPreset,
    },
  })
  const {
    applyHistoryRule,
    copyHistory,
    exportFilteredHistory,
    exportHistory,
    openFeedbackHistory,
    openHistory,
    requestClearHistory,
    requestDeleteHistory,
    toggleHistoryFavorite,
  } = useHistoryActions({
    applyData,
    applyHistoryDetail,
    autoLoadedHistoryGroupRef,
    backend: historyBackend,
    clearResultMedia,
    copyGeneratedResult,
    exportResult,
    exportTextFile: fileBackend.exportTextFile,
    offlineEdits,
    openHistoryWorkspace: () => openWorkspaceModule('history'),
    patchOfflineHistoryEntry,
    persistSettings,
    requestConfirm,
    restoreMaterialSectionHistoryRule: materialSectionRandomActions.restoreHistoryRule,
    runAction,
    selectGroup,
    setNotice,
    setters: {
      setActiveGenerationFeedbackLoopId,
      setAllowRepeat,
      setExcludePreviousResult,
      setFavoriteHistoryIds,
      setFeedbackCenterOpen,
      setGenerationCount,
      setGenerationSourceScope,
      setGroupRatios,
      setIncludeIndex,
      setOutputFormat,
      setOutputTemplate,
      setRandomCooldownRounds,
      setRandomExcludeScope,
      setRandomFairnessMode,
      setRandomLongMissedBoost,
      setRandomMaxBoost,
      setRandomPityAfterMisses,
      setRandomRecentPenalty,
      setRandomSeed,
      setRandomWeightMode,
      setResultSource,
      setSelectedMixedGroupIds,
    },
    state: {
      browserMode,
      currentItems,
      data,
      favoriteHistoryIds,
      historyDateFilter,
      historyFavoriteOnly,
      historyGroupFilter,
      historyQueryPayload,
      historySearchTerm,
      outputTemplate,
      resultSource,
      selectedGroup,
      selectedGroupId,
      selectedHistory,
    },
    updateActiveWorkspaceModule,
  })
  const {
    adjustMemoryWeights,
    backfillMemory,
    batchHandleMemoryLeeches,
    beginMemoryReview,
    closeMemoryReview,
    exportMemoryReviews,
    loadMemoryTimeline,
    masterActiveMemoryReview,
    openMemoryCardManager,
    rateMemoryReview,
    requestMemoryNotificationPermission,
    resolveActiveMemorySnapshot,
    saveMemoryCardSelection,
    saveMemoryReviewNote,
    setMemoryNotificationEnabled,
    snoozeMemoryReminders,
    undoLastMemoryReview,
    updateMemoryReview,
  } = useMemoryActions({
    applyData,
    backend: memoryBackend,
    exportTextFile: fileBackend.exportTextFile,
    feedback,
    persistSettings,
    runAction,
    setNotice,
    setters: {
      setActiveLearningFeedbackLoopId,
      setActiveMemoryReview,
      setBusy,
      setMemoryActionNotice,
      setMemoryAnswerVisible,
      setMemoryCardManager,
      setMemoryConfidence,
      setMemoryNoteDraft,
      setMemoryReviewDetail,
      setMemoryStudyError,
      setMemoryTimeline,
      setMemoryTimelineTitle,
    },
    state: {
      activeLearningFeedbackLoopId,
      activeMemoryReview,
      browserMode,
      busy,
      data,
      memoryAnswerVisible,
      memoryCardManager,
      memoryNoteDraft,
      resultSource,
      selectedGroupId,
    },
  })
  async function installPwa() {
    if (!pwaPrompt) {
      setNotice('当前浏览器暂时没有提供安装入口，可在浏览器菜单中选择添加到主屏幕')
      return
    }
    await pwaPrompt.prompt()
    const choice = await pwaPrompt.userChoice
    clearPwaPrompt()
    setNotice(choice.outcome === 'accepted' ? '已开始安装应用' : '已取消安装')
  }

  const { exportBackup, importBackup } = useBackupActions({
    applyData,
    background,
    browserMode,
    data,
    fileBackend,
    opsBackend,
    requestConfirm,
    runAction,
    setNotice,
  })

  function automationRetentionBeforeDate(retentionDays: number) {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - Math.max(1, Math.floor(retentionDays)))
    const month = `${date.getMonth() + 1}`.padStart(2, '0')
    const day = `${date.getDate()}`.padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
  }

  // 中文注释：自动化任务只编排已有动作，避免生成、备份、导入和治理逻辑出现第二套实现。
  async function runAutomationTask(task: AutomationTaskConfig) {
    if (busy) return '当前正在执行其他操作，本轮自动化已跳过'
    if (!statusOk) throw new Error(LIBRARY_NOT_READY_NOTICE)

    if (task.kind === 'generate') {
      await generate()
      return '已完成定时生成'
    }
    if (task.kind === 'backup') {
      await exportBackup()
      return '已完成定时备份'
    }
    if (task.kind === 'history_cleanup') {
      const retentionDays = Math.max(1, Math.floor(task.historyRetentionDays ?? 90))
      const beforeDate = automationRetentionBeforeDate(retentionDays)
      await runAction(async () => {
        const next = await historyBackend.clearHistory({
          ...historyQueryPayload,
          groupFilter: 'all',
          searchTerm: '',
          date: '',
          favoriteOnly: false,
          sortMode: 'oldest',
          beforeDate,
          offset: 0,
        })
        applyData(next)
        clearResultMedia()
        setResultSource(null)
        setNotice(`已清理 ${beforeDate} 前的历史记录`)
      })
      return `已清理 ${beforeDate} 前的历史记录`
    }
    if (task.kind === 'media_check') {
      await runMediaConsistencyCheck()
      return '已完成定时媒体巡检'
    }
    if (task.kind === 'memory_reminder') {
      const dueCount = data?.memory.dueReviews.length ?? 0
      const message = data?.memory.summary.notificationText || (dueCount ? `有 ${dueCount} 条复习到期` : '暂无到期复习')
      setMemoryActionNotice(message)
      if (dueCount > 0 || data?.memory.summary.shouldNotify) {
        updateActiveWorkspaceModule('memory')
        setMobileView(mobileViewForWorkspace('memory'))
      }
      return message
    }
    if (task.kind === 'directory_import') {
      const targetGroupId = task.directoryTargetGroupId
      if (targetGroupId && data?.groups.some((group) => group.id === targetGroupId)) {
        await selectGroup(targetGroupId)
      }
      openDocumentImport()
      updateActiveWorkspaceModule('materials')
      setMobileView(mobileViewForWorkspace('materials'))
      const path = task.directoryPath?.trim()
      return path ? `已打开导入入口：${path}` : '已打开导入入口'
    }
    if (task.kind === 'post_import_rules') {
      const ok = await applyAutoTagRules()
      if (!ok) throw new Error('自动打标签规则执行失败')
      return '已执行导入后自动规则'
    }
    return '自动化任务已完成'
  }
  function openWorkspaceModule(module: WorkspaceModule) {
    void preloadWorkspaceModule(module)
    updateActiveWorkspaceModule(module)
    setMaterialLibraryDialogOpen(false)
    background.setLibraryOpen(false)
    setMobileView(mobileViewForWorkspace(module))
    rememberRecentOpen({
      id: `module:${module}`,
      kind: 'module',
      title: workspaceModuleLabel(module),
      subtitle: workspaceRegistration(module).section,
      module,
    })
  }

  function openGlobalSearchCommand(query = '') {
    if (viewportWidthBucket < 781 && mobileView === 'groups' && !query.trim()) {
      globalSearchInputRef.current?.blur()
      setMobileView(mobileViewForWorkspace(activeWorkspaceModule))
      return
    }
    setMaterialLibraryDialogOpen(false)
    background.setLibraryOpen(false)
    setMobileView('groups')
    if (query.trim()) {
      const normalizedQuery = query.trim()
      globalSearch.setQuery(normalizedQuery)
      rememberRecentOpen({
        id: `global-search:${normalizedQuery}`,
        kind: 'global_search',
        title: normalizedQuery,
        subtitle: '全局搜索',
        query: normalizedQuery,
      })
    }
    window.requestAnimationFrame(() => globalSearchInputRef.current?.focus({ preventScroll: true }))
  }

  function openSystemSettingsCommand() {
    setSystemSettingsInitialLevel('basic')
    setSystemTagSearchTerm('')
    setMysqlSettingsOpen(true)
  }

  /** 中文注释：素材库工具栏与命令面板的「背景库」入口——直达设置对话框的个性化页签。 */
  function openSystemSettingsPersonalization() {
    setSystemSettingsInitialLevel('personalization')
    setSystemTagSearchTerm('')
    setMysqlSettingsOpen(true)
  }

  function openSystemDiagnosticsCommand() {
    setSystemSettingsInitialLevel('advanced')
    setSystemTagSearchTerm('')
    setMysqlSettingsOpen(true)
  }

  function openDocumentImportCommand() {
    openWorkspaceModule('materials')
    openDocumentImport()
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

  async function openGlobalSearchResult(result: GlobalSearchResult) {
    const query = globalSearchNavigationQuery(result)
    const syntax = globalSearch.result?.syntax
    setMaterialLibraryDialogOpen(false)
    background.setLibraryOpen(false)
    rememberRecentOpen({
      id: `global-search-result:${result.kind}:${result.targetId}:${result.groupId ?? 'none'}`,
      kind: result.kind === 'material' && result.groupId ? 'material_group' : 'global_search',
      title: result.title,
      subtitle: result.sourceLabel || '全局搜索结果',
      module: result.kind === 'material'
        ? 'materials'
        : result.kind === 'history'
          ? 'history'
          : undefined,
      groupId: result.groupId ?? undefined,
      query,
    })

    if (result.kind === 'material') {
      if (result.groupId && result.groupId !== selectedGroupId) {
        const opened = await selectGroup(result.groupId)
        if (!opened) return
      }
      setSearchTerm(query)
      setMaterialSearchQuery(query)
      setMaterialStatusFilter('all')
      setMaterialTypeFilter(
        syntax?.typeFilter === 'image' || syntax?.typeFilter === 'gallery' || syntax?.typeFilter === 'text' || syntax?.typeFilter === 'mixed'
          ? syntax.typeFilter
          : 'all',
      )
      setMaterialWeightFilter('all')
      setMaterialTagFilter(syntax?.tags[0] ?? '')
      setMaterialSourceFilter('')
      updateActiveWorkspaceModule('materials')
      setMobileView('materials')
      setNotice(`已定位到素材：${result.title}`)
      return
    }

    if (result.kind === 'quote') {
      if (result.groupId) selectQuoteGroup(result.groupId)
      updateQuoteSpotlightPreference({ mode: 'random' })
      setCurrentQuoteId(result.targetId)
      setQuoteSearchTerm(query)
      setQuoteStatusFilter('all')
      setQuoteTagFilter(syntax?.tags[0] ?? '')
      setQuoteManagerOpen(true)
      setNotice(`已打开语录：${result.title}`)
      return
    }

    if (result.kind === 'history') {
      setHistorySearchTerm(query)
      setHistorySearchQuery(query)
      setHistoryGroupFilter(result.groupId ? `group:${result.groupId}` : 'all')
      setHistoryDateFilter('')
      setHistoryFavoriteOnly(false)
      updateActiveWorkspaceModule('history')
      setMobileView('history')
      setNotice(`已定位到历史：${result.title}`)
      return
    }

    if (result.kind === 'import') {
      setImportTaskSearch(query || String(result.targetId))
      openWorkspaceModule('materials')
      setImportTasksSheetOpen(true)
      setNotice(`已定位到导入任务：${result.title}`)
      return
    }

    setSystemTagSearchTerm(query)
    setMysqlSettingsOpen(true)
    setNotice(`已打开标签中心：${result.title}`)
  }
  async function openMaterialLibrary(groupId: number, event?: ReactMouseEvent<HTMLElement>) {
    if (!statusOk || busy) return false
    materialLibraryTriggerRef.current = event?.currentTarget ?? (document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null)
    updateActiveWorkspaceModule('materials')
    setMobileView('materials')
    bulkInputReloadGroupRef.current = groupId
    const loaded = groupId !== selectedGroupId
      ? await selectGroup(groupId)
      : await loadAppResource('materials', [groupId])
    if (!loaded) {
      if (bulkInputReloadGroupRef.current === groupId) bulkInputReloadGroupRef.current = null
      return false
    }
    setMaterialLibraryDialogOpen(true)
    const group = materialLibraryGroups.find((item) => item.id === groupId)
    rememberRecentOpen({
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
    if (view === 'mysql') {
      setSystemTagSearchTerm('')
      setMysqlSettingsOpen(true)
      return
    }
    setMobileView(view)
    if (view === 'groups' || view === 'materials') {
      updateActiveWorkspaceModule('materials')
    }
    if (view === 'generator' || view === 'history' || view === 'memory' || view === 'exam' || view === 'knowledge' || view === 'bazi') {
      updateActiveWorkspaceModule(view)
    }
  }

  const workspacePermissions = useMemo<ReadonlySet<string>>(() => new Set(['*']), [])
  // 中文注释：命令条目仅在面板打开时构建（关闭态渲染零成本）；打开期间每次渲染重建，disabled 等状态始终取最新值。
  const commandPaletteItems = !commandPaletteOpen ? [] : buildAppCommandPaletteItems({
    busy,
    currentQuoteValue: currentQuote?.value ?? '',
    fallbackResultCount: fallbackResultItems.length,
    historyTotal: data?.historyPage?.total ?? selectedHistory.length,
    materialGroups: materialLibraryGroups,
    memoryDueCount: data?.memory.dueReviews.length ?? 0,
    moduleOrder: workspaceModuleOrder,
    onOpenWidgetPreview: () => setWidgetPreviewOpen(true),
    permissions: workspacePermissions,
    randomCandidateSummary,
    randomPoolError: randomPoolRisk.errors[0],
    resultCount,
    resultText,
    selectedGroup,
    selectedGroupId,
    selectedQuoteGroupName: selectedQuoteGroup?.name ?? '',
    statusMessage,
    statusOk,
    onCopyCurrentQuote: copyCurrentQuote,
    onCopyResult: copyGeneratedResult,
    onCreateStarterData: createStarterExampleData,
    onGenerate: generate,
    onOpenDocumentImport: openDocumentImportCommand,
    onOpenGlobalSearch: () => openGlobalSearchCommand(),
    onOpenMaterialLibrary: async (groupId) => { await openMaterialLibrary(groupId) },
    onOpenPersonalizationSettings: openSystemSettingsPersonalization,
    onOpenQuoteManager: () => setQuoteManagerOpen(true),
    onOpenSystemSettings: openSystemSettingsCommand,
    onOpenWorkspace: openWorkspaceModule,
    onRefreshData: refreshData,
    onToggleThemeMode: toggleThemeMode,
  })

  useCommandPaletteShortcuts({
    accessUnlocked,
    busy,
    canGenerate: statusOk && !randomPoolRisk.errors[0],
    moduleOrder: workspaceModuleOrder,
    resultText,
    selectedGroupId,
    statusOk,
    onCopyResult: copyGeneratedResult,
    onGenerate: generate,
    onOpenDocumentImport: openDocumentImportCommand,
    onOpenGlobalSearch: () => openGlobalSearchCommand(),
    onOpenMaterialLibrary: async (groupId) => { await openMaterialLibrary(groupId) },
    onOpenWorkspace: openWorkspaceModule,
    onToggleThemeMode: toggleThemeMode,
    onTogglePalette: () => setCommandPaletteOpen(),
  })

  useDesktopMenuCommands({
    onOpenCommandPalette: () => setCommandPaletteOpen(true),
    onOpenDiagnostics: openSystemDiagnosticsCommand,
    onOpenDocumentImport: openDocumentImportCommand,
    onOpenSettings: openSystemSettingsCommand,
    onToggleInspector: toggleInspector,
  })

  const openMaterialListRow = useStableEvent(
    (item: MaterialItem, trigger: HTMLElement) => openMaterialDetailViewer(item, trigger),
  )
  const selectMaterialListRow = useStableEvent((itemId: number) => toggleSelectItem(itemId))
  const toggleMaterialListRow = useStableEvent((item: MaterialItem) => toggleItem(item))
  const editMaterialListRow = useStableEvent((item: MaterialItem) => beginMaterialEdit(item))
  const favoriteMaterialListRow = useStableEvent(
    (item: MaterialItem) => updateMaterialMeta(item, { favorite: !item.favorite }),
  )
  const pinMaterialListRow = useStableEvent(
    (item: MaterialItem) => updateMaterialMeta(item, { pinned: !item.pinned }),
  )
  const deleteMaterialListRow = useStableEvent((item: MaterialItem) => requestDeleteItem(item))
  const saveMaterialListRow = useStableEvent(
    (item: MaterialItem, value: string, weight: number) => saveItem(item.id, item.enabled, value, weight),
  )
  const cancelMaterialListEdit = useStableEvent(() => setEditingItemId(null))
  const renderMaterialListRow = useCallback((item: MaterialItem) => (
    <MaterialListRow
      key={`${item.id}:${item.revision}:${editingItemId === item.id ? 'edit' : 'view'}`}
      editing={editingItemId === item.id}
      fieldSchema={selectedGroup?.fieldSchema}
      item={item}
      markdownConfig={activeResultDisplayConfig?.markdown}
      selected={selectedItemIds.has(item.id)}
      onCancelEdit={cancelMaterialListEdit}
      onDelete={deleteMaterialListRow}
      onEdit={editMaterialListRow}
      onFavorite={favoriteMaterialListRow}
      onOpen={openMaterialListRow}
      onPin={pinMaterialListRow}
      onSave={saveMaterialListRow}
      onSelect={selectMaterialListRow}
      onToggle={toggleMaterialListRow}
    />
  ), [
    activeResultDisplayConfig?.markdown,
    cancelMaterialListEdit,
    deleteMaterialListRow,
    editMaterialListRow,
    editingItemId,
    favoriteMaterialListRow,
    openMaterialListRow,
    pinMaterialListRow,
    saveMaterialListRow,
    selectedGroup?.fieldSchema,
    selectedItemIds,
    selectMaterialListRow,
    toggleMaterialListRow,
  ])

  return (
    <AppShell
      className={`ambient-workbench workspace-module-${activeWorkspaceModule} mobile-view-${mobileView} ${data ? 'app-ready' : 'app-loading'} ${busy ? 'app-busy' : ''}`}
      aria-busy={!data || busy}
      data-app-focus-root
      data-active-workspace={activeWorkspaceModule}
      tabIndex={-1}
    >
      <WorkspaceTopbar
        browserMode={browserMode}
        busy={busy}
        feedback={{
          closedToday: feedback.summary.closedToday,
          onOpen: () => setFeedbackCenterOpen(true),
          pendingCount: feedback.summary.dueCount,
        }}
        inspectorTriggerRef={inspectorTriggerRef}
        inspectorVisible={inspectorVisible}
        globalSearchOpen={viewportWidthBucket < 781 && mobileView === 'groups'}
        module={activeWorkspaceModule}
        moreOpen={topbarMoreOpen}
        resolvedThemeMode={resolvedThemeMode}
        selectedGroupName={activeWorkspaceModule === 'generator' ? generationSourceLabel : selectedGroup?.name ?? null}
        setMoreOpen={setTopbarMoreOpen}
        statusOk={statusOk}
        statusNotice={{
          notice,
          onClose: () => setNotice(''),
          statusMessage,
          statusOk,
        }}
        quoteSpotlight={{
          busy,
          currentQuote,
          enabledQuoteCount: enabledQuoteItems.length,
          fixedQuoteId: quoteSpotlightPreference.fixedQuoteId,
          groups: data?.quoteGroups ?? [],
          mode: quoteSpotlightPreference.mode,
          selectedGroupId: selectedQuoteGroupId,
          selectedGroupName: selectedQuoteGroup?.name ?? '',
          statusOk,
          visibility: quoteSpotlightPreference.visibility,
          onCopy: copyCurrentQuote,
          onFixedQuoteChange: changeFixedQuote,
          onManage: () => setQuoteManagerOpen(true),
          onModeChange: changeQuoteSpotlightMode,
          onNext: uiAction(refreshQuote),
          onOpenCurrentQuote: recordCurrentQuoteClick,
          onSelectGroup: selectQuoteGroup,
          onVisibilityChange: (visibility) => updateQuoteSpotlightPreference({ visibility }),
        }}
        onInstallPwa={installPwa}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenGlobalSearch={() => openGlobalSearchCommand()}
        onOpenQuoteManager={() => setQuoteManagerOpen(true)}
        onOpenSystemSettings={openSystemSettingsCommand}
        onRefreshData={refreshData}
        onToggleInspector={toggleInspector}
        onToggleThemeMode={toggleThemeMode}
      />

      {!data ? <AppInitialLoading errorMessage={libraryBootstrapError ?? undefined} onRetry={bootstrapLibrary} /> : null}

      {!isOnline ? (
        <div className="connection-banner offline" role="alert" aria-live="polite">
          <span>
            网络已断开，当前使用 IndexedDB 快照；素材、语录、标签、收藏和权重修改会先暂存到本机。
            {offlineEditStats.total ? ` 待同步 ${offlineEditStats.total} 项。` : ''}
          </span>
          <NativeButton className="native-action-button" onClick={refreshData} disabled={busy}>
            <RefreshCw size={17} />
            <span>重试</span>
          </NativeButton>
        </div>
      ) : null}

      {browserMode && offlineEditStats.total ? (
        <div className="connection-banner" role="status" aria-live="polite">
          <span>
            {offlineEdits.syncing
              ? `正在同步离线队列：待处理 ${offlineEditStats.pending} 项`
              : `${offlineEdits.paused ? '离线队列已暂停' : '离线队列'}：待同步 ${offlineEditStats.pending} 项，冲突 ${offlineEditStats.conflict} 项，失败 ${offlineEditStats.failed} 项（素材 ${offlineEditStats.material}，语录 ${offlineEditStats.quote}，历史 ${offlineEditStats.history}）`}
          </span>
          {offlineEditStats.pending ? (
            <NativeButton className="native-action-button" onClick={() => void offlineEdits.sync()} disabled={busy || !isOnline || offlineEdits.syncing}>
              <RefreshCw size={17} />
              <span>{offlineEdits.syncing ? '同步中' : '同步'}</span>
            </NativeButton>
          ) : null}
          {offlineEditStats.failed ? (
            <NativeButton className="native-action-button" onClick={() => void offlineEdits.sync(true)} disabled={busy || !isOnline || offlineEdits.syncing}>
              <RefreshCw size={17} />
              <span>重试失败</span>
            </NativeButton>
          ) : null}
          {offlineEditStats.conflict ? (
            <NativeButton className="native-action-button" onClick={() => setConflictCenterOpen(true)} disabled={busy || offlineEdits.syncing}>
              <ArrowRight size={17} />
              <span>处理冲突</span>
            </NativeButton>
          ) : null}
          {!offlineEditStats.conflict ? (
            <NativeButton className="native-action-button" onClick={() => setConflictCenterOpen(true)} disabled={busy || offlineEdits.syncing}>
              <ArrowRight size={17} />
              <span>队列管理</span>
            </NativeButton>
          ) : null}
        </div>
      ) : null}

      {uploadProgress ? (
        <div className="upload-progress" role="status" aria-live="polite">
          <span>
            {uploadProgress.phase ?? '正在处理图片'} {uploadProgress.done} / {uploadProgress.total}
            {uploadProgress.label ? `：${uploadProgress.label}` : ''}
          </span>
          <progress value={uploadProgress.done} max={Math.max(1, uploadProgress.total)} />
          {uploadProgress.cancelable ? (
            <NativeButton className="native-action-button quiet" onClick={cancelCurrentSave}>
              <X size={15} />
              <span>取消</span>
            </NativeButton>
          ) : null}
        </div>
      ) : null}

      {viewportWidthBucket < 1024 ? (
        <Suspense fallback={null}>
          <MobileWorkspaceNavigation
            mobileView={mobileView}
            metrics={{
              history: data?.historyPage?.total ?? selectedHistory.length,
              materials: libraryMaterialTotalCount,
              memory: data?.memory.dueReviews.length ?? 0,
              random: randomCandidateSummary,
            }}
            onOpenSettings={openSystemSettingsCommand}
            onOpenWorkspace={showMobileView}
          />
        </Suspense>
      ) : null}

      <Workspace ref={workspaceScrollRef} className={`${inspectorVisible ? 'inspector-visible' : 'inspector-hidden'} ${inspectorUsesSheet ? 'inspector-sheet' : ''}`}>
        <MaterialGroupPanel
          navigation={(
            <WorkspaceNavigation
              activeModule={activeWorkspaceModule}
              randomCandidateSummary={randomCandidateSummary}
              historyTotal={data?.historyPage?.total ?? selectedHistory.length}
              memoryDueCount={data?.memory.dueReviews.length ?? 0}
              materialTotalCount={libraryMaterialTotalCount}
              moduleOrder={workspaceModuleOrder}
              permissions={workspacePermissions}
              recentOpenEntries={resolvedRecentOpenEntries}
              globalSearchBusy={globalSearch.loading} globalSearchMode={globalSearch.mode}
              globalSearchIndex={globalSearch.indexOverview} globalSearchRebuilding={globalSearch.rebuildingIndex}
              globalSearchQuery={globalSearch.query} globalSearchResult={globalSearch.result}
              globalSearchRecent={globalSearch.recentSearches} globalSearchSaved={globalSearch.savedSearches}
              globalSearchInputRef={globalSearchInputRef}
              onOpenModule={openWorkspaceModule}
              onOpenRecentEntry={openRecentEntry}
              onGlobalSearchQueryChange={globalSearch.setQuery} onGlobalSearchModeChange={globalSearch.setMode}
              onRebuildGlobalSearchIndex={globalSearch.rebuildIndex}
              onSaveGlobalSearch={globalSearch.saveCurrentSearch}
              onRemoveSavedGlobalSearch={globalSearch.removeSavedSearch}
              onOpenGlobalSearchResult={uiAction(openGlobalSearchResult)}
            />
          )}
          footer={(
            <WorkspaceSystemButton
              busy={busy}
              triggerRef={systemSettingsTriggerRef}
              onOpen={openSystemSettingsCommand}
              onPreload={() => void loadSystemSettingsDialog()}
            />
          )}
        />
        <ContentPane>
          {activeWorkspaceModule === 'materials' ? (
            <>
              <Suspense fallback={<WorkspaceModuleLoading module="materials" />}>
                <MaterialLibraryWorkspace
                  backgroundAssetTotalCount={backgroundAssetTotalCount}
                  busy={busy}
                  categories={data?.categories ?? []}
                  dbConfig={data?.dbConfig ?? dbConfig}
                  groups={materialLibraryGroups}
                  libraryMaterialTotalCount={libraryMaterialTotalCount}
                  pageSize={MATERIAL_LIBRARY_PAGE_SIZE}
                  runningImportCount={runningImportSessions.length}
                  selectedGroup={selectedGroup}
                  selectedGroupId={selectedGroupId}
                  statusOk={statusOk}
                  onAssignGroups={assignMaterialGroups}
                  onCreateCategory={createMaterialCategory}
                  onCreateGroup={createMaterialGroup}
                  onCreateStarterData={createStarterExampleData}
                  onDeleteCategory={requestDeleteMaterialCategory}
                  onDeleteGroup={setPendingDeleteGroup}
                  onOpenBackgrounds={openSystemSettingsPersonalization}
                  onOpenGroup={async (groupId, event) => { await openMaterialLibrary(groupId, event) }}
                  onOpenImportTasks={() => setImportTasksSheetOpen(true)}
                  onRenameCategory={renameMaterialCategory}
                  onMoveCategory={moveMaterialCategory}
                  onRenameGroup={renameMaterialGroup}
                />
              </Suspense>

              {materialLibraryDialogOpen ? (
                <MaterialLibraryDialog
                  busy={busy}
                  title={selectedGroup?.name ?? '未选择素材库'}
                  description={`${materialTotalCount} 条素材 · ${materialLoadedCount} 已载入`}
                  onClose={closeMaterialLibraryDialog}
                >
          <MaterialComposerPanel
            autoDeduplicate={autoDeduplicate}
            bulkTextareaRef={bulkTextareaRef}
            busy={busy}
            complexImageInputRef={complexImageInputRef}
            complexTextAreaRef={complexTextAreaRef}
            complexTextSummary={complexTextSummary}
            currentItemCount={currentItems.length}
            lastSave={lastSave}
            model={{
              bulkInput,
              complexDrafts,
              complexImages,
              complexSeparator,
              complexText,
              complexTitle,
              expandedComplexDraftIds,
              isDraggingImages,
              materialInputMode,
              setBulkInput,
              setComplexImages,
              setComplexSeparator,
              setComplexText,
              setComplexTitle,
              setIsDraggingImages,
              setMaterialInputMode,
            }}
            selectedGroupId={selectedGroupId}
            statusOk={statusOk}
            onAddComplexImages={addComplexImages}
            onAddCurrentComplexDraft={addCurrentComplexDraft}
            onAddMaterials={addMaterials}
            onAutoDeduplicateChange={(value) => {
              setAutoDeduplicate(value)
              void persistSettings({ autoDeduplicate: value })
            }}
            onBulkPaste={handleBulkMaterialPaste}
            onComplexDraftListKeyDown={handleComplexDraftListKeyDown}
            onComplexPaste={handleComplexPaste}
            onComplexSeparatorKeyDown={handleComplexSeparatorKeyDown}
            onComplexTextKeyDown={handleComplexTextKeyDown}
            onComplexTextPaste={handleComplexTextPaste}
            onComplexTitleKeyDown={handleComplexTitleKeyDown}
            onImportText={importText}
            onOpenDocumentImport={openDocumentImport}
            onRemoveComplexDraft={removeComplexDraft}
            onSaveComplexMaterials={saveComplexMaterials}
            onSmartSeparateComplexText={smartSeparateComplexText}
            onSplitComplexTextIntoDrafts={splitComplexTextIntoDrafts}
            onToggleComplexDraftPreview={toggleComplexDraftPreview}
            onUndoLastSave={undoLastSave}
            onUpdateComplexDraftTitle={updateComplexDraftTitle}
          />

          {selectedGroup ? <MaterialToolsPanel
            groups={data?.groups ?? []}
            selectedGroupId={selectedGroupId}
            selectedCount={selectedItemIds.size}
            currentItemCount={currentItems.length}
            filteredItemCount={filteredItems.length}
            statusOk={statusOk}
            busy={busy}
            searchTerm={searchTerm}
            materialStatusFilter={materialStatusFilter}
            materialTypeFilter={materialTypeFilter}
            materialWeightFilter={materialWeightFilter}
            materialTagFilter={materialTagFilter}
            materialTagOptions={materialTagOptions}
            materialSourceFilter={materialSourceFilter}
            materialSourceOptions={materialSourceOptions}
            materialSortMode={materialSortMode}
            fieldSchema={selectedGroup.fieldSchema ?? { version: 1, fields: [] }}
            customFieldFilterText={customFieldFilterText}
            customFieldSortKey={customFieldSortKey}
            customFieldGroupBy={customFieldGroupBy}
            moveTargetGroupId={moveTargetGroupId}
            mergeTargetGroupId={mergeTargetGroupId}
            batchTagValue={batchTagValue}
            batchReplaceFind={batchReplaceFind}
            batchReplaceValue={batchReplaceValue}
            batchWeightValue={batchWeightValue}
            moveNewGroupName={moveNewGroupName}
            onSearchTermChange={setSearchTerm}
            onStatusFilterChange={setMaterialStatusFilter}
            onTypeFilterChange={setMaterialTypeFilter}
            onWeightFilterChange={setMaterialWeightFilter}
            onTagFilterChange={setMaterialTagFilter}
            onSourceFilterChange={setMaterialSourceFilter}
            onSortModeChange={setMaterialSortMode}
            onCustomFieldFilterTextChange={setCustomFieldFilterText}
            onCustomFieldSortKeyChange={setCustomFieldSortKey}
            onCustomFieldGroupByChange={setCustomFieldGroupBy}
            onManageCustomFields={() => setCustomFieldsDialogOpen(true)}
            onExportCustomFields={exportCurrentGroupCustomFields}
            onSelectAllFiltered={selectAllFilteredItems}
            onCopyGroup={() => void copyMaterialGroup()}
            onArchiveGroup={() => requestArchiveGroup()}
            onMergeTargetGroupChange={setMergeTargetGroupId}
            onMergeGroup={requestMergeSelectedGroup}
            onRequestClearGroupItems={requestClearGroupItems}
            onBatchUpdateItems={batchUpdateItems}
            onMoveTargetGroupChange={setMoveTargetGroupId}
            onMoveSelectedItems={moveSelectedItems}
            onMoveNewGroupNameChange={setMoveNewGroupName}
            onMoveSelectedItemsToNewGroup={moveSelectedItemsToNewGroup}
            onBatchTagValueChange={setBatchTagValue}
            onTagSelectedItems={tagSelectedItems}
            onBatchReplaceFindChange={setBatchReplaceFind}
            onBatchReplaceValueChange={setBatchReplaceValue}
            onBatchReplaceItems={batchReplaceItems}
            onBatchWeightValueChange={setBatchWeightValue}
            onBatchUpdateItemWeights={batchUpdateItemWeights}
            onRequestBatchDeleteItems={requestBatchDeleteItems}
            onClearSelectedItems={
              () => setSelectedItemIds(new Set())}
          /> : null}

          {/* 中文注释：R3——滚动窗口 state 收敛进 VirtualFixedList，素材列表滚动不再触发 App 整树重渲染 */}
          <VirtualFixedList
            items={filteredItems}
            threshold={MATERIAL_VIRTUAL_THRESHOLD}
            virtualizationEnabled={editingItemId === null}
            rowHeight={materialVirtualRowHeight}
            overscan={IMPORT_REPORT_OVERSCAN}
            className="material-list"
            emptyState={(
              <MaterialListEmptyState
                filtered={currentItems.length > 0}
                onImportDocument={openDocumentImport}
                onLoadSampleMaterials={loadSampleMaterials}
                onResetFilters={() => {
                  setSearchTerm('')
                  setMaterialStatusFilter('all')
                  setMaterialTypeFilter('all')
                  setMaterialWeightFilter('all')
                  setMaterialTagFilter('')
                  setMaterialSourceFilter('')
                  setCustomFieldFilterText('')
                  setCustomFieldFilterQuery('')
                  setCustomFieldSortKey('')
                  setCustomFieldGroupBy('')
                }}
              />
            )}
            renderRow={renderMaterialListRow}
            footer={data?.materialPage?.hasMore ? (
              <NativeButton className="load-more-button" onClick={loadMoreMaterials} disabled={materialPageLoading}>
                {materialPageLoading
                  ? '加载中'
                  : `继续加载 ${Math.min(MATERIAL_PAGE_SIZE, Math.max(0, data.materialPage.total - currentItems.length))} 条`}
              </NativeButton>
            ) : null}
          />
                </MaterialLibraryDialog>
              ) : null}
            </>
          ) : null}

          {activeWorkspaceModule === 'bazi' ? <AuxiliaryWorkspaceSurface surface="bazi" /> : null}

          {activeWorkspaceModule === 'generator' ? (
            <section className="workspace-module-page generator-workspace-page">
              <Suspense fallback={null}>
                <GeneratorWorkspaceOverview
                  busy={busy}
                  categories={data?.categories ?? []}
                  dbConfig={data?.dbConfig ?? dbConfig}
                  description={randomCandidateSummary}
                  disabled={
                    !statusOk ||
                    busy ||
                    randomPoolRisk.errors.length > 0 ||
                    (isSmartViewSource
                      ? (smartViews.find((view) => view.id === generationSourceScope.smartViewId)?.itemCount ?? 0) === 0
                      : useMixedGroups ? activeMixedGroupIds.length === 0 : !canGenerateFromCurrentGroup)
                  }
                  groups={materialLibraryGroups}
                  scope={generationSourceScope}
                  smartViews={smartViews}
                  statusOk={statusOk}
                  onDeleteSmartView={deleteSmartView}
                  onGenerate={uiAction(generate)}
                  onPreviewSmartView={previewSmartView}
                  onSaveSmartView={saveSmartView}
                  onScopeChange={changeGenerationSource}
                />
              </Suspense>
              {feedback.settings.enabled ? (
                <GenerationIntentPanel
                  goal={generationGoal}
                  intent={generationIntent}
                  onGoalChange={setGenerationGoal}
                  onIntentChange={setGenerationIntent}
                />
              ) : null}
              {generationProgress ? (
                <section className="generation-progress" role="status" aria-live="polite">
                  <span>
                    <small>生成进度 · {generationProgress.current}/{generationProgress.total}</small>
                    <strong>{generationProgress.label}</strong>
                    <em>{generationProgress.detail}</em>
                  </span>
                  <progress value={generationProgress.current} max={generationProgress.total} />
                  <NativeButton className="native-action-button" onClick={cancelGeneration} disabled={generationCancelRequestedRef.current}>
                    <X size={15} /><span>取消</span>
                  </NativeButton>
                </section>
              ) : null}
              <AmbientSurface
                className={`result-ambient-panel ${resultDisplayMode === 'document' ? 'result-document-mode' : ''}`}
                data-testid="generation-results"
                visual={activeAmbientVisual}
                intensity={resultText ? 'focus' : 'quiet'}
              >
                <div className="result-header">
                  <div>
                    <span className="eyebrow">结果</span>
                    <strong>{resultCount} 条</strong>
                    {resultSource ? <span className="result-source">{resultSource.label}</span> : null}
                  </div>
                  {resultText ? (
                    <ResultActions
                      canPersist={statusOk && !busy && Boolean(resultText.trim())}
                      onCopy={() => copyGeneratedResult()}
                      onCreateLibrary={createMaterialLibraryFromResult}
                      onEdit={() => setResultEditMode(true)}
                      onExport={exportResult}
                      onFullscreen={uiAction(openResultFullscreen)}
                      onManageMemory={openMemoryCardManager}
                      onSave={saveCurrentResultSet}
                      onShare={shareGeneratedResult}
                    />
                  ) : null}
                </div>

                {resultText && activeGenerationFeedbackLoopId ? (
                  <GenerationFeedbackPanel
                    assessment={activeGenerationFeedbackLoop?.assessment}
                    enabled={feedback.settings.enabled && feedback.settings.promptAfterGeneration}
                    onAssess={assessCurrentGeneration}
                    onCreateLibrary={createMaterialLibraryFromResult}
                    onManageMemory={openMemoryCardManager}
                    onOpenCenter={() => setFeedbackCenterOpen(true)}
                    onRegenerate={generate}
                  />
                ) : null}

                {resultText && resultEditMode ? (
                  <div className="result-draft-panel">
                    <div className="result-draft-toolbar">
                      <NativeTextField
                        value={resultSetName}
                        onChange={
                          (event) => setResultSetName(event.target.value)}
                        placeholder="结果集名称"
                        title="结果集名称"
                      />
                      <NativeButton className="native-action-button" type="button" onClick={
                        () => setResultEditMode(false)}>
                        <Pencil size={16} />
                        <span>完成编辑</span>
                      </NativeButton>
                      <NativeButton className="native-action-button" type="button" onClick={saveCurrentResultSet} disabled={!statusOk || busy || !resultText.trim()}>
                        <Save size={16} />
                        <span>保存结果集</span>
                      </NativeButton>
                      <NativeButton className="native-action-button" type="button" onClick={createMaterialLibraryFromResult} disabled={!statusOk || busy || !resultText.trim()}>
                        <ListPlus size={16} />
                        <span>创建素材库</span>
                      </NativeButton>
                    </div>
                    <ResultDraftEditor
                      busy={busy}
                      editMode={resultEditMode}
                      resultText={resultText}
                      rows={resultRows}
                      statusOk={statusOk}
                      onEditRowValue={editResultRowValue}
                      onRefillUnlocked={uiAction(refillUnlockedResults)}
                      onRerollRow={rerollResultRow}
                      onResultTextChange={(nextText) => {
                        setResultText(nextText)
                        setResultCount(resultRows.length || parseResultForFullscreen(nextText, resultDisplayFormat, resultDisplayIncludeIndex).length)
                      }}
                      onSetAllRowLocks={setAllResultRowLocks}
                      onToggleRowLock={toggleResultRowLock}
                    />
                  </div>
                ) : null}

                {hasStructuredResult && resultMediaPayload ? (
                  <div className="media-result-box">
                    <MediaResultGrid
                      payload={resultMediaPayload}
                      assets={resultMediaAssets}
                      visibleLimit={resultMediaVisibleLimit}
                      density={resultDensity}
                      displayMode={resultDisplayMode}
                      displayConfig={activeResultDisplayConfig}
                      displayConfigs={groupDisplayConfigs}
                      expandedKeys={expandedResultKeys}
                      showDiagnostics={effectiveDisplayDiagnosticsVisible}
                      onFeedback={uiAction(reportDisplayProblem)}
                      onCopyDisplay={uiAction(copyDisplayItem)}
                      onToggleExpanded={toggleResultExpanded}
                      onOpenImage={openImageViewer}
                    />
                    <LoadMoreButton
                      hiddenCount={hiddenResultCount}
                      pageSize={resultPageSize}
                      onLoad={loadMoreResults}
                    />
                  </div>
                ) : (
                  <>
                    <TextResultPreview
                      items={fallbackResultItems}
                      visibleLimit={resultMediaVisibleLimit}
                      density={resultDensity}
                      displayMode={resultDisplayMode}
                      displayConfig={activeResultDisplayConfig}
                      expandedKeys={expandedResultKeys}
                      showDiagnostics={effectiveDisplayDiagnosticsVisible}
                      onFeedback={uiAction(reportDisplayProblem)}
                      onCopyDisplay={uiAction(copyDisplayItem)}
                      onToggleExpanded={toggleResultExpanded}
                      emptyText={generatorEmptyGuideText(
                        libraryMaterialTotalCount === 0,
                        !useMixedGroups && !canGenerateFromCurrentGroup,
                      )}
                      emptyAction={!useMixedGroups && !canGenerateFromCurrentGroup ? (
                        <GeneratorEmptyGuide
                          busy={busy}
                          libraryEmpty={libraryMaterialTotalCount === 0}
                          selectedGroupId={selectedGroupId}
                          statusOk={statusOk}
                          onImportDocument={openDocumentImport}
                          onLoadSampleMaterials={loadSampleMaterials}
                          onOpenMaterialLibrary={openMaterialLibrary}
                          onOpenMaterialsWorkspace={() => openWorkspaceModule('materials')}
                        />
                      ) : undefined}
                    />
                    <LoadMoreButton
                      hiddenCount={hiddenResultCount}
                      pageSize={resultPageSize}
                      onLoad={loadMoreResults}
                    />
                  </>
                )}
              </AmbientSurface>
            </section>
          ) : null}

          {activeWorkspaceModule === 'history' ? (
            <Suspense fallback={<WorkspaceModuleLoading module="history" />}>
              <HistoryPanel
                groups={data?.groups ?? []}
                histories={selectedHistory}
                favoriteHistoryIds={favoriteHistoryIds}
                totalCount={data?.historyPage?.total}
                searchTerm={historySearchTerm}
                groupFilter={historyGroupFilter}
                dateFilter={historyDateFilter}
                sortMode={historySortMode}
                favoriteOnly={historyFavoriteOnly}
                hasMore={Boolean(data?.historyPage?.hasMore)}
                loadingMore={historyPageLoading}
                nextPageSize={Math.min(HISTORY_PAGE_SIZE, Math.max(0, (data?.historyPage?.total ?? 0) - selectedHistory.length))}
                onSearchTermChange={setHistorySearchTerm}
                onGroupFilterChange={setHistoryGroupFilter}
                onDateFilterChange={setHistoryDateFilter}
                onSortModeChange={setHistorySortMode}
                onFavoriteOnlyChange={setHistoryFavoriteOnly}
                onExportFiltered={uiAction(exportFilteredHistory)}
                onClearHistory={requestClearHistory}
                onToggleFavorite={toggleHistoryFavorite}
                onApplyRule={applyHistoryRule}
                onOpenHistory={openHistory}
                onCopyHistory={copyHistory}
                onExportHistory={exportHistory}
                onDeleteHistory={requestDeleteHistory}
                onLoadMore={loadMoreHistory}
                onOpenGenerator={() => openWorkspaceModule('generator')}
              />
            </Suspense>
          ) : null}

          {activeWorkspaceModule === 'memory' ? (
            <Suspense fallback={<WorkspaceModuleLoading module="memory" />}>
              <MemoryWorkspace
                data={data?.memory}
                settings={data?.settings ?? null}
                groups={data?.groups ?? []}
                tagOptions={materialTagOptions}
                summary={memorySummary}
                hasPlans={memoryHasPlans}
                leechReviews={leechReviews}
                actionNotice={memoryActionNotice}
                statusOk={statusOk}
                busy={busy}
                onRefresh={refreshData}
                onPersistSettings={persistSettings}
                notificationChannel={browserMode ? 'web' : 'desktop'}
                onRequestNotificationPermission={requestMemoryNotificationPermission}
                onSetNotificationEnabled={setMemoryNotificationEnabled}
                onSnoozeReminder={snoozeMemoryReminders}
                onBackfillMemory={backfillMemory}
                onUndoLastReview={undoLastMemoryReview}
                onExportReviews={exportMemoryReviews}
                onAdjustWeights={adjustMemoryWeights}
                onBatchHandleLeeches={batchHandleMemoryLeeches}
                onLoadTimeline={loadMemoryTimeline}
                onDismissNotice={() => setMemoryActionNotice('')}
                onBeginReview={beginMemoryReview}
                onUpdateReview={updateMemoryReview}
                pendingLearningSource={pendingLearningSource}
                onConsumePendingLearningSource={() => setPendingLearningSource(null)}
              />
            </Suspense>
          ) : null}
          {activeWorkspaceModule === 'exam' ? <Suspense fallback={<WorkspaceModuleLoading module="exam" />}><ExamWorkspace /></Suspense> : null}
          {activeWorkspaceModule === 'knowledge' ? <AuxiliaryWorkspaceSurface surface="knowledge" /> : null}
        </ContentPane>

        <InspectorPane
          id="workspace-inspector"
          className={`module-inspector module-inspector-${activeWorkspaceModule}`}
          aria-hidden={!inspectorVisible}
          inert={!inspectorVisible ? true : undefined}
        >
          <header className="module-inspector-shell-header">
            <span><small>检查器</small><strong>{workspaceRegistration(activeWorkspaceModule).label}</strong></span>
            <NativeButton className="native-icon-action" aria-label="关闭检查器" title="关闭检查器" onClick={closeInspector}>
              <X size={17} />
            </NativeButton>
          </header>
          {activeWorkspaceModule === 'generator' ? (
            <Suspense fallback={<WorkspaceModuleLoading module="generator" />}>
              <GeneratorInspector
              result={{
                count: resultCount,
                densityLabel: resultDensityLabel(resultDensity),
                displayLabel: displayModeLabel(resultDisplayMode),
                sourceLabel: resultSource?.label ?? '当前生成',
                text: resultText,
                onCopy: uiAction(copyGeneratedResult),
                onExport: uiAction(exportResult),
                onFullscreen: uiAction(openResultFullscreen),
              }}
              pool={{
                availableCount: randomPoolRisk.availableCount,
                uniqueCount: randomPoolRisk.uniqueCount,
                quotaSummary: randomQuotaSummary,
                warnings: randomPoolRisk.warnings,
                errors: randomPoolRisk.errors,
              }}
              display={{
                density: resultDensity,
                diagnosticsVisible: displayDiagnosticsVisible,
                mode: resultDisplayMode,
                onDensityChange: updateResultDensity,
                onDiagnosticsVisibleChange: updateDisplayDiagnosticsVisible,
                onModeChange: updateResultDisplayMode,
              }}
              preset={{
                presets: data?.presets ?? [],
                selectedPresetId,
                selectedPreset,
                presetName,
                statusOk,
                busy,
                onPresetSelect: (presetId) => {
                  const preset = data?.presets.find((item) => item.id === presetId)
                  if (preset) applyPreset(preset)
                  else setSelectedPresetId(null)
                },
                onPresetNameChange: setPresetName,
                onSavePreset: savePreset,
                onDeletePreset: requestDeletePreset,
              }}
              basics={{
                generationCount,
                outputFormat,
                outputTemplate,
                onGenerationCountChange: setGenerationCount,
                onOutputFormatChange: (value) => {
                  setOutputFormat(value)
                  void persistSettings({ defaultOutputFormat: value })
                },
                onOutputTemplateChange: setOutputTemplate,
              }}
              options={{
                allowRepeat,
                includeIndex,
                onAllowRepeatChange: (value) => {
                  setAllowRepeat(value)
                  void persistSettings({ defaultAllowRepeat: value })
                },
                onIncludeIndexChange: (value) => {
                  setIncludeIndex(value)
                  void persistSettings({ includeIndex: value })
                },
              }}
              rule={{
                randomSeed,
                randomWeightMode,
                useMixedGroups: generationSourceScope?.kind === 'custom',
                tagOptions: materialTagOptions,
                randomTagFilter,
                randomTypeFilter,
                randomTagQuotaText,
                randomTypeQuotaText,
                randomCustomFieldFilterText,
                randomCustomFieldQuotaText,
                recentHistoryExcludeCount,
                excludePreviousResult,
                randomExcludeScope,
                randomFairnessMode,
                randomCooldownRounds,
                randomRecentPenalty,
                randomPityAfterMisses,
                randomLongMissedBoost,
                randomMaxBoost,
                candidateText: `当前候选 ${randomCandidateSummary}；固定种子可复现同一规则下的生成结果。`,
                onRandomSeedChange: setRandomSeed,
                onRandomWeightModeChange: setRandomWeightMode,
                onRandomTagFilterChange: setRandomTagFilter,
                onRandomTypeFilterChange: setRandomTypeFilter,
                onRandomTagQuotaTextChange: setRandomTagQuotaText,
                onRandomTypeQuotaTextChange: setRandomTypeQuotaText,
                onRandomCustomFieldFilterTextChange: setRandomCustomFieldFilterText,
                onRandomCustomFieldQuotaTextChange: setRandomCustomFieldQuotaText,
                onRecentHistoryExcludeCountChange: setRecentHistoryExcludeCount,
                onExcludePreviousResultChange: setExcludePreviousResult,
                onRandomExcludeScopeChange: setRandomExcludeScope,
                onRandomFairnessModeChange: setRandomFairnessMode,
                onRandomCooldownRoundsChange: setRandomCooldownRounds,
                onRandomRecentPenaltyChange: setRandomRecentPenalty,
                onRandomPityAfterMissesChange: setRandomPityAfterMisses,
                onRandomLongMissedBoostChange: setRandomLongMissedBoost,
                onRandomMaxBoostChange: setRandomMaxBoost,
              }}
              displayConfig={selectedGroup && activeGroupDisplayConfig ? {
                groupName: selectedGroup.name,
                config: activeGroupDisplayConfig,
                feedback: selectedGroup.displayFeedback ?? null,
                issues: activeDisplayConfigIssues,
                statusOk,
                busy,
                onApplyPreset: applySelectedDisplayPreset,
                onSave: saveGroupDisplayConfig,
                onUpdateConfig: updateGroupDisplayConfigDraft,
              } : undefined}
              mixedGroups={{
                groups: data?.groups ?? [],
                useMixedGroups: generationSourceScope?.kind === 'custom',
                selectedMixedGroupIds: effectiveSelectedMixedGroupIds,
                groupRatios,
                groupQuotas,
                onUseMixedGroupsChange: uiAction(updateGenerationMixedMode),
                onMixedGroupSelectionChange: uiAction(updateCustomGenerationGroup),
                onGroupRatioChange: (groupId, ratio) => setGroupRatios((current) => ({ ...current, [groupId]: ratio })),
                onGroupQuotaChange: (groupId, count) => setGroupQuotas((current) => ({ ...current, [groupId]: count })),
              }}
              stats={{
                rows: randomStatsRows,
                loading: randomStatsLoading,
                disabled: !statusOk || busy,
                onLoad: loadRandomStats,
                onClearCurrent: () => requestClearRandomStats('current'),
                onClearAll: () => requestClearRandomStats('all'),
                onExport: exportRandomStats,
              }}
              simulation={{
                rows: randomSimulationRows,
                running: randomSimulationRunning,
                disabled: busy || randomPoolRisk.errors.length > 0 || (useMixedGroups ? activeMixedGroupIds.length === 0 : !canGenerateFromCurrentGroup),
                onRun: runRandomSimulation,
              }}
              fairness={{
                rows: randomStatsRows,
                simulationRows: randomSimulationRows,
                weightMode: generationWeightMode,
                groupRatios,
                pityAfterMisses: randomPityAfterMisses,
              }}
              />
            </Suspense>
          ) : null}

          {activeWorkspaceModule === 'materials' ? (
            <MaterialsInspector
              selectedGroup={selectedGroup}
              materialCategoryCount={data?.categories?.length ?? 0}
              materialLibraryGroupCount={materialLibraryGroups.length}
              libraryMaterialTotalCount={libraryMaterialTotalCount}
              selectedGroupEnabledCount={selectedGroupEnabledCount}
              materialTotalCount={materialTotalCount}
              materialLoadedCount={materialLoadedCount}
              statusOk={statusOk}
              busy={busy}
              selectedGroupId={selectedGroupId}
              activeGroupDisplayConfig={activeGroupDisplayConfig}
              onOpenCurrentOrCreate={() => {
                if (selectedGroupId) void openMaterialLibrary(selectedGroupId)
              }}
              onRefresh={refreshData}
              onOpenDocumentImport={openDocumentImport}
              onUseComplexInput={
                () => setMaterialInputMode('complex')}
            />
          ) : null}

          {activeWorkspaceModule === 'history' ? (
            <HistoryInspector
              totalCount={data?.historyPage?.total ?? selectedHistory.length}
              selectedCount={selectedHistory.length}
              favoriteCount={favoriteHistoryIds.size}
              groupFilterLabel={historyGroupFilter === 'all' ? '全部素材库' : historyGroupFilter === 'current' ? '当前素材库' : historyGroupFilter}
              sortLabel={historySortMode === 'oldest' ? '最早优先' : '最新优先'}
              busy={busy}
              hasMore={Boolean(data?.historyPage?.hasMore)}
              loadingMore={historyPageLoading}
              firstRun={(data?.historyPage?.total ?? selectedHistory.length) === 0
                && !historySearchTerm
                && !historyDateFilter
                && !historyFavoriteOnly
                && historyGroupFilter === 'current'}
              onExportFiltered={exportFilteredHistory}
              onRequestClear={requestClearHistory}
              onLoadMore={loadMoreHistory}
              onRefresh={refreshData}
              onOpenGenerator={() => openWorkspaceModule('generator')}
            />
          ) : null}

          {activeWorkspaceModule === 'memory' ? (
            <MemoryInspector
              memorySummary={memorySummary ?? null}
              dueCount={data?.memory.dueReviews.length ?? 0}
              upcomingCount={data?.memory.upcomingReviews.length ?? 0}
              leechCount={leechReviews.length}
              hasPlans={memoryHasPlans}
              historyCount={data?.historyPage?.total ?? selectedHistory.length}
              autoAddEnabled={data?.settings.memoryAutoAddHistory ?? false}
              statusOk={statusOk}
              busy={busy}
              onRequestNotificationPermission={requestMemoryNotificationPermission}
              onBackfillMemory={backfillMemory}
              onUndoLastReview={undoLastMemoryReview}
              onRefresh={refreshData}
            />
          ) : null}

          {activeWorkspaceModule === 'knowledge' ? <AuxiliaryWorkspaceSurface surface="knowledge-inspector" /> : null}

        </InspectorPane>
      </Workspace>

      <Suspense fallback={<DeferredDialogLoading label="工具" onReady={refreshDialogContentKey} />}>
        {conflictCenterOpen ? (
          <SyncConflictCenter
            isOnline={isOnline}
            paused={offlineEdits.paused}
            queue={offlineEdits.queue}
            syncing={offlineEdits.syncing}
            onClose={() => setConflictCenterOpen(false)}
            onDiscard={offlineEdits.discardEntries}
            onPausedChange={offlineEdits.setPaused}
            onRetry={offlineEdits.retryEntries}
          />
        ) : null}
        {commandPaletteOpen ? (
          <CommandPaletteDialog
            commands={commandPaletteItems}
            onClose={() => setCommandPaletteOpen(false)}
            onSearch={openGlobalSearchCommand}
          />
        ) : null}
        {widgetPreviewOpen ? (
          <AppleWidgetPreviewDialog open={widgetPreviewOpen} onClose={() => setWidgetPreviewOpen(false)} />
        ) : null}
        {feedbackCenterOpen ? (
          <FeedbackCenter events={feedback.events} insights={feedback.insights} onAction={followFeedbackAction} onAssess={assessFeedbackLoop} onBeginTraining={feedback.beginFeedbackTraining} onCaptureTrainingSignal={feedback.captureFeedbackTrainingSignal} onCheckIn={recordFeedbackCheckIn} onClear={() => { void clearFeedbackData() }} onClose={() => setFeedbackCenterOpen(false)} onDeleteTraining={feedback.deleteFeedbackTraining} onEnableTrainingReminders={feedback.enableFeedbackTrainingReminders} onExport={(password) => void exportFeedbackData(password)} onImport={feedback.importPayload} onOpenHistory={openFeedbackHistory} onRateTrainingExperience={feedback.rateFeedbackTrainingExperience} onRecordTrainingAdjustment={feedback.recordFeedbackTrainingAdjustment} onRecordTrainingCalibration={feedback.recordFeedbackTrainingCalibration} onRecordTrainingOutcome={feedback.recordFeedbackTrainingOutcome} onRecordTrainingStageDisposition={feedback.recordFeedbackTrainingStageDisposition} onReflect={reflectFeedbackLoop} onReviseTraining={feedback.reviseFeedbackTraining} onSetTrainingStrategy={feedback.setFeedbackTrainingStrategy} onSettingsChange={(patch) => feedback.updateSettings(patch)} onVerifyTraining={feedback.verifyFeedbackTraining} pending={feedback.pending} settings={feedback.settings} summary={feedback.summary}
          />
        ) : null}

      {mysqlSettingsOpen ? (
        <Suspense fallback={<SystemSettingsLoadingDialog onReady={refreshDialogContentKey} />}>
          <SystemSettingsDialog
          busy={busy}
          statusOk={statusOk}
          browserMode={browserMode}
          browserAddress={browserAddress}
          dbConfig={dbConfig}
          opsStatus={opsStatus}
          recycleBin={recycleBin}
          operationJournal={operationJournal}
          mediaConsistencyReport={mediaConsistencyReport}
          dataDiagnostics={dataDiagnostics}
          tagStats={data?.tagStats ?? []}
          groups={data?.groups ?? []}
          selectedGroupId={selectedGroupId}
          configTemplates={templateCenter.templates}
          activeTemplateType={templateCenter.activeType}
          automationTasks={automationCenter.tasks}
          openApiToken={openApiToken}
          openBookmarkToken={openBookmarkToken}
          openCapabilitySettings={openCapabilitySettings}
          memoryDueCount={data?.memory.dueReviews.length ?? 0}
          themeMode={themeMode}
          workspaceModuleOrder={workspaceModuleOrder}
          personalization={{
            assets: background.assets,
            busy,
            current: background.fullscreenBackground,
            enabledCount: background.enabledCount,
            loading: background.loading,
            statusOk,
            summary: background.summary,
            totalCount: background.totalCount,
            weightTotal: background.weightTotal,
            onLoad: () => void background.loadAssets(),
            onManage: background.openLibrary,
            onSelectDetail: background.setDetailAsset,
          }}
          initialSettingsLevel={systemTagSearchTerm ? 'advanced' : systemSettingsInitialLevel}
          initialTagSearch={systemTagSearchTerm}
          onClose={closeMysqlSettingsDialog}
          onSettingsLevelChange={setSettingsPanelLevel}
          onThemeModeChange={updateThemeMode}
          onMoveWorkspaceModule={moveWorkspaceModulePreference}
          onResetWorkspaceModuleOrder={resetWorkspaceModulePreference}
          onDbConfigChange={
            (patch) => setDbConfig(
            (current) => ({ ...current, ...patch }))}
          onTestDb={testDb}
          onInitializeDb={initializeDb}
          onApplyAutoTagRules={applyAutoTagRules}
          onCleanupUnusedTags={cleanupUnusedTags}
          onDeleteAutoTagRule={requestDeleteAutoTagRule}
          onLoadTagCenter={loadTagCenter}
          onLoadTagSuggestions={loadTagSuggestions}
          onListAutoTagRules={listAutoTagRules}
          onRenameTag={renameTag}
          onMergeTags={mergeTags}
          onDeleteTag={deleteTag}
          onSaveAutoTagRule={saveAutoTagRule}
          onUpdateTagMeta={updateTagMeta}
          onApplyConfigTemplate={templateCenter.apply}
          onApplyScenePackage={templateCenter.applyScenePackage}
          onCopyConfigTemplate={templateCenter.copy}
          onDeleteConfigTemplate={requestDeleteConfigTemplate}
          onRefreshConfigTemplates={() => void templateCenter.refresh()}
          onSaveCurrentConfigTemplate={templateCenter.saveCurrent}
          onSaveScenePackage={templateCenter.saveScenePackage}
          onTemplateTypeChange={templateCenter.setActiveType}
          onUpdateAutomationTask={automationCenter.updateTask}
          onRunAutomationTask={automationCenter.runNow}
          onCopyOpenCapabilityText={copyOpenCapabilityText}
          onExportOpenCapability={exportOpenCapability}
          onImportOpenCapability={importOpenCapability}
          onIssueOpenApiToken={issueOpenApiToken}
          onSaveOpenCapabilitySettings={saveOpenCapabilitySettings}
          onOpenCapabilitySettingsChange={setOpenCapabilitySettings}
          onTestOpenWebhook={testOpenWebhook}
          onExportBackup={exportBackup}
          onImportBackup={importBackup} onManagedBackupRestored={async (result) => { applyData(result.data); await background.refreshAfterRestore(); setNotice(result.message) }}
          onExportDiagnosticBundle={exportDiagnosticBundle}
          onRefreshOpsStatus={refreshOpsStatus}
          onRefreshGovernance={refreshGovernanceData}
          onRunDataDiagnostics={runDataDiagnostics}
          onRunMediaConsistencyCheck={runMediaConsistencyCheck}
          onRestoreRecycleEntry={restoreRecycleEntry}
          onUndoOperationEntry={undoOperationEntry}
          onFilterOperationJournal={filterOperationJournal}
          onLoadAccessAudit={loadAccessAudit}
          onRevokeAccessSessions={revokeAccessSessions}
          onSaveAccessMode={saveAccessMode}
          />
        </Suspense>
      ) : null}

      {isResultFullscreen ? (
        <Suspense fallback={<DeferredDialogLoading label="全屏结果" onReady={refreshDialogContentKey} />}>
          <ResultFullscreenDialog
            activeDisplayConfig={activeResultDisplayConfig}
            background={background.fullscreenBackground}
            backgroundClassName={background.className}
            backgroundLoading={background.loading}
            backgroundMotionActive={background.motionActive}
            backgroundProfile={background.renderProfile}
            backgroundQuality={background.quality}
            backgroundStyle={background.style}
            backgroundViewportFallback={background.viewportFallback}
            density={resultDensity}
            diagnosticsVisible={effectiveDisplayDiagnosticsVisible}
            displayMode={resultDisplayMode}
            expandedKeys={expandedResultKeys}
            fallbackItems={fallbackResultItems}
            groupDisplayConfigs={groupDisplayConfigs}
            hasStructuredResult={hasStructuredResult}
            hiddenResultCount={hiddenResultCount}
            mediaAssets={resultMediaAssets}
            mediaPayload={resultMediaPayload}
            resultCount={resultCount}
            resultPageSize={resultPageSize}
            resultText={resultText}
            statusOk={statusOk}
            visibleLimit={resultMediaVisibleLimit}
            onClose={() => { background.setLibraryOpen(false); setIsResultFullscreen(false) }}
            onCopy={uiAction(copyGeneratedResult)}
            onCopyDisplay={uiAction(copyDisplayItem)}
            onDensityChange={updateResultDensity}
            onDiagnosticsToggle={() => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
            onDisplayModeChange={updateResultDisplayMode}
            onExport={uiAction(exportResult)}
            onFeedback={uiAction(reportDisplayProblem)}
            onLoadMore={loadMoreResults}
            onOpenBackgroundLibrary={background.openLibrary}
            onOpenImage={openImageViewer}
            onPickBackground={uiAction(() => background.pick(true))}
            onToggleExpanded={toggleResultExpanded}
            onToggleMotion={() => background.updateMotion(!background.motionEnabled)}
          />
        </Suspense>
      ) : null}

      {background.libraryOpen ? (
        <BackgroundLibraryPanel
          assets={background.assets}
          page={background.page}
          summary={background.summary}
          query={background.query}
          selectedId={background.fullscreenBackground?.id ?? null}
          loading={background.loading}
          uploading={background.uploading}
          onClose={
            () => background.setLibraryOpen(false)}
          onRefresh={uiAction(() => background.loadAssets())}
          onQueryChange={background.updateQuery}
          onLoadMore={background.loadMore}
          onUpload={uiAction(background.uploadFiles)}
          onSelect={
            (asset) => {
            background.setFullscreenBackground(asset)
            background.setLibraryOpen(false)
          }}
          onViewDetail={
            (asset) => background.setDetailAsset(asset)}
          onUpdate={uiAction(background.updateAsset)}
          onDelete={background.requestDelete}
        />
      ) : null}

      {background.detailAsset ? (
        <BackgroundAssetDetailDialog
          asset={background.detailAsset}
          selected={background.fullscreenBackground?.id === background.detailAsset.id}
          onClose={
            () => background.setDetailAsset(null)}
          onSelect={
            (asset) => {
            background.setFullscreenBackground(asset)
            background.setDetailAsset(asset)
          }}
        />
      ) : null}

      {smartSeparatorPreview ? (
        <SmartSeparatorPreviewDialog
          preview={smartSeparatorPreview}
          onApply={applySmartSeparatorPreview}
          onCancel={
            () => setSmartSeparatorPreview(null)}
          onChange={updateSmartSeparatorPreview}
          onSaveSettings={saveSmartSeparatorSettings}
        />
      ) : null}

      {importReportSession ? (
        <ImportReportDialog
            busy={busy}
            session={importReportSession}
            filter={importReportFilter}
            search={importReportSearch}
            items={importReportItems}
            counts={importReportCounts}
            ocrQualityText={importReportOcrQuality.ocrItems ? documentOcrQualitySummaryText(importReportOcrQuality) : ''}
            onSearchChange={setImportReportSearch}
            onFilterChange={setImportReportFilter}
            onClose={
              () => setImportReportSession(null)}
            onRetryFailed={retryFailedImportSession}
            onRetryItem={retryImportItem}
            onExportJson={
              (session) => exportImportSessionReport(session, 'json')}
            onExportCsv={
              (session, items) => exportImportSessionReport(session, 'csv', items)}
        />
      ) : null}

      {customFieldsDialogOpen && selectedGroup ? (
        <CustomFieldManagerDialog
          group={selectedGroup}
          groups={data?.groups ?? []}
          busy={busy}
          onClose={() => setCustomFieldsDialogOpen(false)}
          onSave={saveGroupFieldSchema}
          onImport={importCustomFieldEntries}
          onExport={exportCurrentGroupCustomFields}
        />
      ) : null}

      {materialDetailViewer ? (
        <MaterialDetailDialog
            viewer={materialDetailViewer}
            payload={materialDetailPayload}
            dialogRef={materialDetailDialogRef}
            mode={materialDetailMode}
            versions={materialDetailVersions}
            selectedVersionId={selectedMaterialVersionId}
            versionsLoading={materialDetailVersionsLoading}
            versionsErrorMessage={materialDetailVersionsError}
            restoringVersionId={restoringMaterialVersionId}
            displayDiagnosticsVisible={displayDiagnosticsVisible}
            showDiagnostics={effectiveDisplayDiagnosticsVisible}
            displayConfig={activeResultDisplayConfig}
            displayConfigs={groupDisplayConfigs}
            expandedKeys={materialDetailExpandedKeys}
            onDialogKeyDown={handleMaterialDetailKeyDown}
            onClose={closeMaterialDetailViewer}
            onEdit={editMaterialFromDetail}
            onStartLearning={startLearningFromMaterial}
            onOpenRelatedMaterial={(item) => void openMaterialDetailViewer(item, null)}
            onUpdateMeta={(patch) => updateMaterialMeta(materialDetailViewer.item, patch)}
            onRetry={retryMaterialDetailViewer}
            onModeChange={changeMaterialDetailMode}
            onReloadVersions={
              () => loadMaterialDetailVersions(materialDetailViewer.item.id)}
            onSelectVersion={
              (versionId) => dispatchMaterialDetailVersion({ type: 'select', versionId })}
            onRestoreVersion={restoreMaterialVersion}
            restoreVersionDisabledReason={materialVersionRestoreDisabledReason}
            onToggleDiagnostics={
              () => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
            onCopyText={async (text) => { await copyResult(text) }}
            onExportRandomFile={uiAction(materialSectionRandomActions.exportFile)}
            onGenerateRandomServer={materialSectionRandomActions.generateServer}
            onSaveRandomHistory={materialSectionRandomActions.saveHistory}
            onCopyDisplay={uiAction(copyDisplayItem)}
            onToggleExpanded={toggleMaterialDetailExpanded}
            onOpenImage={openImageViewer}
            fieldSchema={data?.groups.find((group) => group.id === materialDetailViewer.item.groupId)?.fieldSchema ?? { version: 1, fields: [] }}
            groups={data?.groups ?? []}
        />
      ) : null}

      <ComplexMaterialEditorDialog
        addComplexEditorImages={addComplexEditorImages}
        busy={busy}
        closeComplexMaterialEditor={closeComplexMaterialEditor}
        complexEditorAssets={complexEditorAssets}
        complexEditorEnabled={complexEditorEnabled}
        complexEditorImageInputRef={complexEditorImageInputRef}
        complexEditorItem={complexEditorItem}
        complexEditorLoading={complexEditorLoading}
        complexEditorNewImages={complexEditorNewImages}
        complexEditorText={complexEditorText}
        complexEditorTextAreaRef={complexEditorTextAreaRef}
        complexEditorTextSummary={complexEditorTextSummary}
        complexEditorTitle={complexEditorTitle}
        complexEditorWeight={complexEditorWeight}
        complexEditorCustomFields={complexEditorCustomFields}
        fieldSchema={data?.groups.find((group) => group.id === complexEditorItem?.groupId)?.fieldSchema ?? { version: 1, fields: [] }}
        handleComplexEditorPaste={handleComplexEditorPaste}
        handleComplexEditorTextPaste={handleComplexEditorTextPaste}
        isDraggingEditorImages={isDraggingEditorImages}
        moveComplexEditorAsset={moveComplexEditorAsset}
        moveComplexEditorNewImage={moveComplexEditorNewImage}
        openImageViewer={openImageViewer}
        requestConfirm={requestConfirm}
        saveComplexMaterialEditor={saveComplexMaterialEditor}
        setComplexEditorAssets={setComplexEditorAssets}
        setComplexEditorEnabled={setComplexEditorEnabled}
        setComplexEditorNewImages={setComplexEditorNewImages}
        setComplexEditorText={setComplexEditorText}
        setComplexEditorTitle={setComplexEditorTitle}
        setComplexEditorWeight={setComplexEditorWeight}
        setComplexEditorCustomFields={setComplexEditorCustomFields}
        setIsDraggingEditorImages={setIsDraggingEditorImages}
      />

      {importTasksSheetOpen ? (
        <ImportTasksSheet
          statusOk={statusOk}
          tasks={{
            sessions: visibleImportSessions,
            runningCount: runningImportSessions.length,
            recentCount: recentImportSessions.length,
            searchTerm: importTaskSearch,
            cleanupScope: importCleanupScope,
            busy,
            onSearchTermChange: setImportTaskSearch,
            onCleanupScopeChange: setImportCleanupScope,
            onCleanup: cleanupImportSessions,
            onRefresh: () => void refreshImportSessions(),
            onPriorityChange: uiAction(updateImportSessionPriority),
            onResume: uiAction(resumeImportSession),
            onPause: uiAction(pauseImportSession),
            onCancel: uiAction(cancelImportSession),
            onRetryFailed: uiAction(retryFailedImportSession),
            onOpenReport: (session) => void openImportSessionReport(session),
            onOpenTargetGroup: uiAction(openImportTargetGroup),
            onRollback: uiAction(rollbackImportSession),
          }}
          onClose={() => setImportTasksSheetOpen(false)}
          onOpenDocumentImport={openDocumentImport}
        />
      ) : null}

      {quoteManagerOpen ? (
        <QuoteManagerDialog
          busy={busy}
          editingQuoteId={editingQuoteId}
          editingQuoteValue={editingQuoteValue}
          editingQuoteWeight={editingQuoteWeight}
          groups={data?.quoteGroups ?? []}
          loadQuotePage={quoteBackend.loadQuotePage}
          newGroupName={newQuoteGroupName}
          quoteInput={quoteInput}
          quoteInputRef={quoteInputRef}
          quoteItemsForGroup={quoteItemsForGroup}
          quoteSearchTerm={quoteSearchTerm}
          quoteSortMode={quoteSortMode}
          quoteStatusFilter={quoteStatusFilter}
          quoteTagFilter={quoteTagFilter}
          renameGroupId={renamingQuoteGroupId}
          renameGroupValue={renameQuoteGroupValue}
          selectedGroup={selectedQuoteGroup}
          selectedGroupId={selectedQuoteGroupId}
          onAddQuotes={addQuotes}
          onCancelEditingQuote={() => setEditingQuoteId(null)}
          onCancelRenameGroup={() => setRenamingQuoteGroupId(null)}
          onClose={() => setQuoteManagerOpen(false)}
          onCreateGroup={createQuoteGroup}
          onEditingQuoteValueChange={setEditingQuoteValue}
          onEditingQuoteWeightChange={setEditingQuoteWeight}
          onExportGroup={exportQuoteGroup}
          onImportQuotes={importQuotes}
          onNewGroupNameChange={setNewQuoteGroupName}
          onQuoteInputChange={setQuoteInput}
          onRefreshQuote={uiAction(refreshQuote)}
          onRenameGroup={renameQuoteGroup}
          onRenameGroupValueChange={setRenameQuoteGroupValue}
          onRequestDeleteGroup={requestDeleteQuoteGroup}
          onRequestDeleteQuote={requestDeleteQuoteItem}
          onResetFilters={() => {
            setQuoteSearchTerm('')
            setQuoteStatusFilter('all')
            setQuoteTagFilter('')
          }}
          onSaveEditingQuote={saveEditingQuote}
          onSearchTermChange={setQuoteSearchTerm}
          onSelectGroup={selectQuoteGroup}
          onSortModeChange={setQuoteSortMode}
          onStartEditingQuote={startEditQuote}
          onStartRenameGroup={(group) => {
            setRenamingQuoteGroupId(group.id)
            setRenameQuoteGroupValue(group.name)
          }}
          onStatusFilterChange={setQuoteStatusFilter}
          onTagFilterChange={setQuoteTagFilter}
          onUpdateQuote={updateQuoteItem}
        />
      ) : null}
      {documentImportOpen ? (
        <Suspense fallback={<DeferredDialogLoading label="文档导入" onReady={refreshDialogContentKey} />}>
          <DocumentImportDialog
            disabled={!statusOk || busy}
            groups={data?.groups ?? []}
            groupName={selectedGroup?.name ?? null}
            importPolicy={data?.importPolicy ?? DEFAULT_DOCUMENT_IMPORT_POLICY}
            selectedGroupId={selectedGroupId}
            onAddDrafts={addDocumentDrafts}
            onClose={closeDocumentImport}
            onNotice={setNotice}
            onSaveDrafts={saveDocumentDrafts}
          />
        </Suspense>
      ) : null}

      {importPreview ? (
        <ImportPreviewDialog
            preview={importPreview}
            busy={busy}
            onCancel={
              () => setImportPreview(null)}
            onStrategyChange={
              (strategy) =>
              setImportPreview(
                (current) => (current ? { ...current, strategy } : current))
            }
            onConfirm={uiAction(confirmImportPreview)}
        />
      ) : null}

      {pendingDeleteGroup ? (
        <ConfirmDialog
            eyebrow="删除素材库"
            title={pendingDeleteGroup.name}
            description="删除后，该素材库下的素材会一起删除；已有历史记录会保留，但不再关联这个素材库。"
            confirmText="确认删除"
            danger
            busy={busy}
            onCancel={
              () => setPendingDeleteGroup(null)}
            onConfirm={uiAction(confirmDeleteGroup)}
        />
      ) : null}

      {pendingBatchDeleteIds.length ? (
        <ConfirmDialog
            eyebrow="批量删除素材"
            title={`已选 ${pendingBatchDeleteIds.length} 条素材`}
            description="确认删除这些素材？删除后不会影响已有历史记录，但素材列表中将不再显示。"
            confirmText="确认删除"
            danger
            busy={busy}
            onCancel={
              () => setPendingBatchDeleteIds([])}
            onConfirm={uiAction(confirmBatchDeleteItems)}
        />
      ) : null}

      {pendingClearGroup ? (
        <ConfirmDialog
            eyebrow="清空素材库"
            title={pendingClearGroup.name}
            description="确认清空当前素材库下的全部素材？已有历史记录会保留。"
            confirmText="确认清空"
            danger
            busy={busy}
            onCancel={
              () => setPendingClearGroup(null)}
            onConfirm={uiAction(confirmClearGroupItems)}
        />
      ) : null}

      {confirmAction ? (
        <ConfirmDialog
            eyebrow={confirmAction.eyebrow}
            title={confirmAction.title}
            description={confirmAction.description}
            confirmText={confirmAction.confirmText}
            danger={confirmAction.danger}
            busy={busy}
            onCancel={
              cancelRequestedAction}
            onConfirm={uiAction(confirmRequestedAction)}
        />
      ) : null}

      {imageViewer ? (
        <ImagePreviewViewer
          viewer={imageViewer}
          onClose={
            () => setImageViewer(null)}
          onMove={
            (index) =>
            setImageViewer(
              (current) => (current ? { ...current, index } : current))
          }
        />
      ) : null}

      {memoryCardManager ? (
        <MemoryCardManagerDialog
          candidates={memoryCardManager.candidates}
          busy={busy}
          onClose={() => setMemoryCardManager(null)}
          onSave={saveMemoryCardSelection}
        />
      ) : null}

      {activeMemoryReview ? (
        <MemoryStudyDialog
            key={activeMemoryReview.id}
            review={activeMemoryReview}
            detail={memoryReviewDetail}
            busy={busy}
            answerVisible={memoryAnswerVisible}
            confidence={memoryConfidence}
            studyError={memoryStudyError}
            noteDraft={memoryNoteDraft}
            density={resultDensity}
            displayMode={resultDisplayMode}
            displayConfig={activeResultDisplayConfig}
            displayConfigs={groupDisplayConfigs}
            expandedKeys={expandedResultKeys}
            showDiagnostics={effectiveDisplayDiagnosticsVisible}
            onClose={closeMemoryReview}
            onConfidenceChange={setMemoryConfidence}
            onNoteDraftChange={setMemoryNoteDraft}
            onSaveNote={saveMemoryReviewNote}
            onShowAnswer={
              () => {
              if (memoryConfidence && activeMemoryReview && !activeLearningFeedbackLoopId) {
                setActiveLearningFeedbackLoopId(
                  feedback.beginLearningReview(activeMemoryReview.id, memoryConfidence),
                )
              }
              setMemoryAnswerVisible(true)
              setMemoryStudyError('')
            }}
            onRate={rateMemoryReview}
            onMaster={masterActiveMemoryReview}
            onResolveSnapshot={resolveActiveMemorySnapshot}
            onFeedback={uiAction(reportDisplayProblem)}
            onCopyDisplay={uiAction(copyDisplayItem)}
            onToggleExpanded={toggleResultExpanded}
            onOpenImage={openImageViewer}
        />
      ) : null}

      {memoryTimeline.length ? (
        <MemoryTimelineDialog
            title={memoryTimelineTitle}
            reviews={memoryTimeline}
            onClose={
              () => {
              setMemoryTimeline([])
              setMemoryTimelineTitle('')
            }}
        />
      ) : null}
      </Suspense>
    </AppShell>
  )
}


export default App
