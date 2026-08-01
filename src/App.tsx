import {
  Brain,
  Check,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  FileText,
  ImagePlus,
  ListPlus,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Shuffle,
  Trash2,
  Upload,
  Undo2,
  Unlock,
  X,
} from 'lucide-react'
import {
  type ClipboardEvent,
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  lazy,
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
  assertBackendRequestActive,
  BROWSER_BACKUP_RESTORE_MAX_BYTES,
  clearAccessToken,
  downloadBackupZipFromBrowser,
  downloadTextFileFromBrowser,
  isBrowserRuntime,
  loadOpsStatusFromBrowser,
  pickBinaryFileFromBrowser,
  pickTextFileFromBrowser,
  restoreBackupZipFromBrowser,
  savedAccessToken,
  saveAccessToken,
} from './backend'
import {
  saveDocumentDraftBatches,
  type DocumentImportDraft,
  type DocumentSaveResult,
} from './documentImport'
import {
  createDocumentOcrJobPlan,
  documentOcrQualitySummaryText,
} from './documentOcr'
import {
  buildImportPreviewRows,
  mergeTaggedText,
  type ImportPreviewState,
  type ImportTarget,
} from './importPreview'
import {
  formatResult,
  parseResultForFullscreen,
  type ExtendedOutputFormat,
} from './random'
import {
  generateRandomSelection,
  inspectRandomSelectionPool,
  type RandomCandidateFilters,
  type RandomExcludeScope,
  type RandomFairnessMode,
  type RandomFairnessRule,
  type RandomPreviousState,
  type RandomSelection,
  type RandomSelectionResult,
  type RandomSelectionRule,
  type RandomWeightMode,
} from './randomEngine'
import { createImageViewerState } from './imageViewerNavigation'
import {
  AppShell,
  ContentPane,
  InspectorPane,
  NativeButton,
  NativeTextArea,
  NativeTextField,
  Workspace
} from './ui/native'
import { useDialogA11y } from './modules/dialogA11y'
import { LIBRARY_NOT_READY_NOTICE, LIBRARY_READY } from './modules/readinessCopy'
import { useLibraryBootstrap } from './modules/useLibraryBootstrap'
import { SystemSettingsLoadingDialog } from './modules/systemSettingsLoadingDialog'
import type { SystemSettingsLevel } from './modules/systemSettingsDialog'
import { DeferredDialogLoading } from './modules/deferredDialogLoading'
import type { MaterialDetailMode } from './modules/materialDetailDialog'
import { createMaterialSectionRandomActions } from './modules/materialSectionRandomActions'
import {
  DESKTOP_OPEN_MEMORY_EVENT,
  enableMemoryNotifications,
  memoryReminderAllowedNow,
  showSystemNotification,
  syncDesktopMemoryNotifications,
  unsubscribeBrowserWebPush,
} from './modules/desktopNotifications'
import { useQuoteWorkspaceData } from './modules/useQuoteWorkspaceData'
import { useQuoteSpotlightController } from './modules/useQuoteSpotlightController'
import { useBackgroundLibrary } from './modules/useBackgroundLibrary'
import {
  cacheOfflineAppDataSnapshot,
  hasOfflineAppDataSnapshot,
} from './modules/offlineDatabase'
import { TechnicalNoticeContent } from './modules/systemStatusNotice'
import { GeneratorEmptyGuide, generatorEmptyGuideText, MaterialListEmptyState } from './modules/generatorEmptyGuide'
import { GenerationFeedbackPanel, GenerationIntentPanel } from './modules/feedbackPanels'
import type { FeedbackActionRequest, FeedbackCheckInContext, FeedbackLoop, LearningConfidence } from './modules/feedbackSystem'
import { useFeedbackSystem } from './modules/useFeedbackSystem'
import { useSampleAutoGenerate } from './modules/useSampleAutoGenerate'
import { WorkspaceTopbar } from './modules/workspaceTopbar'
import { ComplexMaterialEditorDialog } from './modules/complexMaterialEditorDialog'
import { ResultActions } from './modules/resultActions'
import { clipboardImageFiles, pasteBulkMaterial, pasteRichTextAtSelection } from './modules/materialRichPaste'
import type { SensoryFeedbackKind } from './modules/sensoryFeedback'
import { DISPLAY_PRESETS, displayCopyText, displayModeLabel, normalizeDisplayConfig, type DisplayItem, type MaterialGroupDisplayConfig, type ResultDisplayMode } from './displayEngine'
import { type ImageViewerState, type PreviewImage, type ResultDensity, type ResultPayloadMeta, resultDensityLabel } from './resultTypes'
import {
  BrandTitle,
  buildAppCommandPaletteItems,
  COMPACT_RESULT_PAGE_SIZE,
  DEFAULT_DB_CONFIG,
  DEFAULT_DOCUMENT_IMPORT_POLICY,
  DEFAULT_TEMPLATE,
  DISPLAY_DIAGNOSTICS_KEY,
  type AutomationTaskConfig,
  type ConfigTemplate,
  type GlobalSearchResult,
  hydrateResultDraftMedia,
  HISTORY_FAVORITES_KEY,
  HistoryInspector,
  IMPORT_CLEANUP_SCOPES,
  IMPORT_FILE_ACCEPT,
  MAX_COMPLEX_BATCH_BYTES,
  MAX_COMPLEX_MATERIAL_ITEMS,
  MAX_IMAGES_PER_MATERIAL,
  MAX_GENERATION_COUNT,
  MobileWorkspaceNavigation,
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
  complexDraftBatches,
  complexDraftTitle,
  complexDraftTooltip,
  copyTextWithTemporaryTextarea,
  createSmartSeparatorPreview,
  csvCell,
  dateStamp,
  defaultOpenCapabilitySettings,
  editableDisplayConfig,
  enrichImportItemsWithWorker,
  errorMessage,
  estimateComplexDrafts,
  exportAnkiTsv,
  exportNotionCsv,
  exportObsidianMarkdown,
  exportTemplatesRulesJson,
  focusableElements,
  formatFileSize,
  formatQuoteSaveNotice,
  formatSaveNotice,
  formatTextStats,
  historyFavorite,
  historySourceName,
  importClientItemId,
  importItemStatusCounts,
  importPriorityLabel,
  importReportFilterMatches,
  importReportSearchMatches,
  importResultMessage,
  importSessionReportCsv,
  importSessionOcrQuality,
  importSessionReportPayload,
  importSessionWithFallbackItems,
  importSourceName,
  importStorageWarning,
  importTaskSearchMatches,
  importedValuesFromBinary,
  isComplexMaterial,
  matchesMaterialType,
  matchesWeight,
  materialDetailCacheKey,
  materialImagePayloads,
  materialListFormattedPreview,
  MaterialGroupPanel,
  MaterialLibraryDialog,
  materialEntriesFromMarkdown,
  materialPayloadFromItem,
  materialRandomCandidates,
  materialSourceLabel,
  materialSourceSearchText,
  materialTags,
  MaterialRowActions,
  MaterialToolsPanel,
  materialTypeLabel,
  materialsTextForGroup,
  mergeImportReportSessionFromList,
  memorySourceName,
  BackgroundAssetDetailDialog,
  BackgroundLibraryPanel,
  AmbientSurface,
  AppInitialLoading,
  moveArrayItem,
  nextMemoryNotifyDateTime,
  normalizeImportedText,
  normalizeSmartSeparatorSettings,
  normalizeTagInput,
  normalizedWeight,
  openCapabilityFileName,
  optimizedImageUpload,
  type OperationJournalQuery,
  parseTemplatesRulesJson,
  parseMaterialLines,
  randomId,
  readStoredBoolean,
  readStoredNumberSet,
  rememberMaterialDetail,
  resultPayloadFromSelections,
  buildGroupAmbientVisual,
  sameImportSessionSummaries,
  smartSeparatorNotice,
  timeValue,
  trackProductEvent,
  uniqueTags,
  upsertImportSession,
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
  useButtonTitleAriaLabels,
  useDelayedRefreshKey,
  useDesktopMenuCommands,
  useDialogAutofocus,
  useInspectorKeyboardControls,
  useViewportWidth,
  validateDisplayConfigDraft,
  validateMaterialImages,
  writeSmartSeparatorSettings,
  writeStoredBoolean,
  writeStoredNumberSet,
} from './modules'
import { useBrowserConnectivity, useOfflineEditQueue } from './modules/useOfflineEditQueue'
import { useLatestSaveQueue } from './modules/latestSaveQueue'
import { liveRegionRole } from './modules/a11yStatus'
import { useExperiencePreferences } from './modules/useExperiencePreferences'
import { IMPORT_REPORT_OVERSCAN, IMPORT_SESSION_FAILURE_BACKOFF_MS, IMPORT_SESSION_IDLE_POLL_MS, IMPORT_SESSION_POLL_MS, MATERIAL_VIRTUAL_MOBILE_ROW_HEIGHT, MATERIAL_VIRTUAL_ROW_HEIGHT, MATERIAL_VIRTUAL_THRESHOLD, RANDOM_SIMULATION_BATCH_SIZE, RANDOM_SIMULATION_MAX_ITERATIONS, type PoolRiskState } from './modules/appRuntimeConstants'
import { APP_DATA_CHANGE_RESOURCES, IMPORT_CHANGE_RESOURCES, OPS_CHANGE_RESOURCES, useServerChangeRefresh, useServerEventsEnabled } from './modules/useServerChangeRefresh'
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
  normalizedFilterText,
  parseQuotaText,
  positiveQuotaEntries,
  resultDraftRowsFromSelections,
  useAdvancedRandomState,
  useComplexEditorState,
  useMaterialBatchState,
  useMaterialComposerState,
  useQuoteWorkspaceState,
  useResultDraftState,
  validateBrowserBackupRestoreFiles,
  type RandomQuotaRule,
  type ResultDraftRow,
} from './modules/appStateHelpers'
import {
  STARTER_MATERIAL_EXAMPLES,
  STARTER_MATERIAL_GROUP_NAME,
  STARTER_QUOTE_GROUP_NAME,
  STARTER_QUOTE_LINES,
  normalizeThemeMode,
  workspaceModuleLabel,
  type RecentOpenEntry,
  type UserThemeMode,
} from './modules/userExperience'

import type {
  AccessState,
  AppData,
  AppSettings,
  BackupData,
  ComplexSaveDraft,
  ConfirmAction,
  DataDiagnostics,
  DbConfig,
  GenerationHistory,
  GenerationPreset,
  GenerationRuleSnapshot,
  GenerationSourceScope,
  HistoryQueryPayload,
  HistoryResultDetail,
  HistorySortMode,
  ImportCleanupScope,
  ImportReportFilter,
  ImportSessionStatus,
  ImportTaskItem,
  ImportTaskSession,
  LastSave,
  MaterialCategory,
  MaterialDetail,
  MaterialDetailViewer,
  MaterialGroup,
  MaterialQueryPayload,
  MaterialItem,
  MaterialItemMetaPatch,
  MaterialSortMode,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialVersionEntry,
  MaterialWeightFilter,
  MediaConsistencyReport,
  MemoryCardCandidate,
  MemoryCardDetail,
  MemoryCardDraft,
  MemoryRating,
  MemoryReview,
  MobileView,
  MutationResult,
  OperationJournalEntry,
  QuoteClickResult,
  QuoteGroup,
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
import { generationSourceGroupIds, generationSourceName, normalizeGenerationSourceScope } from './modules/generationSource'
import { findCustomField, materialCustomFieldEntries, parseCustomFieldFilterText, parseCustomFieldQuotaText, renderMaterialFieldTemplate, type CustomFieldFilter, type CustomFieldValue, type MaterialFieldSchema } from './customFields'
import { exportCustomFieldCsv, type CustomFieldImportEntry } from './customFieldImport'

type BrowserBackupImport = NonNullable<Awaited<ReturnType<typeof pickBinaryFileFromBrowser>>>
const MATERIAL_LIST_VIEWPORT_BREAKPOINTS = [781] as const
const DocumentImportDialog = lazy(() =>
  import('./DocumentImportDialog').then((module) => ({ default: module.DocumentImportDialog })),
)
const LazyMarkdownDisplay = lazy(() =>
  import('./MarkdownDisplay').then((module) => ({ default: module.MarkdownDisplay })),
)
const loadResultView = () => import('./resultView')
const LazyImagePreviewViewer = lazy(() =>
  import('./modules/resultViewImageViewer').then((module) => ({ default: module.ImagePreviewViewer })),
)
const LazyLoadMoreButton = lazy(async () => ({ default: (await loadResultView()).LoadMoreButton }))
const LazyMediaResultGrid = lazy(async () => ({ default: (await loadResultView()).MediaResultGrid }))
const LazyTextResultPreview = lazy(async () => ({ default: (await loadResultView()).TextResultPreview }))
const FeedbackCenter = lazy(async () => ({
  default: (await import('./modules/feedbackCenter')).FeedbackCenter,
}))

function ImagePreviewViewer(props: ComponentProps<(typeof import('./modules/resultViewImageViewer'))['ImagePreviewViewer']>) {
  return <Suspense fallback={null}><LazyImagePreviewViewer {...props} /></Suspense>
}

function MarkdownDisplay(props: ComponentProps<(typeof import('./MarkdownDisplay'))['MarkdownDisplay']>) {
  return <Suspense fallback={<div className="material-formatted-preview-loading">正在整理预览…</div>}><LazyMarkdownDisplay {...props} /></Suspense>
}

function LoadMoreButton(props: ComponentProps<(typeof import('./resultView'))['LoadMoreButton']>) {
  return <Suspense fallback={null}><LazyLoadMoreButton {...props} /></Suspense>
}

function MediaResultGrid(props: ComponentProps<(typeof import('./resultView'))['MediaResultGrid']>) {
  return <Suspense fallback={null}><LazyMediaResultGrid {...props} /></Suspense>
}

function TextResultPreview(props: ComponentProps<(typeof import('./resultView'))['TextResultPreview']>) {
  return <Suspense fallback={null}><LazyTextResultPreview {...props} /></Suspense>
}

function performSensoryFeedback(kind: SensoryFeedbackKind) {
  void import('./modules/sensoryFeedback').then((module) => module.performSensoryFeedback(kind))
}

const loadSharedDialogs = () => import('./modules/dialogs')
const ConfirmDialog = lazy(async () => ({ default: (await loadSharedDialogs()).ConfirmDialog }))
const ImportPreviewDialog = lazy(async () => ({ default: (await loadSharedDialogs()).ImportPreviewDialog }))
const SmartSeparatorPreviewDialog = lazy(async () => ({ default: (await loadSharedDialogs()).SmartSeparatorPreviewDialog }))
const AppleWidgetPreviewDialog = lazy(async () => ({ default: (await import('./modules/appleWidgetPreviewDialog')).AppleWidgetPreviewDialog }))
const CommandPaletteDialog = lazy(async () => ({ default: (await import('./modules/commandPaletteDialog')).CommandPaletteDialog }))
const ImportReportDialog = lazy(async () => ({ default: (await import('./modules/importReportDialog')).ImportReportDialog }))
const MaterialDetailDialog = lazy(async () => ({ default: (await import('./modules/materialDetailDialog')).MaterialDetailDialog }))
const CustomFieldManagerDialog = lazy(async () => ({ default: (await import('./modules/customFieldsDialog')).CustomFieldManagerDialog }))
const QuoteManagerDialog = lazy(async () => ({ default: (await import('./modules/quoteManagerDialog')).QuoteManagerDialog }))
// 中文注释：导入任务 Sheet 与其它对话框一致按需加载，避免把弹层代码焊进首屏入口。
const ImportTasksSheet = lazy(async () => ({ default: (await import('./modules/importTasksSheet')).ImportTasksSheet }))
const loadMemoryDialogs = () => import('./modules/memoryDialogs')
const MemoryCardManagerDialog = lazy(async () => ({ default: (await loadMemoryDialogs()).MemoryCardManagerDialog }))
const MemoryStudyDialog = lazy(async () => ({ default: (await loadMemoryDialogs()).MemoryStudyDialog }))
const MemoryTimelineDialog = lazy(async () => ({ default: (await loadMemoryDialogs()).MemoryTimelineDialog }))

const SyncConflictCenter = lazy(async () => ({
  default: (await import('./modules/syncConflictCenter')).SyncConflictCenter,
}))

const loadFullscreenPresentation = () => import('./modules/resultFullscreenDialog')
const ResultFullscreenDialog = lazy(async () => ({ default: (await loadFullscreenPresentation()).ResultFullscreenDialog }))

const HistoryPanel = lazy(async () => {
  const module = await preloadWorkspaceModule('history') as typeof import('./modules/historyPanel')
  return { default: module.HistoryPanel }
})

const loadGeneratorWorkspace = () => preloadWorkspaceModule('generator') as Promise<typeof import('./modules/generatorInspector')>
const loadGenerationSourceActions = () => import('./modules/generationSourceActions')
const GeneratorInspector = lazy(async () => {
  const module = await loadGeneratorWorkspace()
  return { default: module.GeneratorInspector }
})
const GeneratorWorkspaceOverview = lazy(async () => {
  const module = await loadGeneratorWorkspace()
  return { default: module.GeneratorWorkspaceOverview }
})

const MaterialLibraryWorkspace = lazy(async () => {
  const module = await preloadWorkspaceModule('materials') as typeof import('./modules/materialLibraryWorkspace')
  return { default: module.MaterialLibraryWorkspace }
})

const MemoryWorkspace = lazy(async () => {
  const module = await preloadWorkspaceModule('memory') as typeof import('./modules/memoryWorkspace')
  return { default: module.MemoryWorkspace }
})

const BaziWorkspace = lazy(async () => ({
  default: ((await preloadWorkspaceModule('bazi')) as typeof import('./modules/baziWorkspace')).BaziWorkspace,
}))

const loadSystemSettingsDialog = () => import('./modules/systemSettingsDialog')
const SystemSettingsDialog = lazy(async () => {
  const module = await loadSystemSettingsDialog()
  return { default: module.SystemSettingsDialog }
})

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
    complexTitle,
    setComplexTitle,
    complexText,
    setComplexText,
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
  const [customFieldSortKey, setCustomFieldSortKey] = useState('')
  const [customFieldGroupBy, setCustomFieldGroupBy] = useState('')
  const [customFieldsDialogOpen, setCustomFieldsDialogOpen] = useState(false)
  const [materialPageLoading, setMaterialPageLoading] = useState(false)
  const [materialReloadKey, setMaterialReloadKey] = useState(0)
  const [editingItemId, setEditingItemId] = useState<number | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [editingWeight, setEditingWeight] = useState(1)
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
  const [generationCount, setGenerationCount] = useState(100)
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
  const [feedbackCenterOpen, setFeedbackCenterOpen] = useState(false)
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
  const [accessState, setAccessState] = useState<AccessState>(
    isBrowserRuntime() ? 'checking' : 'unlocked',
  )
  const [accessPassword, setAccessPassword] = useState('')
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
  const importSessionFailureRef = useRef({ count: 0, lastAt: 0 })
  const materialDetailCacheRef = useRef(new Map<string, MaterialDetail>())
  const materialDetailTriggerRef = useRef<HTMLElement | null>(null)
  const materialDetailDialogRef = useRef<HTMLDivElement | null>(null)
  const documentImportTriggerRef = useRef<HTMLElement | null>(null)
  const documentImportRestoreRef = useRef<HTMLElement | null>(null)
  const documentImportTriggerRegionRef = useRef<'inspector' | 'main' | null>(null)
  const materialLibraryTriggerRef = useRef<HTMLElement | null>(null)
  const inspectorTriggerRef = useRef<HTMLButtonElement | null>(null)
  const generationCancelRequestedRef = useRef(false)
  const generationAbortControllerRef = useRef<AbortController | null>(null)
  const browserMode = isBrowserRuntime()
  const browserAddress = typeof window === 'undefined' ? '' : window.location.origin
  const themeMode = normalizeThemeMode(data?.settings.theme)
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
  }, [resolveDocumentImportFocusTarget])
  const applyData = useCallback((next: AppData, loadRequestId?: number) => {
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
    if (browserMode) void cacheOfflineAppDataSnapshot(next)
    return true
  }, [browserMode, setGroupQuotas, setResultDensity, setResultDisplayMode, setSelectedQuoteGroupId, setMergeTargetGroupId, setMoveNewGroupName, setMoveTargetGroupId, setSelectedItemIds, setBulkInput])
  const saveSettingsInOrder = useLatestSaveQueue(appBackend.saveAppSettings, applyData)
  const loadDataForGroup = useCallback(async (groupId: number | null) => {
    const requestId = ++dataLoadRequestRef.current
    try {
      const next = await appBackend.loadAppData(groupId)
      return applyData(next, requestId)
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
    accessUnlocked: accessState === 'unlocked',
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
  useEffect(() => {
    if (!browserMode) {
      return
    }

    let cancelled = false
    accessBackend.loadAccessStatus()
      .then((status) => {
        if (cancelled) return
        setAccessState(!status.required || status.authenticated ? 'unlocked' : 'locked')
      })
      .catch(async (error) => {
        if (cancelled) return
        if (!navigator.onLine && await hasOfflineAppDataSnapshot()) {
          setAccessState('unlocked')
          setNotice('网络不可用，已载入本机离线快照')
          return
        }
        clearAccessToken()
        setAccessState('locked')
        setNotice(errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [accessBackend, browserMode])
  const loadInitialData = useCallback(() => appBackend.loadAppData(null), [appBackend])
  useServerEventsEnabled(accessState === 'unlocked')
  const { libraryBootstrapError, bootstrapLibrary } = useLibraryBootstrap({
    accessUnlocked: accessState === 'unlocked',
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
  useButtonTitleAriaLabels()
  useEffect(() => {
    if (complexDraftGroupRef.current === selectedGroupId) return
    complexDraftGroupRef.current = selectedGroupId
    setComplexTitle('')
    setComplexText('')
    setComplexImages([])
    setComplexDrafts([])
    setExpandedComplexDraftIds(new Set())
    setIsDraggingImages(false)
    setComplexEditorItem(null)
    setCustomFieldFilterText('')
    setCustomFieldSortKey('')
    setCustomFieldGroupBy('')
    setCustomFieldsDialogOpen(false)
  }, [selectedGroupId, setComplexEditorItem, setComplexDrafts, setComplexImages, setComplexText, setComplexTitle, setExpandedComplexDraftIds, setIsDraggingImages])
  const closeMaterialLibraryDialog = useCallback(() => {
    if (busy) return
    setMaterialLibraryDialogOpen(false)
    setSelectedItemIds(new Set())
    setEditingItemId(null)
    setEditingValue('')
    setEditingWeight(1)
    setMoveTargetGroupId(null)
    setBatchTagValue('')
    setMaterialInputMode('lines')
    setComplexTitle('')
    setComplexText('')
    setComplexImages([])
    setComplexDrafts([])
    setExpandedComplexDraftIds(new Set())
    setIsDraggingImages(false)
  }, [busy, setBatchTagValue, setComplexDrafts, setComplexImages, setComplexText, setComplexTitle, setExpandedComplexDraftIds, setIsDraggingImages, setMaterialInputMode, setMoveTargetGroupId, setSelectedItemIds])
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
      setMaterialDetailViewer(null)
      setMaterialDetailExpandedKeys(new Set())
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
  useServerChangeRefresh({
    debounceMs: 120,
    enabled: accessState === 'unlocked' && Boolean(data?.status.ok),
    onRefresh: () => loadDataForGroup(selectedGroupId),
    resources: APP_DATA_CHANGE_RESOURCES,
  })
  useEffect(() => {
    if (accessState !== 'unlocked') return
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
  }, [accessState, data?.status.ok, opsBackend])
  useServerChangeRefresh({
    enabled: accessState === 'unlocked' && Boolean(data?.status.ok),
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
      if (browserMode) void cacheOfflineAppDataSnapshot(next)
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
      customFieldFilters: parseCustomFieldFilterText(customFieldFilterText, selectedGroup?.fieldSchema),
      customFieldSort: findCustomField(selectedGroup?.fieldSchema, sortFieldId)
        ? { fieldId: sortFieldId, direction: sortDirection === 'desc' ? 'desc' : 'asc' }
        : null,
      customFieldGroupBy: findCustomField(selectedGroup?.fieldSchema, customFieldGroupBy)?.id ?? '',
      limit: MATERIAL_PAGE_SIZE,
      offset: 0,
    }
  }, [
    customFieldFilterText,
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
  const randomFairnessRule = useMemo<RandomFairnessRule>(() => (
    randomFairnessMode === 'off'
      ? { enabled: false, mode: 'off' }
      : {
          enabled: true,
          mode: randomFairnessMode,
          cooldownRounds: randomCooldownRounds,
          recentPenalty: randomRecentPenalty,
          pityAfterMisses: randomPityAfterMisses,
          longMissedBoost: randomLongMissedBoost,
          maxBoost: randomMaxBoost,
        }
  ), [
    randomCooldownRounds,
    randomFairnessMode,
    randomLongMissedBoost,
    randomMaxBoost,
    randomPityAfterMisses,
    randomRecentPenalty,
  ])
  const randomBaseFilters = useMemo<RandomCandidateFilters>(() => {
    const tags = randomTagFilter ? [normalizedFilterText(randomTagFilter)] : []
    const itemTypes = randomTypeFilter ? [randomTypeFilter] : []
    return {
      ...(tags.length ? { tags } : {}),
      ...(itemTypes.length ? { itemTypes } : {}),
      ...(parseCustomFieldFilterText(randomCustomFieldFilterText, selectedGroup?.fieldSchema).length
        ? { customFields: parseCustomFieldFilterText(randomCustomFieldFilterText, selectedGroup?.fieldSchema) }
        : {}),
    }
  }, [randomCustomFieldFilterText, randomTagFilter, randomTypeFilter, selectedGroup?.fieldSchema])
  const effectiveSelectedMixedGroupIds = useMemo(
    () => generationSourceScope?.kind === 'custom' ? new Set(generationSourceScope.groupIds) : selectedMixedGroupIds,
    [generationSourceScope, selectedMixedGroupIds],
  )
  const activeMixedGroupIds = useMemo(() => {
    if (generationSourceScope?.kind === 'smartView') {
      const scopedIds = smartViews.find((view) => view.id === generationSourceScope.smartViewId)?.rule.groupIds ?? []
      const allowedIds = scopedIds.length ? new Set(scopedIds) : null
      return (data?.groups ?? [])
        .filter((group) => (!allowedIds || allowedIds.has(group.id)) && (group.enabledCount ?? 0) > 0)
        .map((group) => group.id)
    }
    return generationSourceGroupIds(generationSourceScope, data?.groups ?? [], data?.categories ?? [], groupRatios, effectiveSelectedMixedGroupIds)
  }, [data, effectiveSelectedMixedGroupIds, generationSourceScope, groupRatios, smartViews])
  const generationWeightMode: RandomWeightMode = generationSourceScope?.kind === 'custom'
    ? 'groupRatio'
    : randomWeightMode
  const randomQuotaRules = useMemo<RandomQuotaRule[]>(() => {
    const groupRules = useMixedGroups
      ? positiveQuotaEntries(groupQuotas)
          .filter(([groupId]) => activeMixedGroupIds.includes(groupId))
          .map(([groupId, count]) => ({
            scope: 'group' as const,
            value: groupId,
            count,
            label: data?.groups.find((group) => group.id === groupId)?.name ?? `素材库 ${groupId}`,
          }))
      : []
    return [
      ...groupRules,
      ...parseQuotaText(randomTagQuotaText, 'tag'),
      ...parseQuotaText(randomTypeQuotaText, 'type'),
      ...parseCustomFieldQuotaText(randomCustomFieldQuotaText, selectedGroup?.fieldSchema).map((quota) => ({
        scope: 'custom' as const,
        value: quota.filter,
        count: quota.count,
        label: quota.label,
      })),
    ]
  }, [activeMixedGroupIds, data?.groups, groupQuotas, randomCustomFieldQuotaText, randomTagQuotaText, randomTypeQuotaText, selectedGroup?.fieldSchema, useMixedGroups])
  const randomQuotaTotal = randomQuotaRules.reduce((sum, rule) => sum + rule.count, 0)
  const randomQuotaSummary = randomQuotaRules.length
    ? `配额 ${randomQuotaRules.map((rule) => `${rule.label} ${rule.count}`).join('、')}`
    : ''
  const randomRuleForInspection = useMemo<RandomSelectionRule>(() => ({
    count: Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1)),
    allowRepeat,
    weightMode: generationWeightMode,
    groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
    filters: randomBaseFilters,
    excludePrevious: excludePreviousResult || recentHistoryExcludeCount > 0,
    excludeScope: randomExcludeScope,
    fairness: randomFairnessRule,
  }), [
    allowRepeat,
    excludePreviousResult,
    generationCount,
    groupRatios,
    randomBaseFilters,
    randomExcludeScope,
    randomFairnessRule,
    recentHistoryExcludeCount,
    generationSourceScope?.kind,
    generationWeightMode,
  ])
  const randomPoolRisk = useMemo<PoolRiskState>(() => {
    const warnings: string[] = []
    const errors: string[] = []
    const requestedCount = Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1))
    const serverReady = data?.status.ok ?? false
    if (requestedCount > MAX_GENERATION_COUNT) errors.push(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
    if (randomQuotaTotal > requestedCount) errors.push(`配额合计 ${randomQuotaTotal} 条，超过生成数量 ${requestedCount} 条`)
    if (recentHistoryExcludeCount > 0 && !serverReady) warnings.push('最近 N 次排除需要服务端历史，离线时只会排除本次会话结果')

    if (isSmartViewSource) {
      const view = smartViews.find((entry) => entry.id === generationSourceScope.smartViewId)
      const availableCount = view?.itemCount ?? 0
      if (!view) errors.push('智能集合不存在或已被删除')
      else if (!availableCount) errors.push('当前智能集合没有可用素材')
      if (randomQuotaRules.some((rule) => rule.scope !== 'group')) warnings.push('标签/类型配额会在智能集合结果中继续校验')
      if (!allowRepeat && requestedCount > availableCount && !randomQuotaRules.length) warnings.push('不重复数量可能超过智能集合可用池')
      return { availableCount, uniqueCount: availableCount, warnings, errors }
    }

    if (useMixedGroups) {
      const activeGroups = (data?.groups ?? []).filter((group) => activeMixedGroupIds.includes(group.id))
      const availableCount = activeGroups.reduce((sum, group) => sum + (group.enabledCount ?? 0), 0)
      if (!activeGroups.length) errors.push(
        generationSourceScope?.kind === 'category'
          ? '当前大类没有可用素材库'
          : '请至少选择一个自定义素材库',
      )
      if (randomQuotaRules.some((rule) => rule.scope !== 'group')) warnings.push('标签/类型配额会在服务端素材池中校验')
      if (!allowRepeat && requestedCount > availableCount && !randomQuotaRules.length) warnings.push('不重复数量可能超过混合素材库可用池')
      return { availableCount, uniqueCount: availableCount, warnings, errors }
    }

    const previousState = {
      selectedItemIds: [...lastGeneratedItemIds],
      selectedUniqueKeys: [...lastGeneratedUniqueKeys],
    }
    try {
      const inspected = inspectRandomSelectionPool(
        randomRuleForInspection,
        materialRandomCandidates(enabledItems, data?.groups),
        previousState,
      )
      const hasPartialMaterialPage = Boolean(data?.materialPage?.hasMore)
      if (hasPartialMaterialPage) warnings.push('当前只载入部分素材，服务端生成会使用完整素材池')
      if (!allowRepeat && requestedCount > inspected.uniqueCandidateCount) {
        if (hasPartialMaterialPage) warnings.push(`已载入素材去重后只有 ${inspected.uniqueCandidateCount} 条，完整素材池会在服务端校验`)
        else errors.push(`不重复模式最多生成 ${inspected.uniqueCandidateCount} 条`)
      }
      if (inspected.diagnostics.filterExcludedCount > 0) warnings.push(`过滤条件排除了 ${inspected.diagnostics.filterExcludedCount} 条素材`)
      if (inspected.diagnostics.previousExcludedCount > 0) warnings.push(`排除规则已移除 ${inspected.diagnostics.previousExcludedCount} 条近期素材`)
      return {
        availableCount: inspected.candidateCount,
        uniqueCount: inspected.uniqueCandidateCount,
        warnings,
        errors,
      }
    } catch (error) {
      errors.push(errorMessage(error))
      return { availableCount: 0, uniqueCount: 0, warnings, errors }
    }
  }, [
    activeMixedGroupIds,
    allowRepeat,
    data?.groups,
    data?.materialPage?.hasMore,
    data?.status.ok,
    enabledItems,
    generationCount,
    lastGeneratedItemIds,
    lastGeneratedUniqueKeys,
    randomQuotaRules,
    randomQuotaTotal,
    randomRuleForInspection,
    recentHistoryExcludeCount,
    generationSourceScope?.kind,
    generationSourceScope?.kind === 'smartView' ? generationSourceScope.smartViewId : null,
    isSmartViewSource,
    smartViews,
    useMixedGroups,
  ])

  const availableUniqueValueCount = useMemo(
    () =>
      inspectRandomSelectionPool(
        {
          count: 1,
          allowRepeat: false,
          weightMode: generationWeightMode,
          groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
          filters: randomBaseFilters,
          excludePrevious: excludePreviousResult || recentHistoryExcludeCount > 0,
          excludeScope: randomExcludeScope,
          fairness: randomFairnessRule,
        },
        materialRandomCandidates(enabledItems, data?.groups),
        {
          selectedItemIds: [...lastGeneratedItemIds],
          selectedUniqueKeys: [...lastGeneratedUniqueKeys],
        },
      ).uniqueCandidateCount,
    [
      enabledItems,
      excludePreviousResult,
      groupRatios,
      lastGeneratedItemIds,
      lastGeneratedUniqueKeys,
      randomBaseFilters,
      randomExcludeScope,
      randomFairnessRule,
      recentHistoryExcludeCount,
      generationSourceScope?.kind,
      generationWeightMode,
    ],
  )
  const materialTotalCount = data?.materialPage?.total ?? selectedGroup?.itemCount ?? currentItems.length
  const materialLibraryGroups = useMemo(() => data?.groups ?? [], [data?.groups])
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
  const activeGenerationFeedbackLoop = activeGenerationFeedbackLoopId
    ? feedback.loops.find((loop) => loop.id === activeGenerationFeedbackLoopId)
    : undefined
  useEffect(() => {
    if (!browserMode || !statusOk) return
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
  }, [browserMode, openCapabilitiesBackend, statusOk])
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
  }, [data?.groups, smartViewBackend, statusOk])
  const templateCenter = useConfigTemplateCenter({
    activeGroupDisplayConfig,
    backend: configTemplateBackend,
    currentRandomConfig: () => ({
      version: 1,
      ...randomRuleSnapshot(generationCount, useMixedGroups ? null : selectedGroupId, randomSeed.trim()),
    }),
    groups: data?.groups ?? [],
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
  const activeImportStatuses: ImportSessionStatus[] = ['pending', 'preparing', 'queued', 'running', 'paused', 'failed', 'cancelled']
  const pollingImportStatuses: ImportSessionStatus[] = ['pending', 'preparing', 'queued', 'running']
  const filteredImportSessions = importSessions.filter((session) => importTaskSearchMatches(session, importTaskSearch))
  const runningImportSessions = filteredImportSessions.filter((session) =>
    activeImportStatuses.includes(session.status),
  )
  const recentImportSessions = filteredImportSessions.filter((session) => !activeImportStatuses.includes(session.status))
  const hasLiveImportSession = importSessions.some((session) => pollingImportStatuses.includes(session.status))
  const importSessionPollingNeeded =
    documentImportOpen ||
    Boolean(importReportSession) ||
    Boolean(importTaskSearch.trim()) ||
    hasLiveImportSession
  const visibleImportSessions = importTaskSearch.trim()
    ? filteredImportSessions
    : [
        ...runningImportSessions.slice(0, 3),
        ...recentImportSessions.slice(0, 5),
      ]
  const globalSearch = useGlobalSearch(appBackend, statusOk, (error) => setNotice(errorMessage(error)))

  const importReportItems = useMemo(
    () => importReportSession?.items
      .filter((item) => importReportFilterMatches(item, importReportFilter))
      .filter((item) => importReportSearchMatches(item, importReportSearch)) ?? [],
    [importReportFilter, importReportSearch, importReportSession],
  )
  const importReportCounts = useMemo(
    () => importItemStatusCounts(importReportSession?.items ?? []),
    [importReportSession],
  )
  const importReportOcrQuality = useMemo(
    () => importSessionOcrQuality(importReportSession?.items ?? []),
    [importReportSession],
  )
  const refreshImportSessions = useCallback(async (options: { silent?: boolean } = {}) => {
    if (!statusOk) return
    const failures = importSessionFailureRef.current
    if (
      options.silent &&
      failures.count >= 2 &&
      Date.now() - failures.lastAt < IMPORT_SESSION_FAILURE_BACKOFF_MS
    ) {
      return
    }
    try {
      const sessions = await importBackend.listImportSessions(
        importTaskSearch.trim() ? 100 : 30,
        importTaskSearch,
      )
      importSessionFailureRef.current = { count: 0, lastAt: 0 }
      // 中文注释：轮询结果与现有列表摘要一致时复用旧引用，触发 React bailout 避免整树重渲染。
      setImportSessions((current) => sameImportSessionSummaries(current, sessions) ? current : sessions)
      setImportReportSession((current) => mergeImportReportSessionFromList(current, sessions))
    } catch (error) {
      importSessionFailureRef.current = {
        count: failures.count + 1,
        lastAt: Date.now(),
      }
      if (!options.silent || failures.count === 0) setNotice(errorMessage(error))
    }
  }, [importBackend, importTaskSearch, statusOk])
  async function rollbackImportSession(session: ImportTaskSession) {
    await runAction(async () => {
      const result = await importBackend.rollbackImportSession(session.id)
      applyData(result.data)
      setNotice(result.message)
      await refreshImportSessions()
    })
  }
  async function resumeImportSession(session: ImportTaskSession) {
    if (!session.targetGroupId) {
      setNotice('导入任务缺少目标素材库，无法继续')
      return
    }
    await enqueueImportSession(session)
  }
  async function enqueueImportSession(session: ImportTaskSession, priority = session.priority ?? 0) {
    await runAction(async () => {
      const updated = await importBackend.enqueueImportSession(session.id, priority)
      setImportReportSession((current) => (current?.id === updated.id ? importSessionWithFallbackItems(updated, current) : current))
      setNotice('导入任务已加入后台队列')
      await refreshImportSessions()
    })
  }
  async function updateImportSessionPriority(session: ImportTaskSession, priority: number) {
    await runAction(async () => {
      const updated = await importBackend.updateImportSessionPriority(session.id, priority)
      setImportSessions((current) => upsertImportSession(current, updated))
      setImportReportSession((current) => (current?.id === updated.id ? importSessionWithFallbackItems(updated, current) : current))
      setNotice(`导入任务优先级已设为${importPriorityLabel(priority)}`)
    })
  }
  async function pauseImportSession(session: ImportTaskSession) {
    await runAction(async () => {
      await importBackend.pauseImportSession(session.id)
      setNotice('导入任务已暂停')
      await refreshImportSessions()
    })
  }
  async function cancelImportSession(session: ImportTaskSession) {
    await runAction(async () => {
      await importBackend.cancelImportSession(session.id)
      setNotice('导入任务已取消，已保存内容可撤回，未保存项仍保留记录')
      await refreshImportSessions()
    })
  }
  async function retryFailedImportSession(session: ImportTaskSession) {
    await runAction(async () => {
      await importBackend.retryFailedImportItems(session.id)
      setNotice('失败项已重新加入后台队列')
      await refreshImportSessions()
    })
  }
  async function retryImportItem(session: ImportTaskSession, item: ImportTaskItem) {
    await runAction(async () => {
      const updated = await importBackend.retryImportItem(session.id, item.id)
      setImportReportSession((current) => importSessionWithFallbackItems(updated, current))
      setNotice('该失败项已重新加入后台队列')
      await refreshImportSessions()
    })
  }
  async function openImportSessionReport(session: ImportTaskSession) {
    if (!session.itemsPartial && session.items.length >= session.totalCount) {
      setImportReportSession(session)
      return
    }
    setImportReportSession(session)
    try {
      const detail = await importBackend.loadImportSessionDetail(session.id)
      setImportReportSession((current) =>
        current?.id === session.id ? importSessionWithFallbackItems(detail, current) : current,
      )
      setImportSessions((current) => upsertImportSession(current, detail))
    } catch (error) {
      setNotice(`导入报告完整明细加载失败，当前仅显示预览数据：${errorMessage(error)}`)
    }
  }
  function cleanupImportSessions() {
    const config = IMPORT_CLEANUP_SCOPES[importCleanupScope]
    void requestConfirm({
      eyebrow: '清理导入任务',
      title: config.label,
      description: '会隐藏匹配的导入任务记录，并清理对应暂存文件；已导入素材不会被删除。',
      confirmText: '确认清理',
      danger: importCleanupScope !== 'finished',
      onConfirm: async () => {
        await runAction(async () => {
          const result = await importBackend.cleanupImportSessions(config.statuses, true)
          if (result.deletedCount && importReportSession && config.statuses.includes(importReportSession.status)) {
            setImportReportSession(null)
          }
          setNotice(result.message)
          await refreshImportSessions()
        })
      },
    })
  }
  function exportImportSessionReport(
    session: ImportTaskSession,
    format: 'json' | 'csv' = 'json',
    items = session.items,
  ) {
    const fileName = `import-report-${session.id}-${dateStamp()}.${format}`
    const content = format === 'csv'
      ? importSessionReportCsv(session, items)
      : JSON.stringify(importSessionReportPayload(session, items), null, 2)
    downloadTextFileFromBrowser(fileName, content)
    setNotice(`已导出导入报告：${fileName}`)
  }
  useEffect(() => {
    if (!statusOk) {
      const timer = window.setTimeout(() => setImportSessions([]), 0)
      return () => window.clearTimeout(timer)
    }
    const delay = importSessionPollingNeeded ? 0 : 800
    const timer = window.setTimeout(() => void refreshImportSessions({ silent: true }), delay)
    return () => window.clearTimeout(timer)
  }, [importSessionPollingNeeded, refreshImportSessions, statusOk])
  useServerChangeRefresh({
    debounceMs: 80,
    enabled: statusOk && importSessionPollingNeeded,
    fallbackMs: hasLiveImportSession
      ? Math.max(60_000, IMPORT_SESSION_POLL_MS)
      : Math.max(180_000, IMPORT_SESSION_IDLE_POLL_MS),
    onRefresh: () => refreshImportSessions({ silent: true }),
    resources: IMPORT_CHANGE_RESOURCES,
  })
  useEffect(() => {
    if (!statusOk) return
    const pendingSyncKeys = importSessions
      .filter((session) => session.status === 'completed' && session.savedCount > 0)
      .map((session) => `${session.id}:${session.savedCount}:${session.completedAt ?? session.updatedAt}`)
      .filter((syncKey) => !syncedCompletedImportRef.current.has(syncKey))
    if (!pendingSyncKeys.length) return
    let cancelled = false
    let retryTimer = 0
    const syncCompletedImports = async () => {
      const refreshed = await loadDataForGroup(selectedGroupId)
      if (cancelled) return
      if (!refreshed) {
        retryTimer = window.setTimeout(() => void syncCompletedImports(), IMPORT_SESSION_POLL_MS)
        return
      }
      pendingSyncKeys.forEach((syncKey) => syncedCompletedImportRef.current.add(syncKey))
      if (automationCenter.isEnabled('post_import_rules')) {
        try {
          await automationCenter.runNow('post_import_rules')
        } catch (error) {
          setNotice(`导入后规则执行失败：${errorMessage(error)}`)
        }
      }
    }
    void syncCompletedImports()
    return () => {
      cancelled = true
      window.clearTimeout(retryTimer)
    }
  }, [automationCenter, importSessions, loadDataForGroup, selectedGroupId, statusOk])
  useEffect(() => {
    if (!statusOk || selectedGroupId === null) return
    const queryKey = materialQueryKey(materialQueryPayload)
    if (data?.activeGroupId === selectedGroupId && data.materialPage && loadedMaterialQueryKeyRef.current === queryKey) {
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setMaterialPageLoading(true)
      materialBackend.loadMaterialPage(materialQueryPayload)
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
              },
            }
          })
          setSelectedItemIds(new Set())
        })
        .catch((error) => {
          if (!cancelled) setNotice(errorMessage(error))
        })
        .finally(() => {
          if (!cancelled) setMaterialPageLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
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
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setHistoryPageLoading(true)
      const request = historyBackend.loadHistoryPage(historyQueryPayload)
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
              },
            }
          })
        })
        .catch((error) => {
          if (!cancelled) setNotice(errorMessage(error))
        })
        .finally(() => {
          if (!cancelled) setHistoryPageLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [activeWorkspaceModule, data?.historyPage, historyBackend, historyQueryPayload, historyReloadKey, statusOk])
  async function loadMoreMaterials() {
    if (!data?.materialPage || !data.materialPage.hasMore || selectedGroupId === null) return
    const nextOffset = currentItems.length
    setMaterialPageLoading(true)
    try {
      const page = await materialBackend.loadMaterialPage({ ...materialQueryPayload, offset: nextOffset })
      setData((current) => {
        if (!current || current.activeGroupId !== selectedGroupId) return current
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
    setHistoryPageLoading(true)
    try {
      const page = await historyBackend.loadHistoryPage({ ...historyQueryPayload, offset: nextOffset })
      setData((current) => {
        if (!current) return current
        const seen = new Set(current.history.map((entry) => entry.id))
        return {
          ...current,
          history: [...current.history, ...page.items.filter((entry) => !seen.has(entry.id))],
          historyPage: {
            total: page.total,
            limit: page.limit,
            offset: page.offset,
            hasMore: page.hasMore,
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
        latestData = result.data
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
  function exportFeedbackData() {
    const date = new Date().toISOString().slice(0, 10)
    const exportedName = downloadTextFileFromBrowser(`蓍蔡反馈-${date}.json`, feedback.exportPayload())
    setNotice(`已导出反馈：${exportedName}`)
  }
  function clearFeedbackData() {
    if (!window.confirm('确认清空本机反馈记录？生成历史、素材、记忆和系统设置不会受到影响。')) return
    feedback.clear()
    setActiveGenerationFeedbackLoopId(null)
    performSensoryFeedback('success')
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
  function setSingleGenerationGroup(groupId: number) {
    const scope: GenerationSourceScope = {
      kind: 'group',
      groupId,
      categoryId: data?.groups.find((group) => group.id === groupId)?.categoryId ?? null,
    }
    setSelectedMixedGroupIds(new Set([groupId]))
    setGenerationSourceScope(scope)
    void persistSettings({ generationSourceScope: scope, defaultGroupId: groupId })
  }
  function setTemplateGenerationSource(mixed: boolean, groupIds: number[], targetGroupId?: number) {
    if (!mixed) {
      const groupId = targetGroupId ?? selectedGroupId
      if (groupId) setSingleGenerationGroup(groupId)
      return
    }
    const scope: GenerationSourceScope = {
      kind: 'custom',
      groupIds: [...new Set(groupIds.filter((groupId) => groupId > 0))],
    }
    setSelectedMixedGroupIds(new Set(scope.groupIds))
    setGenerationSourceScope(scope)
    void persistSettings({ generationSourceScope: scope })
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
    const opened = groupId === selectedGroupId ? await loadDataForGroup(groupId) : await selectGroup(groupId)
    if (!opened) return
    setNotice(`已打开${session.targetGroupName ?? `素材库 ${groupId}`}，可查看本次导入的 ${session.savedCount} 条素材`)
  }
  async function createMaterialGroup(name: string, categoryId: number | null) {
    return runAction(async () => {
      const result = await materialBackend.createGroup(name, categoryId)
      applyData(result.data)
      setNotice(result.message)
    })
  }
  async function createMaterialCategory(name: string, parentId: number | null) {
    let createdCategoryId: number | null = null
    const succeeded = await runAction(async () => {
      const result = await materialBackend.createMaterialCategory(name, parentId)
      createdCategoryId = result.createdCategoryId
        ?? result.data.categories?.find((category) => category.name === name && category.parentId === parentId)?.id
        ?? null
      applyData(result.data)
      setNotice(result.message)
    })
    return succeeded ? createdCategoryId : null
  }
  async function renameMaterialCategory(categoryId: number, name: string) {
    return runAction(async () => {
      const result = await materialBackend.renameMaterialCategory(categoryId, name)
      applyData(result.data)
      setNotice(result.message)
    })
  }
  async function moveMaterialCategory(categoryId: number, parentId: number | null, beforeCategoryId: number | null = null) {
    return runAction(async () => {
      const result = await materialBackend.moveMaterialCategory(categoryId, parentId, beforeCategoryId)
      applyData(result.data)
      setNotice(result.message)
    })
  }
  function requestDeleteMaterialCategory(category: MaterialCategory) {
    void requestConfirm({
      eyebrow: '删除素材库大类',
      title: category.name,
      description: `删除后，${category.childCount ? `${category.childCount} 个直属子分类会提升一级，` : ''}${category.directGroupCount} 个直属素材库会转移到父分类或“未分类”；素材库和素材不会删除。`,
      confirmText: '删除大类',
      danger: true,
      onConfirm: async () => {
        await runAction(async () => {
          const result = await materialBackend.deleteMaterialCategory(category.id, 'promote')
          applyData(result.data)
          setNotice(result.message)
        })
      },
    })
  }

  async function assignMaterialGroups(groupIds: number[], categoryId: number | null) {
    return runAction(async () => {
      const result = await materialBackend.assignGroupsToCategory(groupIds, categoryId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function createStarterExampleData() {
    if (!statusOk) return
    await runAction(async () => {
      let nextData = data
      if (!nextData) throw new Error('数据尚未加载完成')
      let materialGroup = nextData?.groups.find((group) => group.name === STARTER_MATERIAL_GROUP_NAME)
      if (!materialGroup) {
        const created = await materialBackend.createGroup(STARTER_MATERIAL_GROUP_NAME)
        materialGroup = created.data.groups.find((group) => group.name === STARTER_MATERIAL_GROUP_NAME)
          ?? created.data.groups.find((group) => group.id === created.data.activeGroupId)
      }
      if (!materialGroup) throw new Error('示例素材库创建失败')

      const savedMaterials = await materialBackend.addComplexItems(materialGroup.id, STARTER_MATERIAL_EXAMPLES, true)
      nextData = savedMaterials.data

      let quoteGroup = nextData.quoteGroups.find((group) => group.name === STARTER_QUOTE_GROUP_NAME)
      if (!quoteGroup) {
        const createdQuoteGroup = await quoteBackend.createQuoteGroup(STARTER_QUOTE_GROUP_NAME, materialGroup.id)
        nextData = createdQuoteGroup.data
        quoteGroup = createdQuoteGroup.data.quoteGroups.find((group) => group.name === STARTER_QUOTE_GROUP_NAME)
      }
      if (quoteGroup) {
        const savedQuotes = await quoteBackend.addQuotes(
          quoteGroup.id,
          STARTER_QUOTE_LINES.join('\n'),
          true,
          materialGroup.id,
        )
        nextData = savedQuotes.data
      }

      applyData(nextData)
      updateActiveWorkspaceModule('materials')
      setMobileView('materials')
      setMaterialLibraryDialogOpen(false)
      setNotice(`已载入新手示例数据：${STARTER_MATERIAL_GROUP_NAME} / ${STARTER_QUOTE_GROUP_NAME}`)
    })
  }
  async function renameMaterialGroup(groupId: number, name: string) {
    return runAction(async () => {
      const result = await materialBackend.renameGroup(groupId, name)
      applyData(result.data)
      setNotice(result.message)
    })
  }
  async function saveGroupDisplayConfig() {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    await runAction(async () => {
      const displayConfig = editableDisplayConfig(activeGroupDisplayConfig)
      const result = await materialBackend.saveGroupDisplayConfig(selectedGroup.id, displayConfig)
      setGroupDisplayConfigDraft(null)
      applyData(result.data)
      setNotice(result.message)
    })
  }
  async function saveGroupFieldSchema(fieldSchema: MaterialFieldSchema) {
    if (!selectedGroup) return
    await runAction(async () => {
      const result = await materialBackend.saveGroupFieldSchema(selectedGroup.id, fieldSchema)
      applyData(result.data)
      setCustomFieldsDialogOpen(false)
      setNotice(result.message)
    })
  }
  async function importCustomFieldEntries(entries: CustomFieldImportEntry[], fieldSchema: MaterialFieldSchema) {
    if (!selectedGroup) return
    await runAction(async () => {
      await materialBackend.saveGroupFieldSchema(selectedGroup.id, fieldSchema)
      const result = await materialBackend.addItemsWithFields(selectedGroup.id, entries, autoDeduplicate)
      applyData(result.data)
      setCustomFieldsDialogOpen(false)
      setNotice(result.message)
    })
  }
  async function exportCurrentGroupCustomFields() {
    if (!selectedGroup) return
    await runAction(async () => {
      const items = await materialBackend.loadItemsForGroups([selectedGroup.id], true)
      const fileName = `${selectedGroup.name}-自定义字段-${dateStamp()}.csv`
      downloadTextFileFromBrowser(fileName, exportCustomFieldCsv(items, selectedGroup.fieldSchema))
      setNotice(`已导出 ${items.length} 条素材：${fileName}`)
    })
  }
  async function confirmDeleteGroup() {
    if (!pendingDeleteGroup) return
    await runAction(async () => {
      const result = await materialBackend.deleteGroup(pendingDeleteGroup.id)
      setPendingDeleteGroup(null)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function copyMaterialGroup(group = selectedGroup) {
    if (!group) return
    await runAction(async () => {
      const result = await materialBackend.copyGroup(group.id)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function archiveMaterialGroup(group = selectedGroup) {
    if (!group) return
    await runAction(async () => {
      const result = await materialBackend.archiveGroup(group.id, true)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestArchiveGroup(group = selectedGroup) {
    if (!group) return
    void requestConfirm({
      eyebrow: '归档素材库',
      title: group.name,
      description: '归档后素材库会从当前列表隐藏，素材和历史记录不会被删除。',
      confirmText: '确认归档',
      danger: true,
      onConfirm: () => archiveMaterialGroup(group),
    })
  }

  async function mergeSelectedGroup() {
    if (!selectedGroup || mergeTargetGroupId === null) return
    await runAction(async () => {
      const result = await materialBackend.mergeGroups([selectedGroup.id], mergeTargetGroupId, true)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestMergeSelectedGroup() {
    if (!selectedGroup || mergeTargetGroupId === null) return
    const target = materialLibraryGroups.find((group) => group.id === mergeTargetGroupId)
    void requestConfirm({
      eyebrow: '合并素材库',
      title: `${selectedGroup.name} -> ${target?.name ?? mergeTargetGroupId}`,
      description: '合并会把当前素材库的素材移动到目标素材库，并归档当前素材库。',
      confirmText: '确认合并',
      danger: true,
      onConfirm: mergeSelectedGroup,
    })
  }
  async function addMaterials() {
    if (selectedGroupId === null) {
      setNotice('请先选择素材库')
      focusAfterStateUpdate(bulkTextareaRef.current)
      return
    }

    const lines = parseMaterialLines(bulkInput)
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
      bulkInputSnapshotRef.current = bulkInput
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
  async function handleBulkMaterialPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    await pasteBulkMaterial(event, {
      currentValue: bulkInput,
      onImages: addComplexImages,
      onRichText: (pasted) => {
        setBulkInput('')
        setComplexText((current) => [current.trim(), pasted].filter(Boolean).join('\n\n'))
      },
      onSwitchToComplex: () => setMaterialInputMode('complex'),
      onNotice: setNotice,
      onFocusComplex: () => window.requestAnimationFrame(() => focusAfterStateUpdate(complexTextAreaRef.current)),
    })
  }
  function handleComplexTextPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    void pasteRichTextAtSelection(event, { currentValue: complexText, imagePrefix: 'pasted-image', targetRef: complexTextAreaRef, update: setComplexText, onImages: addComplexImages, onNotice: setNotice })
  }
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
    materialDetailTriggerRef.current = trigger
    resetMaterialDetailVersionState()
    const cacheKey = materialDetailCacheKey(item)
    const cached = item.assetCount > 0 ? materialDetailCacheRef.current.get(cacheKey) : null
    if (cached) {
      setMaterialDetailViewer({ ...cached, loading: false, errorMessage: undefined })
      setMaterialDetailExpandedKeys(new Set())
      return
    }

    const loading = item.assetCount > 0
    setMaterialDetailViewer({ item, assets: [], loading, errorMessage: undefined })
    setMaterialDetailExpandedKeys(new Set())
    if (!loading) return

    try {
      const detail = await materialBackend.getMaterialDetail(item.id)
      rememberMaterialDetail(materialDetailCacheRef.current, cacheKey, detail)
      setMaterialDetailViewer((current) =>
        current?.item.id === item.id ? { ...detail, loading: false, errorMessage: undefined } : current,
      )
    } catch (error) {
      const message = errorMessage(error)
      setMaterialDetailViewer((current) =>
        current?.item.id === item.id ? { ...current, loading: false, errorMessage: message } : current,
      )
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
    dispatchMaterialDetailVersion({ type: 'loadStart' })
    try {
      const versions = await materialBackend.loadMaterialVersions(itemId, 30)
      dispatchMaterialDetailVersion({ type: 'loadSuccess', versions })
    } catch (error) {
      dispatchMaterialDetailVersion({ type: 'loadError', message: errorMessage(error) })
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
        if (nextItem) {
          const detail = nextItem.assetCount > 0
            ? await materialBackend.getMaterialDetail(nextItem.id)
            : { item: nextItem, assets: [] }
          setMaterialDetailViewer({ ...detail, loading: false, errorMessage: undefined })
          setMaterialDetailExpandedKeys(new Set())
          dispatchMaterialDetailVersion({ type: 'setMode', mode: 'versions' })
          await loadMaterialDetailVersions(nextItem.id)
        }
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
    setEditingValue(item.value)
    setEditingWeight(normalizedWeight(item.weight))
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
        autoDeduplicate,
      })
      closeComplexMaterialEditor()
      applyData(result.data)
      setNotice(result.message)
      setUploadProgress(null)
    })
  }
  function addCurrentComplexDraft() {
    const text = complexText.trim()
    if (!text && !complexImages.length) {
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
      },
    ])
    setComplexTitle('')
    setComplexText('')
    setComplexImages([])
    setNotice('已加入待保存列表')
    focusAfterStateUpdate(complexTextAreaRef.current)
  }
  function smartSeparateComplexText() {
    if (!complexText.trim()) {
      setNotice('请输入需要智能分隔的文本')
      focusAfterStateUpdate(complexTextAreaRef.current)
      return
    }

    const settings = normalizeSmartSeparatorSettings({
      ...smartSeparatorSettings,
      separator: complexSeparator,
    })
    setSmartSeparatorPreview(createSmartSeparatorPreview(complexText, settings))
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

    const blocks = complexText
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
  async function createImportTaskForDrafts(drafts: ComplexSaveDraft[], activeGroupId: number) {
    const sessionKey = `import-${randomId()}`
    const sourceFileName = importSourceName(drafts)
    const estimated = estimateComplexDrafts(drafts)
    const hasPerItemTarget = drafts.some((draft) => draft.targetGroupId && draft.targetGroupId !== activeGroupId)
    const ocrJobPlan = createDocumentOcrJobPlan(
      drafts.map((draft, index) => ({
        clientItemId: importClientItemId(index),
        text: draft.text,
        images: draft.images,
        pageNumber: draft.pageNumber,
        sourceMeta: draft.sourceMeta,
      })),
      undefined,
      { jobId: `${sessionKey}-ocr` },
    )
    const session = await importBackend.createImportSession({
      sessionKey,
      targetGroupId: activeGroupId,
      status: 'preparing',
      sourceType: drafts.some((draft) => draft.images.length) ? 'document-media' : 'document-text',
      sourceFileName,
      sourceFileSize: estimated.imageBytes,
      config: {
        version: 1,
        maxItems: MAX_COMPLEX_MATERIAL_ITEMS,
        maxBatchBytes: MAX_COMPLEX_BATCH_BYTES,
        source: 'complex_material_save',
        ocr: ocrJobPlan,
      },
      targetPolicy: { mode: hasPerItemTarget ? 'per_item' : 'single', fallbackGroupId: activeGroupId },
      totalCount: drafts.length,
      estimatedBytes: estimated.requestBytes,
      checkpoint: {
        savedCount: 0,
        batchIndex: 0,
        ocr: {
          jobId: ocrJobPlan.jobId,
          totalTasks: ocrJobPlan.totalTasks,
          reviewTasks: ocrJobPlan.reviewTasks,
          retryableTasks: ocrJobPlan.retryableTasks,
        },
      },
    })
    const items = drafts.map((draft, index) => ({
      clientItemId: importClientItemId(index),
      targetGroupId: draft.targetGroupId ?? activeGroupId,
      status: draft.images.length ? 'compressed' : 'draft',
      itemType: draft.images.length ? (draft.text.trim() ? 'mixed' : 'image') : 'text',
      title: draft.title,
      text: draft.text,
      textPreview: draft.text.slice(0, 1200),
      tags: draft.tags ?? [],
      sourceMeta: {
        ...(draft.sourceMeta ?? {}),
        sourceLabel: draft.sourceLabel ?? sourceFileName,
        pageNumber: draft.pageNumber ?? null,
        imageCount: draft.images.length,
        targetGroupId: draft.targetGroupId ?? activeGroupId,
      },
      originalSize: draft.images.reduce((sum, file) => sum + file.size, 0),
      compressedSize: draft.images.reduce((sum, file) => sum + file.size, 0),
      sortOrder: index,
    }))
    await importBackend.upsertImportItems(session.id, await enrichImportItemsWithWorker(drafts, items))
    currentImportSessionRef.current = session
    setImportSessions((current) => upsertImportSession(current, session))
    return {
      session,
      clientItemIds: items.map((item) => item.clientItemId),
    }
  }
  async function safeUpdateImportSession(
    session: ImportTaskSession | null,
    payload: Partial<Pick<ImportTaskSession, 'status' | 'preparedCount' | 'uploadedCount' | 'savedCount' | 'skippedCount' | 'failedCount' | 'checkpoint' | 'errorMessage'>>,
  ) {
    if (!session) return
    try {
      const updated = await importBackend.updateImportSession(session.id, payload)
      currentImportSessionRef.current = updated
      setImportSessions((current) => upsertImportSession(current, updated))
    } catch {
      // 导入任务记录失败不能阻断素材保存。
    }
  }
  async function stageImportDraftAssets(
    session: ImportTaskSession,
    draft: ComplexSaveDraft,
    clientItemId: string,
    progress: {
      batchIndex: number
      batchTotal: number
      processedItems: number
      uploadedImages: number
      totalSteps: number
    },
  ) {
    let uploadedImages = progress.uploadedImages
    for (const [assetIndex, file] of draft.images.entries()) {
      if (saveCancelRequestedRef.current) break
      const image = await optimizedImageUpload(file)
      await importBackend.stageImportItemAsset({
        sessionId: session.id,
        clientItemId,
        assetIndex,
        fileName: image.fileName,
        mimeType: image.mimeType,
        dataBase64: image.dataBase64,
        thumbnailMimeType: image.thumbnailMimeType,
        thumbnailDataBase64: image.thumbnailDataBase64,
      })
      uploadedImages += 1
      setUploadProgress({
        done: Math.min(progress.totalSteps, progress.processedItems + uploadedImages),
        total: progress.totalSteps,
        label: file.name,
        phase: `正在暂存第 ${progress.batchIndex + 1}/${progress.batchTotal} 批`,
        cancelable: true,
      })
      await yieldToMainThread()
    }
    return uploadedImages
  }
  async function saveComplexDraftEntries(
    drafts: ComplexSaveDraft[],
    activeGroupId: number,
    successMessage?: string,
  ): Promise<DocumentSaveResult> {
    if (!drafts.length) return { ok: false, savedCount: 0 }
    if (drafts.length > MAX_COMPLEX_MATERIAL_ITEMS) {
      setNotice(`一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材`)
      return { ok: false, savedCount: 0, failedMessage: `一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材` }
    }
    const storageWarning = await importStorageWarning(drafts, importBackend.checkImportCapacity)
    if (storageWarning) {
      setNotice(storageWarning)
      return { ok: false, savedCount: 0, failedMessage: storageWarning }
    }
    const savedCount = 0
    let queuedCount = 0
    let failedMessage = ''
    let cancelled = false
    const skippedCount = 0
    let queued = false
    let importTask: Awaited<ReturnType<typeof createImportTaskForDrafts>> | null = null
    saveCancelRequestedRef.current = false
    await runAction(async () => {
      let uploadedImages = 0
      let processedItems = 0
      const totalImages = drafts.reduce((sum, draft) => sum + draft.images.length, 0)
      const totalSteps = drafts.length + totalImages
      const batches = complexDraftBatches(drafts)
      try {
        importTask = await createImportTaskForDrafts(drafts, activeGroupId)
        await safeUpdateImportSession(importTask.session, {
          status: 'preparing',
          preparedCount: drafts.length,
          checkpoint: { batchIndex: 0, savedCount: 0 },
        })
      } catch (error) {
        failedMessage = `导入任务创建失败：${errorMessage(error)}`
        setNotice(failedMessage)
        return
      }
      try {
        let batchStartIndex = 0
        for (const [batchIndex, batch] of batches.entries()) {
          if (saveCancelRequestedRef.current) {
            cancelled = true
            break
          }
          const batchClientIds = importTask?.clientItemIds.slice(batchStartIndex, batchStartIndex + batch.length) ?? []
          for (const [draftIndex, draft] of batch.entries()) {
            if (saveCancelRequestedRef.current) {
              cancelled = true
              break
            }
            if (importTask) {
              uploadedImages = await stageImportDraftAssets(
                importTask.session,
                draft,
                batchClientIds[draftIndex],
                {
                  batchIndex,
                  batchTotal: batches.length,
                  processedItems,
                  uploadedImages,
                  totalSteps,
                },
              )
            }
            if (saveCancelRequestedRef.current) {
              cancelled = true
              break
            }
            processedItems += 1
            setUploadProgress({
              done: Math.min(totalSteps, processedItems + uploadedImages),
              total: totalSteps,
              label: draft.title || draft.text.split(/\r\n|\r|\n/)[0] || '未命名素材',
              phase: `正在准备第 ${batchIndex + 1}/${batches.length} 批`,
              cancelable: true,
            })
          }
          if (cancelled || !batchClientIds.length || !importTask) break
          setUploadProgress({
            done: Math.min(totalSteps, processedItems + uploadedImages),
            total: totalSteps,
            label: `第 ${batchIndex + 1}/${batches.length} 批，${batch.length} 条`,
            phase: '正在写入后台队列',
            cancelable: true,
          })
          await safeUpdateImportSession(importTask.session, {
            status: 'preparing',
            uploadedCount: processedItems,
            checkpoint: { batchIndex: batchIndex + 1, stagedCount: processedItems },
          })
          batchStartIndex += batch.length
        }
        if (cancelled) {
          await safeUpdateImportSession(importTask?.session ?? null, {
            status: 'cancelled',
            savedCount,
            skippedCount,
            checkpoint: { savedCount, skippedCount },
          })
          setNotice(`已取消暂存，已处理 ${processedItems} 条，剩余 ${drafts.length - processedItems} 条保留在当前列表`)
          return
        }
        if (!importTask) return
        const queuedSession = await importBackend.enqueueImportSession(importTask.session.id)
        currentImportSessionRef.current = queuedSession
        setImportSessions((current) => upsertImportSession(current, queuedSession))
        queued = true
        queuedCount = drafts.length
        setNotice(successMessage ?? `已暂存 ${drafts.length} 条素材并提交后台导入队列`)
        setUploadProgress(null)
      } catch (error) {
        failedMessage = `导入暂存失败：${errorMessage(error)}`
        await safeUpdateImportSession(importTask?.session ?? null, {
          status: 'failed',
          uploadedCount: processedItems,
          checkpoint: { stagedCount: processedItems, uploadedImages },
          errorMessage: failedMessage,
        })
        setUploadProgress(null)
        setNotice(`${failedMessage}，未保存项仍保留在当前列表`)
      }
    })
    void refreshImportSessions()
    if (failedMessage) return { ok: false, savedCount, failedMessage }
    return { ok: queued && !cancelled, savedCount, queuedCount: queuedCount || undefined, cancelled }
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
    addCurrentComplexDraft()
  }
  function handleComplexTextKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!statusOk || busy || event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      addCurrentComplexDraft()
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
      bulkInputSnapshotRef.current = bulkInput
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
      let result: MutationResult | null = null
      let updatedCount = 0
      if (preview.target === 'materials') {
        if (selectedGroupId === null) throw new Error('请先选择素材库')
        const itemById = new Map(currentItems.map((item) => [item.id, item]))
        for (const row of updates) {
          const item = row.existingId ? itemById.get(row.existingId) : null
          if (!item) continue
          const nextValue =
            preview.strategy === 'merge' ? mergeTaggedText(item.value, row.value) : row.value
          const nextEnabled = row.enabled ?? item.enabled
          const nextWeight = row.weight ?? item.weight
          if (
            nextValue.trim() === item.value.trim() &&
            nextEnabled === item.enabled &&
            nextWeight === item.weight
          ) {
            continue
          }
          result = await materialBackend.updateItem(item.id, nextValue, nextEnabled, nextWeight)
          updatedCount += 1
        }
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
        for (const row of updates) {
          const quote = row.existingId ? quoteById.get(row.existingId) : null
          if (!quote) continue
          const nextValue =
            preview.strategy === 'merge' ? mergeTaggedText(quote.value, row.value) : row.value
          const nextEnabled = row.enabled ?? quote.enabled
          const nextWeight = row.weight ?? quote.weight
          if (
            nextValue.trim() === quote.value.trim() &&
            nextEnabled === quote.enabled &&
            nextWeight === quote.weight
          ) {
            continue
          }
          result = await quoteBackend.updateQuote(quote.id, nextValue, nextEnabled, nextWeight, quote.pinned, selectedGroupId)
          updatedCount += 1
        }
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
  async function saveItem(id: number, enabled: boolean) {
    if (!editingValue.trim()) return
    const item = currentItems.find((current) => current.id === id)
    if (!item) return
    const value = editingValue
    const weight = normalizedWeight(editingWeight)
    await offlineEdits.runMutation({
      target: 'material',
      command: 'update_item',
      payload: { id, value, enabled, weight },
      description: '素材编辑',
      entityKey: `material:${id}`,
      expectedRevision: item.revision,
      ancestor: { ...item },
    }, async (requestId) => {
      const result = await materialBackend.updateItem(id, value, enabled, weight, item.revision, requestId)
      setEditingItemId(null)
      setEditingValue('')
      setEditingWeight(1)
      applyData(result.data)
      setNotice(result.message)
    }, () => {
      setEditingItemId(null)
      setEditingValue('')
      setEditingWeight(1)
      patchOfflineMaterialItem(id, { value, enabled, weight })
    })
  }
  async function toggleItem(item: MaterialItem) {
    const enabled = !item.enabled
    await offlineEdits.runMutation({
      target: 'material',
      command: 'update_item',
      payload: { id: item.id, value: item.value, enabled, weight: item.weight },
      description: enabled ? '启用素材' : '停用素材',
      entityKey: `material:${item.id}`,
      expectedRevision: item.revision,
      ancestor: { ...item },
    }, async (requestId) => {
      const result = await materialBackend.updateItem(
        item.id,
        item.value,
        enabled,
        item.weight,
        item.revision,
        requestId,
      )
      applyData(result.data)
      setNotice(result.message)
    }, () => {
      patchOfflineMaterialItem(item.id, { enabled })
    })
  }

  async function updateMaterialMeta(item: MaterialItem, patch: MaterialItemMetaPatch) {
    await offlineEdits.runMutation({
      target: 'material',
      command: 'update_item_meta',
      payload: { id: item.id, ...patch },
      description: '素材收藏或信息',
      entityKey: `material:${item.id}`,
      expectedRevision: item.revision,
      ancestor: { ...item },
    }, async (requestId) => {
      const result = await materialBackend.updateItemMeta(item.id, patch, item.revision, requestId)
      applyData(result.data)
      setMaterialDetailViewer((current) => {
        if (!current || current.item.id !== item.id) return current
        return { ...current, item: { ...current.item, ...patch } }
      })
      setNotice(result.message)
    }, () => {
      patchOfflineMaterialItem(item.id, patch)
    })
  }
  async function deleteItem(item: MaterialItem) {
    await runAction(async () => {
      const result = await materialBackend.deleteItem(item.id)
      applyData(result.data)
      setNotice(result.message)
    })
  }
  function requestDeleteItem(item: MaterialItem) {
    void requestConfirm({
      eyebrow: '删除素材',
      title: item.title || item.value.split(/\r\n|\r|\n/)[0] || materialTypeLabel(item),
      description: '确认删除这条素材？已有历史记录会保留，但素材列表中将不再显示。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteItem(item),
    })
  }
  function toggleSelectItem(id: number) {
    setSelectedItemIds((current) => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }
  function selectAllFilteredItems() {
    setSelectedItemIds(new Set(filteredItems.map((item) => item.id)))
  }
  async function batchUpdateItems(enabled: boolean) {
    const ids = [...selectedItemIds]
    if (!ids.length) return
    await runAction(async () => {
      const result = await materialBackend.batchUpdateItems(ids, enabled, selectedGroupId)
      setSelectedItemIds(new Set())
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }

  async function batchReplaceItems() {
    const ids = [...selectedItemIds]
    const findText = batchReplaceFind.trim()
    if (!ids.length || !findText) return
    await runAction(async () => {
      const result = await materialBackend.batchReplaceItems(ids, selectedGroupId, findText, batchReplaceValue)
      setSelectedItemIds(new Set())
      setBatchReplaceFind('')
      setBatchReplaceValue('')
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }

  async function batchUpdateItemWeights() {
    const ids = [...selectedItemIds]
    const weight = Number(batchWeightValue)
    if (!ids.length || !Number.isFinite(weight)) {
      setNotice('请输入有效权重')
      return
    }
    if (browserMode && !isOnline) {
      const items = currentItems.filter((item) => selectedItemIds.has(item.id))
      let queuedCount = 0
      for (const item of items) {
        const queued = await offlineEdits.runMutation({
          target: 'material',
          command: 'update_item',
          payload: {
            id: item.id,
            value: item.value,
            enabled: item.enabled,
            weight,
          },
          description: '素材权重',
          entityKey: `material:${item.id}`,
          expectedRevision: item.revision,
          ancestor: { ...item },
        }, async (requestId) => {
          await materialBackend.updateItem(
            item.id,
            item.value,
            item.enabled,
            weight,
            item.revision,
            requestId,
          )
        }, () => {
          patchOfflineMaterialItem(item.id, { weight })
        })
        if (queued) queuedCount += 1
      }
      setSelectedItemIds(new Set())
      setBatchWeightValue('')
      setNotice(`已离线暂存 ${queuedCount} 条素材权重修改`)
      return
    }
    await runAction(async () => {
      const result = await materialBackend.batchUpdateItemWeights(ids, selectedGroupId, weight)
      setSelectedItemIds(new Set())
      setBatchWeightValue('')
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }
  function requestBatchDeleteItems() {
    const ids = [...selectedItemIds]
    if (!ids.length) return
    setPendingBatchDeleteIds(ids)
  }
  async function confirmBatchDeleteItems() {
    const ids = pendingBatchDeleteIds
    if (!ids.length) return
    await runAction(async () => {
      const result = await materialBackend.batchDeleteItems(ids, selectedGroupId)
      setPendingBatchDeleteIds([])
      setSelectedItemIds(new Set())
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }
  async function moveSelectedItems() {
    const ids = [...selectedItemIds]
    if (!ids.length || moveTargetGroupId === null) return
    await runAction(async () => {
      const result = await materialBackend.moveItems(ids, moveTargetGroupId, selectedGroupId)
      setSelectedItemIds(new Set())
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }

  async function moveSelectedItemsToNewGroup() {
    const ids = [...selectedItemIds]
    const name = moveNewGroupName.trim()
    if (!ids.length || !name) return
    await runAction(async () => {
      const result = await materialBackend.moveItemsToNewGroup(ids, selectedGroupId, name)
      setSelectedItemIds(new Set())
      setMoveNewGroupName('')
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }
  async function tagSelectedItems() {
    const tag = normalizeTagInput(batchTagValue)
    const items = currentItems.filter((item) => selectedItemIds.has(item.id))
    const textItems = items.filter((item) => item.itemType === 'text')
    if (!tag || !textItems.length) {
      setNotice(tag ? '请选择文本素材后再打标签' : '请输入标签')
      return
    }
    let updatedCount = 0
    for (const item of textItems) {
      const nextValue = mergeTaggedText(item.value, `#${tag}`)
      if (nextValue.trim() === item.value.trim()) continue
      const updated = await offlineEdits.runMutation({
        target: 'material',
        command: 'update_item',
        payload: {
          id: item.id,
          value: nextValue,
          enabled: item.enabled,
          weight: item.weight,
        },
        description: '素材标签',
        entityKey: `material:${item.id}`,
        expectedRevision: item.revision,
        ancestor: { ...item },
      }, async (requestId) => {
        const result = await materialBackend.updateItem(
          item.id,
          nextValue,
          item.enabled,
          item.weight,
          item.revision,
          requestId,
        )
        applyData(result.data)
      }, () => {
        patchOfflineMaterialItem(item.id, { value: nextValue })
      })
      if (updated) updatedCount += 1
    }
    setSelectedItemIds(new Set())
    setBatchTagValue('')
    const skippedCount = items.length - textItems.length
    setUndoableBatchNotice(`已给 ${updatedCount} 条素材打标签${skippedCount ? `，跳过 ${skippedCount} 条复杂素材` : ''}`)
  }
  function requestClearGroupItems() {
    if (selectedGroupId === null) return
    if (selectedItemIds.size) {
      requestBatchDeleteItems()
      return
    }
    if (selectedGroup) {
      setPendingClearGroup(selectedGroup)
    }
  }
  async function confirmClearGroupItems() {
    if (!pendingClearGroup) return
    await runAction(async () => {
      const result = await materialBackend.clearGroupItems(pendingClearGroup.id)
      setPendingClearGroup(null)
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }

  function randomRuleSnapshot(count: number, historyGroupId: number | null, seed: string): GenerationRuleSnapshot {
    return {
      countRequested: count,
      allowRepeat,
      includeIndex,
      outputFormat,
      outputTemplate,
      useMixedGroups,
      groupRatios,
      randomSeed: seed,
      randomWeightMode,
      randomFairnessMode,
      randomFairnessConfig: randomFairnessRule,
      randomTagFilter,
      randomTypeFilter,
      randomTagQuotaText,
      randomTypeQuotaText,
      randomCustomFieldFilterText,
      randomCustomFieldQuotaText,
      randomGroupQuotas: groupQuotas,
      recentHistoryExcludeCount,
      excludePreviousResult,
      randomExcludeScope,
      activeMixedGroupIds: isSmartViewSource ? [] : activeMixedGroupIds,
      groupId: historyGroupId,
      sourceLabel: useMixedGroups ? generationSourceLabel : null,
      sourceScope: generationSourceScope,
    }
  }

  function mergedRandomFilters(extra?: RandomCandidateFilters): RandomCandidateFilters {
    const baseTags = randomBaseFilters.tags ?? []
    const extraTags = extra?.tags ?? []
    const baseTypes = randomBaseFilters.itemTypes ?? []
    const extraTypes = extra?.itemTypes ?? []
    const baseGroupIds = randomBaseFilters.groupIds ?? []
    const extraGroupIds = extra?.groupIds ?? []
    const customFields = [...(randomBaseFilters.customFields ?? []), ...(extra?.customFields ?? [])]
    const tags = [...new Set([...baseTags, ...extraTags].map(normalizedFilterText).filter(Boolean))]
    const itemTypes = baseTypes.length && extraTypes.length
      ? baseTypes.filter((type) => extraTypes.includes(type))
      : [...new Set([...baseTypes, ...extraTypes])]
    const groupIds = baseGroupIds.length && extraGroupIds.length
      ? baseGroupIds.filter((groupId) => extraGroupIds.includes(groupId))
      : [...new Set([...baseGroupIds, ...extraGroupIds])]
    if ((baseTypes.length && extraTypes.length && !itemTypes.length) || (baseGroupIds.length && extraGroupIds.length && !groupIds.length)) {
      return { groupIds: [Number.MAX_SAFE_INTEGER] }
    }
    return {
      ...(tags.length ? { tags } : {}),
      ...(itemTypes.length ? { itemTypes } : {}),
      ...(groupIds.length ? { groupIds } : {}),
      ...(customFields.length ? { customFields } : {}),
      ...(baseTags.length && extraTags.length ? { tagMatch: 'all' as const } : {}),
    }
  }

  function quotaFilters(rule: RandomQuotaRule): RandomCandidateFilters {
    if (rule.scope === 'group') return { groupIds: [Number(rule.value)] }
    if (rule.scope === 'type') return { itemTypes: [String(rule.value)] }
    if (rule.scope === 'custom') return { customFields: [rule.value as CustomFieldFilter] }
    return { tags: [String(rule.value)] }
  }

  function appendPreviousSelections(
    previous: RandomPreviousState,
    selections: RandomSelection<MaterialItem>[],
  ): RandomPreviousState {
    return {
      selectedItemIds: [
        ...Array.from(previous.selectedItemIds ?? []),
        ...selections.map((selection) => selection.item.id),
      ],
      selectedUniqueKeys: [
        ...Array.from(previous.selectedUniqueKeys ?? []),
        ...selections.map((selection) => selection.uniqueKey),
      ],
    }
  }

  async function drawRandomBatch({
    count,
    filters,
    seed,
    previous,
    signal,
  }: {
    count: number
    filters?: RandomCandidateFilters
    seed?: string
    previous: RandomPreviousState
    signal?: AbortSignal
  }): Promise<RandomSelectionResult<MaterialItem>> {
    if (signal?.aborted) throw new DOMException('已取消本次生成', 'AbortError')
    const historyGroupId: number | null = useMixedGroups ? null : selectedGroupId
    const mergedFilters = mergedRandomFilters(filters)
    const previousSize = Array.from(previous.selectedItemIds ?? []).length + Array.from(previous.selectedUniqueKeys ?? []).length
    const randomRule: RandomSelectionRule = {
      count,
      allowRepeat,
      seed: seed || undefined,
      weightMode: generationWeightMode,
      groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
      filters: mergedFilters,
      excludePrevious: excludePreviousResult || recentHistoryExcludeCount > 0 || (!allowRepeat && previousSize > 0),
      excludeScope: randomExcludeScope,
      fairness: randomFairnessRule,
    }

    let randomResult: RandomSelectionResult<MaterialItem> | null = null
    let randomError: unknown = null
    if (statusOk) {
      randomResult = await randomSelectionBackend.generateServerRandomSelection({
        groupId: historyGroupId,
        groupIds: useMixedGroups ? activeMixedGroupIds : undefined,
        source: generationSourceScope?.kind === 'custom'
          ? { kind: 'custom', groupIds: activeMixedGroupIds }
          : generationSourceScope,
        rule: { ...randomRule, engine: 'server' },
        previous,
        recentHistoryLimit: recentHistoryExcludeCount > 0 ? recentHistoryExcludeCount : undefined,
      }, { signal }).catch((error) => {
        randomError = error
        return null
      })
    }

    if (signal?.aborted) throw new DOMException('已取消本次生成', 'AbortError')

    if (randomResult) return randomResult

    const canUseLoadedClientCandidates = !useMixedGroups && enabledItems.length > 0 && !data?.materialPage?.hasMore
    if (statusOk && !canUseLoadedClientCandidates) {
      throw randomError instanceof Error ? randomError : new Error(typeof randomError === 'string' && randomError ? randomError : '服务端随机生成失败')
    }
    return generateRandomSelection(
      { ...randomRule, engine: 'client' },
      materialRandomCandidates(enabledItems, data?.groups),
      previous,
    )
  }

  async function drawRandomSelections(
    count: number,
    seed: string,
    previous: RandomPreviousState,
    signal?: AbortSignal,
  ): Promise<{ selections: RandomSelection<MaterialItem>[]; meta: ResultPayloadMeta }> {
    const selections: RandomSelection<MaterialItem>[] = []
    let rollingPrevious = previous
    let lastMeta: ResultPayloadMeta | null = null
    const quotaRules = randomQuotaRules.slice(0, count)

    for (const rule of quotaRules) {
      if (signal?.aborted) throw new DOMException('已取消本次生成', 'AbortError')
      const quotaCount = Math.min(rule.count, count - selections.length)
      if (quotaCount <= 0) continue
      const batch = await drawRandomBatch({
        count: quotaCount,
        filters: quotaFilters(rule),
        seed: seed ? `${seed}:${rule.scope}:${rule.value}` : undefined,
        previous: rollingPrevious,
        signal,
      })
      selections.push(...batch.selections)
      rollingPrevious = appendPreviousSelections(rollingPrevious, batch.selections)
      lastMeta = batch.meta
    }

    const remainingCount = count - selections.length
    if (remainingCount > 0) {
      const batch = await drawRandomBatch({
        count: remainingCount,
        filters: randomBaseFilters,
        seed: seed || undefined,
        previous: rollingPrevious,
        signal,
      })
      selections.push(...batch.selections)
      lastMeta = batch.meta
    }

    if (!selections.length) throw new Error('没有可用素材')
    return {
      selections: selections.slice(0, count),
      meta: {
        ...(lastMeta ?? { generatedAt: new Date().toISOString() }),
        filters: mergedRandomFilters(),
      },
    }
  }

  async function applyDraftRows(
    rows: ResultDraftRow[],
    meta: ResultPayloadMeta,
    label: string,
    displayFormat = resultDisplayFormat,
    displayIncludeIndex = resultDisplayIncludeIndex,
    displayTemplate = resultRuleSnapshot?.outputTemplate ?? outputTemplate,
    signal?: AbortSignal,
  ) {
    const values = rows.map((row) => row.value)
    const resultItemIds = rows.map((row) => Number(row.selection.item.id)).filter(Boolean)
    const resultUniqueKeys = rows.map((row) => row.selection.uniqueKey)
    const media = await hydrateResultDraftMedia({
      loadMaterialDetail: materialBackend.getMaterialDetail,
      meta,
      rows,
      signal,
      statusOk,
    })
    assertBackendRequestActive(signal)
    setExpandedResultKeys(new Set())
    setResultRows(rows)
    setResultEditMode(false)
    setResultText(formatGeneratedRows(rows, displayFormat, displayIncludeIndex, displayTemplate))
    setResultCount(values.length)
    setResultDisplayFormat(displayFormat)
    setResultDisplayIncludeIndex(displayIncludeIndex)
    setResultMediaPayload(media.payload)
    setResultMediaAssets(media.assets)
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
    setLastGeneratedItemIds(new Set(resultItemIds))
    setLastGeneratedUniqueKeys(new Set(resultUniqueKeys))
    setResultSource({ historyId: null, label })
    updateActiveWorkspaceModule('generator')
  }
  function formatGeneratedRows(rows: ResultDraftRow[], format: ExtendedOutputFormat, includeRowIndex: boolean, template: string) {
    if (format !== 'template') return formatResult(rows.map((row) => row.value), format, includeRowIndex, template)
    return rows.map((row, index) => {
      const item = row.selection.item
      const fieldSchema = data?.groups.find((group) => group.id === item.groupId)?.fieldSchema
      return renderMaterialFieldTemplate(template, item, fieldSchema, index)
    }).join('\n')
  }
  async function generate() {
    const count = Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1))
    if (count > MAX_GENERATION_COUNT) {
      setNotice(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
      return
    }
    if (randomPoolRisk.errors.length) {
      setNotice(randomPoolRisk.errors[0])
      return
    }
    generationCancelRequestedRef.current = false
    const generationController = new AbortController()
    generationAbortControllerRef.current = generationController
    let feedbackLoopId: string | null = null
    let feedbackOutcomeRecorded = false
    setGenerationProgress({
      current: 1,
      detail: `候选 ${randomPoolRisk.availableCount} 条 · 目标 ${count} 条`,
      label: '正在检查素材池',
      total: 4,
    })
    try {
      const actionCompleted = await runAction(async () => {
      const historyGroupId: number | null = useMixedGroups ? null : selectedGroupId
      const seed = randomSeed.trim()
      if (useMixedGroups) {
        if (isSmartViewSource && (smartViews.find((view) => view.id === generationSourceScope.smartViewId)?.itemCount ?? 0) === 0) {
          setNotice('当前智能集合没有可用素材')
          return
        }
        if (!isSmartViewSource && activeMixedGroupIds.length === 0) {
          setNotice(generationSourceScope?.kind === 'category' ? '当前大类没有可用素材' : '请至少选择一个素材库')
          return
        }
      }

      const currentFeedbackLoopId = feedback.beginGeneration({
        goal: generationGoal,
        intent: generationIntent,
        sourceLabel: generationSourceLabel,
      })
      feedbackLoopId = currentFeedbackLoopId
      const previousRandomState: RandomPreviousState = excludePreviousResult || recentHistoryExcludeCount > 0
        ? {
            selectedItemIds: [...lastGeneratedItemIds],
            selectedUniqueKeys: [...lastGeneratedUniqueKeys],
          }
        : {}
      setGenerationProgress({ current: 2, detail: `目标 ${count} 条`, label: '正在执行随机规则', total: 4 })
      const drawn = await drawRandomSelections(count, seed, previousRandomState, generationController.signal)
      if (generationCancelRequestedRef.current) {
        feedback.recordGenerationOutcome(currentFeedbackLoopId, 'cancelled')
        feedbackOutcomeRecorded = true
        setNotice('已取消本次生成，未写入结果')
        return
      }
      const rows = resultDraftRowsFromSelections(drawn.selections)
      const sourceName = generationSourceLabel
      const autoName = generatedResultName(sourceName, rows.length)
      const ruleSnapshot = randomRuleSnapshot(count, historyGroupId, seed)
      setGenerationProgress({ current: 3, detail: `正在排版 ${rows.length} 条结果`, label: '正在构建结果', total: 4 })
      await applyDraftRows(rows, drawn.meta, `本次生成：${sourceName}`, outputFormat, includeIndex, outputTemplate, generationController.signal)
      feedback.recordGenerationOutcome(currentFeedbackLoopId, 'generated', {
        count: rows.length,
        sourceLabel: sourceName,
      })
      feedbackOutcomeRecorded = true
      setActiveGenerationFeedbackLoopId(currentFeedbackLoopId)
      if (generationCancelRequestedRef.current) {
        setNotice('已停止后续保存，结果保留在当前页面')
        return
      }
      setResultSetName(autoName)
      setResultRuleSnapshot(ruleSnapshot)
      const text = formatGeneratedRows(rows, outputFormat, includeIndex, outputTemplate)
      const resultItemIds = rows.map((row) => Number(row.selection.item.id)).filter(Boolean)
      setNotice(`已生成 ${rows.length} 条`)
      performSensoryFeedback('success')

      if (statusOk) {
        try {
          setGenerationProgress({ current: 4, detail: `${rows.length} 条结果`, label: '正在保存历史记录', total: 4 })
          const saved = await generationBackend.saveGenerationHistory({
            groupId: historyGroupId,
            sourceLabel: useMixedGroups ? generationSourceLabel : null,
            resultName: autoName,
            countRequested: count,
            allowRepeat,
            outputFormat,
            includeIndex,
            result: text,
            resultItemIds,
            resultMeta: drawn.meta,
            ruleSnapshot,
          }, { signal: generationController.signal })
          const savedHistory = saved.data.history.find((entry) => entry.id === saved.historyId)
          feedback.linkGenerationHistory(currentFeedbackLoopId, saved.historyId, savedHistory?.createdAt)
          applyData(saved.data)
          setResultRows(rows)
          setResultEditMode(false)
          setResultText(text)
          setResultCount(rows.length)
          setResultDisplayFormat(outputFormat)
          setResultDisplayIncludeIndex(includeIndex)
          setResultRuleSnapshot(ruleSnapshot)
          setResultSetName(autoName)
          setResultSource({
            historyId: saved.historyId,
            label: `本次生成：${sourceName}`,
          })
          const detail = await historyBackend.loadHistoryDetail(saved.historyId, { signal: generationController.signal })
          setResultMediaPayload(detail.payload ?? resultPayloadFromSelections(drawn.selections, drawn.meta))
          setResultMediaAssets(detail.assets)
          setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
        } catch (error) {
          setNotice(generationController.signal.aborted
            ? '已停止后续请求，当前结果保留在页面中'
            : `已生成，历史保存失败：${errorMessage(error)}`)
        }
      }
      })
      if (!actionCompleted && feedbackLoopId && !feedbackOutcomeRecorded) {
        feedback.recordGenerationOutcome(feedbackLoopId, 'cancelled', { failed: true })
      }
    } finally {
      if (generationAbortControllerRef.current === generationController) generationAbortControllerRef.current = null
      setGenerationProgress(null)
    }
  }

  function cancelGeneration() {
    generationCancelRequestedRef.current = true
    generationAbortControllerRef.current?.abort()
    setGenerationProgress((current) => current ? { ...current, detail: '正在停止当前请求', label: '正在取消' } : null)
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
      await applyDraftRows(nextRows, { ...drawn.meta, filters: randomBaseFilters } as ResultPayloadMeta, '当前结果：已重抽')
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
      applyData(saved.data)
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
  function randomStatsCsv(rows: RandomStatsRow[]) {
    const csvRows = [
      ['素材ID', '素材库ID', '类型', '标题', '内容', '启用', '权重', '唯一键', '命中次数', '未中轮数', '最近历史ID', '最近命中', '更新时间'],
      ...rows.map((row) => [
        row.itemId,
        row.groupId,
        row.itemType,
        row.title ?? '',
        row.value,
        row.enabled ? '是' : '否',
        row.weight,
        row.uniqueKey,
        row.hitCount,
        row.missRounds,
        row.lastHitHistoryId ?? '',
        row.lastHitAt ?? '',
        row.updatedAt ?? '',
      ]),
    ]
    return csvRows.map((row) => row.map(csvCell).join(',')).join('\n')
  }
  async function loadRandomStats() {
    if (!statusOk) {
      setNotice(LIBRARY_NOT_READY_NOTICE)
      return
    }
    setRandomStatsLoading(true)
    try {
      const rows = await generationBackend.loadRandomStats(selectedGroupId)
      setRandomStatsRows(rows)
      setNotice(`已刷新随机统计：${rows.length} 条`)
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setRandomStatsLoading(false)
    }
  }
  async function exportRandomStats() {
    if (!randomStatsRows.length) {
      setNotice('没有可导出的随机统计')
      return
    }
    const fileName = `random-stats-${selectedGroupId ?? 'all'}-${dateStamp()}.csv`
    const content = randomStatsCsv(randomStatsRows)
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, content)
      setNotice(`已下载：${exportedName}`)
      return
    }
    await runAction(async () => {
      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) setNotice(`已导出：${exportedPath}`)
    })
  }
  function requestClearRandomStats(scope: 'current' | 'all') {
    if (scope === 'current' && selectedGroupId === null) {
      setNotice('请先选择素材库')
      return
    }
    void requestConfirm({
      eyebrow: '清空随机统计',
      title: scope === 'current' ? selectedGroup?.name ?? '当前素材库' : '全部素材库',
      description: '确认清空命中次数和未中轮数？素材、历史记录和当前结果不会被删除。',
      confirmText: '确认清空',
      danger: true,
      onConfirm: async () => {
        await runAction(async () => {
          const result = await generationBackend.clearRandomStats(scope === 'current' ? selectedGroupId : undefined)
          const rows = await generationBackend.loadRandomStats(selectedGroupId)
          setRandomStatsRows(rows)
          setNotice(`${result.message}：${result.deletedCount} 条`)
        })
      },
    })
  }
  async function loadRandomSimulationItems() {
    if (generationSourceScope?.kind === 'smartView') {
      if (!statusOk) throw new Error(LIBRARY_NOT_READY_NOTICE)
      return smartViewBackend.loadSmartViewItems(generationSourceScope.smartViewId)
    }
    if (useMixedGroups) {
      if (!statusOk) throw new Error(LIBRARY_NOT_READY_NOTICE)
      if (!activeMixedGroupIds.length) throw new Error('请至少设置一个素材库比例')
      return materialBackend.loadItemsForGroups(activeMixedGroupIds)
    }
    if (statusOk && selectedGroupId !== null) {
      return materialBackend.loadItemsForGroups([selectedGroupId])
    }
    return enabledItems
  }
  async function runRandomSimulation(iterations: number) {
    if (randomSimulationRunning) return
    setRandomSimulationRunning(true)
    try {
      const requestedIterations = Math.max(1, Math.floor(Number(iterations) || 1))
      const effectiveIterations = Math.min(requestedIterations, RANDOM_SIMULATION_MAX_ITERATIONS)
      const sourceItems = await loadRandomSimulationItems()
      const candidates = materialRandomCandidates(sourceItems, data?.groups)
      const seed = randomSeed.trim()
      const unseededRunSeed = `simulation:${Date.now()}`
      const rule: RandomSelectionRule = {
        count: 1,
        allowRepeat,
        seed: seed || undefined,
        weightMode: generationWeightMode,
        groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
        excludePrevious: excludePreviousResult,
        excludeScope: randomExcludeScope,
        fairness: randomFairnessRule,
      }
      const statsRows = statusOk
        ? await generationBackend.loadRandomStats(useMixedGroups ? undefined : selectedGroupId).catch(() => randomStatsRows)
        : randomStatsRows
      const statsByItemId = Object.fromEntries(
        statsRows.map((row) => [
          String(row.itemId),
          {
            hitCount: row.hitCount,
            missRounds: row.missRounds,
            lastHitRound: row.lastHitHistoryId ? row.missRounds : undefined,
            lastHitAt: row.lastHitAt ?? undefined,
          },
        ]),
      )
      const previousRandomState = {
        selectedItemIds: [...lastGeneratedItemIds],
        selectedUniqueKeys: [...lastGeneratedUniqueKeys],
        statsByItemId,
      }
      const inspected = inspectRandomSelectionPool(rule, candidates, previousRandomState, candidates.length)
      const expectedByItemId = new Map<string, number>()
      const expectedSnapshot = rule.allowRepeat ? inspected.poolSnapshot : inspected.selectionPoolSnapshot
      const totalEffectiveWeight = expectedSnapshot.totalEffectiveWeight || 0
      expectedSnapshot.items.forEach((item) => {
        expectedByItemId.set(String(item.id), totalEffectiveWeight > 0 ? item.effectiveWeight / totalEffectiveWeight : 0)
      })
      const hits = new Map<string, { itemId: number | string; value: string; hits: number }>()
      for (let index = 0; index < effectiveIterations; index += 1) {
        if (index > 0 && index % RANDOM_SIMULATION_BATCH_SIZE === 0) {
          await yieldToMainThread()
        }
        const result = generateRandomSelection(
          { ...rule, seed: seed ? `${seed}:simulation:${index}` : `${unseededRunSeed}:${index}` },
          candidates,
          previousRandomState,
        )
        result.selections.forEach((selection) => {
          const id = String(selection.id)
          const current = hits.get(id) ?? { itemId: selection.id, value: selection.value, hits: 0 }
          current.hits += 1
          hits.set(id, current)
        })
      }
      const totalHits = [...hits.values()].reduce((sum, row) => sum + row.hits, 0) || 1
      const rows = [...hits.values()]
        .map((row) => {
          const rate = row.hits / totalHits
          const expectedRate = expectedByItemId.get(String(row.itemId)) ?? 0
          return {
            ...row,
            rate,
            expectedRate,
            deviation: Math.abs(rate - expectedRate),
          }
        })
        .sort((left, right) => right.deviation - left.deviation || right.hits - left.hits)
      setRandomSimulationRows(rows)
      const cappedText = requestedIterations > effectiveIterations
        ? `（已按性能上限限制为 ${effectiveIterations.toLocaleString()} 次）`
        : ''
      setNotice(`已完成 ${effectiveIterations.toLocaleString()} 次随机模拟${cappedText}`)
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setRandomSimulationRunning(false)
    }
  }
  async function deleteHistory(id: number) {
    await runAction(async () => {
      const next = await historyBackend.deleteHistory(id, selectedGroupId)
      if (resultSource?.historyId === id) {
        autoLoadedHistoryGroupRef.current = null
      }
      applyData(next)
      if (resultSource?.historyId === id) {
        clearResultMedia()
        setResultSource(null)
      }
      setNotice('历史记录已删除')
    })
  }
  function requestDeleteHistory(entry: GenerationHistory) {
    void requestConfirm({
      eyebrow: '删除历史记录',
      title: `${historySourceName(entry)} · ${entry.createdAt}`,
      description: `确认删除这条生成历史？本次历史共 ${entry.countRequested} 条，删除后不会影响素材库。`,
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteHistory(entry.id),
    })
  }
  async function clearHistory() {
    await runAction(async () => {
      const next = await historyBackend.clearHistory(historyQueryPayload)
      applyData(next)
      clearResultMedia()
      setResultSource(null)
      setNotice('历史记录已清空')
    })
  }
  function historyClearScopeLabel() {
    if (historyGroupFilter === 'all') return '全部来源'
    if (historyGroupFilter === 'mixed') return '混合素材库'
    if (historyGroupFilter.startsWith('group:')) {
      const groupId = Number(historyGroupFilter.slice(6))
      return data?.groups.find((group) => group.id === groupId)?.name ?? '指定素材库'
    }
    return selectedGroup?.name ?? '当前素材库'
  }
  function requestClearHistory() {
    const extraFilters = [
      historyDateFilter ? historyDateFilter : '',
      historySearchTerm.trim() ? `搜索“${historySearchTerm.trim()}”` : '',
      historyFavoriteOnly ? '仅收藏' : '',
    ].filter(Boolean)
    void requestConfirm({
      eyebrow: '清空历史记录',
      title: `${historyClearScopeLabel()} · ${selectedHistory.length} 条`,
      description: `确认清空当前筛选历史？${extraFilters.length ? `筛选：${extraFilters.join(' / ')}。` : ''}素材库和语录不会删除，但匹配的历史结果和历史图片快照会被移除。`,
      confirmText: '确认清空',
      danger: true,
      onConfirm: clearHistory,
    })
  }
  async function verifyAccess() {
    if (!accessPassword.trim()) {
      setNotice('请输入手机访问密码')
      return
    }
    await runAction(async () => {
      const result = await accessBackend.verifyAccess(accessPassword)
      saveAccessToken(result.token)
      setAccessPassword('')
      setAccessState('unlocked')
      setNotice(result.message)
    })
  }
  function applyPreset(preset: GenerationPreset) {
    setSelectedPresetId(preset.id)
    setPresetName(preset.name)
    setGenerationCount(preset.countRequested)
    setAllowRepeat(preset.allowRepeat)
    setOutputFormat(preset.outputFormat)
    setOutputTemplate(preset.outputTemplate || DEFAULT_TEMPLATE)
    setIncludeIndex(preset.includeIndex)
    const presetScope = normalizeGenerationSourceScope(
      preset.sourceScope,
      materialLibraryGroups,
      data?.categories ?? [],
      selectedGroupId,
    )
    if (presetScope) void changeGenerationSource(presetScope)
    void persistSettings({
      defaultAllowRepeat: preset.allowRepeat,
      defaultOutputFormat: preset.outputFormat,
      includeIndex: preset.includeIndex,
      generationSourceScope: presetScope ?? generationSourceScope,
    })
    setNotice(`已应用规则预设：${preset.name}`)
  }
  async function savePreset() {
    const name = presetName.trim()
    if (!name) {
      setNotice('请输入预设名称')
      return
    }
    await runAction(async () => {
      const result = await generationBackend.savePreset({
        name,
        countRequested: generationCount,
        allowRepeat,
        outputFormat,
        outputTemplate,
        includeIndex,
        groupId: selectedGroupId,
        sourceScope: generationSourceScope,
      })
      applyData(result.data)
      const nextPreset = result.data.presets.find((preset) => preset.name === name)
      setSelectedPresetId(nextPreset?.id ?? null)
      setNotice(result.message)
    })
  }
  async function deletePreset() {
    if (!selectedPreset) {
      setNotice('请先选择规则预设')
      return
    }
    await runAction(async () => {
      const result = await generationBackend.deletePreset(selectedPreset.id, selectedGroupId)
      setSelectedPresetId(null)
      setPresetName('')
      applyData(result.data)
      setNotice(result.message)
    })
  }
  function requestDeletePreset() {
    if (!selectedPreset) {
      setNotice('请先选择规则预设')
      return
    }
    void requestConfirm({
      eyebrow: '删除规则预设',
      title: selectedPreset.name,
      description: '确认删除这个规则预设？不会影响素材、历史或当前生成结果。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: deletePreset,
    })
  }
  async function loadHistoryResult(entry: GenerationHistory) {
    return historyBackend.loadHistoryResult(entry.id)
  }
  async function loadHistoryDetail(entry: GenerationHistory) {
    return historyBackend.loadHistoryDetail(entry.id)
  }
  async function copyHistory(entry: GenerationHistory) {
    await runAction(async () => {
      try {
        const text = await loadHistoryResult(entry)
        await copyGeneratedResult(text, entry.id)
      } catch (error) {
        if (errorMessage(error).includes('历史记录不存在')) {
          setNotice('该历史记录已被删除或清空')
          return
        }
        throw error
      }
    })
  }
  async function exportHistory(entry: GenerationHistory) {
    await runAction(async () => {
      try {
        const text = await loadHistoryResult(entry)
        await exportResult(text)
      } catch (error) {
        if (errorMessage(error).includes('历史记录不存在')) {
          setNotice('该历史记录已被删除或清空')
          return
        }
        throw error
      }
    })
  }
  async function toggleHistoryFavorite(entry: GenerationHistory) {
    const nextFavorite = !historyFavorite(entry, favoriteHistoryIds)
    const applyFavoriteState = () => {
      setFavoriteHistoryIds((current) => {
        const next = new Set(current)
        if (nextFavorite) next.add(entry.id)
        else next.delete(entry.id)
        writeStoredNumberSet(HISTORY_FAVORITES_KEY, next)
        return next
      })
    }
    await offlineEdits.runMutation({
      target: 'history',
      command: 'toggle_history_favorite',
      payload: { id: entry.id, favorite: nextFavorite, groupId: selectedGroupId },
      description: nextFavorite ? '收藏历史' : '取消历史收藏',
      entityKey: `history:${entry.id}`,
      expectedRevision: entry.revision,
      ancestor: { ...entry },
    }, async (requestId) => {
      const result = await historyBackend.toggleHistoryFavorite(
        entry.id,
        nextFavorite,
        selectedGroupId,
        entry.revision,
        requestId,
      )
      applyFavoriteState()
      applyData(result.data)
      setNotice(result.message)
    }, () => {
      applyFavoriteState()
      patchOfflineHistoryEntry(entry.id, nextFavorite)
    })
  }
  async function applyHistoryRule(entry: GenerationHistory) {
    const snapshot = entry.ruleSnapshot
    if (await materialSectionRandomActions.restoreHistoryRule(
      entry,
      [...currentItems, ...(data?.items ?? [])],
    )) return
    const groupId = snapshot?.groupId ?? entry.groupId
    const knownGroupIds = new Set(data?.groups.map((group) => group.id) ?? [])
    const legacySourceScope: GenerationSourceScope | null = snapshot?.useMixedGroups
      ? { kind: 'custom', groupIds: snapshot.activeMixedGroupIds ?? [] }
      : groupId
        ? { kind: 'group', categoryId: data?.groups.find((group) => group.id === groupId)?.categoryId ?? null, groupId }
        : null
    const restoredSourceScope = normalizeGenerationSourceScope(
      snapshot?.sourceScope ?? legacySourceScope,
      data?.groups ?? [],
      data?.categories ?? [],
      groupId ?? selectedGroupId,
    )
    if (groupId && data?.groups.some((group) => group.id === groupId)) {
      if (groupId !== selectedGroupId && !(await selectGroup(groupId))) return
      else void persistSettings({ defaultGroupId: groupId })
    }
    setGenerationCount(snapshot?.countRequested ?? entry.countRequested)
    setAllowRepeat(snapshot?.allowRepeat ?? entry.allowRepeat)
    setOutputFormat(snapshot?.outputFormat ?? entry.outputFormat)
    setIncludeIndex(snapshot?.includeIndex ?? entry.includeIndex)
    setOutputTemplate(snapshot?.outputTemplate ?? outputTemplate)
    if (restoredSourceScope) {
      setGenerationSourceScope(restoredSourceScope)
      void persistSettings({ generationSourceScope: restoredSourceScope })
    }
    setRandomSeed(snapshot?.randomSeed ?? '')
    setRandomWeightMode(snapshot?.randomWeightMode ?? 'item')
    setRandomFairnessMode(snapshot?.randomFairnessMode ?? snapshot?.randomFairnessConfig?.mode ?? 'off')
    setRandomCooldownRounds(snapshot?.randomFairnessConfig?.cooldownRounds ?? 1)
    setRandomRecentPenalty(snapshot?.randomFairnessConfig?.recentPenalty ?? 0.5)
    setRandomPityAfterMisses(snapshot?.randomFairnessConfig?.pityAfterMisses ?? 8)
    setRandomLongMissedBoost(snapshot?.randomFairnessConfig?.longMissedBoost ?? 0.2)
    setRandomMaxBoost(snapshot?.randomFairnessConfig?.maxBoost ?? 3)
    setExcludePreviousResult(snapshot?.excludePreviousResult ?? false)
    setRandomExcludeScope(snapshot?.randomExcludeScope ?? 'itemId')
    if (snapshot?.groupRatios) setGroupRatios(snapshot.groupRatios)
    if (restoredSourceScope?.kind === 'custom') {
      setSelectedMixedGroupIds(new Set(restoredSourceScope.groupIds))
    } else if (snapshot?.activeMixedGroupIds?.length) {
      setSelectedMixedGroupIds(
        new Set(snapshot.activeMixedGroupIds.filter((id) => knownGroupIds.has(id))),
      )
    } else if (snapshot?.groupRatios) {
      setSelectedMixedGroupIds(
        new Set(
          Object.entries(snapshot.groupRatios)
            .filter(([, ratio]) => normalizedWeight(ratio) > 0)
            .map(([id]) => Number(id))
            .filter((id) => knownGroupIds.has(id)),
        ),
      )
    }
    updateActiveWorkspaceModule('generator')
    setNotice('已应用历史规则，可直接重新生成')
  }
  async function exportFilteredHistory() {
    if (!selectedHistory.length) {
      setNotice('没有可导出的历史')
      return
    }
    await runAction(async () => {
      const blocks = await Promise.all(
        selectedHistory.map(async (entry) => {
          const text = await loadHistoryResult(entry)
          return [
            `# ${historySourceName(entry)} · ${entry.createdAt}`,
            `数量：${entry.countRequested} · ${entry.allowRepeat ? '允许重复' : '不重复'} · 格式：${entry.outputFormat}`,
            '',
            text,
          ].join('\n')
        }),
      )
      const content = blocks.join('\n\n---\n\n')
      const fileName = `history-${dateStamp()}.txt`
      if (browserMode) {
        const exportedName = downloadTextFileFromBrowser(fileName, content)
        setNotice(`已下载历史：${exportedName}`)
        return
      }
      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) setNotice(`已导出历史：${exportedPath}`)
    })
  }
  async function openHistory(entry: GenerationHistory) {
    await runAction(async () => {
      const detail = await loadHistoryDetail(entry)
      applyHistoryDetail(entry, detail, true)
      setNotice('已加载历史详情')
    })
  }
  async function openFeedbackHistory(loop: FeedbackLoop) {
    if (!loop.historyId) return
    await runAction(async () => {
      let entry = data?.history.find((item) => item.id === loop.historyId)
      if (!entry) {
        const page = await historyBackend.loadHistoryPage({
          groupId: null,
          selectedGroupId: null,
          groupFilter: 'all',
          searchTerm: '',
          date: loop.historyCreatedAt?.slice(0, 10) ?? '',
          favoriteOnly: false,
          sortMode: 'newest',
          limit: 300,
          offset: 0,
        })
        entry = page.items.find((item) => item.id === loop.historyId)
      }
      setFeedbackCenterOpen(false)
      if (!entry) {
        openWorkspaceModule('history')
        setNotice('原生成历史已删除或不在当前数据中，反馈记录仍会保留')
        return
      }
      const detail = await loadHistoryDetail(entry)
      applyHistoryDetail(entry, detail, true)
      setActiveGenerationFeedbackLoopId(loop.id)
      setNotice('已返回反馈对应的原生成结果')
    })
  }
  async function requestMemoryNotificationPermission() {
    try {
      setNotice(await enableMemoryNotifications({
        browserMode,
        getWebPushConfig: memoryBackend.getWebPushConfig,
        memory: data?.memory,
        persistSettings,
        registerWebPushSubscription: memoryBackend.registerWebPushSubscription,
        settings: data?.settings,
      }))
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }
  async function setMemoryNotificationEnabled(enabled: boolean) {
    if (enabled) {
      await requestMemoryNotificationPermission()
      return
    }
    try {
      if (browserMode) {
        const endpoint = await unsubscribeBrowserWebPush()
        if (!endpoint) {
          setNotice('当前浏览器没有已登记的 Web Push')
          return
        }
        const result = await memoryBackend.unregisterWebPushSubscription(endpoint)
        await persistSettings({ memoryWebPushEnabled: result.enabled })
        setNotice(result.enabled ? '已关闭当前浏览器的 Web Push，其他设备保持开启' : '已关闭 Web Push')
        return
      }
      await persistSettings({ memoryDesktopNotificationsEnabled: false })
      setNotice('已关闭桌面本地通知')
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }
  async function snoozeMemoryReminders(minutes: number) {
    await runAction(async () => {
      const result = await memoryBackend.snoozeMemoryReminders(minutes, selectedGroupId)
      applyData(result.data)
      setNotice(`${result.message}（至 ${result.snoozedUntil.slice(0, 16).replace('T', ' ')}）`)
    })
  }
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
  async function beginMemoryReview(review: MemoryReview) {
    await runAction(async () => {
      const detail = await memoryBackend.loadMemoryCardDetail(review.id)
      setActiveMemoryReview(review)
      setMemoryReviewDetail(detail)
      setMemoryAnswerVisible(false)
      setMemoryConfidence('')
      setActiveLearningFeedbackLoopId(null)
      setMemoryStudyError('')
      setMemoryNoteDraft(review.note ?? '')
      setNotice('请先主动回忆，再显示内容')
    })
  }
  function closeMemoryReview(recordAbandonment = true) {
    if (recordAbandonment && activeLearningFeedbackLoopId) {
      feedback.completeLearningReview(activeLearningFeedbackLoopId, 'abandoned')
    }
    setActiveMemoryReview(null)
    setMemoryReviewDetail(null)
    setMemoryAnswerVisible(false)
    setMemoryConfidence('')
    setActiveLearningFeedbackLoopId(null)
    setMemoryStudyError('')
    setMemoryNoteDraft('')
  }
  async function rateMemoryReview(rating: MemoryRating) {
    if (!activeMemoryReview || !memoryAnswerVisible || busy) return
    setBusy(true)
    setMemoryStudyError('')
    try {
      const result = await memoryBackend.rateMemoryReview(activeMemoryReview.id, rating, randomId(), selectedGroupId)
      applyData(result.data)
      if (activeLearningFeedbackLoopId) {
        feedback.completeLearningReview(activeLearningFeedbackLoopId, rating)
        setActiveLearningFeedbackLoopId(null)
      }
      trackProductEvent('generation_reviewed', { correlationId: activeMemoryReview.historyId })
      if (rating === 'again' && result.nextReviewId) {
        const retry = [...result.data.memory.dueReviews, ...result.data.memory.upcomingReviews]
          .find((review) => review.id === result.nextReviewId)
          ?? { ...activeMemoryReview, id: result.nextReviewId, stage: activeMemoryReview.stage + 1 }
        if (retry) {
          const detail = await memoryBackend.loadMemoryCardDetail(retry.id)
          setActiveMemoryReview(retry)
          setMemoryReviewDetail(detail)
          setMemoryAnswerVisible(false)
          setMemoryConfidence('')
          setMemoryNoteDraft(retry.note ?? '')
          setMemoryActionNotice('已加入本轮错题重练')
          setNotice('回答错误，请再回忆一次这张卡片')
          return
        }
      }
      closeMemoryReview(false)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    } catch (error) {
      const message = errorMessage(error)
      setMemoryStudyError(message)
      setNotice(message)
    } finally {
      setBusy(false)
    }
  }
  async function undoLastMemoryReview() {
    await runAction(async () => {
      const result = await memoryBackend.undoLastMemoryReview(selectedGroupId)
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }
  async function updateMemoryReview(review: MemoryReview, status: MemoryReview['status']) {
    const postponedUntil =
      status === 'postponed' ? nextMemoryNotifyDateTime(data?.settings.memoryNotifyTime) : null
    await runAction(async () => {
      const result = await memoryBackend.updateMemoryReviewStatus(review.id, status, postponedUntil, selectedGroupId)
      applyData(result.data)
      const message =
        status === 'postponed' && postponedUntil
          ? `已推迟到 ${postponedUntil.slice(0, 16)} 复习`
          : result.message
      setMemoryActionNotice(message)
      setNotice(message)
    })
  }

  async function masterActiveMemoryReview() {
    if (!activeMemoryReview) return
    const review = activeMemoryReview
    if (activeLearningFeedbackLoopId) feedback.completeLearningReview(activeLearningFeedbackLoopId, 'mastered')
    closeMemoryReview(false)
    await updateMemoryReview(review, 'skipped')
  }

  async function resolveActiveMemorySnapshot(strategy: 'keep' | 'update') {
    if (!activeMemoryReview) return
    setBusy(true)
    setMemoryStudyError('')
    try {
      const result = await memoryBackend.resolveMemoryCardSnapshot(
        activeMemoryReview.id,
        strategy,
        selectedGroupId,
      )
      applyData(result.data)
      setMemoryReviewDetail(result.detail)
      setActiveMemoryReview((current) => current ? { ...current, snapshotOutdated: false } : current)
      setNotice(result.message)
    } catch (error) {
      const message = errorMessage(error)
      setMemoryStudyError(message)
      setNotice(message)
    } finally {
      setBusy(false)
    }
  }

  async function openMemoryCardManager() {
    const historyId = resultSource?.historyId
    if (!historyId) {
      setNotice('请先保存当前结果，再选择要加入复习的条目')
      return
    }
    await runAction(async () => {
      const candidates = await memoryBackend.loadMemoryCardCandidates(historyId)
      setMemoryCardManager({ historyId, candidates })
    })
  }

  async function saveMemoryCardSelection(cards: MemoryCardDraft[]) {
    if (!memoryCardManager) return
    await runAction(async () => {
      const result = await memoryBackend.syncMemoryCards(
        memoryCardManager.historyId,
        cards,
        selectedGroupId,
      )
      applyData(result.data)
      setMemoryCardManager(null)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }
  async function backfillMemory() {
    await runAction(async () => {
      const result = await memoryBackend.backfillMemoryPlans(selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function saveMemoryReviewNote() {
    if (!activeMemoryReview) return
    await runAction(async () => {
      const result = await memoryBackend.updateMemoryPlanNote(activeMemoryReview.planId, memoryNoteDraft, selectedGroupId)
      applyData(result.data)
      setActiveMemoryReview((current) =>
        current && current.planId === activeMemoryReview.planId
          ? { ...current, note: memoryNoteDraft.trim() }
          : current,
      )
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function batchHandleMemoryLeeches(action: 'postpone' | 'reset') {
    const postponedUntil = action === 'postpone'
      ? nextMemoryNotifyDateTime(data?.settings.memoryNotifyTime)
      : null
    await runAction(async () => {
      const result = await memoryBackend.batchHandleMemoryLeeches(action, postponedUntil, selectedGroupId)
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function adjustMemoryWeights() {
    await runAction(async () => {
      const result = await memoryBackend.adjustMemoryWeights(selectedGroupId)
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function exportMemoryReviews() {
    await runAction(async () => {
      const exported = await memoryBackend.exportMemoryReviews()
      if (browserMode) {
        const exportedName = downloadTextFileFromBrowser(exported.fileName, exported.content)
        setNotice(`已下载复习结果：${exportedName}`)
        return
      }
      const exportedPath = await fileBackend.exportTextFile(exported.fileName, exported.content)
      if (exportedPath) setNotice(`已导出复习结果：${exportedPath}`)
    })
  }
  async function loadMemoryTimeline(review: MemoryReview) {
    await runAction(async () => {
      const timeline = await memoryBackend.loadMemoryTimeline(review.planId)
      setMemoryTimeline(timeline)
      setMemoryTimelineTitle(`${memorySourceName(review)} · ${review.historyCreatedAt}`)
    })
  }

  async function exportBackup() {
    if (browserMode) {
      await runAction(async () => {
        const exported = await downloadBackupZipFromBrowser()
        const warningSummary = exported.warningCount ? `；警告 ${exported.warningCount} 条` : ''
        setNotice(
          `已下载完整备份：${exported.fileName}；图片数据 ${formatFileSize(exported.assetBytes)}${warningSummary}`,
        )
      })
      return
    }
    await runAction(async () => {
      const backup = await opsBackend.createBackup()
      const content = JSON.stringify(backup)
      const fileName = `random-token-backup-${dateStamp()}.json`
      const backupSummary = `图片数据 ${formatFileSize(backup.assetBytes ?? 0)}`
      const warningSummary = backup.warnings?.length
        ? `；警告 ${backup.warnings.length} 条：${backup.warnings.slice(0, 2).join('、')}`
        : ''

      if (browserMode) {
        const exportedName = downloadTextFileFromBrowser(fileName, content)
        setNotice(`已下载备份：${exportedName}；${backupSummary}${warningSummary}`)
        return
      }

      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) {
        setNotice(`已导出备份：${exportedPath}；${backupSummary}${warningSummary}`)
      }
    })
  }
  async function importBackup() {
    await restoreBackupFromFile()
  }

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
  async function restoreBackupFromFile() {
    if (browserMode) {
      const imported = await pickBinaryFileFromBrowser(
        '.zip,.json,application/zip,application/json,text/plain',
        {
          maxBytes: BROWSER_BACKUP_RESTORE_MAX_BYTES,
          label: '备份文件',
          validateFiles: validateBrowserBackupRestoreFiles,
        },
      )
      if (!imported) return
      if (imported.fileName.toLowerCase().endsWith('.zip') || imported.type.includes('zip')) {
        void requestConfirm({
          eyebrow: '恢复预览',
          title: '确认恢复完整备份',
          description: `${imported.fileName} 是完整 ZIP 备份，将覆盖当前素材库、素材、历史、语录、记忆、媒体文件和设置。`,
          confirmText: '确认覆盖恢复',
          danger: true,
          onConfirm: () => restoreBrowserBackupImport(imported),
        })
        return
      }
      let backup: BackupData
      try {
        backup = JSON.parse(new TextDecoder().decode(imported.content)) as BackupData
      } catch {
        setNotice('备份文件格式不正确')
        return
      }
      void requestConfirm({
        eyebrow: '恢复预览',
        title: '确认恢复备份',
        description: (await import('./modules/backupPreview')).restorePreviewDescription(backup, imported.fileName, { data, backgroundSummary: background.summary }),
        confirmText: '确认覆盖恢复',
        danger: true,
        onConfirm: () => restoreParsedBackup(backup),
      })
      return
    }
    await runAction(async () => {
      const imported = await fileBackend.importTextFile()
      if (!imported) return

      let backup: BackupData
      try {
        backup = JSON.parse(imported.content) as BackupData
      } catch {
        throw new Error('备份文件格式不正确')
      }

      void requestConfirm({
        eyebrow: '恢复预览',
        title: '确认恢复备份',
        description: (await import('./modules/backupPreview')).restorePreviewDescription(backup, imported.fileName, { data, backgroundSummary: background.summary }),
        confirmText: '确认覆盖恢复',
        danger: true,
        onConfirm: () => restoreParsedBackup(backup),
      })
    })
  }

  async function restoreParsedBackup(backup: BackupData) {
    await runAction(async () => {
      const result = await opsBackend.restoreBackup(backup)
      applyData(result.data)
      await background.refreshAfterRestore()
      setNotice(result.message)
    })
  }
  async function restoreBrowserBackupImport(imported: BrowserBackupImport) {
    await runAction(async () => {
      if (imported.fileName.toLowerCase().endsWith('.zip') || imported.type.includes('zip')) {
        const result = await restoreBackupZipFromBrowser<MutationResult>(imported.content)
        applyData(result.data)
        await background.refreshAfterRestore()
        setNotice(result.message)
        return
      }

      let backup: BackupData
      try {
        backup = JSON.parse(new TextDecoder().decode(imported.content)) as BackupData
      } catch {
        throw new Error('备份文件格式不正确')
      }
      const result = await opsBackend.restoreBackup(backup)
      applyData(result.data)
      await background.refreshAfterRestore()
      setNotice(result.message)
    })
  }
  async function copyCurrentQuote() {
    if (!currentQuote?.value.trim()) return
    await copyResult(currentQuote.value)
  }
  function updateQuoteClickState(result: QuoteClickResult) {
    setData((current) => {
      if (!current) return current
      let changed = false
      const quoteItems = current.quoteItems.map((item) => {
        if (item.id !== result.id) return item
        changed = true
        return {
          ...item,
          clickCount: Math.max(item.clickCount ?? 0, result.clickCount),
          lastClickedAt: result.lastClickedAt,
        }
      })
      return changed ? { ...current, quoteItems } : current
    })
  }
  function adjustQuoteClickState(id: number, delta: number) {
    setData((current) => {
      if (!current) return current
      let changed = false
      const quoteItems = current.quoteItems.map((item) => {
        if (item.id !== id) return item
        changed = true
        return {
          ...item,
          clickCount: Math.max(0, (item.clickCount ?? 0) + delta),
        }
      })
      return changed ? { ...current, quoteItems } : current
    })
  }
  function bumpQuoteClickState(id: number) {
    adjustQuoteClickState(id, 1)
  }
  function rollbackQuoteClickState(id: number) {
    adjustQuoteClickState(id, -1)
  }
  async function recordCurrentQuoteClick() {
    if (!currentQuote?.value.trim() || !statusOk) return
    const id = currentQuote.id
    bumpQuoteClickState(id)
    try {
      const result = await quoteBackend.recordQuoteClick(id)
      updateQuoteClickState(result)
    } catch (error) {
      rollbackQuoteClickState(id)
      setNotice(errorMessage(error))
    }
  }
  async function createQuoteGroup() {
    const name = newQuoteGroupName.trim()
    if (!name) return
    await runAction(async () => {
      const result = await quoteBackend.createQuoteGroup(name, selectedGroupId)
      setNewQuoteGroupName('')
      applyData(result.data)
      const nextGroup = result.data.quoteGroups.find((group) => group.name === name)
      selectQuoteGroup(nextGroup?.id ?? result.data.quoteGroups[0]?.id ?? null)
      setNotice(result.message)
    })
  }
  async function renameQuoteGroup() {
    if (renamingQuoteGroupId === null || !renameQuoteGroupValue.trim()) return
    await runAction(async () => {
      const result = await quoteBackend.renameQuoteGroup(renamingQuoteGroupId, renameQuoteGroupValue, selectedGroupId)
      setRenamingQuoteGroupId(null)
      setRenameQuoteGroupValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }
  async function deleteQuoteGroup(group: QuoteGroup) {
    await runAction(async () => {
      const result = await quoteBackend.deleteQuoteGroup(group.id, selectedGroupId)
      if (selectedQuoteGroupId === group.id) {
        const fallback = result.data.quoteGroups.find((item) => item.id !== group.id)
        selectQuoteGroup(fallback?.id ?? result.data.quoteGroups[0]?.id ?? null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }
  function requestDeleteQuoteGroup(group: QuoteGroup) {
    void requestConfirm({
      eyebrow: '删除语录库',
      title: group.name,
      description: `确认删除这个语录库？其中 ${group.itemCount} 条语录会一起删除，此操作不可撤销。`,
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteQuoteGroup(group),
    })
  }
  async function addQuotes() {
    if (selectedQuoteGroupId === null) {
      setNotice('请先选择语录库')
      return
    }
    const lines = parseMaterialLines(quoteInput)
    if (!lines.length) {
      setNotice('没有可保存的语录')
      return
    }
    const existingValues = new Set(quoteItemsForGroup.map((item) => item.value))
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
      setNotice(formatQuoteSaveNotice(0, duplicateValues))
      return
    }

    await offlineEdits.runQueueableSave(async (requestId) => {
      const result = await quoteBackend.addQuotes(selectedQuoteGroupId, valuesToSave.join('\n'), true, selectedGroupId, requestId)
      setQuoteInput('')
      applyData(result.data)
      setNotice(formatQuoteSaveNotice(valuesToSave.length, duplicateValues))
    }, async (requestId) => {
      await offlineEdits.enqueue({
        target: 'quote',
        groupId: selectedQuoteGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
        materialGroupId: selectedGroupId,
      }, valuesToSave.length, duplicateValues, requestId)
      setQuoteInput('')
    })
  }
  async function importQuotes() {
    await openImportPreview('quotes')
  }
  async function updateQuoteItem(quote: QuoteItem, partial: Partial<QuoteItem>) {
    const nextQuote = {
      value: partial.value ?? quote.value,
      enabled: partial.enabled ?? quote.enabled,
      weight: partial.weight ?? quote.weight,
      pinned: partial.pinned ?? quote.pinned,
    }
    await offlineEdits.runMutation({
      target: 'quote',
      command: 'update_quote',
      payload: {
        id: quote.id,
        ...nextQuote,
        materialGroupId: selectedGroupId,
      },
      description: '语录编辑、标签或权重',
      entityKey: `quote:${quote.id}`,
      expectedRevision: quote.revision,
      ancestor: { ...quote },
    }, async (requestId) => {
      const result = await quoteBackend.updateQuote(
        quote.id,
        nextQuote.value,
        nextQuote.enabled,
        nextQuote.weight,
        nextQuote.pinned,
        selectedGroupId,
        quote.revision,
        requestId,
      )
      applyData(result.data)
      setNotice(result.message)
    }, () => {
      patchOfflineQuoteItem(quote.id, nextQuote)
    })
  }
  function startEditQuote(quote: QuoteItem) {
    setEditingQuoteId(quote.id)
    setEditingQuoteValue(quote.value)
    setEditingQuoteWeight(quote.weight)
  }
  async function saveEditingQuote(quote: QuoteItem) {
    if (!editingQuoteValue.trim()) return
    await updateQuoteItem(quote, {
      value: editingQuoteValue,
      weight: editingQuoteWeight,
    })
    setEditingQuoteId(null)
    setEditingQuoteValue('')
    setEditingQuoteWeight(1)
  }
  async function deleteQuoteItem(quote: QuoteItem) {
    await runAction(async () => {
      const result = await quoteBackend.deleteQuote(quote.id, selectedGroupId)
      if (currentQuoteId === quote.id) {
        setCurrentQuoteId(null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }
  function requestDeleteQuoteItem(quote: QuoteItem) {
    void requestConfirm({
      eyebrow: '删除语录',
      title: quote.value.split(/\r\n|\r|\n/)[0] || '语录',
      description: '确认删除这条语录？删除后不会影响素材库或历史记录。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteQuoteItem(quote),
    })
  }
  async function exportQuoteGroup() {
    if (!selectedQuoteGroup || !quoteItemsForGroup.length) {
      setNotice('当前语录库没有可导出的语录')
      return
    }
    const content = quoteItemsForGroup
      .slice()
      .reverse()
      .map((item) => item.value)
      .join('\n')
    const fileName = `quotes-${selectedQuoteGroup.name}-${dateStamp()}.txt`
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, content)
      setNotice(`已下载语录：${exportedName}`)
      return
    }
    await runAction(async () => {
      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) {
        setNotice(`已导出语录：${exportedPath}`)
      }
    })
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
    if (!statusOk || busy) return
    materialLibraryTriggerRef.current = event?.currentTarget ?? (document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null)
    updateActiveWorkspaceModule('materials')
    setMobileView('materials')
    bulkInputReloadGroupRef.current = groupId
    const loaded = groupId !== selectedGroupId
      ? await selectGroup(groupId)
      : await loadDataForGroup(groupId)
    if (!loaded) {
      if (bulkInputReloadGroupRef.current === groupId) bulkInputReloadGroupRef.current = null
      return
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
    if (view === 'generator' || view === 'history' || view === 'memory' || view === 'bazi') {
      updateActiveWorkspaceModule(view)
    }
  }

  const workspacePermissions = useMemo<ReadonlySet<string>>(
    () => accessState === 'unlocked' ? new Set(['*']) : new Set(),
    [accessState],
  )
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
    onOpenMaterialLibrary: openMaterialLibrary,
    onOpenPersonalizationSettings: openSystemSettingsPersonalization,
    onOpenQuoteManager: () => setQuoteManagerOpen(true),
    onOpenSystemSettings: openSystemSettingsCommand,
    onOpenWorkspace: openWorkspaceModule,
    onRefreshData: refreshData,
    onToggleThemeMode: toggleThemeMode,
  })

  useCommandPaletteShortcuts({
    accessUnlocked: accessState === 'unlocked',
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
    onOpenMaterialLibrary: openMaterialLibrary,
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

  if (browserMode && accessState !== 'unlocked') {
    return (
      <AppShell className="access-shell" aria-busy={busy || accessState === 'checking'}>
        <div className="access-poem-stage" aria-label="蓍蔡题诗">
          <p className="access-poem-line">六合茫茫皆一算，乾坤往往总三爻。</p>
          <p className="access-poem-line">残灯卦影侵罗幕，宿雨蓍香冷画桥。</p>
          <span className="access-poem-divider" aria-hidden="true" />
          <p className="access-poem-line access-poem-line-featured">穷蓍蔡以像告，考爻彖以情言。</p>
          <p className="access-poem-line">欲问灵心谁解得，春云无字过青霄。</p>
        </div>
        <section className="access-card">
          <div className="access-card-head">
            <span className="eyebrow">手机访问</span>
            <BrandTitle />
            <p>
              {accessState === 'checking'
                ? '正在检查访问状态'
                : '请输入电脑终端首次显示的配对码或已配置的访问密码'}
            </p>
          </div>

          {accessState === 'locked' ? (
            <>
              <NativeTextField
                type="password"
                value={accessPassword}
                onChange={
                  (event) => setAccessPassword(event.target.value)}
                onKeyDown={
                  (event) => {
                  if (event.key === 'Enter') void verifyAccess()
                }}
                aria-label="配对码或访问密码"
                autoComplete="current-password"
                placeholder="配对码或访问密码"
                autoFocus
              />
              <NativeButton className="generate-button" onClick={verifyAccess} disabled={busy}>
                <ArrowRight size={18} />
                <span>进入</span>
              </NativeButton>
              <small className="access-pairing-help">配对码仅显示一次；忘记时可在电脑运行 npm run mobile:reset-access 后重启服务。</small>
            </>
          ) : null}

          {notice ? <div className="access-notice" role={liveRegionRole(notice)} aria-live="polite"><TechnicalNoticeContent key={notice} message={notice} /></div> : null}
        </section>
      </AppShell>
    )
  }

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
        module={activeWorkspaceModule}
        moreOpen={topbarMoreOpen}
        resolvedThemeMode={resolvedThemeMode}
        selectedGroupName={selectedGroup?.name ?? null}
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
          onNext: refreshQuote,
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

      <MobileWorkspaceNavigation
        mobileView={mobileView}
        onOpenSettings={openSystemSettingsCommand}
        onOpenWorkspace={showMobileView}
      />

      <Workspace className={`${inspectorVisible ? 'inspector-visible' : 'inspector-hidden'} ${inspectorUsesSheet ? 'inspector-sheet' : ''}`}>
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
              recentOpenEntries={recentOpenEntries}
              globalSearchBusy={globalSearch.loading}
              globalSearchQuery={globalSearch.query}
              globalSearchResult={globalSearch.result}
              globalSearchRecent={globalSearch.recentSearches}
              globalSearchSaved={globalSearch.savedSearches}
              globalSearchInputRef={globalSearchInputRef}
              onOpenModule={openWorkspaceModule}
              onOpenRecentEntry={openRecentEntry}
              onGlobalSearchQueryChange={globalSearch.setQuery}
              onSaveGlobalSearch={globalSearch.saveCurrentSearch}
              onRemoveSavedGlobalSearch={globalSearch.removeSavedSearch}
              onOpenGlobalSearchResult={openGlobalSearchResult}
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
                  onOpenGroup={openMaterialLibrary}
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
          <details className="material-add-disclosure" open={!currentItems.length}>
            <summary>
              <Plus size={17} />
              <span>添加素材</span>
              <small>按行、图文或文档导入</small>
            </summary>
            <div className="bulk-area">
            <div className="material-input-tabs" role="tablist" aria-label="素材添加方式">
              <NativeButton
                className={materialInputMode === 'lines' ? 'active' : ''}
                onClick={
                  () => setMaterialInputMode('lines')}
                type="button"
              >
                <ListPlus size={16} />
                <span>按行添加</span>
              </NativeButton>
              <NativeButton
                className={materialInputMode === 'complex' ? 'active' : ''}
                onClick={
                  () => setMaterialInputMode('complex')}
                type="button"
              >
                <ImagePlus size={16} />
                <span>复杂素材</span>
              </NativeButton>
            </div>

            {materialInputMode === 'lines' ? (
              <>
                <NativeTextArea
                  ref={bulkTextareaRef}
                  value={bulkInput}
                  onPaste={(event) => { void handleBulkMaterialPaste(event) }}
                  onChange={
                    (event) => setBulkInput(event.target.value)}
                  aria-label="按行添加素材，每行一条"
                  placeholder="每行输入一条素材"
                  spellCheck={false}
                  disabled={!statusOk || busy}
                />
                <div className="toolbar split">
                  <label className="native-toggle">
                    <NativeTextField
                      type="checkbox"
                      checked={autoDeduplicate}
                      onChange={
                        (event) => {
                        setAutoDeduplicate(event.target.checked)
                        void persistSettings({ autoDeduplicate: event.target.checked })
                      }}
                    />
                    <span>自动去重</span>
                  </label>
                  <div className="button-row">
                    <NativeButton className="native-action-button" onClick={importText} disabled={!statusOk || busy}>
                      <Upload size={17} />
                      <span>导入中心</span>
                    </NativeButton>
                    {lastSave?.groupId === selectedGroupId && lastSave.itemIds.length ? (
                      <NativeButton
                        className="native-action-button"
                        onClick={undoLastSave}
                        disabled={!statusOk || busy}
                        title={`撤回上次新增的 ${lastSave.itemIds.length} 条素材`}
                      >
                        <Undo2 size={17} />
                        <span>撤回保存</span>
                      </NativeButton>
                    ) : null}
                    <NativeButton
                      className="native-action-button primary"
                      onClick={addMaterials}
                      disabled={!statusOk || busy || !bulkInput.trim()}
                    >
                      <Save size={17} />
                      <span>保存素材</span>
                    </NativeButton>
                  </div>
                </div>
              </>
            ) : (
              <div className="complex-material-editor" onPaste={handleComplexPaste}>
                <NativeTextField
                  value={complexTitle}
                  onChange={
                    (event) => setComplexTitle(event.target.value)}
                  onKeyDown={handleComplexTitleKeyDown}
                  placeholder="素材标题，可不填"
                  maxLength={200}
                  disabled={!statusOk || busy}
                />
                <div className="code-input-shell">
                  <div className="code-input-header">
                    <span>文本内容</span>
                    <em>{complexTextSummary}</em>
                  </div>
                  <NativeTextArea
                    ref={complexTextAreaRef}
                    className="code-textarea"
                    value={complexText}
                    onPaste={handleComplexTextPaste}
                    onChange={
                      (event) => setComplexText(event.target.value)}
                    onKeyDown={handleComplexTextKeyDown}
                    placeholder="输入任意格式、多行文本；这里的内容可以作为一条完整素材"
                    spellCheck={false}
                    disabled={!statusOk || busy}
                  />
                </div>

                <div className="complex-split-row">
                  <NativeTextField
                    value={complexSeparator}
                    onChange={
                      (event) => setComplexSeparator(event.target.value)}
                    onKeyDown={handleComplexSeparatorKeyDown}
                    placeholder="分隔符"
                    disabled={!statusOk || busy}
                  />
                  <NativeButton
                    className="native-action-button"
                    onClick={smartSeparateComplexText}
                    disabled={!statusOk || busy || !complexText.trim()}
                    title="识别标题、编号、问答和空行后写入分隔符"
                  >
                    <Brain size={17} />
                    <span>智能分隔</span>
                  </NativeButton>
                  <NativeButton
                    className="native-action-button"
                    onClick={splitComplexTextIntoDrafts}
                    disabled={!statusOk || busy || !complexText.trim()}
                  >
                    <ListPlus size={17} />
                    <span>按分隔符拆分加入</span>
                  </NativeButton>
                </div>

                <div className="complex-document-import">
                  <NativeButton
                    className="native-action-button"
                    onClick={openDocumentImport}
                    disabled={!statusOk || busy}
                  >
                    <FileText size={17} />
                    <span>导入 Markdown / PDF 拆分</span>
                  </NativeButton>
                  <small>支持文本块、PDF 整页图片、框选裁剪、固定高度切片和打乱后保存。</small>
                </div>

                <div
                  className={isDraggingImages ? 'image-drop-zone dragging' : 'image-drop-zone'}
                  tabIndex={0}
                  onDragEnter={
                    (event) => {
                    event.preventDefault()
                    setIsDraggingImages(true)
                  }}
                  onDragOver={
                    (event) => event.preventDefault()}
                  onDragLeave={
                    (event) => {
                    event.preventDefault()
                    if (event.currentTarget === event.target) setIsDraggingImages(false)
                  }}
                  onDrop={
                    (event) => {
                    event.preventDefault()
                    setIsDraggingImages(false)
                    addComplexImages(Array.from(event.dataTransfer.files))
                  }}
                >
                  <ImagePlus size={22} />
                  <div className="image-drop-copy">
                    <strong>添加图片素材</strong>
                    <span>拖拽图片、粘贴截图，或从电脑/手机相册选择多张图片。</span>
                  </div>
                  <NativeButton
                    className="native-action-button image-drop-action"
                    type="button"
                    leadingIcon={<ImagePlus size={16} />}
                    onClick={
                      () => complexImageInputRef.current?.click()}
                    disabled={!statusOk || busy}
                  >
                    选择图片
                  </NativeButton>
                  <NativeTextField
                    ref={complexImageInputRef}
                    className="visually-hidden native-file-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={
                      (event) => {
                      addComplexImages(Array.from(event.target.files ?? []))
                      event.target.value = ''
                    }}
                  />
                </div>

                {complexImages.length ? (
                  <div className="selected-image-list">
                    {complexImages.map(
                      (file, index) => (
                      <div key={`${file.name}-${file.size}-${file.lastModified}`}>
                        <span>{file.name}</span>
                        <small>{formatFileSize(file.size)}</small>
                        <NativeButton
                          className="native-icon-action compact danger"
                          title="移除图片"
                          onClick={
                            () =>
                            setComplexImages(
                              (current) =>
                              current.filter(
                                (_, imageIndex) => imageIndex !== index),
                            )
                          }
                        >
                          <X size={14} />
                        </NativeButton>
                      </div>
                    ))}
                  </div>
                ) : null}

                <NativeButton
                  className="native-action-button"
                  onClick={addCurrentComplexDraft}
                  disabled={!statusOk || busy || (!complexText.trim() && !complexImages.length)}
                >
                  <Plus size={17} />
                  <span>作为一条素材加入待保存列表</span>
                </NativeButton>

                {complexDrafts.length ? (
                  <div
                    className="complex-draft-list"
                    tabIndex={0}
                    onKeyDown={handleComplexDraftListKeyDown}
                  >
                    <strong>待保存 {complexDrafts.length} 条</strong>
                    {complexDrafts.map(
                      (draft, index) => {
                      const isExpanded = expandedComplexDraftIds.has(draft.id)
                      const draftTitle = complexDraftTitle(draft)
                      return (
                        <div
                          className={isExpanded ? 'complex-draft-row expanded' : 'complex-draft-row'}
                          data-complex-draft-id={draft.id}
                          tabIndex={0}
                          aria-label={`第 ${index + 1} 条待保存素材，按 Delete 删除，按 Enter 保存全部`}
                          key={draft.id}
                        >
                          <span>{index + 1}</span>
                          <div
                            className="complex-draft-summary"
                            title={complexDraftTooltip(draft)}
                          >
                            <div className="complex-draft-title-field">
                              <NativeTextField
                                className="complex-draft-title-input"
                                value={draft.title}
                                placeholder={draftTitle}
                                maxLength={200}
                                aria-label={`第 ${index + 1} 条待保存素材名称`}
                                onChange={
                                  (event) => updateComplexDraftTitle(draft.id, event.target.value)}
                              />
                              <small>
                                {draft.text ? formatTextStats(draft.text) : ''}
                                {draft.text && draft.images.length ? ' · ' : ''}
                                {draft.images.length ? `${draft.images.length} 张图片` : ''}
                              </small>
                            </div>
                            <NativeButton
                              className="native-icon-action compact"
                              type="button"
                              title={isExpanded ? '收起预览' : '展开预览'}
                              onClick={
                                () => toggleComplexDraftPreview(draft.id)}
                            >
                              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </NativeButton>
                          </div>
                          <NativeButton
                            className="native-icon-action compact danger"
                            title="移除待保存素材"
                            onClick={
                              () => removeComplexDraft(draft.id)}
                          >
                            <Trash2 size={15} />
                          </NativeButton>
                          {isExpanded ? (
                            <div className="complex-draft-preview">
                              {draft.text ? <pre>{draft.text}</pre> : null}
                              {draft.images.length ? (
                                <div className="complex-draft-images">
                                  {draft.images.map(
                                    (image) => (
                                    <span title={image.name} key={`${image.name}-${image.size}-${image.lastModified}`}>
                                      {image.name}
                                    </span>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ) : null}

                <div className="toolbar split">
                  <label className="native-toggle">
                    <NativeTextField
                      type="checkbox"
                      checked={autoDeduplicate}
                      onChange={
                        (event) => {
                        setAutoDeduplicate(event.target.checked)
                        void persistSettings({ autoDeduplicate: event.target.checked })
                      }}
                    />
                    <span>自动去重</span>
                  </label>
                  <NativeButton
                    className="native-action-button primary"
                    onClick={saveComplexMaterials}
                    disabled={!statusOk || busy || !complexDrafts.length}
                  >
                    <Save size={17} />
                    <span>保存 {complexDrafts.length} 条</span>
                  </NativeButton>
                </div>
              </div>
            )}
            </div>
          </details>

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
                  setCustomFieldSortKey('')
                  setCustomFieldGroupBy('')
                }}
              />
            )}
            renderRow={
              (item) => (
                <div
                  className={`${item.enabled ? 'material-row' : 'material-row muted'}${editingItemId === item.id ? ' editing' : ''}`}
                  key={item.id}
                >
                  <label className="select-box" title="选择素材">
                    <NativeTextField
                      type="checkbox"
                      checked={selectedItemIds.has(item.id)}
                      onChange={
                        () => toggleSelectItem(item.id)}
                    />
                  </label>
                  <label className="native-switch" title="是否参与随机">
                    <NativeTextField
                      type="checkbox"
                      checked={item.enabled}
                      onChange={
                        () => toggleItem(item)}
                    />
                    <span />
                  </label>

                  {editingItemId === item.id ? (
                    <NativeTextField
                      className="native-inline-input material-edit"
                      value={editingValue}
                      onChange={
                        (event) => setEditingValue(event.target.value)}
                      onKeyDown={
                        (event) => {
                        if (event.key === 'Enter') void saveItem(item.id, item.enabled)
                        if (event.key === 'Escape') setEditingItemId(null)
                      }}
                      autoFocus
                    />
                  ) : (
                    <div
                      className="material-display material-display-button"
                      role="button"
                      tabIndex={0}
                      title={`${(item.title?.trim() || materialTypeLabel(item)).slice(0, 80)} · 点击查看完整内容`}
                      aria-label={`查看素材详情：${(item.title?.trim() || materialTypeLabel(item)).slice(0, 80)}`}
                      onClick={
                        (event) => void openMaterialDetailViewer(item, event.currentTarget)}
                      onKeyDown={
                        (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          void openMaterialDetailViewer(item, event.currentTarget)
                        }
                      }}
                    >
                      {item.title ? <strong className="material-title">{item.title}</strong> : null}
                      <div className="material-formatted-preview" aria-hidden="true" inert>
                        <MarkdownDisplay
                          source={selectedGroup?.fieldSchema?.displayTemplate
                            ? renderMaterialFieldTemplate(selectedGroup.fieldSchema.displayTemplate, item, selectedGroup.fieldSchema)
                            : materialListFormattedPreview(item)}
                          config={{
                            ...activeResultDisplayConfig?.markdown,
                            highlightCode: false,
                            showCodeHeader: false,
                            showLineNumbers: false,
                          }}
                        />
                      </div>
                      <small>
                        {materialTypeLabel(item)}
                        {item.assetCount ? ` · ${item.assetCount} 张图片` : ''} · 权重{' '}
                        {normalizedWeight(item.weight)}
	                        {materialTags(item).length
	                          ? ` · ${materialTags(item).map(
	                            (tag) => `#${tag}`).join(' ')}`
	                          : ''}
	                        {` · ${materialSourceLabel(item)}`}
	                      </small>
	                      {item.note?.trim() ? <small className="material-note-line">{item.note.trim()}</small> : null}
	                      {selectedGroup?.fieldSchema?.fields.length ? (
	                        <div className="material-custom-field-line">
	                          {item.customFieldGroup ? <span>分组：{item.customFieldGroup}</span> : null}
	                          {materialCustomFieldEntries(item, selectedGroup.fieldSchema, { listOnly: true }).map(({ field, value }) => (
	                            <span key={field.id}>{field.name}：{Array.isArray(value) ? value.join('、') : typeof value === 'boolean' ? (value ? '是' : '否') : String(value ?? '')}</span>
	                          ))}
	                        </div>
	                      ) : null}
	                    </div>
	                  )}

                  {editingItemId === item.id ? (
                    <NativeTextField
                      className="native-inline-input weight-edit"
                      type="number"
                      min={0}
                      step={0.1}
                      value={editingWeight}
                      onChange={
                        (event) => setEditingWeight(Number(event.target.value))}
                      title="权重"
                    />
                  ) : null}

                  <div className="row-actions">
                    {editingItemId === item.id ? (
                      <>
                        <NativeButton
                          className="native-icon-action compact"
                          title="保存"
                          onClick={
                            () => saveItem(item.id, item.enabled)}
                        >
                          <Check size={15} />
                        </NativeButton>
                        <NativeButton
                          className="native-icon-action compact"
                          title="取消"
                          onClick={
                            () => setEditingItemId(null)}
                        >
                          <X size={15} />
                        </NativeButton>
                      </>
                    ) : (
                        <MaterialRowActions
                          item={item}
                          onEdit={() => beginMaterialEdit(item)}
                          onFavorite={() => void updateMaterialMeta(item, { favorite: !item.favorite })}
                          onPin={() => void updateMaterialMeta(item, { pinned: !item.pinned })}
                          onDelete={() => requestDeleteItem(item)}
                        />
                    )}
                  </div>
                </div>
              )}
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

          {activeWorkspaceModule === 'bazi' ? <Suspense fallback={<WorkspaceModuleLoading module="bazi" />}><BaziWorkspace /></Suspense> : null}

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
                  onGenerate={generate}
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
                      onFullscreen={openResultFullscreen}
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
                    {resultEditMode ? (
                      <NativeTextArea
                        className="result-text-editor"
                        value={resultText}
                        onChange={
                          (event) => {
                          const nextText = event.target.value
                          setResultText(nextText)
                          setResultCount(resultRows.length || parseResultForFullscreen(nextText, resultDisplayFormat, resultDisplayIncludeIndex).length)
                        }}
                      />
                    ) : null}
                    {resultEditMode && resultRows.length ? (
                      <div className="result-row-editor">
                        <div className="result-row-editor-actions">
                          <NativeButton className="native-action-button" type="button" onClick={
                            () => setAllResultRowLocks(true)}>
                            <Lock size={16} />
                            <span>全锁</span>
                          </NativeButton>
                          <NativeButton className="native-action-button" type="button" onClick={
                            () => setAllResultRowLocks(false)}>
                            <Unlock size={16} />
                            <span>全解</span>
                          </NativeButton>
                          <NativeButton className="native-action-button" type="button" onClick={refillUnlockedResults} disabled={!statusOk || busy}>
                            <Shuffle size={16} />
                            <span>补抽</span>
                          </NativeButton>
                        </div>
                        {resultRows.map((row, index) => (
                          <div className={row.locked ? 'result-draft-row locked' : 'result-draft-row'} key={row.key}>
                            <NativeButton className="native-icon-action" type="button" title={row.locked ? '解锁' : '锁定'} onClick={
                              () => toggleResultRowLock(index)}>
                              {row.locked ? <Lock size={16} /> : <Unlock size={16} />}
                            </NativeButton>
                            <span>{index + 1}</span>
                            <NativeTextField
                              value={row.value}
                              onChange={
                                (event) => editResultRowValue(index, event.target.value)}
                            />
                            <NativeButton className="native-icon-action" type="button" title="重抽这一条" onClick={
                              () => void rerollResultRow(index)} disabled={!statusOk || busy || row.locked}>
                              <RefreshCw size={16} />
                            </NativeButton>
                          </div>
                        ))}
                      </div>
                    ) : null}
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
                      onFeedback={reportDisplayProblem}
                      onCopyDisplay={copyDisplayItem}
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
                      onFeedback={reportDisplayProblem}
                      onCopyDisplay={copyDisplayItem}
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
                onExportFiltered={exportFilteredHistory}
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
                onCopy: copyGeneratedResult,
                onExport: exportResult,
                onFullscreen: openResultFullscreen,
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
                onUseMixedGroupsChange: updateGenerationMixedMode,
                onMixedGroupSelectionChange: updateCustomGenerationGroup,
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
          <FeedbackCenter
            events={feedback.events}
            insights={feedback.insights}
            onAction={followFeedbackAction}
            onAssess={assessFeedbackLoop}
            onCheckIn={recordFeedbackCheckIn}
            onClear={clearFeedbackData}
            onClose={() => setFeedbackCenterOpen(false)}
            onExport={exportFeedbackData}
            onOpenHistory={openFeedbackHistory}
            onReflect={reflectFeedbackLoop}
            onSettingsChange={(patch) => feedback.updateSettings(patch)}
            pending={feedback.pending}
            settings={feedback.settings}
            summary={feedback.summary}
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
            onCopy={() => copyGeneratedResult()}
            onCopyDisplay={copyDisplayItem}
            onDensityChange={updateResultDensity}
            onDiagnosticsToggle={() => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
            onDisplayModeChange={updateResultDisplayMode}
            onExport={exportResult}
            onFeedback={reportDisplayProblem}
            onLoadMore={loadMoreResults}
            onOpenBackgroundLibrary={background.openLibrary}
            onOpenImage={openImageViewer}
            onPickBackground={() => background.pick(true)}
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
          onRefresh={
            () => background.loadAssets()}
          onQueryChange={background.updateQuery}
          onLoadMore={background.loadMore}
          onUpload={background.uploadFiles}
          onSelect={
            (asset) => {
            background.setFullscreenBackground(asset)
            background.setLibraryOpen(false)
          }}
          onViewDetail={
            (asset) => background.setDetailAsset(asset)}
          onUpdate={background.updateAsset}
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
            onExportRandomFile={materialSectionRandomActions.exportFile}
            onGenerateRandomServer={materialSectionRandomActions.generateServer}
            onSaveRandomHistory={materialSectionRandomActions.saveHistory}
            onCopyDisplay={copyDisplayItem}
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
            onPriorityChange: updateImportSessionPriority,
            onResume: resumeImportSession,
            onPause: pauseImportSession,
            onCancel: cancelImportSession,
            onRetryFailed: retryFailedImportSession,
            onOpenReport: (session) => void openImportSessionReport(session),
            onOpenTargetGroup: openImportTargetGroup,
            onRollback: rollbackImportSession,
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
          onRefreshQuote={refreshQuote}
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
            onConfirm={confirmImportPreview}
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
            onConfirm={confirmDeleteGroup}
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
            onConfirm={confirmBatchDeleteItems}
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
            onConfirm={confirmClearGroupItems}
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
            onConfirm={confirmRequestedAction}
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
            onFeedback={reportDisplayProblem}
            onCopyDisplay={copyDisplayItem}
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
