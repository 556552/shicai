import {
  BookOpen,
  Brain,
  CalendarDays,
  Check,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Clock3,
  Command as CommandIcon,
  Copy,
  Database,
  Download,
  FileText,
  History,
  ImagePlus,
  Layers,
  ListPlus,
  Lock,
  Maximize2,
  Pencil,
  Pin,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Save,
  Settings,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Undo2,
  Unlock,
  X,
} from 'lucide-react'
import {
  type ClipboardEvent,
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
  BROWSER_BACKUP_RESTORE_MAX_BYTES,
  BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES,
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
  createSeededRandom,
  formatResult,
  parseResultForFullscreen,
  type ExtendedOutputFormat,
  weightedPick,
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
import {
  ImagePreviewViewer,
  LoadMoreButton,
  LocalImagePreview,
  MediaResultGrid,
  ResultDisplayModeToggle,
  ResultDensityToggle,
  TextResultPreview,
} from './resultView'
import {
  AppShell,
  AppToolbar,
  ContentPane,
  InspectorPane,
  MobileTabBar,
  NativeButton,
  NativeEmptyState,
  NativeInspectorSection,
  NativeMenu,
  NativeSearchField,
  NativeSelectField,
  NativeTextArea,
  NativeTextField,
  Workspace
} from './ui/native'
import { useDialogA11y } from './modules/dialogA11y'
import {
  DISPLAY_PRESETS,
  displayCopyText,
  displayModeLabel,
  normalizeDisplayConfig,
  type DisplayItem,
  type MaterialGroupDisplayConfig,
  type ResultDisplayMode,
} from './displayEngine'
import type {
  ImageViewerState,
  MaterialAsset,
  MediaHistoryPayload,
  PreviewImage,
  ResultDensity,
  ResultPayloadMeta,
} from './resultTypes'
import {
  BrandTitle,
  BackgroundsInspector,
  buildAppCommandPaletteItems,
  COMPACT_RESULT_PAGE_SIZE,
  ConfirmDialog,
  CommandPalette,
  DEFAULT_DB_CONFIG,
  DEFAULT_TEMPLATE,
  DISPLAY_DIAGNOSTICS_KEY,
  DisplayConfigInspectorPanel,
  GenerationBasicsPanel,
  GenerationOptionsPanel,
  GenerationPresetPanel,
  type AutomationTaskConfig,
  type GlobalSearchResult,
  HISTORY_FAVORITES_KEY,
  HistoryInspector,
  HistoryPanel,
  IMPORT_CLEANUP_SCOPES,
  IMPORT_FILE_ACCEPT,
  ImportReportDialog,
  ImportPreviewDialog,
  ImportTaskPanel,
  ImportsInspector,
  MAX_COMPLEX_BATCH_BYTES,
  MAX_COMPLEX_MATERIAL_ITEMS,
  MAX_IMAGES_PER_MATERIAL,
  MAX_GENERATION_COUNT,
  MaterialsInspector,
  MaterialDetailDialog,
  MEDIA_RESULT_PAGE_SIZE,
  MEMORY_NOTICE_KEY,
  MEMORY_REVIEW_PAGE_SIZE,
  MemoryInspector,
  MemoryStudyDialog,
  MemoryTimelineDialog,
  MixedGroupsPanel,
  RandomFairnessAnalysisPanel,
  RandomPoolStatusPanel,
  RandomRulePanel,
  RandomSimulationPanel,
  RandomStatsPanel,
  SAMPLE_TEXT,
  SmartSeparatorPreviewDialog,
  SystemSettingsDialog,
  WorkspaceNavigation,
  WorkspaceSystemButton,
  appendStoredDisplayFeedback,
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
  imageFileExtension,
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
  materialAssetImageSrc,
  materialImagePayloads,
  materialListPreview,
  materialListTooltip,
  MaterialGroupPanel,
  MaterialLibraryDialog,
  materialEntriesFromMarkdown,
  materialPayloadFromItem,
  materialRandomCandidates,
  materialSourceLabel,
  materialSourceSearchText,
  materialTags,
  MaterialToolsPanel,
  materialTypeLabel,
  materialsTextForGroup,
  memoryReviewPreviewText,
  memoryReviewStateLabel,
  MemoryCurveCard,
  MemoryFuturePanel,
  MemoryLeechPanel,
  MemoryProgressPanel,
  MemoryReviewStatsPanel,
  MemorySettingsPanel,
  memorySourceName,
  MemorySummaryGrid,
  MemoryUpcomingPanel,
  BackgroundAssetDetailDialog,
  BackgroundLibraryPanel,
  DEFAULT_BACKGROUND_ASSET_SUMMARY,
  FullscreenDynamicBackground,
  backgroundAssetImageSrc,
  backgroundRenderProfileClassName,
  backgroundRenderProfileStyle,
  backgroundPaletteStyle,
  createBackgroundRenderProfile,
  listenBackgroundRenderEnvironmentChange,
  readBackgroundRenderEnvironment,
  resolveBackgroundRenderQuality,
  AmbientSurface,
  moveArrayItem,
  nextMemoryNotifyDateTime,
  normalizeImportedText,
  normalizeSmartSeparatorSettings,
  normalizeTagInput,
  normalizedWeight,
  openCapabilityFileName,
  optimizedImageUpload,
  parseTemplatesRulesJson,
  parseMaterialLines,
  previewImagesFromAssets,
  quoteTags,
  randomId,
  readSmartSeparatorSettings,
  readStoredBoolean,
  readStoredNumberSet,
  rememberMaterialDetail,
  resultPayloadFromSelections,
  buildGroupAmbientVisual,
  buildResultAmbientVisual,
  resolveAmbientImagePalette,
  smartSeparatorNotice,
  timeValue,
  uniqueTags,
  upsertImportSession,
  useAccessBackend,
  useAppBackend,
  useBackgroundBackend,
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
  useTagBackend,
  validateDisplayConfigDraft,
  validateMaterialImages,
  writeSmartSeparatorSettings,
  writeStoredBoolean,
  writeStoredNumberSet,
} from './modules'
import { useOfflineEditQueue } from './modules/useOfflineEditQueue'
import { liveRegionRole } from './modules/a11yStatus'

import type {
  AccessState,
  AppData,
  AppSettings,
  BackupData,
  BackgroundAsset,
  BackgroundAssetPage,
  BackgroundAssetPatch,
  BackgroundAssetSummary,
  BackgroundQueryPayload,
  ComplexMaterialDraft,
  ComplexSaveDraft,
  ConfirmAction,
  DataDiagnostics,
  DbConfig,
  GenerationHistory,
  GenerationPreset,
  GenerationRuleSnapshot,
  HistoryQueryPayload,
  HistoryResultDetail,
  HistorySortMode,
  ImportCleanupScope,
  ImportReportFilter,
  ImportSessionStatus,
  ImportTaskItem,
  ImportTaskSession,
  LastSave,
  MaterialDetail,
  MaterialDetailMode,
  MaterialDetailViewer,
  MaterialGroup,
  MaterialQueryPayload,
  MaterialInputMode,
  MaterialItem,
  MaterialItemMetaPatch,
  MaterialSortMode,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialVersionEntry,
  MaterialVersionSnapshot,
  MaterialWeightFilter,
  MediaConsistencyReport,
  MemoryRating,
  MemoryReview,
  MobileView,
  MutationResult,
  OperationJournalEntry,
  PwaInstallPromptEvent,
  QuoteClickResult,
  QuoteGroup,
  QuoteItem,
  RandomSimulationRow,
  RandomStatsRow,
  RecycleEntry,
  QuoteSortMode,
  QuoteStatusFilter,
  ResultSource,
  ServerOpsStatus,
  SmartSeparatorPreviewState,
  SmartSeparatorSettings,
  AutoTagRuleDraft,
  TagCenterQuery,
  UploadProgress,
  OpenCapabilitySettings,
  OpenExportFormat,
  OpenImportKind,
} from './modules'

type BrowserBackupImport = NonNullable<Awaited<ReturnType<typeof pickBinaryFileFromBrowser>>>
type StateUpdate<T> = T | ((current: T) => T)

function applyStateUpdate<T>(current: T, update: StateUpdate<T>) {
  return typeof update === 'function' ? (update as (current: T) => T)(current) : update
}

type MaterialDetailVersionState = {
  mode: MaterialDetailMode
  versions: MaterialVersionEntry[]
  selectedVersionId: number | null
  loading: boolean
  errorMessage: string
  restoringVersionId: number | null
}

type MaterialDetailVersionAction =
  | { type: 'reset' }
  | { type: 'setMode'; mode: MaterialDetailMode }
  | { type: 'loadStart' }
  | { type: 'loadSuccess'; versions: MaterialVersionEntry[] }
  | { type: 'loadError'; message: string }
  | { type: 'select'; versionId: number }
  | { type: 'restoreStart'; versionId: number }
  | { type: 'restoreEnd' }

const DEFAULT_MATERIAL_DETAIL_VERSION_STATE: MaterialDetailVersionState = {
  mode: 'preview',
  versions: [],
  selectedVersionId: null,
  loading: false,
  errorMessage: '',
  restoringVersionId: null,
}

// 中文注释：是什么：materialDetailVersionStateReducer 的函数实现；为什么：版本页签有多项关联状态，需要集中更新以守住 App 结构预算；用处：管理加载、选择和恢复状态；目的：避免分散 useState 造成维护成本上升。
function materialDetailVersionStateReducer(
  state: MaterialDetailVersionState,
  action: MaterialDetailVersionAction,
): MaterialDetailVersionState {
  if (action.type === 'reset') return DEFAULT_MATERIAL_DETAIL_VERSION_STATE
  if (action.type === 'setMode') return { ...state, mode: action.mode }
  if (action.type === 'loadStart') return { ...state, loading: true, errorMessage: '' }
  if (action.type === 'loadSuccess') {
    const selectedVersionId = state.selectedVersionId && action.versions.some((version) => version.id === state.selectedVersionId)
      ? state.selectedVersionId
      : action.versions[0]?.id ?? null
    return { ...state, versions: action.versions, selectedVersionId, loading: false, errorMessage: '' }
  }
  if (action.type === 'loadError') return { ...state, loading: false, errorMessage: action.message }
  if (action.type === 'select') return { ...state, selectedVersionId: action.versionId }
  if (action.type === 'restoreStart') return { ...state, restoringVersionId: action.versionId }
  if (action.type === 'restoreEnd') return { ...state, restoringVersionId: null }
  return state
}

// 中文注释：是什么：isJsonBackupFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isJsonBackupFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isJsonBackupFile(file: File) {
  const name = file.name.toLowerCase()
  if (name.endsWith('.zip')) return false
  return name.endsWith('.json') || file.type.includes('json') || file.type === 'text/plain'
}

// 中文注释：是什么：materialVersionRestoreText 的函数实现；为什么：恢复旧版本时需要复用复杂素材保存接口的文本规则；用处：把版本快照转换为可写回的正文；目的：避免图片素材把文件名误写成正文。
function materialVersionRestoreText(snapshot: MaterialVersionSnapshot) {
  if (snapshot.itemType === 'image' || snapshot.itemType === 'gallery') return ''
  return `${snapshot.value ?? ''}`
}

// 中文注释：是什么：validateBrowserBackupRestoreFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 validateBrowserBackupRestoreFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function validateBrowserBackupRestoreFiles(files: File[]) {
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const oversizedJson = files.find((file) =>
    isJsonBackupFile(file) && file.size > BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES,
  )
  if (oversizedJson) {
    throw new Error(
      `JSON 备份文件过大：${oversizedJson.name} ${formatFileSize(oversizedJson.size)}，浏览器 JSON 恢复上限 ${formatFileSize(BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES)}。请使用 ZIP 完整备份恢复。`,
    )
  }
}

// 中文注释：是什么：lazy 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 lazy 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
const DocumentImportDialog = lazy(() =>
  // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  import('./DocumentImportDialog').then((module) => ({ default: module.DocumentImportDialog })),
)

const IMPORT_REPORT_VIRTUAL_THRESHOLD = 350
const IMPORT_REPORT_ROW_HEIGHT = 92
const IMPORT_REPORT_OVERSCAN = 8
const MATERIAL_PAGE_SIZE = 120
const MATERIAL_LIBRARY_PAGE_SIZE = 80
const HISTORY_PAGE_SIZE = 80
const BACKGROUND_ASSET_PAGE_SIZE = 80
const RANDOM_SIMULATION_MAX_ITERATIONS = 5000
const RANDOM_SIMULATION_BATCH_SIZE = 100
const MATERIAL_VIRTUAL_THRESHOLD = 60
const HISTORY_VIRTUAL_THRESHOLD = 80
const MATERIAL_VIRTUAL_ROW_HEIGHT = 76
const HISTORY_VIRTUAL_ROW_HEIGHT = 190
const IMPORT_SESSION_POLL_MS = 5000
const IMPORT_SESSION_IDLE_POLL_MS = 30000
const IMPORT_SESSION_FAILURE_BACKOFF_MS = 30000
const FULLSCREEN_BACKGROUND_MOTION_KEY = 'random-token-studio-fullscreen-background-motion'
const WORKSPACE_MODULE_KEY = 'random-token-studio-workspace-module'
const MATERIAL_TYPE_OPTIONS: Array<{ value: MaterialItem['itemType']; label: string }> = [
  { value: 'text', label: '文本' },
  { value: 'image', label: '单图' },
  { value: 'gallery', label: '多图' },
  { value: 'mixed', label: '图文' },
]

type WorkspaceModule = 'generator' | 'history' | 'memory' | 'materials' | 'backgrounds' | 'imports'
type ResultDraftRow = {
  key: string
  selection: RandomSelection<MaterialItem>
  value: string
  locked: boolean
}
type RandomQuotaRule = {
  scope: 'group' | 'tag' | 'type'
  value: string | number
  count: number
  label: string
}
type PoolRiskState = {
  availableCount: number
  uniqueCount: number
  warnings: string[]
  errors: string[]
}
type AdvancedRandomState = {
  groupQuotas: Record<number, number>
  randomTagFilter: string
  randomTypeFilter: '' | MaterialItem['itemType']
  randomTagQuotaText: string
  randomTypeQuotaText: string
  recentHistoryExcludeCount: number
}
type ResultDraftState = {
  resultRows: ResultDraftRow[]
  resultEditMode: boolean
  resultSetName: string
  resultText: string
  resultCount: number
  resultDisplayFormat: ExtendedOutputFormat
  resultDisplayIncludeIndex: boolean
  resultMediaPayload: MediaHistoryPayload | null
  resultMediaAssets: MaterialAsset[]
  resultRuleSnapshot: GenerationRuleSnapshot | null
  resultMediaVisibleLimit: number
  resultSource: ResultSource | null
  resultDensity: ResultDensity
  resultDisplayMode: ResultDisplayMode
}
type ObjectStateAction<State extends object> = {
  key: keyof State
  value: StateUpdate<State[keyof State]>
}

const DEFAULT_ADVANCED_RANDOM_STATE: AdvancedRandomState = {
  groupQuotas: {},
  randomTagFilter: '',
  randomTypeFilter: '',
  randomTagQuotaText: '',
  randomTypeQuotaText: '',
  recentHistoryExcludeCount: 0,
}

const DEFAULT_RESULT_DRAFT_STATE: ResultDraftState = {
  resultRows: [],
  resultEditMode: false,
  resultSetName: '',
  resultText: '',
  resultCount: 0,
  resultDisplayFormat: 'lines',
  resultDisplayIncludeIndex: false,
  resultMediaPayload: null,
  resultMediaAssets: [],
  resultRuleSnapshot: null,
  resultMediaVisibleLimit: MEDIA_RESULT_PAGE_SIZE,
  resultSource: null,
  resultDensity: 'standard',
  resultDisplayMode: 'auto',
}

// 中文注释：是什么：objectStateReducer 的函数实现；为什么：同域页面状态字段较多，需要复用 setState 语义；用处：把对象字段更新集中到单个 reducer；目的：降低 App 顶层 useState 数量并减少重复 action。
function objectStateReducer<State extends object>(state: State, action: ObjectStateAction<State>): State {
  const currentValue = state[action.key]
  const nextValue = applyStateUpdate(currentValue, action.value as StateUpdate<typeof currentValue>)
  if (Object.is(currentValue, nextValue)) return state
  return { ...state, [action.key]: nextValue }
}

function updateObjectState<State extends object, Key extends keyof State>(
  dispatch: (action: ObjectStateAction<State>) => void,
  key: Key,
  value: StateUpdate<State[Key]>,
) {
  dispatch({ key, value: value as StateUpdate<State[keyof State]> })
}
const WORKSPACE_MODULES = new Set<WorkspaceModule>([
  'generator',
  'history',
  'memory',
  'materials',
  'backgrounds',
  'imports',
])

// 中文注释：是什么：readLocalStorageItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readLocalStorageItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function readLocalStorageItem(key: string) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

// 中文注释：是什么：yieldToMainThread 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 yieldToMainThread 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function yieldToMainThread() {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0))
}

// 中文注释：是什么：writeLocalStorageItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeLocalStorageItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writeLocalStorageItem(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 存储失败不应阻断当前页面操作。
  }
}

// 中文注释：是什么：readStoredWorkspaceModule 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readStoredWorkspaceModule 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function readStoredWorkspaceModule(): WorkspaceModule {
  if (typeof window === 'undefined') return 'materials'
  const stored = readLocalStorageItem(WORKSPACE_MODULE_KEY)
  return WORKSPACE_MODULES.has(stored as WorkspaceModule) ? (stored as WorkspaceModule) : 'materials'
}

// 中文注释：是什么：writeStoredWorkspaceModule 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeStoredWorkspaceModule 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writeStoredWorkspaceModule(module: WorkspaceModule) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(WORKSPACE_MODULE_KEY, module)
}

// 中文注释：是什么：mobileViewForWorkspace 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mobileViewForWorkspace 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mobileViewForWorkspace(module: WorkspaceModule): MobileView {
  return module
}

// 中文注释：是什么：materialQueryKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialQueryKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialQueryKey(query: MaterialQueryPayload) {
  return [
    query.groupId ?? '',
    query.searchTerm ?? '',
    query.statusFilter,
    query.typeFilter,
    query.weightFilter,
    query.tagFilter,
    query.sourceFilter ?? '',
    query.sortMode,
    query.limit,
    query.offset,
  ].join('|')
}

// 中文注释：是什么：defaultMaterialQueryKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 defaultMaterialQueryKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function defaultMaterialQueryKey(groupId: number | null) {
  return materialQueryKey({
    groupId,
    searchTerm: '',
    statusFilter: 'all',
    typeFilter: 'all',
    weightFilter: 'all',
    tagFilter: '',
    sourceFilter: '',
    sortMode: 'updated_desc',
    limit: MATERIAL_PAGE_SIZE,
    offset: 0,
  })
}

// 中文注释：是什么：historyQueryKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyQueryKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyQueryKey(query: HistoryQueryPayload) {
  return [
    query.selectedGroupId ?? '',
    query.groupFilter,
    query.searchTerm,
    query.date,
    query.beforeDate ?? '',
    query.favoriteOnly ? '1' : '0',
    query.sortMode,
    query.limit,
    query.offset,
  ].join('|')
}

// 中文注释：是什么：defaultHistoryQueryKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 defaultHistoryQueryKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function defaultHistoryQueryKey(groupId: number | null) {
  return historyQueryKey({
    groupId,
    selectedGroupId: groupId,
    groupFilter: 'current',
    searchTerm: '',
    date: '',
    favoriteOnly: false,
    sortMode: 'newest',
    limit: HISTORY_PAGE_SIZE,
    offset: 0,
  })
}

function normalizedFilterText(value: unknown) {
  return `${value ?? ''}`.trim().replace(/^#+/, '').toLowerCase()
}

function parseQuotaText(text: string, scope: 'tag' | 'type'): RandomQuotaRule[] {
  return text
    .split(/[\n,，;；]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map<RandomQuotaRule | null>((part) => {
      const [rawValue, rawCount] = part.split(/[=:：]/)
      const value = normalizedFilterText(rawValue)
      const count = Math.max(0, Math.floor(Number(rawCount) || 0))
      if (!value || !count) return null
      const typeLabel = MATERIAL_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? value
      return {
        scope,
        value,
        count,
        label: scope === 'tag' ? `#${value}` : typeLabel,
      } satisfies RandomQuotaRule
    })
    .filter((item): item is RandomQuotaRule => item !== null)
}

function positiveQuotaEntries(quotas: Record<number, number>) {
  return Object.entries(quotas)
    .map(([groupId, count]) => [Number(groupId), Math.max(0, Math.floor(Number(count) || 0))] as const)
    .filter(([groupId, count]) => Number.isFinite(groupId) && groupId > 0 && count > 0)
}

function resultDraftRowsFromSelections(selections: RandomSelection<MaterialItem>[], locked = false): ResultDraftRow[] {
  return selections.map((selection, index) => ({
    key: `${selection.id}:${selection.uniqueKey}:${index}:${Date.now()}`,
    selection,
    value: selection.value,
    locked,
  }))
}

function generatedResultName(sourceName: string, count: number) {
  const stamp = dateStamp().replaceAll('-', '').replaceAll(':', '').replace(/\s+/g, '-')
  return `${sourceName || '生成结果'}-${count}条-${stamp}`
}

// 中文注释：是什么：defaultBackgroundQuery 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 defaultBackgroundQuery 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function defaultBackgroundQuery(): BackgroundQueryPayload {
  return {
    searchTerm: '',
    statusFilter: 'all',
    motionFilter: 'all',
    sortMode: 'updated_desc',
    limit: BACKGROUND_ASSET_PAGE_SIZE,
    offset: 0,
  }
}

// 中文注释：是什么：shouldUseFullscreenBackgroundFallback 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 shouldUseFullscreenBackgroundFallback 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function shouldUseFullscreenBackgroundFallback() {
  if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return false
  return window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches
}

// 中文注释：是什么：readFullscreenBackgroundMotionPreference 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readFullscreenBackgroundMotionPreference 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function readFullscreenBackgroundMotionPreference() {
  if (typeof window === 'undefined') return true
  const stored = readLocalStorageItem(FULLSCREEN_BACKGROUND_MOTION_KEY)
  if (stored === 'true') return true
  if (stored === 'false') return false
  return true
}

// 中文注释：是什么：listenToFullscreenBackgroundFallbackChange 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 listenToFullscreenBackgroundFallbackChange 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function listenToFullscreenBackgroundFallbackChange(listener: () => void) {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return () => undefined
  const queries = [
    window.matchMedia('(prefers-reduced-motion: reduce)'),
    window.matchMedia('(forced-colors: active)'),
  ]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const cleanup = queries.map((query) => {
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', listener)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return () => query.removeEventListener('change', listener)
    }
    query.addListener(listener)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return () => query.removeListener(listener)
  })
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return () => cleanup.forEach((dispose) => dispose())
}

// 中文注释：是什么：useVirtualFixedWindow 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useVirtualFixedWindow 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
function useVirtualFixedWindow(total: number, threshold: number, rowHeight: number, overscan: number) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [range, setRange] = useState({ start: 0, end: total, before: 0, after: 0 })
  const enabled = total > threshold

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    const container = containerRef.current
    if (!container || !enabled) {
      setRange({ start: 0, end: total, before: 0, after: 0 })
      return
    }
    let frame = 0
    // 中文注释：是什么：update 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const update = () => {
      frame = 0
      const start = Math.max(0, Math.floor(container.scrollTop / rowHeight) - overscan)
      const visible = Math.ceil(container.clientHeight / rowHeight) + overscan * 2
      const end = Math.min(total, start + visible)
      const nextRange = {
        start,
        end,
        before: start * rowHeight,
        after: Math.max(0, (total - end) * rowHeight),
      }
      // 中文注释：是什么：setRange 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setRange 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setRange((current) => {
        if (
          current.start === nextRange.start &&
          current.end === nextRange.end &&
          current.before === nextRange.before &&
          current.after === nextRange.after
        ) {
          return current
        }
        return nextRange
      })
    }
    // 中文注释：是什么：scheduleUpdate 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scheduleUpdate 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const scheduleUpdate = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }
    scheduleUpdate()
    container.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [enabled, overscan, rowHeight, total])

  return { enabled, containerRef, ...range }
}

// 中文注释：是什么：App 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [dbConfig, setDbConfig] = useState<DbConfig>(DEFAULT_DB_CONFIG)
  const [opsStatus, setOpsStatus] = useState<ServerOpsStatus | null>(null)
  const [recycleBin, setRecycleBin] = useState<RecycleEntry[]>([])
  const [operationJournal, setOperationJournal] = useState<OperationJournalEntry[]>([])
  const [mediaConsistencyReport, setMediaConsistencyReport] = useState<MediaConsistencyReport | null>(null)
  const [dataDiagnostics, setDataDiagnostics] = useState<DataDiagnostics | null>(null)
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null)
  const [newGroupName, setNewGroupName] = useState('')
  const [renamingGroupId, setRenamingGroupId] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [groupDisplayConfigDraft, setGroupDisplayConfigDraft] = useState<{
    groupId: number
    config: MaterialGroupDisplayConfig
  } | null>(null)
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<MaterialGroup | null>(null)
  const [pendingBatchDeleteIds, setPendingBatchDeleteIds] = useState<number[]>([])
  const [pendingClearGroup, setPendingClearGroup] = useState<MaterialGroup | null>(null)
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)
  const [imageViewer, setImageViewer] = useState<ImageViewerState | null>(null)
  const [quoteManagerOpen, setQuoteManagerOpen] = useState(false)
  const [selectedQuoteGroupId, setSelectedQuoteGroupId] = useState<number | null>(null)
  const [newQuoteGroupName, setNewQuoteGroupName] = useState('')
  const [renamingQuoteGroupId, setRenamingQuoteGroupId] = useState<number | null>(null)
  const [renameQuoteGroupValue, setRenameQuoteGroupValue] = useState('')
  const [quoteInput, setQuoteInput] = useState('')
  const [quoteSearchTerm, setQuoteSearchTerm] = useState('')
  const [quoteStatusFilter, setQuoteStatusFilter] = useState<QuoteStatusFilter>('all')
  const [quoteTagFilter, setQuoteTagFilter] = useState('')
  const [quoteSortMode, setQuoteSortMode] = useState<QuoteSortMode>('updated_desc')
  const [currentQuoteId, setCurrentQuoteId] = useState<number | null>(null)
  const [quoteClickEffectKey, setQuoteClickEffectKey] = useState(0)
  const [editingQuoteId, setEditingQuoteId] = useState<number | null>(null)
  const [editingQuoteValue, setEditingQuoteValue] = useState('')
  const [editingQuoteWeight, setEditingQuoteWeight] = useState(1)
  const [materialInputMode, setMaterialInputMode] = useState<MaterialInputMode>('lines')
  const [bulkInput, setBulkInput] = useState(SAMPLE_TEXT)
  const [complexTitle, setComplexTitle] = useState('')
  const [complexText, setComplexText] = useState('')
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [smartSeparatorSettings, setSmartSeparatorSettings] = useState<SmartSeparatorSettings>(() => readSmartSeparatorSettings())
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [complexSeparator, setComplexSeparator] = useState(() => smartSeparatorSettings.separator)
  const [smartSeparatorPreview, setSmartSeparatorPreview] = useState<SmartSeparatorPreviewState | null>(null)
  const [complexImages, setComplexImages] = useState<File[]>([])
  const [complexDrafts, setComplexDrafts] = useState<ComplexMaterialDraft[]>([])
  const [documentImportOpen, setDocumentImportOpen] = useState(false)
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [expandedComplexDraftIds, setExpandedComplexDraftIds] = useState<Set<string>>(() => new Set())
  const [isDraggingImages, setIsDraggingImages] = useState(false)
  const [complexEditorItem, setComplexEditorItem] = useState<MaterialItem | null>(null)
  const [complexEditorAssets, setComplexEditorAssets] = useState<MaterialAsset[]>([])
  const [complexEditorNewImages, setComplexEditorNewImages] = useState<File[]>([])
  const [complexEditorTitle, setComplexEditorTitle] = useState('')
  const [complexEditorText, setComplexEditorText] = useState('')
  const [complexEditorEnabled, setComplexEditorEnabled] = useState(true)
  const [complexEditorWeight, setComplexEditorWeight] = useState(1)
  const [complexEditorLoading, setComplexEditorLoading] = useState(false)
  const [isDraggingEditorImages, setIsDraggingEditorImages] = useState(false)
  const [materialDetailViewer, setMaterialDetailViewer] = useState<MaterialDetailViewer | null>(null)
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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
  const [materialPageLoading, setMaterialPageLoading] = useState(false)
  const [materialReloadKey, setMaterialReloadKey] = useState(0)
  const [editingItemId, setEditingItemId] = useState<number | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [editingWeight, setEditingWeight] = useState(1)
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(() => new Set())
  const [moveTargetGroupId, setMoveTargetGroupId] = useState<number | null>(null)
  const [mergeTargetGroupId, setMergeTargetGroupId] = useState<number | null>(null)
  const [batchTagValue, setBatchTagValue] = useState('')
  const [batchReplaceFind, setBatchReplaceFind] = useState('')
  const [batchReplaceValue, setBatchReplaceValue] = useState('')
  const [batchWeightValue, setBatchWeightValue] = useState('1')
  const [moveNewGroupName, setMoveNewGroupName] = useState('')
  const [lastSave, setLastSave] = useState<LastSave | null>(null)
  const [generationCount, setGenerationCount] = useState(100)
  const [allowRepeat, setAllowRepeat] = useState(true)
  const [includeIndex, setIncludeIndex] = useState(false)
  const [autoDeduplicate, setAutoDeduplicate] = useState(true)
  const [outputFormat, setOutputFormat] = useState<ExtendedOutputFormat>('lines')
  const [outputTemplate, setOutputTemplate] = useState(DEFAULT_TEMPLATE)
  const [useMixedGroups, setUseMixedGroups] = useState(false)
  const [groupRatios, setGroupRatios] = useState<Record<number, number>>({})
  const [advancedRandomState, dispatchAdvancedRandomState] = useReducer(
    objectStateReducer<AdvancedRandomState>,
    DEFAULT_ADVANCED_RANDOM_STATE,
  )
  const groupQuotas = advancedRandomState.groupQuotas
  const randomTagFilter = advancedRandomState.randomTagFilter
  const randomTypeFilter = advancedRandomState.randomTypeFilter
  const randomTagQuotaText = advancedRandomState.randomTagQuotaText
  const randomTypeQuotaText = advancedRandomState.randomTypeQuotaText
  const recentHistoryExcludeCount = advancedRandomState.recentHistoryExcludeCount
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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
  const [dialogA11yRefreshKey, setDialogA11yRefreshKey] = useState(0)
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [lastGeneratedItemIds, setLastGeneratedItemIds] = useState<Set<number>>(() => new Set())
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [lastGeneratedUniqueKeys, setLastGeneratedUniqueKeys] = useState<Set<string>>(() => new Set())
  const [resultDraftState, dispatchResultDraftState] = useReducer(
    objectStateReducer<ResultDraftState>,
    DEFAULT_RESULT_DRAFT_STATE,
  )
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
  } = resultDraftState

  function setGroupQuotas(value: StateUpdate<AdvancedRandomState['groupQuotas']>) {
    updateObjectState(dispatchAdvancedRandomState, 'groupQuotas', value)
  }

  function setRandomTagFilter(value: StateUpdate<AdvancedRandomState['randomTagFilter']>) {
    updateObjectState(dispatchAdvancedRandomState, 'randomTagFilter', value)
  }

  function setRandomTypeFilter(value: StateUpdate<AdvancedRandomState['randomTypeFilter']>) {
    updateObjectState(dispatchAdvancedRandomState, 'randomTypeFilter', value)
  }

  function setRandomTagQuotaText(value: StateUpdate<AdvancedRandomState['randomTagQuotaText']>) {
    updateObjectState(dispatchAdvancedRandomState, 'randomTagQuotaText', value)
  }

  function setRandomTypeQuotaText(value: StateUpdate<AdvancedRandomState['randomTypeQuotaText']>) {
    updateObjectState(dispatchAdvancedRandomState, 'randomTypeQuotaText', value)
  }

  function setRecentHistoryExcludeCount(value: StateUpdate<AdvancedRandomState['recentHistoryExcludeCount']>) {
    updateObjectState(dispatchAdvancedRandomState, 'recentHistoryExcludeCount', value)
  }

  function setResultRows(value: StateUpdate<ResultDraftState['resultRows']>) {
    updateObjectState(dispatchResultDraftState, 'resultRows', value)
  }

  function setResultEditMode(value: StateUpdate<ResultDraftState['resultEditMode']>) {
    updateObjectState(dispatchResultDraftState, 'resultEditMode', value)
  }

  function setResultSetName(value: StateUpdate<ResultDraftState['resultSetName']>) {
    updateObjectState(dispatchResultDraftState, 'resultSetName', value)
  }

  function setResultText(value: StateUpdate<ResultDraftState['resultText']>) {
    updateObjectState(dispatchResultDraftState, 'resultText', value)
  }

  function setResultCount(value: StateUpdate<ResultDraftState['resultCount']>) {
    updateObjectState(dispatchResultDraftState, 'resultCount', value)
  }

  function setResultDisplayFormat(value: StateUpdate<ResultDraftState['resultDisplayFormat']>) {
    updateObjectState(dispatchResultDraftState, 'resultDisplayFormat', value)
  }

  function setResultDisplayIncludeIndex(value: StateUpdate<ResultDraftState['resultDisplayIncludeIndex']>) {
    updateObjectState(dispatchResultDraftState, 'resultDisplayIncludeIndex', value)
  }

  function setResultMediaPayload(value: StateUpdate<ResultDraftState['resultMediaPayload']>) {
    updateObjectState(dispatchResultDraftState, 'resultMediaPayload', value)
  }

  function setResultMediaAssets(value: StateUpdate<ResultDraftState['resultMediaAssets']>) {
    updateObjectState(dispatchResultDraftState, 'resultMediaAssets', value)
  }

  function setResultRuleSnapshot(value: StateUpdate<ResultDraftState['resultRuleSnapshot']>) {
    updateObjectState(dispatchResultDraftState, 'resultRuleSnapshot', value)
  }

  function setResultMediaVisibleLimit(value: StateUpdate<ResultDraftState['resultMediaVisibleLimit']>) {
    updateObjectState(dispatchResultDraftState, 'resultMediaVisibleLimit', value)
  }

  function setResultSource(value: StateUpdate<ResultDraftState['resultSource']>) {
    updateObjectState(dispatchResultDraftState, 'resultSource', value)
  }

  function setResultDensity(value: StateUpdate<ResultDraftState['resultDensity']>) {
    updateObjectState(dispatchResultDraftState, 'resultDensity', value)
  }

  function setResultDisplayMode(value: StateUpdate<ResultDraftState['resultDisplayMode']>) {
    updateObjectState(dispatchResultDraftState, 'resultDisplayMode', value)
  }
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [displayDiagnosticsVisible, setDisplayDiagnosticsVisible] = useState(() =>
    readStoredBoolean(DISPLAY_DIAGNOSTICS_KEY, false),
  )
  const [backgroundAssets, setBackgroundAssets] = useState<BackgroundAsset[]>([])
  const [backgroundPage, setBackgroundPage] = useState<Pick<BackgroundAssetPage, 'total' | 'limit' | 'offset' | 'hasMore'> | null>(null)
  const [backgroundSummary, setBackgroundSummary] = useState<BackgroundAssetSummary>(DEFAULT_BACKGROUND_ASSET_SUMMARY)
  const [backgroundQuery, setBackgroundQuery] = useState<BackgroundQueryPayload>(defaultBackgroundQuery)
  const [backgroundAssetsLoading, setBackgroundAssetsLoading] = useState(false)
  const [backgroundUploading, setBackgroundUploading] = useState(false)
  const [backgroundLibraryOpen, setBackgroundLibraryOpen] = useState(false)
  const [backgroundDetailAsset, setBackgroundDetailAsset] = useState<BackgroundAsset | null>(null)
  const [fullscreenBackground, setFullscreenBackground] = useState<BackgroundAsset | null>(null)
  const [fullscreenBackgroundMotionEnabled, setFullscreenBackgroundMotionEnabled] = useState(readFullscreenBackgroundMotionPreference)
  const [fullscreenBackgroundViewportFallback, setFullscreenBackgroundViewportFallback] = useState(shouldUseFullscreenBackgroundFallback)
  const [fullscreenBackgroundRenderEnvironment, setFullscreenBackgroundRenderEnvironment] = useState(readBackgroundRenderEnvironment)
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [expandedResultKeys, setExpandedResultKeys] = useState<Set<string>>(() => new Set())
  const [isResultFullscreen, setIsResultFullscreen] = useState(false)
  const [mysqlSettingsOpen, setMysqlSettingsOpen] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useReducer((open: boolean, next?: boolean) => next ?? !open, false)
  const [systemTagSearchTerm, setSystemTagSearchTerm] = useState('')
  const [openApiToken, setOpenApiToken] = useState(() => savedAccessToken())
  const [openCapabilitySettings, setOpenCapabilitySettings] = useState<OpenCapabilitySettings>(defaultOpenCapabilitySettings)
  const activeWorkspaceModuleRef = useRef<WorkspaceModule>(readStoredWorkspaceModule())
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [activeWorkspaceModule, setActiveWorkspaceModule] = useState<WorkspaceModule>(() => activeWorkspaceModuleRef.current)
  const [materialLibraryDialogOpen, setMaterialLibraryDialogOpen] = useState(false)
  const [visibleMaterialLibraryCount, setVisibleMaterialLibraryCount] = useState(MATERIAL_LIBRARY_PAGE_SIZE)
  const [historySearchTerm, setHistorySearchTerm] = useState('')
  const [historySearchQuery, setHistorySearchQuery] = useState('')
  const [historyGroupFilter, setHistoryGroupFilter] = useState('current')
  const [historyDateFilter, setHistoryDateFilter] = useState('')
  const [historyFavoriteOnly, setHistoryFavoriteOnly] = useState(false)
  const [historySortMode, setHistorySortMode] = useState<HistorySortMode>('newest')
  const [historyPageLoading, setHistoryPageLoading] = useState(false)
  const [historyReloadKey, setHistoryReloadKey] = useState(0)
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [favoriteHistoryIds, setFavoriteHistoryIds] = useState<Set<number>>(() =>
    readStoredNumberSet(HISTORY_FAVORITES_KEY),
  )
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  const [pwaPrompt, setPwaPrompt] = useState<PwaInstallPromptEvent | null>(null)
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreviewState | null>(null)
  const [importSessions, setImportSessions] = useState<ImportTaskSession[]>([])
  const [importTaskSearch, setImportTaskSearch] = useState('')
  const [importReportSession, setImportReportSession] = useState<ImportTaskSession | null>(null)
  const [importReportFilter, setImportReportFilter] = useState<ImportReportFilter>('all')
  const [importReportSearch, setImportReportSearch] = useState('')
  const [importCleanupScope, setImportCleanupScope] = useState<ImportCleanupScope>('finished')
  const [activeMemoryReview, setActiveMemoryReview] = useState<MemoryReview | null>(null)
  const [memoryReviewText, setMemoryReviewText] = useState('')
  const [memoryReviewDetail, setMemoryReviewDetail] = useState<HistoryResultDetail | null>(null)
  const [memoryAnswerVisible, setMemoryAnswerVisible] = useState(false)
  const [memoryStudyError, setMemoryStudyError] = useState('')
  const [memoryNoteDraft, setMemoryNoteDraft] = useState('')
  const [memoryReviewVisibleLimit, setMemoryReviewVisibleLimit] = useState(MEMORY_REVIEW_PAGE_SIZE)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const bulkTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexTextAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexImageInputRef = useRef<HTMLInputElement | null>(null)
  const complexEditorImageInputRef = useRef<HTMLInputElement | null>(null)
  const quoteInputRef = useRef<HTMLTextAreaElement | null>(null)
  const systemSettingsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const globalSearchInputRef = useRef<HTMLInputElement | null>(null)
  const loadedMaterialQueryKeyRef = useRef('')
  const loadedHistoryQueryKeyRef = useRef('')
  const saveCancelRequestedRef = useRef(false)
  const confirmDialogKeyboardRef = useRef({
    // 中文注释：是什么：confirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 confirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    confirm: () => {},
    // 中文注释：是什么：cancel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cancel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    cancel: () => {},
  })
  const complexDraftGroupRef = useRef<number | null>(null)
  const bulkInputGroupRef = useRef<number | null>(null)
  const bulkInputSnapshotRef = useRef(SAMPLE_TEXT)
  const applyHistoryDetailRef = useRef<(
    entry: GenerationHistory,
    detail: HistoryResultDetail,
    fullscreen?: boolean,
  ) => void>(applyHistoryDetail)
  const accessBackend = useAccessBackend()
  const appBackend = useAppBackend()
  const backgroundBackend = useBackgroundBackend()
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
  const tagBackend = useTagBackend()

  // 中文注释：是什么：updateActiveWorkspaceModule 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateActiveWorkspaceModule 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateActiveWorkspaceModule(module: WorkspaceModule) {
    activeWorkspaceModuleRef.current = module
    writeStoredWorkspaceModule(module)
    setActiveWorkspaceModule(module)
  }
  const autoLoadedHistoryGroupRef = useRef<number | null>(null)
  const currentImportSessionRef = useRef<ImportTaskSession | null>(null)
  const syncedCompletedImportRef = useRef<Set<string>>(new Set())
  const importSessionFailureRef = useRef({ count: 0, lastAt: 0 })
  const pickedBackgroundSeedRef = useRef('')
  const backgroundUploadInFlightRef = useRef(false)
  const materialDetailCacheRef = useRef(new Map<string, MaterialDetail>())
  const materialDetailTriggerRef = useRef<HTMLElement | null>(null)
  const materialDetailDialogRef = useRef<HTMLDivElement | null>(null)
  const documentImportTriggerRef = useRef<HTMLElement | null>(null)
  const browserMode = isBrowserRuntime()
  const browserAddress = typeof window === 'undefined' ? '' : window.location.origin
  applyHistoryDetailRef.current = applyHistoryDetail

  confirmDialogKeyboardRef.current = {
    // 中文注释：是什么：confirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 confirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    confirm: () => {
      if (confirmAction) void confirmRequestedAction()
      else if (pendingDeleteGroup) void confirmDeleteGroup()
      else if (pendingBatchDeleteIds.length) void confirmBatchDeleteItems()
      else if (pendingClearGroup) void confirmClearGroupItems()
    },
    // 中文注释：是什么：cancel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cancel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    cancel: () => {
      setPendingDeleteGroup(null)
      setPendingBatchDeleteIds([])
      setPendingClearGroup(null)
      setConfirmAction(null)
    },
  }

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const focusAfterStateUpdate = useCallback((element: HTMLElement | null) => {
    if (!element) return
    const windowScroll = { x: window.scrollX, y: window.scrollY }
    const scrollParents: Array<{ element: HTMLElement; left: number; top: number }> = []
    let parent = element.parentElement
    while (parent) {
      if (parent.scrollHeight > parent.clientHeight || parent.scrollWidth > parent.clientWidth) {
        scrollParents.push({
          element: parent,
          left: parent.scrollLeft,
          top: parent.scrollTop,
        })
      }
      parent = parent.parentElement
    }

    // 中文注释：是什么：requestAnimationFrame 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 requestAnimationFrame 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    window.requestAnimationFrame(() => {
      try {
        element.focus({ preventScroll: true })
      } catch {
        element.focus()
      }
      // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      scrollParents.forEach((snapshot) => {
        snapshot.element.scrollLeft = snapshot.left
        snapshot.element.scrollTop = snapshot.top
      })
      window.scrollTo(windowScroll.x, windowScroll.y)
    })
  }, [])

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const closeMysqlSettingsDialog = useCallback(() => {
    setMysqlSettingsOpen(false)
    focusAfterStateUpdate(systemSettingsTriggerRef.current)
  }, [focusAfterStateUpdate])

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const openDocumentImport = useCallback((event?: ReactMouseEvent<HTMLElement>) => {
    documentImportTriggerRef.current = event?.currentTarget ?? (document.activeElement as HTMLElement | null)
    setDocumentImportOpen(true)
  }, [])

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const closeDocumentImport = useCallback(() => {
    setDocumentImportOpen(false)
    focusAfterStateUpdate(documentImportTriggerRef.current)
  }, [focusAfterStateUpdate])

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const applyData = useCallback((next: AppData) => {
    const groupChanged = bulkInputGroupRef.current !== next.activeGroupId
    const pagedMaterials = Boolean(next.materialPage)
    const nextBulkInput = pagedMaterials ? bulkInputSnapshotRef.current : materialsTextForGroup(next.items, next.activeGroupId)
    bulkInputGroupRef.current = next.activeGroupId
    // 中文注释：是什么：setBulkInput 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setBulkInput 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setBulkInput((current) => {
      if (pagedMaterials) return current
      if (!groupChanged && current !== bulkInputSnapshotRef.current && current !== SAMPLE_TEXT) {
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
    setSelectedItemIds(new Set())
    setMoveTargetGroupId(null)
    setMergeTargetGroupId(null)
    setMoveNewGroupName('')
    // 中文注释：是什么：setGroupRatios 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setGroupRatios 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setGroupRatios((current) => {
      const nextRatios = { ...current }
      // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：setSelectedMixedGroupIds 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setSelectedMixedGroupIds 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setSelectedMixedGroupIds((current) => {
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const knownIds = new Set(next.groups.map((group) => group.id))
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const selected = new Set([...current].filter((id) => knownIds.has(id)))
      if (!current.size) {
        // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        next.groups.forEach((group) => selected.add(group.id))
      }
      return selected
    })
    // 中文注释：是什么：setSelectedQuoteGroupId 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setSelectedQuoteGroupId 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setSelectedQuoteGroupId((current) => {
      // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      if (current && next.quoteGroups.some((group) => group.id === current)) {
        return current
      }
      return next.quoteGroups[0]?.id ?? null
    })
    loadedMaterialQueryKeyRef.current = defaultMaterialQueryKey(next.activeGroupId)
    loadedHistoryQueryKeyRef.current = defaultHistoryQueryKey(next.activeGroupId)
    // 中文注释：是什么：setMaterialReloadKey 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setMaterialReloadKey 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setMaterialReloadKey((value) => value + 1)
    // 中文注释：是什么：setHistoryReloadKey 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setHistoryReloadKey 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setHistoryReloadKey((value) => value + 1)
  }, [])

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const loadDataForGroup = useCallback(async (groupId: number | null) => {
    try {
      const next = await appBackend.loadAppData(groupId)
      applyData(next)
      return true
    } catch (error) {
      setNotice(errorMessage(error))
      return false
    }
  }, [appBackend, applyData])
  const offlineEdits = useOfflineEditQueue({
    accessUnlocked: accessState === 'unlocked',
    browserMode,
    clearUploadProgress: () => setUploadProgress(null),
    isOnline,
    loadDataForGroup,
    materialBackend,
    quoteBackend,
    selectedGroupId,
    setBusy,
    setIsOnline,
    setNotice,
  })
  const offlineEditStats = offlineEdits.stats

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!browserMode) {
      return
    }

    let cancelled = false
    accessBackend.loadAccessStatus()
      // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .then((status) => {
        if (cancelled) return
        setAccessState(!status.required || status.authenticated ? 'unlocked' : 'locked')
      })
      // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .catch((error) => {
        if (cancelled) return
        clearAccessToken()
        setAccessState('locked')
        setNotice(errorMessage(error))
      })

    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      cancelled = true
    }
  }, [accessBackend, browserMode])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (accessState !== 'unlocked') return
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => {
      loadDataForGroup(null)
    }, 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [accessState, loadDataForGroup])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    activeWorkspaceModuleRef.current = activeWorkspaceModule
    writeStoredWorkspaceModule(activeWorkspaceModule)
  }, [activeWorkspaceModule])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => setMaterialSearchQuery(searchTerm), 250)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [searchTerm])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => setHistorySearchQuery(historySearchTerm), 250)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [historySearchTerm])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!browserMode) return

    // 中文注释：是什么：handleOnline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleOnline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const handleOnline = () => {
      setIsOnline(true)
      setNotice(offlineEditStats.pending ? '网络已恢复，正在同步离线队列' : '网络已恢复，正在刷新数据')
      void loadDataForGroup(selectedGroupId)
    }
    // 中文注释：是什么：handleOffline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleOffline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const handleOffline = () => {
      setIsOnline(false)
      setNotice('网络已断开，已进入离线浏览模式')
    }
    // 中文注释：是什么：handleBeforeInstallPrompt 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleBeforeInstallPrompt 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setPwaPrompt(event as PwaInstallPromptEvent)
    }
    // 中文注释：是什么：handleAppInstalled 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleAppInstalled 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const handleAppInstalled = () => {
      setPwaPrompt(null)
      setNotice('已安装到桌面')
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)

    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [browserMode, loadDataForGroup, offlineEditStats.pending, selectedGroupId])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：syncButtonLabels 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 syncButtonLabels 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const syncButtonLabels = (root: ParentNode = document) => {
      // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      root.querySelectorAll<HTMLButtonElement>('button[title]:not([aria-label])').forEach((button) => {
        const title = button.getAttribute('title')?.trim()
        if (title) button.setAttribute('aria-label', title)
      })
    }

    syncButtonLabels()
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    const observer = new MutationObserver((mutations) => {
      // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes') {
          const target = mutation.target
          if (target instanceof HTMLButtonElement) {
            const title = target.getAttribute('title')?.trim()
            if (title && !target.getAttribute('aria-label')) target.setAttribute('aria-label', title)
          }
          return
        }
        // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        mutation.addedNodes.forEach((node) => {
          if (node instanceof HTMLElement) syncButtonLabels(node)
        })
      })
    })

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['title'],
    })

    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => observer.disconnect()
  }, [])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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
  }, [selectedGroupId])

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const closeMaterialLibraryDialog = useCallback(() => {
    if (busy) return
    setMaterialLibraryDialogOpen(false)
    setSelectedItemIds(new Set())
    setEditingItemId(null)
    setEditingValue('')
    setEditingWeight(1)
    setRenamingGroupId(null)
    setRenameValue('')
    setMoveTargetGroupId(null)
    setBatchTagValue('')
    setMaterialInputMode('lines')
    setComplexTitle('')
    setComplexText('')
    setComplexImages([])
    setComplexDrafts([])
    setExpandedComplexDraftIds(new Set())
    setIsDraggingImages(false)
  }, [busy])

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const closeTopDialog = useCallback((root: HTMLElement) => {
    if (root.querySelector('.command-palette-dialog')) {
      setCommandPaletteOpen(false)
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
        // 中文注释：是什么：requestAnimationFrame 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 requestAnimationFrame 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      setQuoteManagerOpen(false)
      return
    }
    if (root.classList.contains('memory-study-overlay')) {
      setActiveMemoryReview(null)
      setMemoryReviewText('')
      setMemoryReviewDetail(null)
      setMemoryAnswerVisible(false)
      setMemoryStudyError('')
      setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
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
    if (confirmAction) {
      setConfirmAction(null)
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
  ])

  useDialogA11y({
    active: Boolean(
      activeMemoryReview ||
        commandPaletteOpen ||
        complexEditorItem ||
        confirmAction ||
        documentImportOpen ||
        imageViewer ||
        importPreview ||
        importReportSession ||
        backgroundDetailAsset ||
        backgroundLibraryOpen ||
        isResultFullscreen ||
        materialDetailViewer ||
        materialLibraryDialogOpen ||
        mysqlSettingsOpen ||
        memoryTimeline.length ||
        pendingBatchDeleteIds.length ||
        pendingClearGroup ||
        pendingDeleteGroup ||
        quoteManagerOpen ||
        smartSeparatorPreview,
    ),
    activeKey: [
      activeMemoryReview?.id ?? '',
      commandPaletteOpen,
      complexEditorItem?.id ?? '',
      confirmAction?.title ?? '',
      documentImportOpen,
      dialogA11yRefreshKey,
      imageViewer?.index ?? '',
      importPreview?.fileName ?? '',
      importReportSession?.id ?? '',
      backgroundDetailAsset?.id ?? '',
      backgroundLibraryOpen,
      isResultFullscreen,
      materialDetailViewer?.item.id ?? '',
      materialLibraryDialogOpen,
      mysqlSettingsOpen,
      memoryTimeline.length,
      pendingBatchDeleteIds.length,
      pendingClearGroup?.id ?? '',
      pendingDeleteGroup?.id ?? '',
      quoteManagerOpen,
      smartSeparatorPreview?.result.blockCount ?? '',
    ].join('|'),
    onEscape: closeTopDialog,
  })

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!documentImportOpen) return
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：setDialogA11yRefreshKey 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setDialogA11yRefreshKey 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => setDialogA11yRefreshKey((value) => value + 1), 80)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [documentImportOpen])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!data?.status.ok || selectedGroupId === null || data.activeGroupId !== selectedGroupId) return
    if (autoLoadedHistoryGroupRef.current === selectedGroupId) return

    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const latestHistory = data.history.find((entry) => entry.groupId === selectedGroupId)
    autoLoadedHistoryGroupRef.current = selectedGroupId
    if (!latestHistory) {
      let cancelled = false
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const timer = window.setTimeout(() => {
        if (cancelled) return
        setResultText('')
        setResultCount(0)
        setResultMediaPayload(null)
        setResultMediaAssets([])
        setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
        setResultSource(null)
      }, 0)
      // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
      return () => {
        cancelled = true
        window.clearTimeout(timer)
      }
    }

    let cancelled = false
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => {
      if (cancelled || document.visibilityState === 'hidden') return
      historyBackend.loadHistoryDetail(latestHistory.id)
        // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .then((detail) => {
          if (cancelled) return
          applyHistoryDetailRef.current(latestHistory, detail)
          setResultSource({
            historyId: latestHistory.id,
            label: `当前素材库上次历史：${historySourceName(latestHistory)} · ${latestHistory.createdAt}`,
          })
        })
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .catch(() => {
          if (!cancelled) autoLoadedHistoryGroupRef.current = null
        })
    }, 1000)

    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [data?.activeGroupId, data?.history, data?.status.ok, historyBackend, selectedGroupId])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    const summary = data?.memory.summary
    if (!summary?.shouldNotify || !summary.notificationDate || !summary.notificationText) return
    if (readLocalStorageItem(MEMORY_NOTICE_KEY) === summary.notificationDate) return
    writeLocalStorageItem(MEMORY_NOTICE_KEY, summary.notificationDate)
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => setNotice(summary.notificationText), 0)
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('蓍蔡复习提醒', { body: summary.notificationText })
    }
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [data?.memory.summary])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (accessState !== 'unlocked' || !data?.status.ok) return
    // 中文注释：是什么：setInterval 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setInterval 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setInterval(() => {
      loadDataForGroup(selectedGroupId)
    }, 60_000)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearInterval(timer)
  }, [accessState, data?.status.ok, loadDataForGroup, selectedGroupId])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!browserMode || accessState !== 'unlocked') return
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => {
      loadOpsStatusFromBrowser<ServerOpsStatus>()
        // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .catch(() => undefined)
    }, 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [accessState, browserMode, data?.status.ok, opsBackend])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    const hasConfirmDialog = Boolean(
      pendingDeleteGroup || pendingBatchDeleteIds.length || pendingClearGroup || confirmAction,
    )
    if (!hasConfirmDialog) return

    // 中文注释：是什么：handleConfirmKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleConfirmKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.removeEventListener('keydown', handleConfirmKeyDown)
  }, [
    busy,
    confirmAction,
    pendingBatchDeleteIds.length,
    pendingClearGroup,
    pendingDeleteGroup,
  ])

  // 中文注释：是什么：runAction 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runAction 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：cancelCurrentSave 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cancelCurrentSave 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function cancelCurrentSave() {
    saveCancelRequestedRef.current = true
    setNotice('正在取消保存，当前文件或批次处理完成后会停止')
  }

  // 中文注释：是什么：requestConfirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestConfirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestConfirm(action: ConfirmAction) {
    setConfirmAction(action)
  }

  // 中文注释：是什么：openImageViewer 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openImageViewer 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function openImageViewer(images: PreviewImage[], index: number) {
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const available = images.filter((image) => image.src)
    if (!available.length) return
    setImageViewer({
      images: available,
      index: Math.min(Math.max(0, index), available.length - 1),
    })
  }

  // 中文注释：是什么：confirmRequestedAction 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 confirmRequestedAction 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function confirmRequestedAction() {
    const action = confirmAction
    if (!action) return
    await action.onConfirm()
    setConfirmAction(null)
  }

  const selectedGroup = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    () => data?.groups.find((group) => group.id === selectedGroupId) ?? null,
    [data?.groups, selectedGroupId],
  )

  const activeGroupDisplayConfig = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => activeGroupDisplayConfig ? validateDisplayConfigDraft(activeGroupDisplayConfig) : [],
    [activeGroupDisplayConfig],
  )

  // 中文注释：是什么：updateGroupDisplayConfigDraft 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateGroupDisplayConfigDraft 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateGroupDisplayConfigDraft(
    updater: (config: MaterialGroupDisplayConfig) => MaterialGroupDisplayConfig,
  ) {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    setGroupDisplayConfigDraft({
      groupId: selectedGroup.id,
      config: editableDisplayConfig(updater(activeGroupDisplayConfig)),
    })
  }

  // 中文注释：是什么：applySelectedDisplayPreset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 applySelectedDisplayPreset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function applySelectedDisplayPreset() {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    const presetId = activeGroupDisplayConfig.presetId ?? 'default'
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const preset = DISPLAY_PRESETS.find((item) => item.id === presetId) ?? DISPLAY_PRESETS[0]
    setGroupDisplayConfigDraft({
      groupId: selectedGroup.id,
      config: editableDisplayConfig({
        ...preset.config,
        presetId,
      }),
    })
  }

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const groupDisplayConfigs = useMemo(() => {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const configs = new Map((data?.groups ?? []).map((group) => [group.id, normalizeDisplayConfig(group.displayConfig)]))
    if (selectedGroup && activeGroupDisplayConfig) {
      configs.set(selectedGroup.id, normalizeDisplayConfig(activeGroupDisplayConfig))
    }
    return configs
  }, [activeGroupDisplayConfig, data?.groups, selectedGroup])
  const materialDetailPayload = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => materialDetailViewer ? materialPayloadFromItem(materialDetailViewer.item, materialDetailViewer.assets) : null,
    [materialDetailViewer],
  )

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!materialDetailViewer) return
    // 中文注释：是什么：requestAnimationFrame 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 requestAnimationFrame 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const frame = window.requestAnimationFrame(() => {
      const dialog = materialDetailDialogRef.current
      const firstFocusable = dialog ? focusableElements(dialog)[0] : null
      const focusTarget = firstFocusable ?? dialog
      focusTarget?.focus()
    })
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.cancelAnimationFrame(frame)
  }, [materialDetailViewer])

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const materialQueryPayload = useMemo<MaterialQueryPayload>(() => ({
    groupId: selectedGroupId,
    searchTerm: materialSearchQuery,
    statusFilter: materialStatusFilter,
    typeFilter: materialTypeFilter,
    weightFilter: materialWeightFilter,
    tagFilter: materialTagFilter,
    sortMode: materialSortMode,
    limit: MATERIAL_PAGE_SIZE,
    offset: 0,
  }), [
    materialSortMode,
    materialStatusFilter,
    materialTagFilter,
    materialTypeFilter,
    materialWeightFilter,
    materialSearchQuery,
    selectedGroupId,
  ])

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const selectedHistory = useMemo(() => {
    if (data?.historyPage) return data.history
    const date = historyDateFilter.trim()
    const entries = data?.history ?? []
    return entries
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const currentItems = useMemo(() => {
    if (!data || selectedGroupId === null) return []
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return data.items.filter((item) => item.groupId === selectedGroupId)
  }, [data, selectedGroupId])

  const materialTagOptions = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => data?.tagStats?.length
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      ? uniqueTags(data.tagStats.filter((tag) => tag.materialCount > 0).map((tag) => tag.name))
      : uniqueTags(currentItems.flatMap(materialTags)),
    [currentItems, data?.tagStats],
  )

  const materialSourceOptions = useMemo(
    () => uniqueTags(currentItems.map(materialSourceLabel).filter(Boolean)),
    [currentItems],
  )

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const filteredItems = useMemo(() => {
    if (data?.materialPage) return currentItems
    const keyword = searchTerm.trim().toLowerCase()
    return currentItems
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((item) => {
        if (materialStatusFilter === 'enabled' && !item.enabled) return false
        if (materialStatusFilter === 'disabled' && item.enabled) return false
        if (!matchesMaterialType(item, materialTypeFilter)) return false
        if (!matchesWeight(item.weight, materialWeightFilter)) return false
        const tags = materialTags(item)
        if (materialTagFilter && !tags.includes(materialTagFilter)) return false
        if (!keyword) return true
        return (
          item.value.toLowerCase().includes(keyword) ||
          item.title?.toLowerCase().includes(keyword) ||
          materialSourceSearchText(item).toLowerCase().includes(keyword) ||
          materialTypeLabel(item).toLowerCase().includes(keyword) ||
          // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          tags.some((tag) => tag.includes(keyword.replace(/^#/, '')))
        )
      })
      // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    searchTerm,
  ])

  const materialVirtual = useVirtualFixedWindow(
    filteredItems.length,
    MATERIAL_VIRTUAL_THRESHOLD,
    MATERIAL_VIRTUAL_ROW_HEIGHT,
    IMPORT_REPORT_OVERSCAN,
  )
  const visibleMaterialItems = filteredItems.slice(materialVirtual.start, materialVirtual.end)

  const historyVirtual = useVirtualFixedWindow(
    selectedHistory.length,
    HISTORY_VIRTUAL_THRESHOLD,
    HISTORY_VIRTUAL_ROW_HEIGHT,
    IMPORT_REPORT_OVERSCAN,
  )
  const visibleHistoryItems = selectedHistory.slice(historyVirtual.start, historyVirtual.end)

  const enabledItems = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    () => currentItems.filter((item) => item.enabled),
    [currentItems],
  )

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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
    }
  }, [randomTagFilter, randomTypeFilter])
  const activeMixedGroupIds = useMemo(() => {
    if (!data) return []
    return data.groups
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((group) => selectedMixedGroupIds.has(group.id) && normalizedWeight(groupRatios[group.id] ?? 1) > 0)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((group) => group.id)
  }, [data, groupRatios, selectedMixedGroupIds])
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
    ]
  }, [activeMixedGroupIds, data?.groups, groupQuotas, randomTagQuotaText, randomTypeQuotaText, useMixedGroups])
  const randomQuotaTotal = randomQuotaRules.reduce((sum, rule) => sum + rule.count, 0)
  const randomQuotaSummary = randomQuotaRules.length
    ? `配额 ${randomQuotaRules.map((rule) => `${rule.label} ${rule.count}`).join('、')}`
    : ''
  const randomRuleForInspection = useMemo<RandomSelectionRule>(() => ({
    count: Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1)),
    allowRepeat,
    weightMode: useMixedGroups ? 'groupRatio' : randomWeightMode,
    groupRatios: useMixedGroups ? groupRatios : undefined,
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
    randomWeightMode,
    recentHistoryExcludeCount,
    useMixedGroups,
  ])
  const randomPoolRisk = useMemo<PoolRiskState>(() => {
    const warnings: string[] = []
    const errors: string[] = []
    const requestedCount = Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1))
    const serverReady = data?.status.ok ?? false
    if (requestedCount > MAX_GENERATION_COUNT) errors.push(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
    if (randomQuotaTotal > requestedCount) errors.push(`配额合计 ${randomQuotaTotal} 条，超过生成数量 ${requestedCount} 条`)
    if (recentHistoryExcludeCount > 0 && !serverReady) warnings.push('最近 N 次排除需要服务端历史，离线时只会排除本次会话结果')

    if (useMixedGroups) {
      const activeGroups = (data?.groups ?? []).filter((group) => activeMixedGroupIds.includes(group.id))
      const availableCount = activeGroups.reduce((sum, group) => sum + (group.enabledCount ?? 0), 0)
      if (!activeGroups.length) errors.push('请至少选择一个混合素材库')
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
        materialRandomCandidates(enabledItems),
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
    useMixedGroups,
  ])

  const availableUniqueValueCount = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () =>
      inspectRandomSelectionPool(
        {
          count: 1,
          allowRepeat: false,
          weightMode: useMixedGroups ? 'groupRatio' : randomWeightMode,
          groupRatios: useMixedGroups ? groupRatios : undefined,
          filters: randomBaseFilters,
          excludePrevious: excludePreviousResult || recentHistoryExcludeCount > 0,
          excludeScope: randomExcludeScope,
          fairness: randomFairnessRule,
        },
        materialRandomCandidates(enabledItems),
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
      randomWeightMode,
      recentHistoryExcludeCount,
      useMixedGroups,
    ],
  )
  const materialTotalCount = data?.materialPage?.total ?? selectedGroup?.itemCount ?? currentItems.length
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const materialLibraryGroups = useMemo(() => data?.groups ?? [], [data?.groups])
  const visibleMaterialLibraryGroups = materialLibraryGroups.slice(0, visibleMaterialLibraryCount)
  const hasMoreMaterialLibraries = visibleMaterialLibraryCount < materialLibraryGroups.length
  // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const libraryMaterialTotalCount = materialLibraryGroups.reduce((total, group) => total + group.itemCount, 0)
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const generationMaterialOptions = useMemo(() => {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const options = materialLibraryGroups.map((group) => ({
      value: String(group.id),
      label: group.name,
    }))
    return selectedGroupId === null
      ? [{ value: '', label: options.length ? '选择素材库' : '暂无素材库' }, ...options]
      : options.length
        ? options
        : [{ value: '', label: '暂无素材库' }]
  }, [materialLibraryGroups, selectedGroupId])
  const backgroundAssetTotalCount = backgroundSummary.total || backgroundPage?.total || backgroundAssets.length
  const enabledBackgroundAssetCount = backgroundSummary.enabledCount
  const backgroundAssetWeightTotal = backgroundSummary.totalWeight
  const materialLoadedCount = data?.materialPage ? currentItems.length : filteredItems.length
  const selectedGroupEnabledCount = selectedGroup?.enabledCount ?? enabledItems.length
  const canGenerateFromCurrentGroup = selectedGroupEnabledCount > 0

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => setVisibleMaterialLibraryCount(MATERIAL_LIBRARY_PAGE_SIZE), 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [materialLibraryGroups.length])

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const randomCandidateSummary = useMixedGroups
    ? `混合素材库 ${activeMixedGroupIds.length} 个`
    : data?.materialPage
      ? `可用素材 ${selectedGroupEnabledCount} 条，已载入 ${materialLoadedCount} 条`
      : `可用素材 ${enabledItems.length} 条，去重后 ${availableUniqueValueCount} 条`

  const selectedPreset = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    () => data?.presets.find((preset) => preset.id === selectedPresetId) ?? null,
    [data?.presets, selectedPresetId],
  )

  const selectedQuoteGroup = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    () => data?.quoteGroups.find((group) => group.id === selectedQuoteGroupId) ?? null,
    [data?.quoteGroups, selectedQuoteGroupId],
  )

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const quoteItemsForGroup = useMemo(() => {
    if (!data || selectedQuoteGroupId === null) return []
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return data.quoteItems.filter((item) => item.groupId === selectedQuoteGroupId)
  }, [data, selectedQuoteGroupId])

  const enabledQuoteItems = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    () => quoteItemsForGroup.filter((item) => item.enabled && item.value.trim()),
    [quoteItemsForGroup],
  )

  const quoteTagOptions = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => uniqueTags(quoteItemsForGroup.flatMap(quoteTags)),
    [quoteItemsForGroup],
  )

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const quoteWeightSummary = useMemo(() => {
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const enabled = quoteItemsForGroup.filter((item) => item.enabled)
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const totalWeight = enabled.reduce((sum, item) => sum + normalizedWeight(item.weight), 0)
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const pinnedCount = quoteItemsForGroup.filter((item) => item.pinned).length
    return { totalWeight, pinnedCount }
  }, [quoteItemsForGroup])

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const filteredQuoteItems = useMemo(() => {
    const keyword = quoteSearchTerm.trim().toLowerCase()
    return quoteItemsForGroup
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((item) => {
        if (quoteStatusFilter === 'enabled' && !item.enabled) return false
        if (quoteStatusFilter === 'disabled' && item.enabled) return false
        if (quoteStatusFilter === 'pinned' && !item.pinned) return false
        const tags = quoteTags(item)
        if (quoteTagFilter && !tags.includes(quoteTagFilter)) return false
        if (!keyword) return true
        // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        return item.value.toLowerCase().includes(keyword) || tags.some((tag) => tag.includes(keyword.replace(/^#/, '')))
      })
      // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .sort((left, right) => {
        if (quoteSortMode === 'created_desc') return timeValue(right.createdAt) - timeValue(left.createdAt)
        if (quoteSortMode === 'weight_desc') return normalizedWeight(right.weight) - normalizedWeight(left.weight)
        if (quoteSortMode === 'weight_asc') return normalizedWeight(left.weight) - normalizedWeight(right.weight)
        if (quoteSortMode === 'pinned_first') return Number(right.pinned) - Number(left.pinned)
        return timeValue(right.updatedAt) - timeValue(left.updatedAt)
      })
  }, [quoteItemsForGroup, quoteSearchTerm, quoteSortMode, quoteStatusFilter, quoteTagFilter])

  const currentQuote = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    () => data?.quoteItems.find((item) => item.id === currentQuoteId) ?? null,
    [currentQuoteId, data?.quoteItems],
  )

  const fallbackResultItems = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => parseResultForFullscreen(resultText, resultDisplayFormat, resultDisplayIncludeIndex),
    [resultText, resultDisplayFormat, resultDisplayIncludeIndex],
  )
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const complexTextSummary = useMemo(() => formatTextStats(complexText), [complexText])
  const complexEditorTextSummary = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => formatTextStats(complexEditorText),
    [complexEditorText],
  )

  const memorySummary = data?.memory.summary
  const maxMemoryDayCount = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    () => Math.max(1, ...(data?.memory.dayCounts.map((day) => day.count) ?? [0])),
    [data?.memory.dayCounts],
  )
  const maxMemoryReviewDayCount = useMemo(
    () => Math.max(1, ...(data?.memory.reviewDayCounts.map((day) => day.count) ?? [0])),
    [data?.memory.reviewDayCounts],
  )
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const fallbackMemoryReviewItems = useMemo(() => {
    if (!activeMemoryReview || !memoryAnswerVisible) return []
    return parseResultForFullscreen(
      memoryReviewText,
      activeMemoryReview.outputFormat,
      activeMemoryReview.includeIndex,
    )
  }, [activeMemoryReview, memoryAnswerVisible, memoryReviewText])
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const leechReviews = useMemo(() => {
    const reviews = [...(data?.memory.dueReviews ?? []), ...(data?.memory.upcomingReviews ?? [])]
    const uniqueReviews = new Map<number, MemoryReview>()
    // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    reviews.forEach((review) => {
      if (review.lapseCount >= 5) uniqueReviews.set(review.planId, review)
    })
    return [...uniqueReviews.values()].sort(
      // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      (left, right) => right.lapseCount - left.lapseCount || timeValue(left.effectiveDueAt) - timeValue(right.effectiveDueAt),
    )
  }, [data?.memory.dueReviews, data?.memory.upcomingReviews])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!enabledQuoteItems.length) {
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const timer = window.setTimeout(() => setCurrentQuoteId(null), 0)
      // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
      return () => window.clearTimeout(timer)
    }
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    if (currentQuoteId && enabledQuoteItems.some((item) => item.id === currentQuoteId)) {
      return
    }
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const pinnedQuote = enabledQuoteItems.find((item) => item.pinned)
    const nextQuoteId = (pinnedQuote ?? weightedPick(enabledQuoteItems)).id
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => setCurrentQuoteId(nextQuoteId), 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [currentQuoteId, enabledQuoteItems])

  const statusOk = data?.status.ok ?? false
  const statusMessage = data?.status.message ?? '正在读取配置'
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
      setUseMixedGroups,
    },
    runAction,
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
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const filteredImportSessions = importSessions.filter((session) => importTaskSearchMatches(session, importTaskSearch))
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const runningImportSessions = filteredImportSessions.filter((session) =>
    activeImportStatuses.includes(session.status),
  )
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const recentImportSessions = filteredImportSessions.filter((session) => !activeImportStatuses.includes(session.status))
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => importReportSession?.items
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((item) => importReportFilterMatches(item, importReportFilter))
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((item) => importReportSearchMatches(item, importReportSearch)) ?? [],
    [importReportFilter, importReportSearch, importReportSession],
  )
  const importReportVirtual = useVirtualFixedWindow(
    importReportItems.length,
    IMPORT_REPORT_VIRTUAL_THRESHOLD,
    IMPORT_REPORT_ROW_HEIGHT,
    IMPORT_REPORT_OVERSCAN,
  )
  const visibleImportReportItems = importReportItems.slice(importReportVirtual.start, importReportVirtual.end)
  const importReportCounts = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => importItemStatusCounts(importReportSession?.items ?? []),
    [importReportSession],
  )
  const importReportOcrQuality = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => importSessionOcrQuality(importReportSession?.items ?? []),
    [importReportSession],
  )

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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
      setImportSessions(sessions)
      // 中文注释：是什么：setImportReportSession 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImportReportSession 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setImportReportSession((current) =>
        // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        current ? sessions.find((session) => session.id === current.id) ?? null : null,
      )
    } catch (error) {
      importSessionFailureRef.current = {
        count: failures.count + 1,
        lastAt: Date.now(),
      }
      if (!options.silent || failures.count === 0) setNotice(errorMessage(error))
    }
  }, [importBackend, importTaskSearch, statusOk])

  // 中文注释：是什么：rollbackImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rollbackImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function rollbackImportSession(session: ImportTaskSession) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await importBackend.rollbackImportSession(session.id)
      applyData(result.data)
      setNotice(result.message)
      await refreshImportSessions()
    })
  }

  // 中文注释：是什么：resumeImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resumeImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function resumeImportSession(session: ImportTaskSession) {
    if (!session.targetGroupId) {
      setNotice('导入任务缺少目标素材库，无法继续')
      return
    }
    await enqueueImportSession(session)
  }

  // 中文注释：是什么：enqueueImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 enqueueImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function enqueueImportSession(session: ImportTaskSession, priority = session.priority ?? 0) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const updated = await importBackend.enqueueImportSession(session.id, priority)
      // 中文注释：是什么：setImportReportSession 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImportReportSession 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setImportReportSession((current) => (current?.id === updated.id ? importSessionWithFallbackItems(updated, current) : current))
      setNotice('导入任务已加入后台队列')
      await refreshImportSessions()
    })
  }

  // 中文注释：是什么：updateImportSessionPriority 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateImportSessionPriority 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function updateImportSessionPriority(session: ImportTaskSession, priority: number) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const updated = await importBackend.updateImportSessionPriority(session.id, priority)
      // 中文注释：是什么：setImportSessions 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImportSessions 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setImportSessions((current) => upsertImportSession(current, updated))
      // 中文注释：是什么：setImportReportSession 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImportReportSession 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setImportReportSession((current) => (current?.id === updated.id ? importSessionWithFallbackItems(updated, current) : current))
      setNotice(`导入任务优先级已设为${importPriorityLabel(priority)}`)
    })
  }

  // 中文注释：是什么：pauseImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pauseImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function pauseImportSession(session: ImportTaskSession) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      await importBackend.pauseImportSession(session.id)
      setNotice('导入任务已暂停')
      await refreshImportSessions()
    })
  }

  // 中文注释：是什么：cancelImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cancelImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function cancelImportSession(session: ImportTaskSession) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      await importBackend.cancelImportSession(session.id)
      setNotice('导入任务已取消，已保存内容可撤回，未保存项仍保留记录')
      await refreshImportSessions()
    })
  }

  // 中文注释：是什么：retryFailedImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retryFailedImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function retryFailedImportSession(session: ImportTaskSession) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      await importBackend.retryFailedImportItems(session.id)
      setNotice('失败项已重新加入后台队列')
      await refreshImportSessions()
    })
  }

  // 中文注释：是什么：retryImportItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retryImportItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function retryImportItem(session: ImportTaskSession, item: ImportTaskItem) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const updated = await importBackend.retryImportItem(session.id, item.id)
      // 中文注释：是什么：setImportReportSession 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImportReportSession 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setImportReportSession((current) => importSessionWithFallbackItems(updated, current))
      setNotice('该失败项已重新加入后台队列')
      await refreshImportSessions()
    })
  }

  // 中文注释：是什么：cleanupImportSessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanupImportSessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function cleanupImportSessions() {
    const config = IMPORT_CLEANUP_SCOPES[importCleanupScope]
    requestConfirm({
      eyebrow: '清理导入任务',
      title: config.label,
      description: '会隐藏匹配的导入任务记录，并清理对应暂存文件；已导入素材不会被删除。',
      confirmText: '确认清理',
      danger: importCleanupScope !== 'finished',
      // 中文注释：是什么：onConfirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onConfirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      onConfirm: async () => {
        // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：exportImportSessionReport 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 exportImportSessionReport 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!statusOk) {
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const timer = window.setTimeout(() => setImportSessions([]), 0)
      // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
      return () => window.clearTimeout(timer)
    }
    const delay = importSessionPollingNeeded ? 0 : 800
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => void refreshImportSessions({ silent: true }), delay)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [importSessionPollingNeeded, refreshImportSessions, statusOk])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!statusOk || !importSessionPollingNeeded) return
    const interval = hasLiveImportSession ? IMPORT_SESSION_POLL_MS : IMPORT_SESSION_IDLE_POLL_MS
    // 中文注释：是什么：setInterval 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setInterval 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setInterval(() => void refreshImportSessions({ silent: true }), interval)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearInterval(timer)
  }, [hasLiveImportSession, importSessionPollingNeeded, refreshImportSessions, statusOk])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!statusOk) return
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const completedWithSavedItems = importSessions.filter((session) =>
      session.status === 'completed' && session.savedCount > 0,
    )
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const hasNewCompletedImport = completedWithSavedItems.some((session) => {
      const syncKey = `${session.id}:${session.savedCount}:${session.completedAt ?? session.updatedAt}`
      if (syncedCompletedImportRef.current.has(syncKey)) return false
      syncedCompletedImportRef.current.add(syncKey)
      return true
    })
    if (hasNewCompletedImport) {
      void (async () => {
        await loadDataForGroup(selectedGroupId)
        if (automationCenter.isEnabled('post_import_rules')) {
          await automationCenter.runNow('post_import_rules')
        }
      })()
    }
  }, [automationCenter, importSessions, loadDataForGroup, selectedGroupId, statusOk])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!statusOk || selectedGroupId === null) return
    const queryKey = materialQueryKey(materialQueryPayload)
    if (data?.activeGroupId === selectedGroupId && data.materialPage && loadedMaterialQueryKeyRef.current === queryKey) {
      return
    }
    let cancelled = false
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setMaterialPageLoading(true)
      materialBackend.loadMaterialPage(materialQueryPayload)
        // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .then((page) => {
          if (cancelled) return
          loadedMaterialQueryKeyRef.current = queryKey
          // 中文注释：是什么：setData 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setData 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          setData((current) => {
            if (!current || current.activeGroupId !== selectedGroupId) return current
            return {
              ...current,
              items: [
                // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .catch((error) => {
          if (!cancelled) setNotice(errorMessage(error))
        })
        // 中文注释：是什么：finally 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 finally 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .finally(() => {
          if (!cancelled) setMaterialPageLoading(false)
        })
    }, 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [data?.activeGroupId, data?.materialPage, materialBackend, materialQueryPayload, materialReloadKey, selectedGroupId, statusOk])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!statusOk || activeWorkspaceModule !== 'history') return
    const queryKey = historyQueryKey(historyQueryPayload)
    if (data?.historyPage && loadedHistoryQueryKeyRef.current === queryKey) {
      return
    }
    let cancelled = false
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setHistoryPageLoading(true)
      const request = historyBackend.loadHistoryPage(historyQueryPayload)
      request
        // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .then((history) => {
          if (cancelled) return
          loadedHistoryQueryKeyRef.current = queryKey
          // 中文注释：是什么：setData 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setData 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .catch((error) => {
          if (!cancelled) setNotice(errorMessage(error))
        })
        // 中文注释：是什么：finally 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 finally 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .finally(() => {
          if (!cancelled) setHistoryPageLoading(false)
        })
    }, 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [activeWorkspaceModule, data?.historyPage, historyBackend, historyQueryPayload, historyReloadKey, statusOk])

  // 中文注释：是什么：loadMoreMaterials 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMoreMaterials 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadMoreMaterials() {
    if (!data?.materialPage || !data.materialPage.hasMore || selectedGroupId === null) return
    const nextOffset = currentItems.length
    setMaterialPageLoading(true)
    try {
      const page = await materialBackend.loadMaterialPage({ ...materialQueryPayload, offset: nextOffset })
      // 中文注释：是什么：setData 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setData 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setData((current) => {
        if (!current || current.activeGroupId !== selectedGroupId) return current
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const existing = current.items.filter((item) => item.groupId === selectedGroupId)
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const seen = new Set(existing.map((item) => item.id))
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const merged = [...existing, ...page.items.filter((item) => !seen.has(item.id))]
        return {
          ...current,
          items: [
            // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：loadMoreHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMoreHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadMoreHistory() {
    if (!data?.historyPage || !data.historyPage.hasMore) return
    const nextOffset = data.history.length
    setHistoryPageLoading(true)
    try {
      const page = await historyBackend.loadHistoryPage({ ...historyQueryPayload, offset: nextOffset })
      // 中文注释：是什么：setData 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setData 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setData((current) => {
        if (!current) return current
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const seen = new Set(current.history.map((entry) => entry.id))
        return {
          ...current,
          // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => buildGroupAmbientVisual(selectedGroup, {
      itemCount: materialTotalCount,
      enabledCount: selectedGroupEnabledCount,
    }),
    [materialTotalCount, selectedGroup, selectedGroupEnabledCount],
  )
  const baseResultAmbientVisual = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => buildResultAmbientVisual({
      groupName: selectedGroup?.name,
      resultText,
      resultCount,
      payload: resultMediaPayload,
      assets: resultMediaAssets,
      sourceLabel: resultSource?.label,
    }),
    [
      resultCount,
      resultMediaAssets,
      resultMediaPayload,
      resultSource?.label,
      resultText,
      selectedGroup?.name,
    ],
  )
  const activeResultAmbientVisual = baseResultAmbientVisual
  const activeAmbientVisual = resultText ? activeResultAmbientVisual : groupAmbientVisual
  const fullscreenBackgroundMotionActive =
    isResultFullscreen && fullscreenBackgroundMotionEnabled && !fullscreenBackgroundViewportFallback && !backgroundLibraryOpen
  const fullscreenBackgroundRenderProfile = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => createBackgroundRenderProfile(fullscreenBackground?.palette, fullscreenBackgroundRenderEnvironment),
    [fullscreenBackground?.palette, fullscreenBackgroundRenderEnvironment],
  )
  const fullscreenBackgroundClassName = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => `result-fullscreen ${backgroundRenderProfileClassName(fullscreenBackgroundRenderProfile)}`,
    [fullscreenBackgroundRenderProfile],
  )
  const fullscreenBackgroundStyle = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => ({
      ...backgroundPaletteStyle(fullscreenBackground?.palette),
      ...backgroundRenderProfileStyle(fullscreenBackgroundRenderProfile),
    }),
    [fullscreenBackground?.palette, fullscreenBackgroundRenderProfile],
  )
  const fullscreenBackgroundQuality = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => resolveBackgroundRenderQuality(fullscreenBackgroundRenderEnvironment, fullscreenBackgroundMotionActive),
    [fullscreenBackgroundMotionActive, fullscreenBackgroundRenderEnvironment],
  )

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：update 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const update = () => setFullscreenBackgroundRenderEnvironment(readBackgroundRenderEnvironment())
    update()
    return listenBackgroundRenderEnvironmentChange(update)
  }, [])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return
    // 中文注释：是什么：update 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const update = () => setFullscreenBackgroundViewportFallback(shouldUseFullscreenBackgroundFallback())
    update()
    return listenToFullscreenBackgroundFallbackChange(update)
  }, [])

  const fullscreenBackgroundSeed = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => [
      'fullscreen-background',
      resultSource?.historyId ?? '',
      resultMediaPayload?.meta?.seed ?? '',
      resultMediaPayload?.meta?.poolHash ?? '',
      resultCount,
      resultText.slice(0, 800),
    ].join(':'),
    [resultCount, resultMediaPayload?.meta?.poolHash, resultMediaPayload?.meta?.seed, resultSource?.historyId, resultText],
  )

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (statusOk) return
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => {
      setBackgroundAssets([])
      setBackgroundPage(null)
      setBackgroundSummary(DEFAULT_BACKGROUND_ASSET_SUMMARY)
      setFullscreenBackground(null)
      pickedBackgroundSeedRef.current = ''
    }, 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [statusOk])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!statusOk) return
    if (activeWorkspaceModule !== 'backgrounds' && !backgroundLibraryOpen) return
    void loadBackgroundAssets(true, { offset: 0, query: backgroundQuery })
    // 这里显式传入 query，避免分页状态更新后因函数依赖变化重复拉取。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspaceModule, backgroundLibraryOpen, backgroundQuery, statusOk])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!isResultFullscreen || !statusOk || !resultText) return
    if (fullscreenBackground) return
    if (pickedBackgroundSeedRef.current === fullscreenBackgroundSeed) return
    pickedBackgroundSeedRef.current = fullscreenBackgroundSeed
    void pickFullscreenBackground()
    // pickFullscreenBackground 会合并当前背景状态，加入依赖会在状态落库后重复随机。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreenBackground, fullscreenBackgroundSeed, isResultFullscreen, resultText, statusOk])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!isResultFullscreen && activeWorkspaceModule !== 'backgrounds' && backgroundLibraryOpen) {
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const timer = window.setTimeout(() => setBackgroundLibraryOpen(false), 0)
      // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [activeWorkspaceModule, backgroundLibraryOpen, isResultFullscreen])

  // 中文注释：是什么：loadMoreResults 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMoreResults 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function loadMoreResults() {
    // 中文注释：是什么：setResultMediaVisibleLimit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setResultMediaVisibleLimit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setResultMediaVisibleLimit((current) =>
      Math.min(resultDisplayTotal, current + resultPageSize),
    )
  }

  // 中文注释：是什么：mergeBackgroundAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeBackgroundAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function mergeBackgroundAsset(asset: BackgroundAsset) {
    // 中文注释：是什么：setBackgroundAssets 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setBackgroundAssets 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setBackgroundAssets((current) => {
      // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const existing = current.find((item) => item.id === asset.id)
      if (!existing) return [asset, ...current]
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return current.map((item) => (item.id === asset.id ? asset : item))
    })
    // 中文注释：是什么：setFullscreenBackground 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setFullscreenBackground 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setFullscreenBackground((current) => (current?.id === asset.id ? asset : current))
    // 中文注释：是什么：setBackgroundDetailAsset 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setBackgroundDetailAsset 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setBackgroundDetailAsset((current) => (current?.id === asset.id ? asset : current))
  }

  // 中文注释：是什么：loadBackgroundAssets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadBackgroundAssets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadBackgroundAssets(
    quiet = false,
    options: { append?: boolean; offset?: number; query?: BackgroundQueryPayload } = {},
  ) {
    if (!statusOk) return
    const query = options.query ?? backgroundQuery
    const offset = options.offset ?? (options.append ? backgroundAssets.length : 0)
    setBackgroundAssetsLoading(true)
    try {
      const page = await backgroundBackend.listBackgroundAssets({
        ...query,
        limit: BACKGROUND_ASSET_PAGE_SIZE,
        offset,
      })
      // 中文注释：是什么：setBackgroundAssets 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setBackgroundAssets 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setBackgroundAssets((current) => {
        if (!options.append) return page.items
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const existingIds = new Set(current.map((asset) => asset.id))
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        return [...current, ...page.items.filter((asset) => !existingIds.has(asset.id))]
      })
      setBackgroundPage({
        total: page.total,
        limit: page.limit,
        offset: page.offset,
        hasMore: page.hasMore,
      })
      setBackgroundSummary(page.summary ?? DEFAULT_BACKGROUND_ASSET_SUMMARY)
      // 中文注释：是什么：setFullscreenBackground 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setFullscreenBackground 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setFullscreenBackground((current) => {
        if (!current) return current
        // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        return page.items.find((asset) => asset.id === current.id) ?? current
      })
      // 中文注释：是什么：setBackgroundDetailAsset 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setBackgroundDetailAsset 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setBackgroundDetailAsset((current) => {
        if (!current) return current
        // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        return page.items.find((asset) => asset.id === current.id) ?? current
      })
    } catch (error) {
      if (!quiet) setNotice(errorMessage(error))
    } finally {
      setBackgroundAssetsLoading(false)
    }
  }

  // 中文注释：是什么：updateBackgroundQuery 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateBackgroundQuery 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateBackgroundQuery(patch: Partial<BackgroundQueryPayload>) {
    // 中文注释：是什么：setBackgroundQuery 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setBackgroundQuery 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setBackgroundQuery((current) => ({
      ...current,
      ...patch,
      limit: BACKGROUND_ASSET_PAGE_SIZE,
      offset: 0,
    }))
  }

  // 中文注释：是什么：loadMoreBackgroundAssets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMoreBackgroundAssets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function loadMoreBackgroundAssets() {
    if (!backgroundPage?.hasMore || backgroundAssetsLoading) return
    void loadBackgroundAssets(false, { append: true, offset: backgroundAssets.length })
  }

  // 中文注释：是什么：pickFullscreenBackground 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickFullscreenBackground 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function pickFullscreenBackground(forceRandom = false) {
    if (!statusOk) return
    try {
      const asset = await backgroundBackend.pickBackgroundAsset(
        forceRandom ? `${fullscreenBackgroundSeed}:${randomId()}` : fullscreenBackgroundSeed,
        fullscreenBackground?.id ?? null,
      )
      setFullscreenBackground(asset)
      if (asset) mergeBackgroundAsset(asset)
    } catch (error) {
      setNotice(errorMessage(error))
      setFullscreenBackground(null)
    }
  }

  // 中文注释：是什么：uploadBackgroundFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 uploadBackgroundFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function uploadBackgroundFiles(files: File[]) {
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const imageFiles = files.filter((file) => file.type.startsWith('image/'))
    if (!imageFiles.length || backgroundUploadInFlightRef.current) return
    // State updates are asynchronous; the ref closes the gap between duplicate
    // native paste events before the disabled uploading state reaches the dialog.
    backgroundUploadInFlightRef.current = true
    setBackgroundUploading(true)
    try {
      const uploaded: BackgroundAsset[] = []
      for (const file of imageFiles) {
        const image = await optimizedImageUpload(file)
        const paletteSource = image.thumbnailDataBase64 || image.dataBase64
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const palette = await resolveAmbientImagePalette(paletteSource).catch(() => null)
        const asset = await backgroundBackend.uploadBackgroundAsset({
          title: file.name.replace(/\.[^.]+$/, ''),
          image,
          palette,
          motionPreset: 'soft',
        })
        uploaded.push(asset)
        mergeBackgroundAsset(asset)
      }
      if (!fullscreenBackground && uploaded[0]) setFullscreenBackground(uploaded[0])
      await loadBackgroundAssets(true, { offset: 0 })
      setNotice(`已导入背景图 ${uploaded.length} 张`)
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      backgroundUploadInFlightRef.current = false
      setBackgroundUploading(false)
    }
  }

  // 中文注释：是什么：updateBackgroundAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateBackgroundAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function updateBackgroundAsset(asset: BackgroundAsset, patch: BackgroundAssetPatch) {
    try {
      const updated = await backgroundBackend.updateBackgroundAsset(asset.id, patch)
      mergeBackgroundAsset(updated)
      void loadBackgroundAssets(true, { offset: 0 })
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  // 中文注释：是什么：deleteBackgroundAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteBackgroundAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function deleteBackgroundAsset(asset: BackgroundAsset) {
    try {
      const result = await backgroundBackend.deleteBackgroundAsset(asset.id)
      // 中文注释：是什么：setBackgroundAssets 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setBackgroundAssets 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setBackgroundAssets((current) => current.filter((item) => item.id !== asset.id))
      // 中文注释：是什么：setFullscreenBackground 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setFullscreenBackground 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setFullscreenBackground((current) => (current?.id === asset.id ? null : current))
      // 中文注释：是什么：setBackgroundDetailAsset 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setBackgroundDetailAsset 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setBackgroundDetailAsset((current) => (current?.id === asset.id ? null : current))
      void loadBackgroundAssets(true, { offset: 0 })
      setNotice(result.message)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  // 中文注释：是什么：refreshBackgroundAssetsAfterRestore 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 refreshBackgroundAssetsAfterRestore 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function refreshBackgroundAssetsAfterRestore() {
    setBackgroundAssets([])
    setBackgroundPage(null)
    setBackgroundSummary(DEFAULT_BACKGROUND_ASSET_SUMMARY)
    setFullscreenBackground(null)
    setBackgroundDetailAsset(null)
    await loadBackgroundAssets(true, { offset: 0, query: backgroundQuery })
  }

  // 中文注释：是什么：clearResultMedia 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearResultMedia 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function clearResultMedia() {
    setResultMediaPayload(null)
    setResultMediaAssets([])
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
  }

  // 中文注释：是什么：toggleResultExpanded 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggleResultExpanded 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function toggleResultExpanded(key: string, display?: DisplayItem) {
    const expanding = !expandedResultKeys.has(key)
    if (expanding && display) void recordDisplayObservation('expand', display)
    // 中文注释：是什么：setExpandedResultKeys 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setExpandedResultKeys 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：toggleMaterialDetailExpanded 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggleMaterialDetailExpanded 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function toggleMaterialDetailExpanded(key: string) {
    // 中文注释：是什么：setMaterialDetailExpandedKeys 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setMaterialDetailExpandedKeys 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：applyHistoryDetail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 applyHistoryDetail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function applyHistoryDetail(entry: GenerationHistory, detail: HistoryResultDetail, fullscreen = false) {
    const historyUniqueKeys = detail.payload?.sequence
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    if (fullscreen) setIsResultFullscreen(true)
  }

  // 中文注释：是什么：refreshData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 refreshData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function refreshData() {
    const workspaceModule = activeWorkspaceModuleRef.current
    const currentMobileView = mobileView
    const backgroundLibraryWasOpen = backgroundLibraryOpen
    const loaded = await loadDataForGroup(selectedGroupId)
    if (!loaded) return
    updateActiveWorkspaceModule(workspaceModule)
    setMobileView(currentMobileView)
    setBackgroundLibraryOpen(backgroundLibraryWasOpen)
  }

  // 中文注释：是什么：initializeDb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 initializeDb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function initializeDb() {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const next = await appBackend.initializeDatabase(dbConfig)
      applyData(next)
      setNotice('MySQL 已准备好')
    })
  }

  // 中文注释：是什么：testDb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 testDb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function testDb() {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const status = await appBackend.testConnection(dbConfig)
      setNotice(status.message)
    })
  }

  // 中文注释：是什么：refreshOpsStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 refreshOpsStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function refreshOpsStatus() {
    if (!browserMode) {
      setNotice('桌面模式不需要服务器运维状态')
      return
    }
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const status = await loadOpsStatusFromBrowser<ServerOpsStatus>()
      setOpsStatus(status)
      await loadGovernanceData()
      setNotice(status.ok ? '服务器状态正常' : '服务器状态需要检查')
    })
  }

  // 中文注释：是什么：loadGovernanceData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadGovernanceData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadGovernanceData() {
    if (!browserMode || !statusOk) return
    const [recycleEntries, operations] = await Promise.all([
      opsBackend.loadRecycleBin(160),
      opsBackend.loadOperationJournal(100),
    ])
    setRecycleBin(recycleEntries)
    setOperationJournal(operations)
  }

  // 中文注释：是什么：refreshGovernanceData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 refreshGovernanceData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function refreshGovernanceData() {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  async function applyAutoTagRules() {
    return runAction(async () => {
      const result = await tagBackend.applyAutoTagRules(selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function copyOpenCapabilityText(value: string) {
    if (!value || value === '<API_TOKEN>') {
      setNotice('请先签发 API token')
      return
    }
    copyTextWithTemporaryTextarea(value)
    setNotice('已复制到剪贴板')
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
      setNotice('请先初始化数据库')
      return
    }
    await runAction(async () => {
      let content = ''
      if (format === 'obsidian') content = exportObsidianMarkdown(data)
      else if (format === 'notion') content = exportNotionCsv(data)
      else if (format === 'anki') content = exportAnkiTsv(data)
      else content = exportTemplatesRulesJson(templateCenter.templates, await tagBackend.listAutoTagRules())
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

  // 中文注释：是什么：restoreRecycleEntry 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreRecycleEntry 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function restoreRecycleEntry(entry: RecycleEntry) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await opsBackend.restoreRecycleEntry(entry.targetType, entry.targetId, selectedGroupId)
      applyData(result.data)
      await loadGovernanceData()
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：undoOperationEntry 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undoOperationEntry 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function undoOperationEntry(entry: OperationJournalEntry) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await opsBackend.undoOperation(entry.id, selectedGroupId)
      applyData(result.data)
      await loadGovernanceData()
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：runMediaConsistencyCheck 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runMediaConsistencyCheck 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function runMediaConsistencyCheck() {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const report = await opsBackend.runMediaConsistencyCheck()
      setMediaConsistencyReport(report)
      const status = await loadOpsStatusFromBrowser<ServerOpsStatus>()
      setOpsStatus(status)
      setNotice(`媒体巡检完成：缺失 ${report.missingCount}，孤儿 ${report.orphanCount}`)
    })
  }

  async function runDataDiagnostics() {
    if (!browserMode) {
      setNotice('数据体检当前用于浏览器服务器模式')
      return
    }
    await runAction(async () => {
      const report = await opsBackend.loadDataDiagnostics(60)
      setDataDiagnostics(report)
      setNotice(`数据体检完成：${report.quality.score} 分，重复组 ${report.duplicates.totalGroups}`)
    })
  }

  async function exportDiagnosticBundle() {
    if (!browserMode) {
      setNotice('诊断包当前用于浏览器服务器模式')
      return
    }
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

  // 中文注释：是什么：persistSettings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 persistSettings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
      const next = await appBackend.saveAppSettings(nextSettings)
      applyData(next)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  // 中文注释：是什么：updateResultDisplayMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateResultDisplayMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateResultDisplayMode(mode: ResultDisplayMode) {
    setResultDisplayMode(mode)
    void persistSettings({ resultDisplayMode: mode })
  }

  // 中文注释：是什么：updateResultDensity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateResultDensity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateResultDensity(density: ResultDensity) {
    setResultDensity(density)
    void persistSettings({ resultDensity: density })
  }

  // 中文注释：是什么：updateDisplayDiagnosticsVisible 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateDisplayDiagnosticsVisible 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateDisplayDiagnosticsVisible(visible: boolean) {
    setDisplayDiagnosticsVisible(visible)
    writeStoredBoolean(DISPLAY_DIAGNOSTICS_KEY, visible)
  }

  // 中文注释：是什么：updateFullscreenBackgroundMotion 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateFullscreenBackgroundMotion 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateFullscreenBackgroundMotion(enabled: boolean) {
    setFullscreenBackgroundMotionEnabled(enabled)
    if (typeof window !== 'undefined') {
      writeLocalStorageItem(FULLSCREEN_BACKGROUND_MOTION_KEY, enabled ? 'true' : 'false')
    }
  }

  // 中文注释：是什么：copyDisplayItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 copyDisplayItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function copyDisplayItem(display: DisplayItem) {
    await copyResult(displayCopyText(display, activeResultDisplayConfig))
    void recordDisplayObservation('copy', display)
  }

  // 中文注释：是什么：reportDisplayProblem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 reportDisplayProblem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function reportDisplayProblem(display: DisplayItem) {
    await recordDisplayObservation('feedback', display)
    setNotice('已记录这条展示问题，后续会用于优化算法')
  }

  // 中文注释：是什么：recordDisplayObservation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recordDisplayObservation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：selectGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 selectGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function selectGroup(groupId: number) {
    if (groupId === selectedGroupId) return true
    if (!data?.status.ok || busy) return false
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return runAction(async () => {
      const settings: AppSettings = {
        ...data.settings,
        autoDeduplicate,
        defaultAllowRepeat: allowRepeat,
        defaultOutputFormat: outputFormat,
        includeIndex,
        defaultGroupId: groupId,
      }
      const next = await appBackend.saveAppSettings(settings)
      applyData(next)
    })
  }

  // 中文注释：是什么：selectGenerationGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 selectGenerationGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function selectGenerationGroup(groupValue: string) {
    const groupId = Number(groupValue)
    if (!Number.isFinite(groupId) || groupId <= 0) return
    await selectGroup(groupId)
  }

  // 中文注释：是什么：openImportTargetGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openImportTargetGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：createGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function createGroup() {
    if (!newGroupName.trim()) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.createGroup(newGroupName)
      setNewGroupName('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：renameGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 renameGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function renameGroup() {
    if (renamingGroupId === null || !renameValue.trim()) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.renameGroup(renamingGroupId, renameValue)
      setRenamingGroupId(null)
      setRenameValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：saveGroupDisplayConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveGroupDisplayConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function saveGroupDisplayConfig() {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const displayConfig = editableDisplayConfig(activeGroupDisplayConfig)
      const result = await materialBackend.saveGroupDisplayConfig(selectedGroup.id, displayConfig)
      setGroupDisplayConfigDraft(null)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：confirmDeleteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 confirmDeleteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function confirmDeleteGroup() {
    if (!pendingDeleteGroup) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    requestConfirm({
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
    requestConfirm({
      eyebrow: '合并素材库',
      title: `${selectedGroup.name} -> ${target?.name ?? mergeTargetGroupId}`,
      description: '合并会把当前素材库的素材移动到目标素材库，并归档当前素材库。',
      confirmText: '确认合并',
      danger: true,
      onConfirm: mergeSelectedGroup,
    })
  }

  // 中文注释：是什么：addMaterials 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addMaterials 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const previousItemIds = new Set(currentItems.map((item) => item.id))
    const activeGroupId = selectedGroupId

    await offlineEdits.runQueueableSave(async () => {
      const result = await materialBackend.addItems(activeGroupId, valuesToSave.join('\n'), true)
      const insertedItems = result.data.items.filter(
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        (item) => item.groupId === activeGroupId && !previousItemIds.has(item.id),
      )
      if (insertedItems.length) {
        setLastSave({
          groupId: activeGroupId,
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          itemIds: insertedItems.map((item) => item.id),
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          values: insertedItems.map((item) => item.value),
        })
      }
      bulkInputSnapshotRef.current = bulkInput
      applyData(result.data)
      setNotice(formatSaveNotice(insertedItems.length || valuesToSave.length, duplicateValues))
      focusAfterStateUpdate(bulkTextareaRef.current)
    }, () => {
      offlineEdits.enqueue({
        target: 'material',
        groupId: activeGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
      }, valuesToSave.length, duplicateValues)
      focusAfterStateUpdate(bulkTextareaRef.current)
    })
  }

  // 中文注释：是什么：addComplexImages 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addComplexImages 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function addComplexImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setNotice(warning)

    // 中文注释：是什么：setComplexImages 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexImages 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexImages((current) => {
      const next = [...current]
      const existing = new Set(
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：clipboardImageFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clipboardImageFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function clipboardImageFiles(event: ClipboardEvent, prefix: string) {
    const files: File[] = []
    const seen = new Set<string>()
    // 中文注释：是什么：appendFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appendFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const appendFile = (file: File | null, index: number) => {
      if (!file || !file.type.startsWith('image/')) return
      const key = `${file.name}:${file.type}:${file.size}:${file.lastModified}`
      if (seen.has(key)) return
      seen.add(key)
      const fileName = file.name || `${prefix}-${dateStamp()}-${index + 1}${imageFileExtension(file.type)}`
      files.push(new File([file], fileName, { type: file.type, lastModified: Date.now() }))
    }
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const clipboardFiles = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'))
    if (clipboardFiles.length) {
      clipboardFiles.forEach(appendFile)
    } else {
      // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      Array.from(event.clipboardData?.items ?? []).forEach((item, index) => {
        if (item.kind === 'file' && item.type.startsWith('image/')) appendFile(item.getAsFile(), index)
      })
    }
    return files
  }

  // 中文注释：是什么：handleComplexPaste 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleComplexPaste 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function handleComplexPaste(event: ClipboardEvent) {
    const files = clipboardImageFiles(event, 'pasted-image')
    if (!files.length) return
    event.preventDefault()
    addComplexImages(files)
    setNotice(`已粘贴 ${files.length} 张图片`)
  }

  // 中文注释：是什么：closeComplexMaterialEditor 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 closeComplexMaterialEditor 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function closeComplexMaterialEditor() {
    setComplexEditorItem(null)
    setComplexEditorAssets([])
    setComplexEditorNewImages([])
    setComplexEditorTitle('')
    setComplexEditorText('')
    setComplexEditorEnabled(true)
    setComplexEditorWeight(1)
    setComplexEditorLoading(false)
    setIsDraggingEditorImages(false)
  }

  // 中文注释：是什么：closeMaterialDetailViewer 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 closeMaterialDetailViewer 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function closeMaterialDetailViewer(restoreFocus = true) {
    const trigger = materialDetailTriggerRef.current
    setMaterialDetailViewer(null)
    setMaterialDetailExpandedKeys(new Set())
    resetMaterialDetailVersionState()
    materialDetailTriggerRef.current = null
    if (restoreFocus && trigger?.isConnected) {
      // 中文注释：是什么：requestAnimationFrame 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 requestAnimationFrame 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      window.requestAnimationFrame(() => focusAfterStateUpdate(trigger))
    }
  }

  // 中文注释：是什么：openMaterialDetailViewer 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openMaterialDetailViewer 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
      // 中文注释：是什么：setMaterialDetailViewer 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setMaterialDetailViewer 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setMaterialDetailViewer((current) =>
        current?.item.id === item.id ? { ...detail, loading: false, errorMessage: undefined } : current,
      )
    } catch (error) {
      const message = errorMessage(error)
      // 中文注释：是什么：setMaterialDetailViewer 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setMaterialDetailViewer 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setMaterialDetailViewer((current) =>
        current?.item.id === item.id ? { ...current, loading: false, errorMessage: message } : current,
      )
    }
  }

  // 中文注释：是什么：retryMaterialDetailViewer 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retryMaterialDetailViewer 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function retryMaterialDetailViewer() {
    const item = materialDetailViewer?.item
    if (!item) return
    void openMaterialDetailViewer(item, materialDetailTriggerRef.current)
  }

  // 中文注释：是什么：loadMaterialDetailVersions 的函数实现；为什么：版本页签按需读取，避免打开详情时额外请求；用处：加载当前素材的 data_versions 时间线；目的：让版本入口保持轻量且可刷新。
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

  // 中文注释：是什么：changeMaterialDetailMode 的函数实现；为什么：页签切换需要触发一次版本懒加载；用处：集中处理详情预览和版本视图切换；目的：避免组件内部直接依赖后端读取逻辑。
  function changeMaterialDetailMode(mode: MaterialDetailMode) {
    dispatchMaterialDetailVersion({ type: 'setMode', mode })
    if (mode === 'versions' && materialDetailViewer && !materialDetailVersions.length && !materialDetailVersionsLoading) {
      void loadMaterialDetailVersions(materialDetailViewer.item.id)
    }
  }

  // 中文注释：是什么：materialVersionRestoreDisabledReason 的函数实现；为什么：恢复旧版本前必须确认快照和当前素材仍可安全写回；用处：生成禁用原因和用户提示；目的：防止图片资产缺失时产生无效素材。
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

  // 中文注释：是什么：restoreMaterialVersion 的函数实现；为什么：恢复版本本质上是把变更前快照重新保存为当前素材；用处：复用已有文本和复杂素材更新链路；目的：让恢复操作也自动留下新的版本记录。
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
        const restoreText = materialVersionRestoreText(snapshot)
        const restoreAssets = snapshot.assets ?? []
        const shouldUseComplexUpdate =
          isComplexMaterial(materialDetailViewer?.item ?? snapshot) ||
          isComplexMaterial(snapshot) ||
          restoreAssets.length > 0
        const result = shouldUseComplexUpdate
          ? await materialBackend.updateComplexItem({
              id: snapshot.id,
              title: snapshot.title ?? '',
              text: restoreText,
              enabled: snapshot.enabled,
              weight: normalizedWeight(snapshot.weight),
              keepAssetIds: restoreAssets.map((asset) => asset.id),
              newImages: [],
              autoDeduplicate: false,
            })
          : await materialBackend.updateItem(
              snapshot.id,
              snapshot.value,
              snapshot.enabled,
              normalizedWeight(snapshot.weight),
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

  // 中文注释：是什么：editMaterialFromDetail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 editMaterialFromDetail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function editMaterialFromDetail() {
    const item = materialDetailViewer?.item
    if (!item) return
    closeMaterialDetailViewer(false)
    beginMaterialEdit(item)
  }

  // 中文注释：是什么：beginMaterialEdit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 beginMaterialEdit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function beginMaterialEdit(item: MaterialItem) {
    if (isComplexMaterial(item)) {
      void openComplexMaterialEditor(item)
      return
    }
    setEditingItemId(item.id)
    setEditingValue(item.value)
    setEditingWeight(normalizedWeight(item.weight))
  }

  // 中文注释：是什么：handleMaterialDetailKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleMaterialDetailKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：openComplexMaterialEditor 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openComplexMaterialEditor 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function openComplexMaterialEditor(item: MaterialItem) {
    setComplexEditorItem(item)
    setComplexEditorAssets([])
    setComplexEditorNewImages([])
    setComplexEditorTitle(item.title ?? '')
    setComplexEditorText(item.itemType === 'text' ? item.value : '')
    setComplexEditorEnabled(item.enabled)
    setComplexEditorWeight(normalizedWeight(item.weight))
    setComplexEditorLoading(true)
    try {
      const detail = await materialBackend.getMaterialDetail(item.id)
      setComplexEditorItem(detail.item)
      setComplexEditorAssets(detail.assets)
      setComplexEditorTitle(detail.item.title ?? '')
      setComplexEditorText(detail.item.itemType === 'image' || detail.item.itemType === 'gallery' ? '' : detail.item.value)
      setComplexEditorEnabled(detail.item.enabled)
      setComplexEditorWeight(normalizedWeight(detail.item.weight))
    } catch (error) {
      closeComplexMaterialEditor()
      setNotice(errorMessage(error))
    } finally {
      setComplexEditorLoading(false)
    }
  }

  // 中文注释：是什么：addComplexEditorImages 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addComplexEditorImages 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function addComplexEditorImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setNotice(warning)
    // 中文注释：是什么：setComplexEditorNewImages 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexEditorNewImages 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexEditorNewImages((current) => {
      const available = Math.max(0, MAX_IMAGES_PER_MATERIAL - complexEditorAssets.length)
      const next = [...current]
      const existing = new Set(
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：moveComplexEditorAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 moveComplexEditorAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function moveComplexEditorAsset(index: number, direction: -1 | 1) {
    // 中文注释：是什么：setComplexEditorAssets 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexEditorAssets 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexEditorAssets((current) => moveArrayItem(current, index, index + direction))
  }

  // 中文注释：是什么：moveComplexEditorNewImage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 moveComplexEditorNewImage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function moveComplexEditorNewImage(index: number, direction: -1 | 1) {
    // 中文注释：是什么：setComplexEditorNewImages 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexEditorNewImages 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexEditorNewImages((current) => moveArrayItem(current, index, index + direction))
  }

  // 中文注释：是什么：handleComplexEditorPaste 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleComplexEditorPaste 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function handleComplexEditorPaste(event: ClipboardEvent) {
    const files = clipboardImageFiles(event, 'pasted-edit-image')
    if (!files.length) return
    event.preventDefault()
    addComplexEditorImages(files)
    setNotice(`已粘贴 ${files.length} 张图片`)
  }

  // 中文注释：是什么：saveComplexMaterialEditor 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveComplexMaterialEditor 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function saveComplexMaterialEditor() {
    if (!complexEditorItem) return
    if (!complexEditorText.trim() && !complexEditorAssets.length && !complexEditorNewImages.length) {
      setNotice('素材必须包含文本或图片')
      return
    }

    const itemId = complexEditorItem.id
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      // 中文注释：是什么：materialImagePayloads 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 materialImagePayloads 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const newImages = await materialImagePayloads(complexEditorNewImages, (done, total, label) =>
        setUploadProgress({ done, total, label }),
      )
      const result = await materialBackend.updateComplexItem({
        id: itemId,
        title: complexEditorTitle,
        text: complexEditorText,
        enabled: complexEditorEnabled,
        weight: normalizedWeight(complexEditorWeight),
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        keepAssetIds: complexEditorAssets.map((asset) => asset.id),
        newImages,
        autoDeduplicate,
      })
      closeComplexMaterialEditor()
      applyData(result.data)
      setNotice(result.message)
      setUploadProgress(null)
    })
  }

  // 中文注释：是什么：addCurrentComplexDraft 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addCurrentComplexDraft 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

    // 中文注释：是什么：setComplexDrafts 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexDrafts 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：smartSeparateComplexText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 smartSeparateComplexText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：updateSmartSeparatorPreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateSmartSeparatorPreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateSmartSeparatorPreview(partial: Partial<SmartSeparatorSettings>) {
    // 中文注释：是什么：setSmartSeparatorPreview 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setSmartSeparatorPreview 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setSmartSeparatorPreview((current) => {
      if (!current) return current
      const settings = normalizeSmartSeparatorSettings({ ...current.settings, ...partial })
      return createSmartSeparatorPreview(current.sourceText, settings)
    })
  }

  // 中文注释：是什么：saveSmartSeparatorSettings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveSmartSeparatorSettings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function saveSmartSeparatorSettings(settings: SmartSeparatorSettings) {
    const normalized = normalizeSmartSeparatorSettings(settings)
    setSmartSeparatorSettings(normalized)
    setComplexSeparator(normalized.separator)
    writeSmartSeparatorSettings(normalized)
    setNotice('已保存智能分隔配置')
  }

  // 中文注释：是什么：applySmartSeparatorPreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 applySmartSeparatorPreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：splitComplexTextIntoDrafts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitComplexTextIntoDrafts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

    // 中文注释：是什么：setComplexDrafts 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexDrafts 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexDrafts((current) => [
      ...current,
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：updateComplexDraftTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateComplexDraftTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateComplexDraftTitle(draftId: string, title: string) {
    // 中文注释：是什么：setComplexDrafts 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexDrafts 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexDrafts((current) =>
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      current.map((draft) =>
        draft.id === draftId ? { ...draft, title: title.slice(0, 200) } : draft,
      ),
    )
  }

  // 中文注释：是什么：toggleComplexDraftPreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggleComplexDraftPreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function toggleComplexDraftPreview(draftId: string) {
    // 中文注释：是什么：setExpandedComplexDraftIds 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setExpandedComplexDraftIds 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：removeComplexDraft 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 removeComplexDraft 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function removeComplexDraft(draftId: string) {
    // 中文注释：是什么：setExpandedComplexDraftIds 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setExpandedComplexDraftIds 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setExpandedComplexDraftIds((current) => {
      const next = new Set(current)
      next.delete(draftId)
      return next
    })
    // 中文注释：是什么：setComplexDrafts 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexDrafts 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexDrafts((current) => current.filter((draft) => draft.id !== draftId))
  }

  // 中文注释：是什么：createImportTaskForDrafts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createImportTaskForDrafts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function createImportTaskForDrafts(drafts: ComplexSaveDraft[], activeGroupId: number) {
    const sessionKey = `import-${randomId()}`
    const sourceFileName = importSourceName(drafts)
    const estimated = estimateComplexDrafts(drafts)
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const hasPerItemTarget = drafts.some((draft) => draft.targetGroupId && draft.targetGroupId !== activeGroupId)
    const ocrJobPlan = createDocumentOcrJobPlan(
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      originalSize: draft.images.reduce((sum, file) => sum + file.size, 0),
      // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      compressedSize: draft.images.reduce((sum, file) => sum + file.size, 0),
      sortOrder: index,
    }))
    await importBackend.upsertImportItems(session.id, await enrichImportItemsWithWorker(drafts, items))
    currentImportSessionRef.current = session
    // 中文注释：是什么：setImportSessions 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImportSessions 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setImportSessions((current) => upsertImportSession(current, session))
    return {
      session,
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      clientItemIds: items.map((item) => item.clientItemId),
    }
  }

  // 中文注释：是什么：safeUpdateImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeUpdateImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function safeUpdateImportSession(
    session: ImportTaskSession | null,
    payload: Partial<Pick<ImportTaskSession, 'status' | 'preparedCount' | 'uploadedCount' | 'savedCount' | 'skippedCount' | 'failedCount' | 'checkpoint' | 'errorMessage'>>,
  ) {
    if (!session) return
    try {
      const updated = await importBackend.updateImportSession(session.id, payload)
      currentImportSessionRef.current = updated
      // 中文注释：是什么：setImportSessions 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImportSessions 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setImportSessions((current) => upsertImportSession(current, updated))
    } catch {
      // 导入任务记录失败不能阻断素材保存。
    }
  }

  // 中文注释：是什么：stageImportDraftAssets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stageImportDraftAssets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：saveComplexDraftEntries 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveComplexDraftEntries 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    let savedCount = 0
    let failedMessage = ''
    let cancelled = false
    const skippedCount = 0
    let queued = false
    let importTask: Awaited<ReturnType<typeof createImportTaskForDrafts>> | null = null
    let activeImportSession: ImportTaskSession | null = null
    saveCancelRequestedRef.current = false
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      let uploadedImages = 0
      let processedItems = 0
      // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const totalImages = drafts.reduce((sum, draft) => sum + draft.images.length, 0)
      const totalSteps = drafts.length + totalImages
      const batches = complexDraftBatches(drafts)
      try {
        importTask = await createImportTaskForDrafts(drafts, activeGroupId)
        activeImportSession = importTask.session
        await safeUpdateImportSession(importTask.session, {
          status: 'running',
          preparedCount: drafts.length,
          checkpoint: { batchIndex: 0, savedCount: 0 },
        })
      } catch (error) {
        failedMessage = `导入任务创建失败：${errorMessage(error)}`
        setNotice(failedMessage)
        return
      }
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
      await importBackend.enqueueImportSession(importTask.session.id)
      queued = true
      savedCount = drafts.length
      setNotice(successMessage ?? `已暂存 ${drafts.length} 条素材并提交后台导入队列`)
      setUploadProgress(null)
    })
    if (activeImportSession && queued) {
      await safeUpdateImportSession(activeImportSession, {
        status: 'queued',
        preparedCount: drafts.length,
        uploadedCount: drafts.length,
        checkpoint: { queued: true, stagedCount: drafts.length },
      })
    }
    void refreshImportSessions()
    if (failedMessage) return { ok: false, savedCount, failedMessage }
    return { ok: queued && !cancelled, savedCount: queued ? drafts.length : savedCount, queuedCount: queued ? drafts.length : undefined, cancelled }
  }

  // 中文注释：是什么：saveComplexMaterials 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveComplexMaterials 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    if (!saveResult.savedCount) return
    // 中文注释：是什么：setComplexDrafts 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexDrafts 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexDrafts((current) => current.slice(saveResult.savedCount))
    setExpandedComplexDraftIds(new Set())
    if (saveResult.ok) {
      setComplexTitle('')
      setComplexText('')
      setComplexImages([])
    }
    focusAfterStateUpdate(complexTextAreaRef.current)
  }

  // 中文注释：是什么：addDocumentDrafts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addDocumentDrafts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    // 中文注释：是什么：setComplexDrafts 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexDrafts 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setComplexDrafts((current) => [
      ...current,
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：saveDocumentDrafts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveDocumentDrafts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function saveDocumentDrafts(drafts: DocumentImportDraft[]) {
    if (selectedGroupId === null) {
      setNotice('请先选择素材库')
      return { ok: false, savedCount: 0, failedMessage: '请先选择素材库' }
    }
    return saveComplexDraftEntries(
      drafts,
      selectedGroupId,
      `已从文档直接保存 ${drafts.length} 条素材`,
    )
  }

  // 中文注释：是什么：handleComplexTitleKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleComplexTitleKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function handleComplexTitleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!statusOk || busy || event.nativeEvent.isComposing || event.key !== 'Enter') return
    event.preventDefault()
    addCurrentComplexDraft()
  }

  // 中文注释：是什么：handleComplexTextKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleComplexTextKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function handleComplexTextKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!statusOk || busy || event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      addCurrentComplexDraft()
    }
  }

  // 中文注释：是什么：handleComplexSeparatorKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleComplexSeparatorKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function handleComplexSeparatorKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!statusOk || busy || event.nativeEvent.isComposing || event.key !== 'Enter') return
    event.preventDefault()
    splitComplexTextIntoDrafts()
  }

  // 中文注释：是什么：handleComplexDraftListKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleComplexDraftListKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：undoLastSave 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undoLastSave 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function undoLastSave() {
    if (!lastSave?.itemIds.length) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.batchDeleteItems(lastSave.itemIds, lastSave.groupId)
      setLastSave(null)
      bulkInputSnapshotRef.current = bulkInput
      applyData(result.data)
      setNotice(`已撤回上次保存，删除 ${lastSave.itemIds.length} 条素材`)
    })
  }

  // 中文注释：是什么：openImportPreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openImportPreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function openImportPreview(target: ImportTarget) {
    if (target === 'materials' && selectedGroupId === null) {
      setNotice('请先选择素材库')
      return
    }
    if (target === 'quotes' && selectedQuoteGroupId === null) {
      setNotice('请先选择语录库')
      return
    }

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const imported = await readImportFile()
      if (!imported) return
      const existingEntries =
        target === 'materials'
          ? currentItems
              // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              .filter((item) => item.itemType === 'text')
              // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              .map((item) => ({ id: item.id, value: item.value }))
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：readImportFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readImportFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：confirmImportPreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 confirmImportPreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function confirmImportPreview() {
    if (!importPreview) return
    const preview = importPreview
    const values = preview.rows
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((row) => preview.strategy === 'keep' || row.status === 'new')
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((row) => row.value)
    const updates = preview.rows.filter(
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      let result: MutationResult | null = null
      let updatedCount = 0
      if (preview.target === 'materials') {
        if (selectedGroupId === null) throw new Error('请先选择素材库')
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：importText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function importText() {
    await openImportPreview('materials')
  }

  // 中文注释：是什么：saveItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function saveItem(id: number, enabled: boolean) {
    if (!editingValue.trim()) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.updateItem(id, editingValue, enabled, normalizedWeight(editingWeight))
      setEditingItemId(null)
      setEditingValue('')
      setEditingWeight(1)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：toggleItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggleItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function toggleItem(item: MaterialItem) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.updateItem(item.id, item.value, !item.enabled, item.weight)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function updateMaterialMeta(item: MaterialItem, patch: MaterialItemMetaPatch) {
    await runAction(async () => {
      const result = await materialBackend.updateItemMeta(item.id, patch)
      applyData(result.data)
      setMaterialDetailViewer((current) => {
        if (!current || current.item.id !== item.id) return current
        return { ...current, item: { ...current.item, ...patch } }
      })
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：deleteItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function deleteItem(item: MaterialItem) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.deleteItem(item.id)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：requestDeleteItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestDeleteItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestDeleteItem(item: MaterialItem) {
    requestConfirm({
      eyebrow: '删除素材',
      title: item.title || item.value.split(/\r\n|\r|\n/)[0] || materialTypeLabel(item),
      description: '确认删除这条素材？已有历史记录会保留，但素材列表中将不再显示。',
      confirmText: '确认删除',
      danger: true,
      // 中文注释：是什么：onConfirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onConfirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      onConfirm: () => deleteItem(item),
    })
  }

  // 中文注释：是什么：toggleSelectItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggleSelectItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function toggleSelectItem(id: number) {
    // 中文注释：是什么：setSelectedItemIds 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setSelectedItemIds 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：selectAllFilteredItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 selectAllFilteredItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function selectAllFilteredItems() {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setSelectedItemIds(new Set(filteredItems.map((item) => item.id)))
  }

  // 中文注释：是什么：batchUpdateItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batchUpdateItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function batchUpdateItems(enabled: boolean) {
    const ids = [...selectedItemIds]
    if (!ids.length) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.batchUpdateItems(ids, enabled, selectedGroupId)
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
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
      setNotice(result.message)
    })
  }

  async function batchUpdateItemWeights() {
    const ids = [...selectedItemIds]
    const weight = Number(batchWeightValue)
    if (!ids.length || !Number.isFinite(weight)) {
      setNotice('请输入有效权重')
      return
    }
    await runAction(async () => {
      const result = await materialBackend.batchUpdateItemWeights(ids, selectedGroupId, weight)
      setSelectedItemIds(new Set())
      setBatchWeightValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：requestBatchDeleteItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestBatchDeleteItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestBatchDeleteItems() {
    const ids = [...selectedItemIds]
    if (!ids.length) return
    setPendingBatchDeleteIds(ids)
  }

  // 中文注释：是什么：confirmBatchDeleteItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 confirmBatchDeleteItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function confirmBatchDeleteItems() {
    const ids = pendingBatchDeleteIds
    if (!ids.length) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.batchDeleteItems(ids, selectedGroupId)
      setPendingBatchDeleteIds([])
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：moveSelectedItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 moveSelectedItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function moveSelectedItems() {
    const ids = [...selectedItemIds]
    if (!ids.length || moveTargetGroupId === null) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.moveItems(ids, moveTargetGroupId, selectedGroupId)
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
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
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：tagSelectedItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 tagSelectedItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function tagSelectedItems() {
    const tag = normalizeTagInput(batchTagValue)
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const items = currentItems.filter((item) => selectedItemIds.has(item.id))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const textItems = items.filter((item) => item.itemType === 'text')
    if (!tag || !textItems.length) {
      setNotice(tag ? '请选择文本素材后再打标签' : '请输入标签')
      return
    }

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      let result: MutationResult | null = null
      let updatedCount = 0
      for (const item of textItems) {
        const nextValue = mergeTaggedText(item.value, `#${tag}`)
        if (nextValue.trim() === item.value.trim()) continue
        result = await materialBackend.updateItem(item.id, nextValue, item.enabled, item.weight)
        updatedCount += 1
      }
      if (result) applyData(result.data)
      setSelectedItemIds(new Set())
      setBatchTagValue('')
      const skippedCount = items.length - textItems.length
      setNotice(
        `已给 ${updatedCount} 条素材打标签${skippedCount ? `，跳过 ${skippedCount} 条复杂素材` : ''}`,
      )
    })
  }

  // 中文注释：是什么：requestClearGroupItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestClearGroupItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：confirmClearGroupItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 confirmClearGroupItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function confirmClearGroupItems() {
    if (!pendingClearGroup) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await materialBackend.clearGroupItems(pendingClearGroup.id)
      setPendingClearGroup(null)
      applyData(result.data)
      setNotice(result.message)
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
      randomGroupQuotas: groupQuotas,
      recentHistoryExcludeCount,
      excludePreviousResult,
      randomExcludeScope,
      activeMixedGroupIds,
      groupId: historyGroupId,
      sourceLabel: useMixedGroups ? '混合素材库' : null,
    }
  }

  function mergedRandomFilters(extra?: RandomCandidateFilters): RandomCandidateFilters {
    const baseTags = randomBaseFilters.tags ?? []
    const extraTags = extra?.tags ?? []
    const baseTypes = randomBaseFilters.itemTypes ?? []
    const extraTypes = extra?.itemTypes ?? []
    const baseGroupIds = randomBaseFilters.groupIds ?? []
    const extraGroupIds = extra?.groupIds ?? []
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
      ...(baseTags.length && extraTags.length ? { tagMatch: 'all' as const } : {}),
    }
  }

  function quotaFilters(rule: RandomQuotaRule): RandomCandidateFilters {
    if (rule.scope === 'group') return { groupIds: [Number(rule.value)] }
    if (rule.scope === 'type') return { itemTypes: [String(rule.value)] }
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
  }: {
    count: number
    filters?: RandomCandidateFilters
    seed?: string
    previous: RandomPreviousState
  }): Promise<RandomSelectionResult<MaterialItem>> {
    const historyGroupId: number | null = useMixedGroups ? null : selectedGroupId
    const mergedFilters = mergedRandomFilters(filters)
    const previousSize = Array.from(previous.selectedItemIds ?? []).length + Array.from(previous.selectedUniqueKeys ?? []).length
    const randomRule: RandomSelectionRule = {
      count,
      allowRepeat,
      seed: seed || undefined,
      weightMode: useMixedGroups ? 'groupRatio' : randomWeightMode,
      groupRatios: useMixedGroups ? groupRatios : undefined,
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
        rule: { ...randomRule, engine: 'server' },
        previous,
        recentHistoryLimit: recentHistoryExcludeCount > 0 ? recentHistoryExcludeCount : undefined,
      }).catch((error) => {
        randomError = error
        return null
      })
    }

    if (randomResult) return randomResult

    const canUseLoadedClientCandidates = !useMixedGroups && enabledItems.length > 0 && !data?.materialPage?.hasMore
    if (statusOk && !canUseLoadedClientCandidates) {
      throw randomError ?? new Error('服务端随机生成失败')
    }
    return generateRandomSelection(
      { ...randomRule, engine: 'client' },
      materialRandomCandidates(enabledItems),
      previous,
    )
  }

  async function drawRandomSelections(
    count: number,
    seed: string,
    previous: RandomPreviousState,
  ): Promise<{ selections: RandomSelection<MaterialItem>[]; meta: ResultPayloadMeta }> {
    const selections: RandomSelection<MaterialItem>[] = []
    let rollingPrevious = previous
    let lastMeta: ResultPayloadMeta | null = null
    const quotaRules = randomQuotaRules.slice(0, count)

    for (const rule of quotaRules) {
      const quotaCount = Math.min(rule.count, count - selections.length)
      if (quotaCount <= 0) continue
      const batch = await drawRandomBatch({
        count: quotaCount,
        filters: quotaFilters(rule),
        seed: seed ? `${seed}:${rule.scope}:${rule.value}` : undefined,
        previous: rollingPrevious,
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

  async function hydrateDraftMedia(rows: ResultDraftRow[], meta: ResultPayloadMeta) {
    const payload = resultPayloadFromSelections(rows.map((row) => row.selection), meta)
    const assets: MaterialAsset[] = []
    for (const row of rows) {
      const item = row.selection.item
      const payloadItem = payload.items[String(item.id)]
      if (payloadItem && item.itemType !== 'image' && item.itemType !== 'gallery') payloadItem.text = row.value
    }
    if (!statusOk) return { payload, assets }

    const loadedItemIds = new Set<number>()
    for (const row of rows) {
      const item = row.selection.item
      const payloadItem = payload.items[String(item.id)]
      if (!item.assetCount || loadedItemIds.has(item.id)) continue
      loadedItemIds.add(item.id)
      const detail = await materialBackend.getMaterialDetail(item.id).catch(() => null)
      if (!detail) continue
      if (payloadItem) payloadItem.assetIds = detail.assets.map((asset) => asset.id)
      assets.push(...detail.assets)
    }
    return { payload, assets }
  }

  async function applyDraftRows(
    rows: ResultDraftRow[],
    meta: ResultPayloadMeta,
    label: string,
    displayFormat = resultDisplayFormat,
    displayIncludeIndex = resultDisplayIncludeIndex,
    displayTemplate = resultRuleSnapshot?.outputTemplate ?? outputTemplate,
  ) {
    const values = rows.map((row) => row.value)
    const resultItemIds = rows.map((row) => Number(row.selection.item.id)).filter(Boolean)
    const resultUniqueKeys = rows.map((row) => row.selection.uniqueKey)
    const media = await hydrateDraftMedia(rows, meta)
    setExpandedResultKeys(new Set())
    setResultRows(rows)
    setResultEditMode(false)
    setResultText(formatResult(values, displayFormat, displayIncludeIndex, displayTemplate))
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

  // 中文注释：是什么：generate 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generate 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const historyGroupId: number | null = useMixedGroups ? null : selectedGroupId
      const seed = randomSeed.trim()
      if (useMixedGroups) {
        if (activeMixedGroupIds.length === 0) {
          setNotice('请至少设置一个素材库比例')
          return
        }
      }

      const previousRandomState: RandomPreviousState = excludePreviousResult || recentHistoryExcludeCount > 0
        ? {
            selectedItemIds: [...lastGeneratedItemIds],
            selectedUniqueKeys: [...lastGeneratedUniqueKeys],
          }
        : {}
      const drawn = await drawRandomSelections(count, seed, previousRandomState)
      const rows = resultDraftRowsFromSelections(drawn.selections)
      const sourceName = useMixedGroups ? '混合素材库' : selectedGroup?.name ?? '当前素材库'
      const autoName = generatedResultName(sourceName, rows.length)
      const ruleSnapshot = randomRuleSnapshot(count, historyGroupId, seed)
      await applyDraftRows(rows, drawn.meta, `本次生成：${sourceName}`, outputFormat, includeIndex, outputTemplate)
      setResultSetName(autoName)
      setResultRuleSnapshot(ruleSnapshot)
      const text = formatResult(rows.map((row) => row.value), outputFormat, includeIndex, outputTemplate)
      const resultItemIds = rows.map((row) => Number(row.selection.item.id)).filter(Boolean)
      setNotice(`已生成 ${rows.length} 条`)

      if (statusOk) {
        try {
          const saved = await generationBackend.saveGenerationHistory({
            groupId: historyGroupId,
            sourceLabel: useMixedGroups ? '混合素材库' : null,
            resultName: autoName,
            countRequested: count,
            allowRepeat,
            outputFormat,
            includeIndex,
            result: text,
            resultItemIds,
            resultMeta: drawn.meta,
            ruleSnapshot,
          })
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
          const detail = await historyBackend.loadHistoryDetail(saved.historyId)
          setResultMediaPayload(detail.payload ?? resultPayloadFromSelections(drawn.selections, drawn.meta))
          setResultMediaAssets(detail.assets)
          setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
        } catch (error) {
          setNotice(`已生成，历史保存失败：${errorMessage(error)}`)
        }
      }
    })
  }

  function updateResultRows(nextRows: ResultDraftRow[]) {
    setResultRows(nextRows)
    setResultText(formatResult(
      nextRows.map((row) => row.value),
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
        sourceLabel: useMixedGroups ? '混合素材库' : null,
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

  // 中文注释：是什么：copyResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 copyResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function copyResult(text = resultText) {
    if (!text.trim()) return
    try {
      await navigator.clipboard.writeText(text)
      setNotice('已复制')
    } catch {
      copyTextWithTemporaryTextarea(text)
      setNotice('已复制')
    }
  }

  // 中文注释：是什么：exportResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 exportResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function exportResult(text = resultText) {
    if (!text.trim()) return
    const fileName = `random-results-${dateStamp()}.txt`
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, text)
      setNotice(`已下载：${exportedName}`)
      return
    }

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const exportedPath = await fileBackend.exportTextFile(fileName, text)
      if (exportedPath) {
        setNotice(`已导出：${exportedPath}`)
      }
    })
  }

  // 中文注释：是什么：randomStatsCsv 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 randomStatsCsv 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function randomStatsCsv(rows: RandomStatsRow[]) {
    const csvRows = [
      ['素材ID', '素材库ID', '类型', '标题', '内容', '启用', '权重', '唯一键', '命中次数', '未中轮数', '最近历史ID', '最近命中', '更新时间'],
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return csvRows.map((row) => row.map(csvCell).join(',')).join('\n')
  }

  // 中文注释：是什么：loadRandomStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadRandomStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadRandomStats() {
    if (!statusOk) {
      setNotice('请先连接数据库')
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

  // 中文注释：是什么：exportRandomStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 exportRandomStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) setNotice(`已导出：${exportedPath}`)
    })
  }

  // 中文注释：是什么：requestClearRandomStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestClearRandomStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestClearRandomStats(scope: 'current' | 'all') {
    if (scope === 'current' && selectedGroupId === null) {
      setNotice('请先选择素材库')
      return
    }
    requestConfirm({
      eyebrow: '清空随机统计',
      title: scope === 'current' ? selectedGroup?.name ?? '当前素材库' : '全部素材库',
      description: '确认清空命中次数和未中轮数？素材、历史记录和当前结果不会被删除。',
      confirmText: '确认清空',
      danger: true,
      // 中文注释：是什么：onConfirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onConfirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      onConfirm: async () => {
        // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        await runAction(async () => {
          const result = await generationBackend.clearRandomStats(scope === 'current' ? selectedGroupId : undefined)
          const rows = await generationBackend.loadRandomStats(selectedGroupId)
          setRandomStatsRows(rows)
          setNotice(`${result.message}：${result.deletedCount} 条`)
        })
      },
    })
  }

  // 中文注释：是什么：loadRandomSimulationItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadRandomSimulationItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadRandomSimulationItems() {
    if (useMixedGroups) {
      if (!statusOk) throw new Error('请先连接数据库')
      if (!activeMixedGroupIds.length) throw new Error('请至少设置一个素材库比例')
      return materialBackend.loadItemsForGroups(activeMixedGroupIds)
    }
    if (statusOk && selectedGroupId !== null) {
      return materialBackend.loadItemsForGroups([selectedGroupId])
    }
    return enabledItems
  }

  // 中文注释：是什么：runRandomSimulation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runRandomSimulation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function runRandomSimulation(iterations: number) {
    if (randomSimulationRunning) return
    setRandomSimulationRunning(true)
    try {
      const requestedIterations = Math.max(1, Math.floor(Number(iterations) || 1))
      const effectiveIterations = Math.min(requestedIterations, RANDOM_SIMULATION_MAX_ITERATIONS)
      const sourceItems = await loadRandomSimulationItems()
      const candidates = materialRandomCandidates(sourceItems)
      const seed = randomSeed.trim()
      const unseededRunSeed = `simulation:${Date.now()}`
      const rule: RandomSelectionRule = {
        count: 1,
        allowRepeat,
        seed: seed || undefined,
        weightMode: useMixedGroups ? 'groupRatio' : randomWeightMode,
        groupRatios: useMixedGroups ? groupRatios : undefined,
        excludePrevious: excludePreviousResult,
        excludeScope: randomExcludeScope,
        fairness: randomFairnessRule,
      }
      const statsRows = statusOk
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        ? await generationBackend.loadRandomStats(useMixedGroups ? undefined : selectedGroupId).catch(() => randomStatsRows)
        : randomStatsRows
      const statsByItemId = Object.fromEntries(
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        result.selections.forEach((selection) => {
          const id = String(selection.id)
          const current = hits.get(id) ?? { itemId: selection.id, value: selection.value, hits: 0 }
          current.hits += 1
          hits.set(id, current)
        })
      }
      // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const totalHits = [...hits.values()].reduce((sum, row) => sum + row.hits, 0) || 1
      const rows = [...hits.values()]
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：deleteHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function deleteHistory(id: number) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：requestDeleteHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestDeleteHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestDeleteHistory(entry: GenerationHistory) {
    requestConfirm({
      eyebrow: '删除历史记录',
      title: `${historySourceName(entry)} · ${entry.createdAt}`,
      description: `确认删除这条生成历史？本次历史共 ${entry.countRequested} 条，删除后不会影响素材库。`,
      confirmText: '确认删除',
      danger: true,
      // 中文注释：是什么：onConfirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onConfirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      onConfirm: () => deleteHistory(entry.id),
    })
  }

  // 中文注释：是什么：clearHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function clearHistory() {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const next = await historyBackend.clearHistory(historyQueryPayload)
      applyData(next)
      clearResultMedia()
      setResultSource(null)
      setNotice('历史记录已清空')
    })
  }

  // 中文注释：是什么：historyClearScopeLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyClearScopeLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function historyClearScopeLabel() {
    if (historyGroupFilter === 'all') return '全部来源'
    if (historyGroupFilter === 'mixed') return '混合素材库'
    if (historyGroupFilter.startsWith('group:')) {
      const groupId = Number(historyGroupFilter.slice(6))
      // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return data?.groups.find((group) => group.id === groupId)?.name ?? '指定素材库'
    }
    return selectedGroup?.name ?? '当前素材库'
  }

  // 中文注释：是什么：requestClearHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestClearHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestClearHistory() {
    const extraFilters = [
      historyDateFilter ? historyDateFilter : '',
      historySearchTerm.trim() ? `搜索“${historySearchTerm.trim()}”` : '',
      historyFavoriteOnly ? '仅收藏' : '',
    ].filter(Boolean)
    requestConfirm({
      eyebrow: '清空历史记录',
      title: `${historyClearScopeLabel()} · ${selectedHistory.length} 条`,
      description: `确认清空当前筛选历史？${extraFilters.length ? `筛选：${extraFilters.join(' / ')}。` : ''}素材库和语录不会删除，但匹配的历史结果和历史图片快照会被移除。`,
      confirmText: '确认清空',
      danger: true,
      onConfirm: clearHistory,
    })
  }

  // 中文注释：是什么：verifyAccess 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verifyAccess 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function verifyAccess() {
    if (!accessPassword.trim()) {
      setNotice('请输入手机访问密码')
      return
    }
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await accessBackend.verifyAccess(accessPassword)
      saveAccessToken(result.token)
      setAccessPassword('')
      setAccessState('unlocked')
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：applyPreset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 applyPreset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function applyPreset(preset: GenerationPreset) {
    setSelectedPresetId(preset.id)
    setPresetName(preset.name)
    setGenerationCount(preset.countRequested)
    setAllowRepeat(preset.allowRepeat)
    setOutputFormat(preset.outputFormat)
    setOutputTemplate(preset.outputTemplate || DEFAULT_TEMPLATE)
    setIncludeIndex(preset.includeIndex)
    persistSettings({
      defaultAllowRepeat: preset.allowRepeat,
      defaultOutputFormat: preset.outputFormat,
      includeIndex: preset.includeIndex,
    })
    setNotice(`已应用规则预设：${preset.name}`)
  }

  // 中文注释：是什么：savePreset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 savePreset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function savePreset() {
    const name = presetName.trim()
    if (!name) {
      setNotice('请输入预设名称')
      return
    }
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await generationBackend.savePreset({
        name,
        countRequested: generationCount,
        allowRepeat,
        outputFormat,
        outputTemplate,
        includeIndex,
        groupId: selectedGroupId,
      })
      applyData(result.data)
      // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const nextPreset = result.data.presets.find((preset) => preset.name === name)
      setSelectedPresetId(nextPreset?.id ?? null)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：deletePreset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deletePreset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function deletePreset() {
    if (!selectedPreset) {
      setNotice('请先选择规则预设')
      return
    }
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await generationBackend.deletePreset(selectedPreset.id, selectedGroupId)
      setSelectedPresetId(null)
      setPresetName('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：requestDeletePreset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestDeletePreset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestDeletePreset() {
    if (!selectedPreset) {
      setNotice('请先选择规则预设')
      return
    }
    requestConfirm({
      eyebrow: '删除规则预设',
      title: selectedPreset.name,
      description: '确认删除这个规则预设？不会影响素材、历史或当前生成结果。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: deletePreset,
    })
  }

  // 中文注释：是什么：loadHistoryResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistoryResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadHistoryResult(entry: GenerationHistory) {
    return historyBackend.loadHistoryResult(entry.id)
  }

  // 中文注释：是什么：loadHistoryDetail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistoryDetail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadHistoryDetail(entry: GenerationHistory) {
    return historyBackend.loadHistoryDetail(entry.id)
  }

  // 中文注释：是什么：copyHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 copyHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function copyHistory(entry: GenerationHistory) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const text = await loadHistoryResult(entry)
      await copyResult(text)
    })
  }

  // 中文注释：是什么：exportHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 exportHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function exportHistory(entry: GenerationHistory) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const text = await loadHistoryResult(entry)
      await exportResult(text)
    })
  }

  // 中文注释：是什么：toggleHistoryFavorite 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggleHistoryFavorite 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function toggleHistoryFavorite(entry: GenerationHistory) {
    const nextFavorite = !historyFavorite(entry, favoriteHistoryIds)
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await historyBackend.toggleHistoryFavorite(entry.id, nextFavorite, selectedGroupId)
      // 中文注释：是什么：setFavoriteHistoryIds 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setFavoriteHistoryIds 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setFavoriteHistoryIds((current) => {
        const next = new Set(current)
        if (nextFavorite) next.add(entry.id)
        else next.delete(entry.id)
        writeStoredNumberSet(HISTORY_FAVORITES_KEY, next)
        return next
      })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：applyHistoryRule 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 applyHistoryRule 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function applyHistoryRule(entry: GenerationHistory) {
    const snapshot = entry.ruleSnapshot
    const groupId = snapshot?.groupId ?? entry.groupId
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const knownGroupIds = new Set(data?.groups.map((group) => group.id) ?? [])
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    if (groupId && data?.groups.some((group) => group.id === groupId)) {
      if (groupId !== selectedGroupId && !(await selectGroup(groupId))) return
      else void persistSettings({ defaultGroupId: groupId })
    }
    setGenerationCount(snapshot?.countRequested ?? entry.countRequested)
    setAllowRepeat(snapshot?.allowRepeat ?? entry.allowRepeat)
    setOutputFormat(snapshot?.outputFormat ?? entry.outputFormat)
    setIncludeIndex(snapshot?.includeIndex ?? entry.includeIndex)
    setOutputTemplate(snapshot?.outputTemplate ?? outputTemplate)
    setUseMixedGroups(snapshot?.useMixedGroups ?? Boolean(entry.sourceLabel))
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
    if (snapshot?.activeMixedGroupIds?.length) {
      setSelectedMixedGroupIds(
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        new Set(snapshot.activeMixedGroupIds.filter((id) => knownGroupIds.has(id))),
      )
    } else if (snapshot?.groupRatios) {
      setSelectedMixedGroupIds(
        new Set(
          Object.entries(snapshot.groupRatios)
            // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .filter(([, ratio]) => normalizedWeight(ratio) > 0)
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .map(([id]) => Number(id))
            // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .filter((id) => knownGroupIds.has(id)),
        ),
      )
    }
    updateActiveWorkspaceModule('generator')
    setNotice('已应用历史规则，可直接重新生成')
  }

  // 中文注释：是什么：exportFilteredHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 exportFilteredHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function exportFilteredHistory() {
    if (!selectedHistory.length) {
      setNotice('没有可导出的历史')
      return
    }

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const blocks = await Promise.all(
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：openHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function openHistory(entry: GenerationHistory) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const detail = await loadHistoryDetail(entry)
      applyHistoryDetail(entry, detail, true)
      setNotice('已加载历史详情')
    })
  }

  // 中文注释：是什么：requestMemoryNotificationPermission 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestMemoryNotificationPermission 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function requestMemoryNotificationPermission() {
    if (!('Notification' in window)) {
      setNotice('当前浏览器不支持系统通知')
      return
    }
    const permission =
      Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission
    setNotice(permission === 'granted' ? '已开启浏览器复习通知' : '浏览器通知未授权')
  }

  // 中文注释：是什么：installPwa 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 installPwa 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function installPwa() {
    if (!pwaPrompt) {
      setNotice('当前浏览器暂时没有提供安装入口，可在浏览器菜单中选择添加到主屏幕')
      return
    }
    await pwaPrompt.prompt()
    const choice = await pwaPrompt.userChoice
    setPwaPrompt(null)
    setNotice(choice.outcome === 'accepted' ? '已开始安装应用' : '已取消安装')
  }

  // 中文注释：是什么：beginMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 beginMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function beginMemoryReview(review: MemoryReview) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const detail = await historyBackend.loadHistoryDetail(review.historyId)
      setActiveMemoryReview(review)
      setMemoryReviewText(detail.text)
      setMemoryReviewDetail(detail)
      setMemoryAnswerVisible(false)
      setMemoryStudyError('')
      setMemoryNoteDraft(review.note ?? '')
      setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
      setNotice('请先主动回忆，再显示内容')
    })
  }

  // 中文注释：是什么：closeMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 closeMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function closeMemoryReview() {
    setActiveMemoryReview(null)
    setMemoryReviewText('')
    setMemoryReviewDetail(null)
    setMemoryAnswerVisible(false)
    setMemoryStudyError('')
    setMemoryNoteDraft('')
    setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
  }

  // 中文注释：是什么：rateMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rateMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function rateMemoryReview(rating: MemoryRating) {
    if (!activeMemoryReview || !memoryAnswerVisible || busy) return
    setBusy(true)
    setMemoryStudyError('')
    try {
      const result = await memoryBackend.rateMemoryReview(activeMemoryReview.id, rating, randomId(), selectedGroupId)
      applyData(result.data)
      closeMemoryReview()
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

  // 中文注释：是什么：undoLastMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undoLastMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function undoLastMemoryReview() {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await memoryBackend.undoLastMemoryReview(selectedGroupId)
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：updateMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function updateMemoryReview(review: MemoryReview, status: MemoryReview['status']) {
    const postponedUntil =
      status === 'postponed' ? nextMemoryNotifyDateTime(data?.settings.memoryNotifyTime) : null
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：backfillMemory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfillMemory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function backfillMemory() {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：loadMemoryTimeline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMemoryTimeline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function loadMemoryTimeline(review: MemoryReview) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const timeline = await memoryBackend.loadMemoryTimeline(review.historyId)
      setMemoryTimeline(timeline)
      setMemoryTimelineTitle(`${memorySourceName(review)} · ${review.historyCreatedAt}`)
    })
  }

  function backupPreviewCounts(backup: BackupData) {
    const groups = Array.isArray(backup.groups) ? backup.groups : []
    const quoteGroups = Array.isArray(backup.quoteGroups) ? backup.quoteGroups : []
    const history = Array.isArray(backup.history) ? backup.history : []
    return {
      materialGroups: groups.length,
      materialItems: groups.reduce((total, group) => total + (Array.isArray(group.items) ? group.items.length : 0), 0),
      materialAssets: groups.reduce((total, group) =>
        total + (Array.isArray(group.items)
          ? group.items.reduce((itemTotal, item) => itemTotal + (Array.isArray(item.assets) ? item.assets.length : 0), 0)
          : 0), 0),
      quoteGroups: quoteGroups.length,
      quoteItems: quoteGroups.reduce((total, group) => total + (Array.isArray(group.items) ? group.items.length : 0), 0),
      history: history.length,
      backgroundAssets: Array.isArray(backup.backgroundAssets) ? backup.backgroundAssets.length : 0,
      memoryPlans: Array.isArray(backup.memoryPlans) ? backup.memoryPlans.length : 0,
    }
  }

  function currentPreviewCounts() {
    return {
      materialGroups: data?.groups.length ?? 0,
      materialItems: data?.groups.reduce((total, group) => total + Number(group.itemCount ?? 0), 0) ?? 0,
      materialAssets: data?.items.reduce((total, item) => total + Number(item.assetCount ?? 0), 0) ?? 0,
      quoteGroups: data?.quoteGroups.length ?? 0,
      quoteItems: data?.quoteItems.length ?? 0,
      history: data?.historyPage?.total ?? data?.history.length ?? 0,
      backgroundAssets: backgroundSummary.total,
      memoryPlans: data?.memory.summary.totalPlans ?? 0,
    }
  }

  function restorePreviewDescription(backup: BackupData, fileName: string) {
    const incoming = backupPreviewCounts(backup)
    const current = currentPreviewCounts()
    const warnings = backup.warnings?.length ? `；备份警告 ${backup.warnings.length} 条` : ''
    return [
      `${fileName} 将覆盖当前数据${warnings}。`,
      `素材库 ${current.materialGroups} -> ${incoming.materialGroups}，素材 ${current.materialItems} -> ${incoming.materialItems}，图片 ${current.materialAssets} -> ${incoming.materialAssets}。`,
      `语录库 ${current.quoteGroups} -> ${incoming.quoteGroups}，语录 ${current.quoteItems} -> ${incoming.quoteItems}，历史 ${current.history} -> ${incoming.history}，记忆计划 ${current.memoryPlans} -> ${incoming.memoryPlans}。`,
    ].join(' ')
  }

  // 中文注释：是什么：exportBackup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 exportBackup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function exportBackup() {
    if (browserMode) {
      // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      await runAction(async () => {
        const exported = await downloadBackupZipFromBrowser()
        const warningSummary = exported.warningCount ? `；警告 ${exported.warningCount} 条` : ''
        setNotice(
          `已下载完整备份：${exported.fileName}；图片数据 ${formatFileSize(exported.assetBytes)}${warningSummary}`,
        )
      })
      return
    }

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：importBackup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importBackup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    if (!statusOk) throw new Error('数据库未连接')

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
      updateActiveWorkspaceModule('imports')
      setMobileView(mobileViewForWorkspace('imports'))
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

  // 中文注释：是什么：restoreBackupFromFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreBackupFromFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
        requestConfirm({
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
      requestConfirm({
        eyebrow: '恢复预览',
        title: '确认恢复备份',
        description: restorePreviewDescription(backup, imported.fileName),
        confirmText: '确认覆盖恢复',
        danger: true,
        onConfirm: () => restoreParsedBackup(backup),
      })
      return
    }

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const imported = await fileBackend.importTextFile()
      if (!imported) return

      let backup: BackupData
      try {
        backup = JSON.parse(imported.content) as BackupData
      } catch {
        throw new Error('备份文件格式不正确')
      }

      requestConfirm({
        eyebrow: '恢复预览',
        title: '确认恢复备份',
        description: restorePreviewDescription(backup, imported.fileName),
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
      await refreshBackgroundAssetsAfterRestore()
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：restoreBrowserBackupImport 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreBrowserBackupImport 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function restoreBrowserBackupImport(imported: BrowserBackupImport) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      if (imported.fileName.toLowerCase().endsWith('.zip') || imported.type.includes('zip')) {
        const result = await restoreBackupZipFromBrowser<MutationResult>(imported.content)
        applyData(result.data)
        await refreshBackgroundAssetsAfterRestore()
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
      await refreshBackgroundAssetsAfterRestore()
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：refreshQuote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 refreshQuote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function refreshQuote(forceRandom = true) {
    if (!enabledQuoteItems.length) {
      setNotice('当前语录库没有可用语录')
      return
    }
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const pinnedQuotes = forceRandom ? [] : enabledQuoteItems.filter((item) => item.pinned)
    const pool = pinnedQuotes.length ? pinnedQuotes : enabledQuoteItems
    setCurrentQuoteId(weightedPick(pool).id)
  }

  // 中文注释：是什么：refreshDailyQuote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 refreshDailyQuote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function refreshDailyQuote() {
    if (!enabledQuoteItems.length) {
      setNotice('当前语录库没有可用语录')
      return
    }
    const dateKey = new Date().toISOString().slice(0, 10)
    const random = createSeededRandom(`${selectedQuoteGroupId ?? 'default'}:${dateKey}`)
    setCurrentQuoteId(weightedPick(enabledQuoteItems, random).id)
    setNotice('已切换到今日语录')
  }

  // 中文注释：是什么：copyCurrentQuote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 copyCurrentQuote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function copyCurrentQuote() {
    if (!currentQuote?.value.trim()) return
    await copyResult(currentQuote.value)
  }

  // 中文注释：是什么：updateQuoteClickState 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateQuoteClickState 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function updateQuoteClickState(result: QuoteClickResult) {
    // 中文注释：是什么：setData 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setData 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setData((current) => {
      if (!current) return current
      let changed = false
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：adjustQuoteClickState 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 adjustQuoteClickState 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function adjustQuoteClickState(id: number, delta: number) {
    // 中文注释：是什么：setData 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setData 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setData((current) => {
      if (!current) return current
      let changed = false
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：bumpQuoteClickState 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 bumpQuoteClickState 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function bumpQuoteClickState(id: number) {
    adjustQuoteClickState(id, 1)
  }

  // 中文注释：是什么：rollbackQuoteClickState 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rollbackQuoteClickState 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function rollbackQuoteClickState(id: number) {
    adjustQuoteClickState(id, -1)
  }

  // 中文注释：是什么：recordCurrentQuoteClick 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recordCurrentQuoteClick 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function recordCurrentQuoteClick() {
    if (!currentQuote?.value.trim() || !statusOk) return
    const id = currentQuote.id
    // 中文注释：是什么：setQuoteClickEffectKey 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setQuoteClickEffectKey 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    setQuoteClickEffectKey((current) => current + 1)
    bumpQuoteClickState(id)
    try {
      const result = await quoteBackend.recordQuoteClick(id)
      updateQuoteClickState(result)
    } catch (error) {
      rollbackQuoteClickState(id)
      setNotice(errorMessage(error))
    }
  }

  // 中文注释：是什么：createQuoteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createQuoteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function createQuoteGroup() {
    const name = newQuoteGroupName.trim()
    if (!name) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await quoteBackend.createQuoteGroup(name, selectedGroupId)
      setNewQuoteGroupName('')
      applyData(result.data)
      // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const nextGroup = result.data.quoteGroups.find((group) => group.name === name)
      setSelectedQuoteGroupId(nextGroup?.id ?? result.data.quoteGroups[0]?.id ?? null)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：renameQuoteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 renameQuoteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function renameQuoteGroup() {
    if (renamingQuoteGroupId === null || !renameQuoteGroupValue.trim()) return
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await quoteBackend.renameQuoteGroup(renamingQuoteGroupId, renameQuoteGroupValue, selectedGroupId)
      setRenamingQuoteGroupId(null)
      setRenameQuoteGroupValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：deleteQuoteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteQuoteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function deleteQuoteGroup(group: QuoteGroup) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await quoteBackend.deleteQuoteGroup(group.id, selectedGroupId)
      if (selectedQuoteGroupId === group.id) {
        // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const fallback = result.data.quoteGroups.find((item) => item.id !== group.id)
        setSelectedQuoteGroupId(fallback?.id ?? result.data.quoteGroups[0]?.id ?? null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：requestDeleteQuoteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestDeleteQuoteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestDeleteQuoteGroup(group: QuoteGroup) {
    requestConfirm({
      eyebrow: '删除语录库',
      title: group.name,
      description: `确认删除这个语录库？其中 ${group.itemCount} 条语录会一起删除，此操作不可撤销。`,
      confirmText: '确认删除',
      danger: true,
      // 中文注释：是什么：onConfirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onConfirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      onConfirm: () => deleteQuoteGroup(group),
    })
  }

  // 中文注释：是什么：addQuotes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addQuotes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

    await offlineEdits.runQueueableSave(async () => {
      const result = await quoteBackend.addQuotes(selectedQuoteGroupId, valuesToSave.join('\n'), true, selectedGroupId)
      setQuoteInput('')
      applyData(result.data)
      setNotice(formatQuoteSaveNotice(valuesToSave.length, duplicateValues))
    }, () => {
      offlineEdits.enqueue({
        target: 'quote',
        groupId: selectedQuoteGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
        materialGroupId: selectedGroupId,
      }, valuesToSave.length, duplicateValues)
      setQuoteInput('')
    })
  }

  // 中文注释：是什么：importQuotes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importQuotes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function importQuotes() {
    await openImportPreview('quotes')
  }

  // 中文注释：是什么：updateQuoteItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateQuoteItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function updateQuoteItem(quote: QuoteItem, partial: Partial<QuoteItem>) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await quoteBackend.updateQuote(
        quote.id,
        partial.value ?? quote.value,
        partial.enabled ?? quote.enabled,
        partial.weight ?? quote.weight,
        partial.pinned ?? quote.pinned,
        selectedGroupId,
      )
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：startEditQuote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 startEditQuote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function startEditQuote(quote: QuoteItem) {
    setEditingQuoteId(quote.id)
    setEditingQuoteValue(quote.value)
    setEditingQuoteWeight(quote.weight)
  }

  // 中文注释：是什么：saveEditingQuote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveEditingQuote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：deleteQuoteItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteQuoteItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function deleteQuoteItem(quote: QuoteItem) {
    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const result = await quoteBackend.deleteQuote(quote.id, selectedGroupId)
      if (currentQuoteId === quote.id) {
        setCurrentQuoteId(null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }

  // 中文注释：是什么：requestDeleteQuoteItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestDeleteQuoteItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function requestDeleteQuoteItem(quote: QuoteItem) {
    requestConfirm({
      eyebrow: '删除语录',
      title: quote.value.split(/\r\n|\r|\n/)[0] || '语录',
      description: '确认删除这条语录？删除后不会影响素材库或历史记录。',
      confirmText: '确认删除',
      danger: true,
      // 中文注释：是什么：onConfirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onConfirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      onConfirm: () => deleteQuoteItem(quote),
    })
  }

  // 中文注释：是什么：exportQuoteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 exportQuoteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function exportQuoteGroup() {
    if (!selectedQuoteGroup || !quoteItemsForGroup.length) {
      setNotice('当前语录库没有可导出的语录')
      return
    }
    const content = quoteItemsForGroup
      .slice()
      .reverse()
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((item) => item.value)
      .join('\n')
    const fileName = `quotes-${selectedQuoteGroup.name}-${dateStamp()}.txt`
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, content)
      setNotice(`已下载语录：${exportedName}`)
      return
    }

    // 中文注释：是什么：runAction 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runAction 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await runAction(async () => {
      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) {
        setNotice(`已导出语录：${exportedPath}`)
      }
    })
  }

  // 中文注释：是什么：openWorkspaceModule 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openWorkspaceModule 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function openWorkspaceModule(module: WorkspaceModule) {
    updateActiveWorkspaceModule(module)
    setMaterialLibraryDialogOpen(false)
    setBackgroundLibraryOpen(false)
    setMobileView(mobileViewForWorkspace(module))
  }

  function openGlobalSearchCommand(query = '') {
    setMaterialLibraryDialogOpen(false)
    setBackgroundLibraryOpen(false)
    setMobileView('groups')
    if (query.trim()) globalSearch.setQuery(query.trim())
    window.requestAnimationFrame(() => globalSearchInputRef.current?.focus({ preventScroll: true }))
  }

  function openSystemSettingsCommand() {
    setSystemTagSearchTerm('')
    setMysqlSettingsOpen(true)
  }

  function openDocumentImportCommand() {
    openWorkspaceModule('imports')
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
    setBackgroundLibraryOpen(false)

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
      if (result.groupId) setSelectedQuoteGroupId(result.groupId)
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
      updateActiveWorkspaceModule('imports')
      setMobileView('imports')
      setNotice(`已定位到导入任务：${result.title}`)
      return
    }

    setSystemTagSearchTerm(query)
    setMysqlSettingsOpen(true)
    setNotice(`已打开标签中心：${result.title}`)
  }

  // 中文注释：是什么：openMaterialLibrary 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openMaterialLibrary 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function openMaterialLibrary(groupId: number) {
    if (!statusOk || busy) return
    updateActiveWorkspaceModule('materials')
    setMobileView('materials')
    const loaded = groupId !== selectedGroupId
      ? await selectGroup(groupId)
      : await loadDataForGroup(groupId)
    if (!loaded) return
    setMaterialLibraryDialogOpen(true)
  }

  // 中文注释：是什么：showMobileView 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 showMobileView 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    if (view === 'generator' || view === 'history' || view === 'memory' || view === 'backgrounds' || view === 'imports') {
      updateActiveWorkspaceModule(view)
    }
  }

  const commandPaletteItems = buildAppCommandPaletteItems({
    backgroundAssetTotalCount,
    busy,
    currentQuoteValue: currentQuote?.value ?? '',
    fallbackResultCount: fallbackResultItems.length,
    historyTotal: data?.historyPage?.total ?? selectedHistory.length,
    materialGroups: materialLibraryGroups,
    memoryDueCount: data?.memory.dueReviews.length ?? 0,
    randomCandidateSummary,
    randomPoolError: randomPoolRisk.errors[0],
    resultCount,
    resultText,
    runningImportCount: runningImportSessions.length,
    selectedGroup,
    selectedGroupId,
    selectedQuoteGroupName: selectedQuoteGroup?.name ?? '',
    statusMessage,
    statusOk,
    onCopyCurrentQuote: copyCurrentQuote,
    onCopyResult: copyResult,
    onGenerate: generate,
    onOpenDocumentImport: openDocumentImportCommand,
    onOpenGlobalSearch: () => openGlobalSearchCommand(),
    onOpenMaterialLibrary: openMaterialLibrary,
    onOpenQuoteManager: () => setQuoteManagerOpen(true),
    onOpenSystemSettings: openSystemSettingsCommand,
    onOpenWorkspace: openWorkspaceModule,
    onRefreshData: refreshData,
  })

  useCommandPaletteShortcuts({
    accessUnlocked: accessState === 'unlocked',
    busy,
    canGenerate: statusOk && !randomPoolRisk.errors[0],
    resultText,
    selectedGroupId,
    statusOk,
    onCopyResult: copyResult,
    onGenerate: generate,
    onOpenDocumentImport: openDocumentImportCommand,
    onOpenGlobalSearch: () => openGlobalSearchCommand(),
    onOpenMaterialLibrary: openMaterialLibrary,
    onOpenWorkspace: openWorkspaceModule,
    onTogglePalette: () => setCommandPaletteOpen(),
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
                : '请输入电脑终端显示的访问密码'}
            </p>
          </div>

          {accessState === 'locked' ? (
            <>
              <NativeTextField
                type="password"
                value={accessPassword}
                onChange={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (event) => setAccessPassword(event.target.value)}
                onKeyDown={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (event) => {
                  if (event.key === 'Enter') verifyAccess()
                }}
                placeholder="访问密码"
                autoFocus
              />
              <NativeButton className="generate-button" onClick={verifyAccess} disabled={busy}>
                <Play size={18} fill="currentColor" />
                <span>进入</span>
              </NativeButton>
            </>
          ) : null}

          {notice ? <div className="access-notice" role={liveRegionRole(notice)} aria-live="polite">{notice}</div> : null}
        </section>
      </AppShell>
    )
  }

  return (
    <AppShell
      className={`ambient-workbench workspace-module-${activeWorkspaceModule} mobile-view-${mobileView} ${data ? 'app-ready' : 'app-loading'} ${busy ? 'app-busy' : ''}`}
      aria-busy={!data || busy}
    >
      <AppToolbar>
        <div>
          <BrandTitle />
          <div className={statusOk ? 'status status-ok' : 'status status-bad'} role={statusOk ? 'status' : liveRegionRole(statusMessage)} aria-live="polite">
            <Database size={15} />
            <span>{statusMessage}</span>
          </div>
        </div>
        <section className="quote-widget" aria-label="随机语录">
          <Quote size={18} />
          <NativeButton
            type="button"
            className={`quote-widget-body quote-click-target${quoteClickEffectKey ? ' active' : ''}`}
            title={currentQuote ? '记录语录点击' : '暂无可点击语录'}
            onClick={recordCurrentQuoteClick}
            onAnimationEnd={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => {
              if (event.currentTarget === event.target) setQuoteClickEffectKey(0)
            }}
            disabled={!currentQuote || !statusOk}
          >
            <span>
              {currentQuote
                ? `${selectedQuoteGroup?.name ?? '语录库'} · 点击 ${currentQuote.clickCount ?? 0}`
                : selectedQuoteGroup?.name ?? '语录库'}
            </span>
            <strong>{currentQuote?.value ?? '暂无语录，点击管理添加'}</strong>
            {quoteClickEffectKey ? <i className="quote-click-plus" key={quoteClickEffectKey}>+1</i> : null}
          </NativeButton>
          <NativeMenu
            value={selectedQuoteGroupId ?? ''}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => {
              setSelectedQuoteGroupId(Number(event.target.value) || null)
              setCurrentQuoteId(null)
            }}
            disabled={!statusOk || busy || !data?.quoteGroups.length}
            title="选择语录库"
          >
            {data?.quoteGroups.length ? (
              data.quoteGroups.map(
                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (group) => (
                <option value={group.id} key={group.id}>
                  {group.name}
                </option>
              ))
            ) : (
              <option value="">暂无语录库</option>
            )}
          </NativeMenu>
          <NativeButton
            className="native-icon-action"
            title="随机刷新语录"
            onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => refreshQuote(true)}
            disabled={!statusOk || busy || !enabledQuoteItems.length}
          >
            <RefreshCw size={17} />
          </NativeButton>
          <NativeButton
            className="native-icon-action"
            title="每日一句"
            onClick={refreshDailyQuote}
            disabled={!statusOk || busy || !enabledQuoteItems.length}
          >
            <CalendarDays size={17} />
          </NativeButton>
          <NativeButton
            className="native-icon-action"
            title="复制当前语录"
            onClick={copyCurrentQuote}
            disabled={!currentQuote}
          >
            <Copy size={17} />
          </NativeButton>
          <NativeButton
            className="native-icon-action"
            title="管理语录库"
            onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => setQuoteManagerOpen(true)}
            disabled={!statusOk || busy}
          >
            <BookOpen size={17} />
          </NativeButton>
        </section>
        <div className="topbar-actions">
          <NativeButton className="native-icon-action" title="命令面板" onClick={() => setCommandPaletteOpen(true)}>
            <CommandIcon size={18} />
          </NativeButton>
          {browserMode ? (
            <NativeButton className="native-action-button" title="安装到桌面或主屏幕" onClick={installPwa}>
              <Download size={17} />
              <span>安装</span>
            </NativeButton>
          ) : null}
          <NativeButton className="native-icon-action" title="刷新" onClick={refreshData} disabled={busy}>
            <RefreshCw size={18} />
          </NativeButton>
        </div>
      </AppToolbar>

      {!isOnline ? (
        <div className="connection-banner offline" role="alert" aria-live="polite">
          <span>
            网络已断开，当前只能浏览已缓存页面；新增素材和语录会先暂存到本机。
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
              : `离线队列：待同步 ${offlineEditStats.pending} 项，失败 ${offlineEditStats.failed} 项（素材 ${offlineEditStats.material}，语录 ${offlineEditStats.quote}）`}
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
            <NativeButton className="native-action-button danger-text" onClick={cancelCurrentSave}>
              <X size={15} />
              <span>取消</span>
            </NativeButton>
          ) : null}
        </div>
      ) : null}

      {notice ? (
        <div className="notice" role={liveRegionRole(notice)} aria-live="polite">
          <span>{notice}</span>
          <NativeButton className="native-icon-action quiet" title="关闭" onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setNotice('')}>
            <X size={16} />
          </NativeButton>
        </div>
      ) : null}

      <MobileTabBar<MobileView>
        activeValue={mobileView}
        onChange={showMobileView}
        items={[
          { value: 'groups', label: '导航', icon: <Layers size={18} /> },
          { value: 'materials', label: '素材', icon: <FileText size={18} /> },
          { value: 'backgrounds', label: '背景', icon: <ImagePlus size={18} /> },
          { value: 'generator', label: '生成', icon: <Shuffle size={18} /> },
          { value: 'history', label: '历史', icon: <History size={18} /> },
          { value: 'memory', label: '记忆', icon: <Brain size={18} /> },
          { value: 'imports', label: '导入', icon: <Upload size={18} /> },
          { value: 'mysql', label: '设置', icon: <Settings size={18} /> },
        ]}
      />

      <Workspace>
        <MaterialGroupPanel
          navigation={(
            <WorkspaceNavigation
              activeModule={activeWorkspaceModule}
              randomCandidateSummary={randomCandidateSummary}
              historyTotal={data?.historyPage?.total ?? selectedHistory.length}
              memoryDueCount={data?.memory.dueReviews.length ?? 0}
              materialTotalCount={libraryMaterialTotalCount}
              backgroundTotalCount={backgroundAssetTotalCount}
              runningImportCount={runningImportSessions.length}
              globalSearchBusy={globalSearch.loading}
              globalSearchQuery={globalSearch.query}
              globalSearchResult={globalSearch.result}
              globalSearchRecent={globalSearch.recentSearches}
              globalSearchSaved={globalSearch.savedSearches}
              globalSearchInputRef={globalSearchInputRef}
              onOpenModule={openWorkspaceModule}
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
            />
          )}
        />

        <ContentPane>
          {activeWorkspaceModule === 'materials' ? (
            <>
              <section className="workspace-module-page material-library-page">
                <div className="module-page-header">
                  <div>
                    <span className="eyebrow">资料库</span>
                    <strong>素材库</strong>
                    <small>{materialLibraryGroups.length} 个素材库 · {libraryMaterialTotalCount} 条素材</small>
                  </div>
                  <div className="material-library-create">
                    <NativeTextField
                      value={newGroupName}
                      onChange={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => setNewGroupName(event.target.value)}
                      onKeyDown={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => {
                        if (event.key === 'Enter') void createGroup()
                      }}
                      placeholder="新素材库"
                      disabled={!statusOk || busy}
                    />
                    <NativeButton className="native-icon-action primary" title="新增素材库" onClick={createGroup} disabled={!statusOk || busy}>
                      <Plus size={18} />
                    </NativeButton>
                  </div>
                </div>

                <div className="module-page-summary" aria-label="素材库摘要">
                  <span>素材库 {materialLibraryGroups.length}</span>
                  <span>素材 {libraryMaterialTotalCount}</span>
                  <span>当前 {selectedGroup?.name ?? '未选择'}</span>
                  <span>可用 {selectedGroupEnabledCount}</span>
                </div>

                <div className="material-library-grid" aria-label="素材库列表">
                  {materialLibraryGroups.length ? visibleMaterialLibraryGroups.map(
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (group) => {
                    const active = group.id === selectedGroupId

                    return (
                      <article className={active ? 'material-library-card active' : 'material-library-card'} key={group.id}>
                        {renamingGroupId === group.id ? (
                          <div className="material-library-card-main editing">
                            <span className="material-library-card-copy">
                              <NativeTextField
                                className="native-inline-input"
                                value={renameValue}
                                onChange={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  (event) => setRenameValue(event.target.value)}
                                onKeyDown={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  (event) => {
                                  if (event.key === 'Enter') void renameGroup()
                                  if (event.key === 'Escape') setRenamingGroupId(null)
                                }}
                                autoFocus
                              />
                              <small>{group.enabledCount ?? 0} 可用 / {group.itemCount} 条素材</small>
                            </span>
                          </div>
                        ) : (
                          <NativeButton
                            className="material-library-card-main"
                            type="button"
                            aria-current={active ? 'page' : undefined}
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => void openMaterialLibrary(group.id)}
                            disabled={!statusOk || busy}
                          >
                            <span className="material-library-card-copy">
                              <strong>{group.name}</strong>
                              <small>{group.enabledCount ?? 0} 可用 / {group.itemCount} 条素材</small>
                            </span>
                          </NativeButton>
                        )}
                        <div className="material-library-card-actions">
                          {renamingGroupId === group.id ? (
                            <>
                              <NativeButton className="native-icon-action compact" title="保存" onClick={renameGroup} disabled={busy}>
                                <Check size={15} />
                              </NativeButton>
                              <NativeButton className="native-icon-action compact" title="取消" onClick={
                                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                () => setRenamingGroupId(null)} disabled={busy}>
                                <X size={15} />
                              </NativeButton>
                            </>
                          ) : (
                            <>
                              <NativeButton
                                className="native-action-button"
                                type="button"
                                onClick={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  () => void openMaterialLibrary(group.id)}
                                disabled={!statusOk || busy}
                              >
                                打开
                              </NativeButton>
                              <NativeButton
                                className="native-icon-action compact"
                                title="重命名"
                                onClick={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  () => {
                                  setRenamingGroupId(group.id)
                                  setRenameValue(group.name)
                                }}
                                disabled={busy}
                              >
                                <Pencil size={15} />
                              </NativeButton>
                              <NativeButton
                                className="native-icon-action compact danger"
                                title="删除"
                                onClick={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  () => setPendingDeleteGroup(group)}
                                disabled={busy}
                              >
                                <Trash2 size={15} />
                              </NativeButton>
                            </>
                          )}
                        </div>
                      </article>
                    )
                  }) : (
                    <NativeEmptyState
                      className="native-empty-state"
                      icon={<Layers size={22} />}
                      title="暂无素材库"
                      description="先创建一个素材库，再导入文本、图片或文档素材。"
                      action={(
                        <NativeButton className="native-action-button primary" type="button" onClick={createGroup} disabled={!statusOk || busy || !newGroupName.trim()}>
                          <Plus size={16} />
                          <span>创建素材库</span>
                        </NativeButton>
                      )}
                    />
                  )}
                </div>
                {hasMoreMaterialLibraries ? (
                  <NativeButton
                    className="load-more-button material-library-load-more"
                    type="button"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () =>
                      setVisibleMaterialLibraryCount(
                        /* 中文注释：是什么：setVisibleMaterialLibraryCount 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setVisibleMaterialLibraryCount 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (count) =>
                        Math.min(materialLibraryGroups.length, count + MATERIAL_LIBRARY_PAGE_SIZE),
                      )
                    }
                  >
                    继续显示 {Math.min(MATERIAL_LIBRARY_PAGE_SIZE, materialLibraryGroups.length - visibleMaterialLibraryCount)} 个素材库
                  </NativeButton>
                ) : null}
              </section>

              {materialLibraryDialogOpen ? (
                <MaterialLibraryDialog
                  busy={busy}
                  title={selectedGroup?.name ?? '未选择素材库'}
                  description={`${materialTotalCount} 条素材 · ${materialLoadedCount} 已载入`}
                  onClose={closeMaterialLibraryDialog}
                >
          <div className="bulk-area">
            <div className="material-input-tabs" role="tablist" aria-label="素材添加方式">
              <NativeButton
                className={materialInputMode === 'lines' ? 'active' : ''}
                onClick={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => setMaterialInputMode('lines')}
                type="button"
              >
                <ListPlus size={16} />
                <span>按行添加</span>
              </NativeButton>
              <NativeButton
                className={materialInputMode === 'complex' ? 'active' : ''}
                onClick={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                  onChange={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => setBulkInput(event.target.value)}
                  spellCheck={false}
                  disabled={!statusOk || busy}
                />
                <div className="toolbar split">
                  <label className="native-toggle">
                    <NativeTextField
                      type="checkbox"
                      checked={autoDeduplicate}
                      onChange={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => {
                        setAutoDeduplicate(event.target.checked)
                        persistSettings({ autoDeduplicate: event.target.checked })
                      }}
                    />
                    <span>自动去重</span>
                  </label>
                  <div className="button-row">
                    <NativeButton className="native-action-button" onClick={importText} disabled={!statusOk || busy}>
                      <Upload size={17} />
                      <span>导入</span>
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
                      disabled={!statusOk || busy}
                    >
                      <Save size={17} />
                      <span>保存</span>
                    </NativeButton>
                  </div>
                </div>
              </>
            ) : (
              <div className="complex-material-editor" onPaste={handleComplexPaste}>
                <NativeTextField
                  value={complexTitle}
                  onChange={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => {
                    event.preventDefault()
                    setIsDraggingImages(true)
                  }}
                  onDragOver={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => event.preventDefault()}
                  onDragLeave={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => {
                    event.preventDefault()
                    if (event.currentTarget === event.target) setIsDraggingImages(false)
                  }}
                  onDrop={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => {
                      addComplexImages(Array.from(event.target.files ?? []))
                      event.target.value = ''
                    }}
                  />
                </div>

                {complexImages.length ? (
                  <div className="selected-image-list">
                    {complexImages.map(
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (file, index) => (
                      <div key={`${file.name}-${file.size}-${file.lastModified}`}>
                        <span>{file.name}</span>
                        <small>{formatFileSize(file.size)}</small>
                        <NativeButton
                          className="native-icon-action compact danger"
                          title="移除图片"
                          onClick={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () =>
                            setComplexImages(
                              /* 中文注释：是什么：setComplexImages 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexImages 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              (current) =>
                              current.filter(
                                /* 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                () => toggleComplexDraftPreview(draft.id)}
                            >
                              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </NativeButton>
                          </div>
                          <NativeButton
                            className="native-icon-action compact danger"
                            title="移除待保存素材"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => {
                        setAutoDeduplicate(event.target.checked)
                        persistSettings({ autoDeduplicate: event.target.checked })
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

          <MaterialToolsPanel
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
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => setSelectedItemIds(new Set())}
          />

          <div className={materialVirtual.enabled ? 'material-list virtualized' : 'material-list'} ref={materialVirtual.containerRef}>
            {materialVirtual.before ? <div className="list-virtual-spacer" style={{ height: materialVirtual.before }} /> : null}
            {filteredItems.length === 0 ? (
              <NativeEmptyState
                className="native-empty-state"
                icon={<Layers size={22} />}
                title="当前列表没有素材"
                description={currentItems.length ? '可以清空搜索或筛选条件查看当前素材库的全部内容。' : '可以粘贴文本、拖拽图片，或导入 Markdown / PDF 批量拆分。'}
                action={currentItems.length ? (
                  <NativeButton
                    className="native-action-button"
                    type="button"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => {
                      setSearchTerm('')
                      setMaterialStatusFilter('all')
                      setMaterialTypeFilter('all')
                      setMaterialWeightFilter('all')
                      setMaterialTagFilter('')
                      setMaterialSourceFilter('')
                    }}
                  >
                    <RefreshCw size={16} />
                    <span>重置筛选</span>
                  </NativeButton>
                ) : (
                  <NativeButton className="native-action-button primary" type="button" onClick={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => setMaterialInputMode('complex')}>
                    <FileText size={16} />
                    <span>导入文档</span>
                  </NativeButton>
                )}
              />
            ) : (
              visibleMaterialItems.map(
                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => toggleSelectItem(item.id)}
                    />
                  </label>
                  <label className="native-switch" title="是否参与随机">
                    <NativeTextField
                      type="checkbox"
                      checked={item.enabled}
                      onChange={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => toggleItem(item)}
                    />
                    <span />
                  </label>

                  {editingItemId === item.id ? (
                    <NativeTextField
                      className="native-inline-input material-edit"
                      value={editingValue}
                      onChange={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => setEditingValue(event.target.value)}
                      onKeyDown={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => {
                        if (event.key === 'Enter') saveItem(item.id, item.enabled)
                        if (event.key === 'Escape') setEditingItemId(null)
                      }}
                      autoFocus
                    />
                  ) : (
                    <div
                      className="material-display material-display-button"
                      role="button"
                      tabIndex={0}
                      title={materialListTooltip(item)}
                      aria-label={`查看素材详情：${materialListPreview(item).slice(0, 80)}`}
                      onClick={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => void openMaterialDetailViewer(item, event.currentTarget)}
                      onKeyDown={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          void openMaterialDetailViewer(item, event.currentTarget)
                        }
                      }}
                    >
                      {item.title ? <strong className="material-title">{item.title}</strong> : null}
                      <pre className="material-value">{materialListPreview(item)}</pre>
                      <small>
                        {materialTypeLabel(item)}
                        {item.assetCount ? ` · ${item.assetCount} 张图片` : ''} · 权重{' '}
                        {normalizedWeight(item.weight)}
	                        {materialTags(item).length
	                          ? ` · ${materialTags(item).map(
	                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
	                            (tag) => `#${tag}`).join(' ')}`
	                          : ''}
	                        {` · ${materialSourceLabel(item)}`}
	                      </small>
	                      {item.note?.trim() ? <small className="material-note-line">{item.note.trim()}</small> : null}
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
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () => saveItem(item.id, item.enabled)}
                        >
                          <Check size={15} />
                        </NativeButton>
                        <NativeButton
                          className="native-icon-action compact"
                          title="取消"
                          onClick={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () => setEditingItemId(null)}
                        >
                          <X size={15} />
                        </NativeButton>
                      </>
                    ) : (
                      <>
	                        <NativeButton
	                          className="native-icon-action compact"
	                          title={isComplexMaterial(item) ? '编辑并预览复杂素材' : '编辑'}
                          onClick={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () => beginMaterialEdit(item)}
	                        >
	                          <Pencil size={15} />
	                        </NativeButton>
	                        <NativeButton
	                          className={item.favorite ? 'native-icon-action compact active' : 'native-icon-action compact'}
	                          title={item.favorite ? '取消收藏' : '收藏'}
	                          onClick={() => void updateMaterialMeta(item, { favorite: !item.favorite })}
	                        >
	                          <Star size={15} fill={item.favorite ? 'currentColor' : 'none'} />
	                        </NativeButton>
	                        <NativeButton
	                          className={item.pinned ? 'native-icon-action compact active' : 'native-icon-action compact'}
	                          title={item.pinned ? '取消置顶' : '置顶'}
	                          onClick={() => void updateMaterialMeta(item, { pinned: !item.pinned })}
	                        >
	                          <Pin size={15} fill={item.pinned ? 'currentColor' : 'none'} />
	                        </NativeButton>
	                        <NativeButton
                          className="native-icon-action compact danger"
                          title="删除"
                          onClick={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () => requestDeleteItem(item)}
                        >
                          <Trash2 size={15} />
                        </NativeButton>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
            {materialVirtual.after ? <div className="list-virtual-spacer" style={{ height: materialVirtual.after }} /> : null}
            {data?.materialPage?.hasMore ? (
              <NativeButton className="load-more-button" onClick={loadMoreMaterials} disabled={materialPageLoading}>
                {materialPageLoading
                  ? '加载中'
                  : `继续加载 ${Math.min(MATERIAL_PAGE_SIZE, Math.max(0, data.materialPage.total - currentItems.length))} 条`}
              </NativeButton>
            ) : null}
          </div>
                </MaterialLibraryDialog>
              ) : null}
            </>
          ) : null}

          {activeWorkspaceModule === 'backgrounds' ? (
            <section className="workspace-module-page background-workspace-page">
              <div className="module-page-header">
                <div>
                  <span className="eyebrow">资料库</span>
                  <strong>图片背景库</strong>
                  <small>{backgroundAssetTotalCount} 张背景 · {enabledBackgroundAssetCount} 张参与随机</small>
                </div>
                <div className="button-row background-workspace-actions">
                  <NativeButton
                    className="native-action-button"
                    type="button"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => void loadBackgroundAssets()}
                    disabled={!statusOk || backgroundAssetsLoading}
                  >
                    <RefreshCw size={16} />
                    <span>{backgroundAssetsLoading ? '刷新中' : '刷新'}</span>
                  </NativeButton>
                  <NativeButton
                    className="native-action-button primary"
                    type="button"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => setBackgroundLibraryOpen(true)}
                    disabled={!statusOk || busy}
                  >
                    <ImagePlus size={16} />
                    <span>管理背景库</span>
                  </NativeButton>
                </div>
              </div>

              <div className="module-page-summary" aria-label="背景库摘要">
                <span>总数 {backgroundAssetTotalCount}</span>
                <span>可随机 {enabledBackgroundAssetCount}</span>
                <span>权重 {backgroundAssetWeightTotal.toFixed(1)}</span>
                <span>当前 {fullscreenBackground?.title || fullscreenBackground?.fileName || '未选择'}</span>
              </div>

              <div className="background-workspace-grid">
                <section className="background-workspace-card featured">
                  <div className="background-workspace-preview">
                    {fullscreenBackground ? (
                      <NativeButton
                        className="background-workspace-preview-button"
                        type="button"
                        aria-label={`查看背景详情：${fullscreenBackground.title || fullscreenBackground.fileName}`}
                        title="查看详情"
                        onClick={
                          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                          () => setBackgroundDetailAsset(fullscreenBackground)}
                      >
                        <img
                          src={backgroundAssetImageSrc(fullscreenBackground, 'thumbnail')}
                          alt={fullscreenBackground.title || fullscreenBackground.fileName}
                          draggable={false}
                          loading="lazy"
                          decoding="async"
                        />
                        <span>查看详情</span>
                      </NativeButton>
                    ) : (
                      <ImagePlus size={32} />
                    )}
                  </div>
                  <div>
                    <span className="eyebrow">当前全屏背景</span>
                    <strong>{fullscreenBackground?.title || fullscreenBackground?.fileName || '尚未选择'}</strong>
                    <small>{fullscreenBackground ? '进入全屏结果页时会作为当前背景候选。' : '打开背景库后可选择一张图片作为当前背景。'}</small>
                  </div>
                </section>

                <section className="background-workspace-card">
                  <span className="eyebrow">随机池</span>
                  <strong>{enabledBackgroundAssetCount} / {backgroundAssetTotalCount} 张</strong>
                  <small>启用且权重大于 0 的图片会参与全屏结果页随机取色与背景展示。</small>
                  <div className="background-workspace-stats">
                    <span>总权重 {backgroundAssetWeightTotal.toFixed(1)}</span>
                    <span>停用 {backgroundSummary.disabledCount} 张</span>
                  </div>
                </section>

                <section className="background-workspace-card">
                  <span className="eyebrow">最近背景</span>
                  {backgroundAssets.length ? (
                    <div className="background-workspace-strip" aria-label="最近背景图片">
                      {backgroundAssets.slice(0, 4).map(
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (asset) => (
                        <NativeButton
                          className="background-workspace-thumb-button"
                          type="button"
                          aria-label={`查看背景详情：${asset.title || asset.fileName}`}
                          title="查看详情"
                          key={asset.id}
                          onClick={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () => setBackgroundDetailAsset(asset)}
                        >
                          <img
                            src={backgroundAssetImageSrc(asset, 'thumbnail')}
                            alt={asset.title || asset.fileName}
                            draggable={false}
                            loading="lazy"
                            decoding="async"
                          />
                          <span>查看详情</span>
                        </NativeButton>
                      ))}
                    </div>
                  ) : (
                    <small>还没有背景图片，点击管理背景库导入。</small>
                  )}
                </section>
              </div>
            </section>
          ) : null}

          {activeWorkspaceModule === 'generator' ? (
            <section className="workspace-module-page generator-workspace-page">
              <div className="module-page-header">
                <div className="generator-source-heading">
                  <span className="eyebrow">生成</span>
                  {useMixedGroups ? (
                    <strong>混合素材库</strong>
                  ) : (
                    <NativeSelectField
                      className="generator-library-select"
                      label="素材库"
                      value={selectedGroupId?.toString() ?? ''}
                      options={generationMaterialOptions}
                      onChange={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (value) => void selectGenerationGroup(value)}
                      disabled={!statusOk || busy || !materialLibraryGroups.length}
                      title="选择生成素材库"
                    />
                  )}
                  <small>{randomCandidateSummary}</small>
                </div>
                <NativeButton
                  className="generate-button"
                  onClick={generate}
                  disabled={
	                    !statusOk ||
	                    busy ||
	                    randomPoolRisk.errors.length > 0 ||
	                    (useMixedGroups ? activeMixedGroupIds.length === 0 : !canGenerateFromCurrentGroup)
                  }
                >
                  <Play size={20} fill="currentColor" />
                  <span>生成</span>
                </NativeButton>
              </div>
              <div className="module-page-summary generator-summary" aria-label="生成摘要">
                <span>{randomCandidateSummary}</span>
                <span>输出 {resultCount} 条</span>
                <span>{displayModeLabel(resultDisplayMode)}</span>
                <span>{resultSource ? '历史回放' : '当前会话'}</span>
              </div>
              <AmbientSurface
                className="result-ambient-panel"
                visual={activeAmbientVisual}
                intensity={resultText ? 'focus' : 'quiet'}
              >
                <div className="result-header">
                  <div>
                    <span className="eyebrow">结果</span>
                    <strong>{resultCount} 条</strong>
                    {resultSource ? <span className="result-source">{resultSource.label}</span> : null}
                  </div>
                  <div className="button-row result-actions">
                    <ResultDisplayModeToggle mode={resultDisplayMode} onChange={updateResultDisplayMode} />
                    <ResultDensityToggle density={resultDensity} onChange={updateResultDensity} />
                    <NativeButton
                      className={displayDiagnosticsVisible ? 'native-action-button active' : 'native-action-button'}
                      type="button"
                      onClick={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
                    >
                      <Settings size={17} />
                      <span>诊断</span>
                    </NativeButton>
                    <NativeButton
                      className="native-icon-action"
                      title="全屏预览"
                      onClick={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => setIsResultFullscreen(true)}
                      disabled={!resultText}
                    >
                      <Maximize2 size={18} />
                    </NativeButton>
                    <NativeButton
                      className="native-icon-action"
                      title="复制"
                      onClick={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => copyResult()}
                      disabled={!resultText}
                    >
                      <Copy size={18} />
                    </NativeButton>
                    <NativeButton
                      className="native-icon-action"
                      title="导出"
                      onClick={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => exportResult()}
                      disabled={!resultText}
                    >
                      <Download size={18} />
                    </NativeButton>
                  </div>
                </div>

                {resultText ? (
                  <div className="result-draft-panel">
                    <div className="result-draft-toolbar">
                      <NativeTextField
                        value={resultSetName}
                        onChange={
                          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                          (event) => setResultSetName(event.target.value)}
                        placeholder="结果集名称"
                        title="结果集名称"
                      />
                      <NativeButton className="native-action-button" type="button" onClick={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => setResultEditMode((value) => !value)}>
                        <Pencil size={16} />
                        <span>{resultEditMode ? '收起编辑' : '编辑结果'}</span>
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
                          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                          (event) => {
                          const nextText = event.target.value
                          setResultText(nextText)
                          setResultCount(resultRows.length || parseResultForFullscreen(nextText, resultDisplayFormat, resultDisplayIncludeIndex).length)
                        }}
                      />
                    ) : null}
                    {resultRows.length ? (
                      <div className="result-row-editor">
                        <div className="result-row-editor-actions">
                          <NativeButton className="native-action-button" type="button" onClick={
                            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () => setAllResultRowLocks(true)}>
                            <Lock size={16} />
                            <span>全锁</span>
                          </NativeButton>
                          <NativeButton className="native-action-button" type="button" onClick={
                            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => toggleResultRowLock(index)}>
                              {row.locked ? <Lock size={16} /> : <Unlock size={16} />}
                            </NativeButton>
                            <span>{index + 1}</span>
                            <NativeTextField
                              value={row.value}
                              onChange={
                                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                (event) => editResultRowValue(index, event.target.value)}
                            />
                            <NativeButton className="native-icon-action" type="button" title="重抽这一条" onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                      emptyText="暂无结果。生成后会显示在这里；重新打开应用时会自动显示上次历史生成记录。"
                      emptyAction={(
                        <NativeButton
                          className="native-action-button primary"
                          type="button"
                          onClick={generate}
                          disabled={
	                            !statusOk ||
	                            busy ||
	                            randomPoolRisk.errors.length > 0 ||
	                            (useMixedGroups ? activeMixedGroupIds.length === 0 : !canGenerateFromCurrentGroup)
                          }
                        >
                          <Play size={16} fill="currentColor" />
                          <span>立即生成</span>
                        </NativeButton>
                      )}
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

          {activeWorkspaceModule === 'imports' ? (
            <section className="workspace-module-page import-workspace-page">
              <div className="module-page-header">
                <div>
                  <span className="eyebrow">资料库</span>
                  <strong>导入任务</strong>
                  <small>活动 {runningImportSessions.length} · 最近 {recentImportSessions.length}</small>
                </div>
                <NativeButton className="native-action-button primary" type="button" onClick={openDocumentImport} disabled={!statusOk || busy}>
                  <FileText size={16} />
                  <span>导入文档</span>
                </NativeButton>
              </div>
              <div className="module-page-summary" aria-label="导入任务摘要">
                <span>活动 {runningImportSessions.length}</span>
                <span>最近 {recentImportSessions.length}</span>
                <span>{importTaskSearch.trim() ? `筛选 ${visibleImportSessions.length}` : `展示 ${visibleImportSessions.length}`}</span>
                <span>{hasLiveImportSession ? '自动刷新' : '队列空闲'}</span>
              </div>
              {visibleImportSessions.length || importTaskSearch.trim() ? (
                <ImportTaskPanel
                  sessions={visibleImportSessions}
                  runningCount={runningImportSessions.length}
                  recentCount={recentImportSessions.length}
                  searchTerm={importTaskSearch}
                  cleanupScope={importCleanupScope}
                  busy={busy}
                  onSearchTermChange={setImportTaskSearch}
                  onCleanupScopeChange={setImportCleanupScope}
                  onCleanup={cleanupImportSessions}
                  onRefresh={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => void refreshImportSessions()}
                  onPriorityChange={updateImportSessionPriority}
                  onResume={resumeImportSession}
                  onPause={pauseImportSession}
                  onCancel={cancelImportSession}
                  onRetryFailed={retryFailedImportSession}
                  onOpenReport={setImportReportSession}
                  onOpenTargetGroup={openImportTargetGroup}
                  onRollback={rollbackImportSession}
                />
              ) : (
                <NativeEmptyState
                  className="native-empty-state"
                  icon={<Upload size={22} />}
                  title="暂无导入任务"
                  description="导入 Markdown / PDF 或图片后，任务进度、报告和回滚入口会显示在这里。"
                  action={(
                    <NativeButton className="native-action-button primary" type="button" onClick={openDocumentImport} disabled={!statusOk || busy}>
                      <FileText size={16} />
                      <span>导入文档</span>
                    </NativeButton>
                  )}
                />
              )}
            </section>
          ) : null}

          {activeWorkspaceModule === 'history' ? (
            <HistoryPanel
              groups={data?.groups ?? []}
              histories={selectedHistory}
              visibleHistories={visibleHistoryItems}
              favoriteHistoryIds={favoriteHistoryIds}
              virtualWindow={historyVirtual}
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
            />
          ) : null}

          {activeWorkspaceModule === 'memory' ? (
            <div className="tab-page memory-page workspace-module-page memory-workspace-page">
              <div className="module-page-header memory-module-header">
                <div>
                  <span className="eyebrow">记忆</span>
                  <strong>主动回忆</strong>
                  <small>{data?.memory.dueReviews.length ?? 0} 条到期 · {data?.memory.upcomingReviews.length ?? 0} 条即将复习</small>
                </div>
                <NativeButton className="native-action-button" type="button" onClick={refreshData} disabled={busy}>
                  <RefreshCw size={16} />
                  <span>刷新</span>
                </NativeButton>
              </div>
              <div className="module-page-summary memory-module-summary" aria-label="记忆摘要">
                <span>计划 {memorySummary?.totalPlans ?? 0}</span>
                <span>到期 {memorySummary?.dueCount ?? 0}</span>
                <span>逾期 {memorySummary?.overdueCount ?? 0}</span>
                <span>记得 {memorySummary?.recallRate ?? 0}%</span>
              </div>
              <MemorySettingsPanel
                settings={data?.settings ?? null}
                groups={data?.groups ?? []}
                tagOptions={materialTagOptions}
                statusOk={statusOk}
                busy={busy}
                onPersistSettings={persistSettings}
                onRequestNotificationPermission={requestMemoryNotificationPermission}
                onBackfillMemory={backfillMemory}
                onUndoLastReview={undoLastMemoryReview}
                onExportReviews={exportMemoryReviews}
                onAdjustWeights={adjustMemoryWeights}
              />

              <MemoryLeechPanel
                className="memory-leech-panel"
                reviews={leechReviews}
                busy={busy}
                onLoadTimeline={loadMemoryTimeline}
                onBatchPostpone={() => batchHandleMemoryLeeches('postpone')}
                onBatchReset={() => batchHandleMemoryLeeches('reset')}
              />
              <MemorySummaryGrid summary={memorySummary} />
              <MemoryProgressPanel progress={data?.memory.progress} />
              <MemoryCurveCard />

              <section className="memory-section memory-due-panel">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">今日与逾期</span>
                    <strong>{data?.memory.dueReviews.length ?? 0} 条待处理</strong>
                  </div>
                  <NativeButton className="native-icon-action" title="刷新" onClick={refreshData} disabled={busy}>
                    <RefreshCw size={17} />
                  </NativeButton>
                </div>

                <div className="memory-review-list">
                  {memoryActionNotice ? (
                    <div className="memory-action-notice" role="status">
                      <Clock3 size={16} />
                      <span>{memoryActionNotice}</span>
                      <NativeButton
                        className="native-icon-action quiet"
                        title="关闭提示"
                        aria-label="关闭提示"
                        onClick={
                          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                          () => setMemoryActionNotice('')}
                      >
                        <X size={15} />
                      </NativeButton>
                    </div>
                  ) : null}
                  {data?.memory.dueReviews.length ? (
                    data.memory.dueReviews.map(
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (review) => (
                      <article className="memory-review-row" key={review.id}>
                        <div className="memory-review-main">
                          <strong>{memorySourceName(review)}</strong>
                          <span>
                            第 {review.reviewCount + 1} 次 · {review.intervalLabel} · 到期{' '}
                            {review.effectiveDueAt}
                          </span>
                          <p className="memory-review-preview">{memoryReviewPreviewText(review)}</p>
                          {review.note ? <p className="memory-review-note">{review.note}</p> : null}
                          <div className="memory-review-metrics">
                            <span>{memoryReviewStateLabel(review)}</span>
                            <span>记忆概率 {Math.round(review.retrievability)}%</span>
                            <span>难度 {review.difficulty.toFixed(1)}</span>
                            <span>稳定性 {review.stabilityDays.toFixed(1)} 天</span>
                            {review.lapseCount >= 5 ? <strong>难记项</strong> : null}
                          </div>
                        </div>
                        <div className="button-row memory-review-actions">
                          <NativeButton
                            className="native-action-button primary"
                            title="开始主动回忆"
                            aria-label="开始主动回忆"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => beginMemoryReview(review)}
                            disabled={busy}
                          >
                            <Play size={17} />
                            <span>开始复习</span>
                          </NativeButton>
                          <NativeButton
                            className="native-icon-action"
                            title="查看完整复习时间轴"
                            aria-label="查看完整复习时间轴"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => loadMemoryTimeline(review)}
                            disabled={busy}
                          >
                            <CalendarDays size={17} />
                          </NativeButton>
                          <NativeButton
                            className="native-action-button memory-postpone-button"
                            title={`推迟到明天 ${data?.settings.memoryNotifyTime ?? '19:00'} 复习`}
                            aria-label={`推迟到明天 ${data?.settings.memoryNotifyTime ?? '19:00'} 复习`}
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => updateMemoryReview(review, 'postponed')}
                            disabled={busy}
                          >
                            <Clock3 size={17} />
                            <span>明日 {data?.settings.memoryNotifyTime ?? '19:00'}</span>
                          </NativeButton>
                          <NativeButton
                            className="native-action-button"
                            title="暂停这条记忆"
                            aria-label="暂停这条记忆"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => updateMemoryReview(review, 'skipped')}
                            disabled={busy}
                          >
                            <X size={17} />
                            <span>暂停</span>
                          </NativeButton>
                        </div>
                      </article>
                    ))
                  ) : (
                    <NativeEmptyState
                      className="native-empty-state"
                      icon={<Brain size={22} />}
                      title="当前没有到期复习"
                      description="可以刷新数据，或把旧历史加入记忆后等待系统安排下一次复习。"
                      action={(
                        <NativeButton className="native-action-button" type="button" onClick={refreshData} disabled={busy}>
                          <RefreshCw size={16} />
                          <span>刷新复习</span>
                        </NativeButton>
                      )}
                    />
                  )}
                </div>
              </section>

              <MemoryFuturePanel
                className="memory-future-panel"
                dayCounts={data?.memory.dayCounts ?? []}
                maxCount={maxMemoryDayCount}
              />

              <MemoryReviewStatsPanel
                className="memory-review-stats-panel"
                dayCounts={data?.memory.reviewDayCounts ?? []}
                maxCount={maxMemoryReviewDayCount}
              />

              <MemoryUpcomingPanel
                className="memory-upcoming-panel"
                reviews={data?.memory.upcomingReviews ?? []}
                onLoadTimeline={loadMemoryTimeline}
              />
            </div>
          ) : null}

        </ContentPane>

        <InspectorPane className={`module-inspector module-inspector-${activeWorkspaceModule}`}>
          {activeWorkspaceModule === 'generator' ? (
            <div className="tab-page generator-page module-inspector-page">
              <NativeInspectorSection
                eyebrow="结果"
                title={`${resultCount} 条`}
                actions={(
                  <NativeButton
                    className="native-icon-action compact"
                    type="button"
                    title="全屏预览"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => setIsResultFullscreen(true)}
                    disabled={!resultText}
                  >
                    <Maximize2 size={15} />
                  </NativeButton>
                )}
              >
                <div className="module-inspector-stats">
                  <span>来源</span>
                  <strong>{resultSource?.label ?? '当前生成'}</strong>
                  <span>展示</span>
                  <strong>{displayModeLabel(resultDisplayMode)} · {resultDensity === 'comfortable' ? '舒适' : resultDensity === 'compact' ? '紧凑' : '标准'}</strong>
                </div>
                <div className="button-row stretch">
                  <NativeButton className="native-action-button" type="button" onClick={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => copyResult()} disabled={!resultText}>
                    <Copy size={16} />
                    <span>复制</span>
                  </NativeButton>
                  <NativeButton className="native-action-button" type="button" onClick={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => exportResult()} disabled={!resultText}>
                    <Download size={16} />
                    <span>导出</span>
                  </NativeButton>
                </div>
              </NativeInspectorSection>
              <GenerationPresetPanel
                presets={data?.presets ?? []}
                selectedPresetId={selectedPresetId}
                selectedPreset={selectedPreset}
                presetName={presetName}
                statusOk={statusOk}
                busy={busy}
                onPresetSelect={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (presetId) => {
                  const preset = data?.presets.find(
                    /* 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (item) => item.id === presetId)
                  if (preset) applyPreset(preset)
                  else setSelectedPresetId(null)
                }}
                onPresetNameChange={setPresetName}
                onSavePreset={savePreset}
                onDeletePreset={requestDeletePreset}
              />

              <GenerationBasicsPanel
                generationCount={generationCount}
                outputFormat={outputFormat}
                outputTemplate={outputTemplate}
                onGenerationCountChange={setGenerationCount}
                onOutputFormatChange={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (value) => {
                  setOutputFormat(value)
                  persistSettings({ defaultOutputFormat: value })
                }}
                onOutputTemplateChange={setOutputTemplate}
              />

              <RandomRulePanel
                randomSeed={randomSeed}
                randomWeightMode={randomWeightMode}
                useMixedGroups={useMixedGroups}
                tagOptions={materialTagOptions}
                randomTagFilter={randomTagFilter}
                randomTypeFilter={randomTypeFilter}
                randomTagQuotaText={randomTagQuotaText}
                randomTypeQuotaText={randomTypeQuotaText}
                recentHistoryExcludeCount={recentHistoryExcludeCount}
                excludePreviousResult={excludePreviousResult}
                randomExcludeScope={randomExcludeScope}
                randomFairnessMode={randomFairnessMode}
                randomCooldownRounds={randomCooldownRounds}
                randomRecentPenalty={randomRecentPenalty}
                randomPityAfterMisses={randomPityAfterMisses}
                randomLongMissedBoost={randomLongMissedBoost}
                randomMaxBoost={randomMaxBoost}
                candidateText={`当前候选 ${randomCandidateSummary}；固定种子可复现同一规则下的生成结果。`}
                onRandomSeedChange={setRandomSeed}
                onRandomWeightModeChange={setRandomWeightMode}
                onRandomTagFilterChange={setRandomTagFilter}
                onRandomTypeFilterChange={setRandomTypeFilter}
                onRandomTagQuotaTextChange={setRandomTagQuotaText}
                onRandomTypeQuotaTextChange={setRandomTypeQuotaText}
                onRecentHistoryExcludeCountChange={setRecentHistoryExcludeCount}
                onExcludePreviousResultChange={setExcludePreviousResult}
                onRandomExcludeScopeChange={setRandomExcludeScope}
                onRandomFairnessModeChange={setRandomFairnessMode}
                onRandomCooldownRoundsChange={setRandomCooldownRounds}
                onRandomRecentPenaltyChange={setRandomRecentPenalty}
                onRandomPityAfterMissesChange={setRandomPityAfterMisses}
                onRandomLongMissedBoostChange={setRandomLongMissedBoost}
                onRandomMaxBoostChange={setRandomMaxBoost}
              />

              <RandomPoolStatusPanel
                availableCount={randomPoolRisk.availableCount}
                uniqueCount={randomPoolRisk.uniqueCount}
                quotaSummary={randomQuotaSummary}
                warnings={randomPoolRisk.warnings}
                errors={randomPoolRisk.errors}
              />

              {selectedGroup && activeGroupDisplayConfig ? (
                <DisplayConfigInspectorPanel
                  groupName={selectedGroup.name}
                  config={activeGroupDisplayConfig}
                  feedback={selectedGroup.displayFeedback ?? null}
                  issues={activeDisplayConfigIssues}
                  statusOk={statusOk}
                  busy={busy}
                  onApplyPreset={applySelectedDisplayPreset}
                  onSave={saveGroupDisplayConfig}
                  onUpdateConfig={updateGroupDisplayConfigDraft}
                />
              ) : null}

              <MixedGroupsPanel
                groups={data?.groups ?? []}
                useMixedGroups={useMixedGroups}
                selectedMixedGroupIds={selectedMixedGroupIds}
                groupRatios={groupRatios}
                groupQuotas={groupQuotas}
                onUseMixedGroupsChange={setUseMixedGroups}
                onMixedGroupSelectionChange={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (groupId, selected) =>
                  setSelectedMixedGroupIds(
                    /* 中文注释：是什么：setSelectedMixedGroupIds 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setSelectedMixedGroupIds 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (current) => {
                    const next = new Set(current)
                    if (selected) next.add(groupId)
                    else next.delete(groupId)
                    return next
                  })
                }
                onGroupRatioChange={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (groupId, ratio) =>
                  setGroupRatios(
                    /* 中文注释：是什么：setGroupRatios 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setGroupRatios 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (current) => ({
                    ...current,
                    [groupId]: ratio,
                  }))
                }
                onGroupQuotaChange={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (groupId, count) =>
                  setGroupQuotas(
                    /* 中文注释：是什么：setGroupQuotas 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setGroupQuotas 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (current) => ({
                    ...current,
                    [groupId]: count,
                  }))
                }
              />

              <GenerationOptionsPanel
                allowRepeat={allowRepeat}
                includeIndex={includeIndex}
                onAllowRepeatChange={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (value) => {
                  setAllowRepeat(value)
                  persistSettings({ defaultAllowRepeat: value })
                }}
                onIncludeIndexChange={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (value) => {
                  setIncludeIndex(value)
                  persistSettings({ includeIndex: value })
                }}
              />

              <RandomStatsPanel
                rows={randomStatsRows}
                loading={randomStatsLoading}
                disabled={!statusOk || busy}
                onLoad={loadRandomStats}
                onClearCurrent={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => requestClearRandomStats('current')}
                onClearAll={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => requestClearRandomStats('all')}
                onExport={exportRandomStats}
              />

              <RandomSimulationPanel
                rows={randomSimulationRows}
                running={randomSimulationRunning}
                disabled={busy || randomPoolRisk.errors.length > 0 || (useMixedGroups ? activeMixedGroupIds.length === 0 : !canGenerateFromCurrentGroup)}
                onRun={runRandomSimulation}
              />

              <RandomFairnessAnalysisPanel
                rows={randomStatsRows}
                simulationRows={randomSimulationRows}
                weightMode={useMixedGroups ? 'groupRatio' : randomWeightMode}
                groupRatios={groupRatios}
                pityAfterMisses={randomPityAfterMisses}
              />

              <NativeButton
                className="generate-button"
                onClick={generate}
                disabled={
	                  !statusOk ||
	                  busy ||
	                  randomPoolRisk.errors.length > 0 ||
	                  (useMixedGroups ? activeMixedGroupIds.length === 0 : !canGenerateFromCurrentGroup)
                }
              >
                <Play size={20} fill="currentColor" />
                <span>生成</span>
              </NativeButton>
              <p className="helper-text">
                {randomCandidateSummary}
              </p>
            </div>
          ) : null}

          {activeWorkspaceModule === 'materials' ? (
            <MaterialsInspector
              selectedGroup={selectedGroup}
              materialLibraryGroupCount={materialLibraryGroups.length}
              libraryMaterialTotalCount={libraryMaterialTotalCount}
              selectedGroupEnabledCount={selectedGroupEnabledCount}
              materialTotalCount={materialTotalCount}
              materialLoadedCount={materialLoadedCount}
              statusOk={statusOk}
              busy={busy}
              selectedGroupId={selectedGroupId}
              activeGroupDisplayConfig={activeGroupDisplayConfig}
              onOpenCurrentOrCreate={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => selectedGroupId ? void openMaterialLibrary(selectedGroupId) : void createGroup()}
              onRefresh={refreshData}
              onOpenDocumentImport={openDocumentImport}
              onUseComplexInput={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => setMaterialInputMode('complex')}
            />
          ) : null}

          {activeWorkspaceModule === 'backgrounds' ? (
            <BackgroundsInspector
              backgroundAssetTotalCount={backgroundAssetTotalCount}
              enabledBackgroundAssetCount={enabledBackgroundAssetCount}
              backgroundAssetWeightTotal={backgroundAssetWeightTotal}
              disabledBackgroundAssetCount={backgroundSummary.disabledCount}
              currentBackgroundTitle={fullscreenBackground?.title || fullscreenBackground?.fileName || '未选择'}
              statusOk={statusOk}
              busy={busy}
              loading={backgroundAssetsLoading}
              motionActive={fullscreenBackgroundMotionActive}
              motionEnabled={fullscreenBackgroundMotionEnabled}
              motionViewportFallback={fullscreenBackgroundViewportFallback}
              onOpenLibrary={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => setBackgroundLibraryOpen(true)}
              onRefresh={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => loadBackgroundAssets()}
              onPickRandom={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => pickFullscreenBackground(true)}
              onToggleMotion={updateFullscreenBackgroundMotion}
            />
          ) : null}

          {activeWorkspaceModule === 'imports' ? (
            <ImportsInspector
              runningCount={runningImportSessions.length}
              recentCount={recentImportSessions.length}
              searchTerm={importTaskSearch}
              cleanupScope={importCleanupScope}
              sessionCount={importSessions.length}
              statusOk={statusOk}
              busy={busy}
              onOpenDocumentImport={openDocumentImport}
              onRefresh={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => refreshImportSessions()}
              onCleanup={cleanupImportSessions}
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
              onExportFiltered={exportFilteredHistory}
              onRequestClear={requestClearHistory}
              onLoadMore={loadMoreHistory}
              onRefresh={refreshData}
            />
          ) : null}

          {activeWorkspaceModule === 'memory' ? (
            <MemoryInspector
              memorySummary={memorySummary ?? null}
              dueCount={data?.memory.dueReviews.length ?? 0}
              upcomingCount={data?.memory.upcomingReviews.length ?? 0}
              leechCount={leechReviews.length}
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

      <CommandPalette
        commands={commandPaletteItems}
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onSearch={openGlobalSearchCommand}
      />

      {mysqlSettingsOpen ? (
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
          openCapabilitySettings={openCapabilitySettings}
          memoryDueCount={data?.memory.dueReviews.length ?? 0}
          initialTagSearch={systemTagSearchTerm}
          onClose={closeMysqlSettingsDialog}
          onDbConfigChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (patch) => setDbConfig(
            /* 中文注释：是什么：setDbConfig 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setDbConfig 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (current) => ({ ...current, ...patch }))}
          onTestDb={testDb}
          onInitializeDb={initializeDb}
          onApplyAutoTagRules={applyAutoTagRules}
          onCleanupUnusedTags={cleanupUnusedTags}
          onDeleteAutoTagRule={deleteAutoTagRule}
          onLoadTagCenter={loadTagCenter}
          onLoadTagSuggestions={loadTagSuggestions}
          onListAutoTagRules={listAutoTagRules}
          onRenameTag={renameTag}
          onMergeTags={mergeTags}
          onDeleteTag={deleteTag}
          onSaveAutoTagRule={saveAutoTagRule}
          onUpdateTagMeta={updateTagMeta}
          onApplyConfigTemplate={templateCenter.apply}
          onCopyConfigTemplate={templateCenter.copy}
          onDeleteConfigTemplate={templateCenter.remove}
          onRefreshConfigTemplates={() => void templateCenter.refresh()}
          onSaveCurrentConfigTemplate={templateCenter.saveCurrent}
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
          onImportBackup={importBackup}
          onExportDiagnosticBundle={exportDiagnosticBundle}
          onRefreshOpsStatus={refreshOpsStatus}
          onRefreshGovernance={refreshGovernanceData}
          onRunDataDiagnostics={runDataDiagnostics}
          onRunMediaConsistencyCheck={runMediaConsistencyCheck}
          onRestoreRecycleEntry={restoreRecycleEntry}
          onUndoOperationEntry={undoOperationEntry}
          onLoadAccessAudit={loadAccessAudit}
          onRevokeAccessSessions={revokeAccessSessions}
        />
      ) : null}

      {isResultFullscreen ? (
        <section
          className={fullscreenBackgroundClassName}
          style={fullscreenBackgroundStyle}
          role="dialog"
          aria-modal="true"
          aria-label="结果预览"
        >
          <FullscreenDynamicBackground
            asset={fullscreenBackground}
            motionEnabled={fullscreenBackgroundMotionActive}
            profile={fullscreenBackgroundRenderProfile}
            quality={fullscreenBackgroundQuality}
          />
          <div className="result-fullscreen-panel">
            <header className="result-fullscreen-header">
              <div>
                <span className="eyebrow">结果预览</span>
                <strong>{resultCount} 条</strong>
              </div>
              <div className="button-row result-fullscreen-toolbar" role="toolbar" aria-label="结果预览工具栏">
                <div className="result-fullscreen-control-group" role="group" aria-label="视图设置">
                  <ResultDisplayModeToggle mode={resultDisplayMode} onChange={updateResultDisplayMode} />
                  <ResultDensityToggle density={resultDensity} onChange={updateResultDensity} />
                </div>
                <div className="result-fullscreen-control-group" role="group" aria-label="效果设置">
                  <NativeButton
                    className={displayDiagnosticsVisible ? 'native-action-button active' : 'native-action-button'}
                    type="button"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
                  >
                    <Settings size={17} />
                    <span>诊断</span>
                  </NativeButton>
                  <NativeButton
                    className="native-action-button"
                    type="button"
                    title="随机切换背景"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => pickFullscreenBackground(true)}
                    disabled={!statusOk || backgroundAssetsLoading}
                  >
                    <RefreshCw size={17} />
                    <span>换背景</span>
                  </NativeButton>
                  <NativeButton
                    className="native-action-button"
                    type="button"
                    title="打开图片背景库"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => setBackgroundLibraryOpen(true)}
                  >
                    <ImagePlus size={17} />
                    <span>背景库</span>
                  </NativeButton>
                  <NativeButton
                    className={fullscreenBackgroundMotionActive ? 'native-action-button active' : 'native-action-button'}
                    type="button"
                    title={fullscreenBackgroundViewportFallback ? '当前设备使用静态背景' : '全屏背景动态'}
                    aria-pressed={fullscreenBackgroundMotionActive}
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => updateFullscreenBackgroundMotion(!fullscreenBackgroundMotionEnabled)}
                    disabled={fullscreenBackgroundViewportFallback}
                  >
                    <Sparkles size={17} />
                    <span>动态</span>
                  </NativeButton>
                </div>
                <div className="result-fullscreen-control-group result-fullscreen-action-group" role="group" aria-label="结果操作">
                  <NativeButton
                    className="native-action-button"
                    type="button"
                    title="复制结果"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => copyResult()}
                    disabled={!resultText}
                  >
                    <Copy size={17} />
                    <span>复制</span>
                  </NativeButton>
                  <NativeButton
                    className="native-action-button"
                    type="button"
                    title="导出结果"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => exportResult()}
                    disabled={!resultText}
                  >
                    <Download size={17} />
                    <span>导出</span>
                  </NativeButton>
                  <NativeButton
                    className="native-icon-action"
                    type="button"
                    title="关闭全屏预览"
                    aria-label="关闭全屏预览"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => {
                      setBackgroundLibraryOpen(false)
                      setIsResultFullscreen(false)
                    }}
                  >
                    <X size={20} />
                  </NativeButton>
                </div>
              </div>
            </header>

            <div className="result-fullscreen-body">
              <div className="result-fullscreen-stream">
                {hasStructuredResult && resultMediaPayload ? (
                  <div className="result-fullscreen-media">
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
                      fullscreen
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
                      fullscreen
                    />
                    <LoadMoreButton
                      hiddenCount={hiddenResultCount}
                      pageSize={resultPageSize}
                      onLoad={loadMoreResults}
                    />
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {backgroundLibraryOpen ? (
        <BackgroundLibraryPanel
          assets={backgroundAssets}
          page={backgroundPage}
          summary={backgroundSummary}
          query={backgroundQuery}
          selectedId={fullscreenBackground?.id ?? null}
          loading={backgroundAssetsLoading}
          uploading={backgroundUploading}
          onClose={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setBackgroundLibraryOpen(false)}
          onRefresh={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => loadBackgroundAssets()}
          onQueryChange={updateBackgroundQuery}
          onLoadMore={loadMoreBackgroundAssets}
          onUpload={uploadBackgroundFiles}
          onSelect={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (asset) => {
            setFullscreenBackground(asset)
            setBackgroundLibraryOpen(false)
          }}
          onViewDetail={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (asset) => setBackgroundDetailAsset(asset)}
          onUpdate={updateBackgroundAsset}
          onDelete={deleteBackgroundAsset}
        />
      ) : null}

      {backgroundDetailAsset ? (
        <BackgroundAssetDetailDialog
          asset={backgroundDetailAsset}
          selected={fullscreenBackground?.id === backgroundDetailAsset.id}
          onClose={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setBackgroundDetailAsset(null)}
          onSelect={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (asset) => {
            setFullscreenBackground(asset)
            setBackgroundDetailAsset(asset)
          }}
        />
      ) : null}

      {smartSeparatorPreview ? (
        <SmartSeparatorPreviewDialog
          preview={smartSeparatorPreview}
          onApply={applySmartSeparatorPreview}
          onCancel={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
          visibleItems={visibleImportReportItems}
          counts={importReportCounts}
          ocrQualityText={importReportOcrQuality.ocrItems ? documentOcrQualitySummaryText(importReportOcrQuality) : ''}
          virtualEnabled={importReportVirtual.enabled}
          virtualBefore={importReportVirtual.before}
          virtualAfter={importReportVirtual.after}
          virtualContainerRef={importReportVirtual.containerRef}
          onSearchChange={setImportReportSearch}
          onFilterChange={setImportReportFilter}
          onClose={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setImportReportSession(null)}
          onRetryFailed={retryFailedImportSession}
          onRetryItem={retryImportItem}
          onExportJson={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (session) => exportImportSessionReport(session, 'json')}
          onExportCsv={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (session, items) => exportImportSessionReport(session, 'csv', items)}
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
          onUpdateMeta={(patch) => updateMaterialMeta(materialDetailViewer.item, patch)}
          onRetry={retryMaterialDetailViewer}
          onModeChange={changeMaterialDetailMode}
          onReloadVersions={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => loadMaterialDetailVersions(materialDetailViewer.item.id)}
          onSelectVersion={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (versionId) => dispatchMaterialDetailVersion({ type: 'select', versionId })}
          onRestoreVersion={restoreMaterialVersion}
          restoreVersionDisabledReason={materialVersionRestoreDisabledReason}
          onToggleDiagnostics={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
          onCopyDisplay={copyDisplayItem}
          onToggleExpanded={toggleMaterialDetailExpanded}
          onOpenImage={openImageViewer}
        />
      ) : null}

      {complexEditorItem ? (
        <section
          className="material-editor-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="编辑复杂素材"
          aria-busy={busy || complexEditorLoading}
          data-dialog-busy={busy || complexEditorLoading ? 'true' : undefined}
          onPaste={handleComplexEditorPaste}
        >
          <div className="material-editor-dialog">
            <header className="material-editor-header">
              <div>
                <span className="eyebrow">{materialTypeLabel(complexEditorItem)}</span>
                <strong>编辑复杂素材</strong>
              </div>
              <NativeButton className="native-icon-action" title="关闭" onClick={closeComplexMaterialEditor}>
                <X size={20} />
              </NativeButton>
            </header>

            <div className="material-editor-body">
              <div className="material-editor-fields">
                <label>
                  <span>素材标题</span>
                  <NativeTextField
                    value={complexEditorTitle}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => setComplexEditorTitle(event.target.value)}
                    placeholder="素材标题，可不填"
                    maxLength={200}
                    disabled={complexEditorLoading}
                  />
                </label>
                <label className="material-editor-text-field">
                  <div className="field-title-row">
                    <span>文本内容</span>
                    <em>{complexEditorTextSummary}</em>
                  </div>
                  <div className="code-input-shell">
                    <NativeTextArea
                      className="code-textarea"
                      value={complexEditorText}
                      onChange={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => setComplexEditorText(event.target.value)}
                      placeholder="整段文本会继续作为一条素材"
                      spellCheck={false}
                      disabled={complexEditorLoading}
                    />
                  </div>
                </label>
                <div className="material-editor-options">
                  <label className="check-option">
                    <NativeTextField
                      type="checkbox"
                      checked={complexEditorEnabled}
                      onChange={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => setComplexEditorEnabled(event.target.checked)}
                    />
                    <span>参与随机</span>
                  </label>
                  <label>
                    <span>权重</span>
                    <NativeTextField
                      type="number"
                      min={0}
                      step={0.1}
                      value={complexEditorWeight}
                      onChange={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => setComplexEditorWeight(Number(event.target.value))}
                    />
                  </label>
                </div>
              </div>

              <div className="material-editor-gallery">
                <div className="material-editor-gallery-head">
                  <div>
                    <span className="eyebrow">图片内容</span>
                    <strong>{complexEditorAssets.length + complexEditorNewImages.length} 张</strong>
                  </div>
                  <NativeButton
                    className="native-action-button"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => complexEditorImageInputRef.current?.click()}
                    disabled={complexEditorLoading || complexEditorAssets.length + complexEditorNewImages.length >= 30}
                  >
                    <ImagePlus size={17} />
                    <span>添加图片</span>
                  </NativeButton>
                </div>

                {complexEditorLoading ? (
                  <div className="native-empty-state">正在读取素材详情...</div>
                ) : complexEditorAssets.length || complexEditorNewImages.length ? (
                  <div className="material-image-grid">
                    {complexEditorAssets.map(
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (asset, index) => {
                      const imageSrc = materialAssetImageSrc(asset, 'thumbnail')
                      const fullSrc = materialAssetImageSrc(asset, 'full')
                      const previewImages = previewImagesFromAssets(complexEditorAssets)
                      return (
                      <figure className="material-image-tile" key={asset.id}>
                        {imageSrc ? (
                          <img
                            src={imageSrc}
                            alt={asset.fileName}
                            loading="lazy"
                            decoding="async"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () =>
                              openImageViewer(
                                previewImages,
                                previewImages.findIndex(
                                  /* 中文注释：是什么：findIndex 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 findIndex 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  (item) => item.src === fullSrc),
                              )
                            }
                          />
                        ) : (
                          <div className="material-image-missing">图片文件缺失</div>
                        )}
                        <figcaption>
                          <span title={asset.fileName}>{asset.fileName}</span>
                          <small>{formatFileSize(asset.fileSize)}</small>
                        </figcaption>
                        <div className="image-order-actions">
                          <NativeButton
                            className="native-icon-action compact"
                            title="上移图片"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => moveComplexEditorAsset(index, -1)}
                            disabled={index === 0}
                          >
                            <ArrowUp size={14} />
                          </NativeButton>
                          <NativeButton
                            className="native-icon-action compact"
                            title="下移图片"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => moveComplexEditorAsset(index, 1)}
                            disabled={index === complexEditorAssets.length - 1}
                          >
                            <ArrowDown size={14} />
                          </NativeButton>
                        </div>
                        <NativeButton
                          className="native-icon-action compact danger"
                          title="移除图片"
                          onClick={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () =>
                            requestConfirm({
                              eyebrow: '移除素材图片',
                              title: asset.fileName,
                              description: '确认从这条复杂素材中移除这张图片？需要点击保存后才会真正生效。',
                              confirmText: '确认移除',
                              danger: true,
                              // 中文注释：是什么：onConfirm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onConfirm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
                              onConfirm: () =>
                                setComplexEditorAssets(
                                  /* 中文注释：是什么：setComplexEditorAssets 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexEditorAssets 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  (current) =>
                                  current.filter(
                                    /* 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                    (entry) => entry.id !== asset.id),
                                ),
                            })
                          }
                        >
                          <Trash2 size={15} />
                        </NativeButton>
                      </figure>
                      )
                    })}
                    {complexEditorNewImages.map(
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (file, index) => (
                      <figure
                        className="material-image-tile material-image-new"
                        key={`${file.name}:${file.size}:${file.lastModified}`}
                      >
                        <LocalImagePreview
                          file={file}
                          onOpen={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            (source) =>
                            openImageViewer(
                              [{ src: source, fileName: file.name, fileSize: file.size }],
                              0,
                            )
                          }
                        />
                        <figcaption>
                          <span title={file.name}>{file.name}</span>
                          <small>新图片 · {formatFileSize(file.size)}</small>
                        </figcaption>
                        <div className="image-order-actions">
                          <NativeButton
                            className="native-icon-action compact"
                            title="上移图片"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => moveComplexEditorNewImage(index, -1)}
                            disabled={index === 0}
                          >
                            <ArrowUp size={14} />
                          </NativeButton>
                          <NativeButton
                            className="native-icon-action compact"
                            title="下移图片"
                            onClick={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              () => moveComplexEditorNewImage(index, 1)}
                            disabled={index === complexEditorNewImages.length - 1}
                          >
                            <ArrowDown size={14} />
                          </NativeButton>
                        </div>
                        <NativeButton
                          className="native-icon-action compact danger"
                          title="移除图片"
                          onClick={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () =>
                            setComplexEditorNewImages(
                              /* 中文注释：是什么：setComplexEditorNewImages 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setComplexEditorNewImages 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              (current) =>
                              current.filter(
                                /* 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                (_, currentIndex) => currentIndex !== index),
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </NativeButton>
                      </figure>
                    ))}
                  </div>
                ) : (
                  <NativeEmptyState
                    className="native-empty-state material-image-empty"
                    icon={<ImagePlus size={22} />}
                    title="当前没有图片"
                    description="可以拖拽图片、粘贴图片，或从设备选择图片加入这条素材。"
                    action={(
                      <NativeButton className="native-action-button" type="button" onClick={
                        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => complexEditorImageInputRef.current?.click()}>
                        <Upload size={16} />
                        <span>选择图片</span>
                      </NativeButton>
                    )}
                  />
                )}

                <div
                  className={isDraggingEditorImages ? 'image-drop-zone dragging' : 'image-drop-zone'}
                  tabIndex={0}
                  onDragEnter={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => {
                    event.preventDefault()
                    setIsDraggingEditorImages(true)
                  }}
                  onDragOver={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => event.preventDefault()}
                  onDragLeave={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => {
                    event.preventDefault()
                    if (event.currentTarget === event.target) setIsDraggingEditorImages(false)
                  }}
                  onDrop={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => {
                    event.preventDefault()
                    setIsDraggingEditorImages(false)
                    addComplexEditorImages(Array.from(event.dataTransfer.files))
                  }}
                >
                  <Upload size={22} />
                  <div className="image-drop-copy">
                    <strong>添加图片</strong>
                    <span>拖拽图片、粘贴截图，或从电脑/手机相册选择。</span>
                  </div>
                  <NativeButton
                    className="native-action-button image-drop-action"
                    leadingIcon={<Upload size={16} />}
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => complexEditorImageInputRef.current?.click()}
                  >
                    选择图片
                  </NativeButton>
                </div>
                <NativeTextField
                  ref={complexEditorImageInputRef}
                  className="visually-hidden native-file-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => {
                    addComplexEditorImages(Array.from(event.target.files ?? []))
                    event.currentTarget.value = ''
                  }}
                />
              </div>
            </div>

            <footer className="material-editor-footer">
              <span>删除图片、追加图片等修改仅在保存后生效</span>
              <div className="button-row">
                <NativeButton className="native-action-button" onClick={closeComplexMaterialEditor}>
                  取消
                </NativeButton>
                <NativeButton
                  className="native-action-button primary"
                  onClick={saveComplexMaterialEditor}
                  disabled={busy || complexEditorLoading}
                >
                  <Save size={17} />
                  <span>保存修改</span>
                </NativeButton>
              </div>
            </footer>
          </div>
        </section>
      ) : null}

      {quoteManagerOpen ? (
        <section
          className="quote-manager-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="随机语录管理"
          aria-busy={busy}
          data-dialog-busy={busy ? 'true' : undefined}
        >
          <div className="quote-manager">
            <header className="quote-manager-header">
              <div>
                <span className="eyebrow">语录库</span>
                <strong>随机语录管理</strong>
              </div>
              <NativeButton
                className="native-icon-action"
                title="关闭"
                onClick={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => setQuoteManagerOpen(false)}
              >
                <X size={20} />
              </NativeButton>
            </header>

            <div className="quote-manager-body">
              <aside className="quote-group-panel">
                <div className="group-create">
                  <NativeTextField
                    value={newQuoteGroupName}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => setNewQuoteGroupName(event.target.value)}
                    onKeyDown={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => {
                      if (event.key === 'Enter') createQuoteGroup()
                    }}
                    placeholder="新语录库"
                  />
                  <NativeButton
                    className="native-icon-action primary"
                    title="新增语录库"
                    onClick={createQuoteGroup}
                    disabled={busy || !newQuoteGroupName.trim()}
                  >
                    <Plus size={18} />
                  </NativeButton>
                </div>

                <div className="quote-group-list">
                  {data?.quoteGroups.map(
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (group) => (
                    <div
                      className={group.id === selectedQuoteGroupId ? 'quote-group-row active' : 'quote-group-row'}
                      key={group.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={group.id === selectedQuoteGroupId}
                      onClick={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => {
                        setSelectedQuoteGroupId(group.id)
                        setCurrentQuoteId(null)
                      }}
                      onKeyDown={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        (event) => {
                        if (event.target !== event.currentTarget) return
                        if (event.key !== 'Enter' && event.key !== ' ') return
                        event.preventDefault()
                        setSelectedQuoteGroupId(group.id)
                        setCurrentQuoteId(null)
                      }}
                    >
                      <div className="quote-group-main">
                        {renamingQuoteGroupId === group.id ? (
                          <NativeTextField
                            value={renameQuoteGroupValue}
                            onChange={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              (event) => setRenameQuoteGroupValue(event.target.value)}
                            onKeyDown={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              (event) => {
                              if (event.key === 'Enter') renameQuoteGroup()
                            }}
                            autoFocus
                          />
                        ) : (
                          <>
                            <strong>{group.name}</strong>
                            <span>{group.itemCount} 条</span>
                          </>
                        )}
                      </div>
                      <div className="row-actions">
                        {renamingQuoteGroupId === group.id ? (
                          <>
                            <NativeButton
                              className="native-icon-action compact primary"
                              title="保存"
                              onClick={
                                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                (event) => {
                                event.stopPropagation()
                                renameQuoteGroup()
                              }}
                            >
                              <Check size={15} />
                            </NativeButton>
                            <NativeButton
                              className="native-icon-action compact"
                              title="取消"
                              onClick={
                                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                (event) => {
                                event.stopPropagation()
                                setRenamingQuoteGroupId(null)
                              }}
                            >
                              <X size={15} />
                            </NativeButton>
                          </>
                        ) : (
                          <>
                            <NativeButton
                              className="native-icon-action compact"
                              title="重命名"
                              onClick={
                                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                (event) => {
                                event.stopPropagation()
                                setRenamingQuoteGroupId(group.id)
                                setRenameQuoteGroupValue(group.name)
                              }}
                            >
                              <Pencil size={15} />
                            </NativeButton>
                            <NativeButton
                              className="native-icon-action compact danger"
                              title="删除语录库"
                              onClick={
                                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                (event) => {
                                event.stopPropagation()
                                requestDeleteQuoteGroup(group)
                              }}
                              disabled={busy || (data?.quoteGroups.length ?? 0) <= 1}
                            >
                              <Trash2 size={15} />
                            </NativeButton>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </aside>

              <section className="quote-editor-panel">
                <div className="quote-editor-head">
                  <div>
                    <span className="eyebrow">当前语录库</span>
                    <strong>{selectedQuoteGroup?.name ?? '未选择'}</strong>
                  </div>
                  <div className="stat-strip">
                    <span>{quoteItemsForGroup.length} 条</span>
                    <span>{enabledQuoteItems.length} 可用</span>
                    <span>权重 {quoteWeightSummary.totalWeight.toFixed(1)}</span>
                    <span>{quoteWeightSummary.pinnedCount} 固定</span>
                  </div>
                </div>

                <NativeTextArea
                  ref={quoteInputRef}
                  className="quote-input"
                  value={quoteInput}
                  onChange={
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => setQuoteInput(event.target.value)}
                  placeholder="批量输入语录，一行一句"
                  spellCheck={false}
                />

                <div className="toolbar split">
                  <span className="helper-text">保存时自动跳过当前语录库内重复内容</span>
                  <div className="button-row">
                    <NativeButton
                      className="native-action-button"
                      onClick={importQuotes}
                      disabled={busy || !selectedQuoteGroup}
                    >
                      <Upload size={17} />
                      <span>导入</span>
                    </NativeButton>
                    <NativeButton
                      className="native-action-button"
                      onClick={exportQuoteGroup}
                      disabled={busy || !quoteItemsForGroup.length}
                    >
                      <Download size={17} />
                      <span>导出</span>
                    </NativeButton>
                    <NativeButton
                      className="native-action-button primary"
                      onClick={addQuotes}
                      disabled={busy || !selectedQuoteGroup || !quoteInput.trim()}
                    >
                      <Save size={17} />
                      <span>保存语录</span>
                    </NativeButton>
                  </div>
                </div>

                <div className="list-tools quote-list-tools">
                  <NativeSearchField
                    fieldClassName="search-box"
                    value={quoteSearchTerm}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => setQuoteSearchTerm(event.target.value)}
                    placeholder="搜索语录"
                  />
                  <NativeMenu
                    className="filter-select"
                    value={quoteStatusFilter}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => setQuoteStatusFilter(event.target.value as QuoteStatusFilter)}
                    title="语录状态"
                  >
                    <option value="all">全部状态</option>
                    <option value="enabled">仅启用</option>
                    <option value="disabled">仅停用</option>
                    <option value="pinned">仅固定</option>
                  </NativeMenu>
                  <NativeMenu
                    className="filter-select"
                    value={quoteTagFilter}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => setQuoteTagFilter(event.target.value)}
                    title="语录标签"
                  >
                    <option value="">全部标签</option>
                    {quoteTagOptions.map(
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (tag) => (
                      <option value={tag} key={tag}>
                        #{tag}
                      </option>
                    ))}
                  </NativeMenu>
                  <NativeMenu
                    className="filter-select"
                    value={quoteSortMode}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => setQuoteSortMode(event.target.value as QuoteSortMode)}
                    title="语录排序"
                  >
                    <option value="updated_desc">最近更新</option>
                    <option value="created_desc">最近添加</option>
                    <option value="weight_desc">权重高到低</option>
                    <option value="weight_asc">权重低到高</option>
                    <option value="pinned_first">固定优先</option>
                  </NativeMenu>
                  <NativeButton
                    className="native-action-button"
                    onClick={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => refreshQuote(true)}
                    disabled={!enabledQuoteItems.length}
                  >
                    <Shuffle size={17} />
                    <span>随机</span>
                  </NativeButton>
                </div>

                <div className="quote-item-list">
                  {filteredQuoteItems.length ? (
                    filteredQuoteItems.map(
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (quote) => (
                      <article className="quote-item-row" key={quote.id}>
                        <label className="native-switch">
                          <NativeTextField
                            type="checkbox"
                            checked={quote.enabled}
                            onChange={
                              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                              (event) =>
                              updateQuoteItem(quote, { enabled: event.target.checked })
                            }
                            disabled={busy}
                          />
                          <span />
                        </label>

                        <div className="quote-item-content">
                          {editingQuoteId === quote.id ? (
                            <div className="quote-edit-form">
                              <NativeTextArea
                                value={editingQuoteValue}
                                onChange={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  (event) => setEditingQuoteValue(event.target.value)}
                                spellCheck={false}
                                autoFocus
                              />
                              <label>
                                <span>权重</span>
                                <NativeTextField
                                  type="number"
                                  min={0}
                                  step={0.1}
                                  value={editingQuoteWeight}
                                  onChange={
                                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                    (event) =>
                                    setEditingQuoteWeight(Number(event.target.value))
                                  }
                                />
                              </label>
                            </div>
                          ) : (
                            <>
                              <strong>{quote.value}</strong>
                              <span>
                                权重 {quote.weight}
                                {' · '}点击 {quote.clickCount ?? 0}
                                {quote.pinned ? ' · 已固定' : ''}
                                {quoteTags(quote).length
                                  ? ` · ${quoteTags(quote).map(
                                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                    (tag) => `#${tag}`).join(' ')}`
                                  : ''}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="row-actions">
                          {editingQuoteId === quote.id ? (
                            <>
                              <NativeButton
                                className="native-icon-action compact primary"
                                title="保存"
                                onClick={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  () => saveEditingQuote(quote)}
                                disabled={busy || !editingQuoteValue.trim()}
                              >
                                <Check size={15} />
                              </NativeButton>
                              <NativeButton
                                className="native-icon-action compact"
                                title="取消"
                                onClick={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  () => setEditingQuoteId(null)}
                                disabled={busy}
                              >
                                <X size={15} />
                              </NativeButton>
                            </>
                          ) : (
                            <>
                              <NativeButton
                                className={quote.pinned ? 'native-icon-action compact primary' : 'native-icon-action compact'}
                                title={quote.pinned ? '取消固定' : '固定显示'}
                                onClick={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  () => updateQuoteItem(quote, { pinned: !quote.pinned })}
                                disabled={busy}
                              >
                                <Pin size={15} />
                              </NativeButton>
                              <NativeButton
                                className="native-icon-action compact"
                                title="编辑"
                                onClick={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  () => startEditQuote(quote)}
                                disabled={busy}
                              >
                                <Pencil size={15} />
                              </NativeButton>
                              <NativeButton
                                className="native-icon-action compact danger"
                                title="删除"
                                onClick={
                                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                                  () => requestDeleteQuoteItem(quote)}
                                disabled={busy}
                              >
                                <Trash2 size={15} />
                              </NativeButton>
                            </>
                          )}
                        </div>
                      </article>
                    ))
                  ) : (
                    <NativeEmptyState
                      className="native-empty-state"
                      icon={<Quote size={22} />}
                      title="当前没有匹配语录"
                      description={quoteItemsForGroup.length ? '可以重置搜索和筛选条件查看全部语录。' : '可以在上方输入语录内容后保存到当前语录库。'}
                      action={quoteItemsForGroup.length ? (
                        <NativeButton
                          className="native-action-button"
                          type="button"
                          onClick={
                            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () => {
                            setQuoteSearchTerm('')
                            setQuoteStatusFilter('all')
                            setQuoteTagFilter('')
                          }}
                        >
                          <RefreshCw size={16} />
                          <span>重置筛选</span>
                        </NativeButton>
                      ) : (
                        <NativeButton className="native-action-button primary" type="button" onClick={
                          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                          () => quoteInputRef.current?.focus()}>
                          <Plus size={16} />
                          <span>添加语录</span>
                        </NativeButton>
                      )}
                    />
                  )}
                </div>
              </section>
            </div>
          </div>
        </section>
      ) : null}

      {documentImportOpen ? (
        <Suspense fallback={null}>
          <DocumentImportDialog
            disabled={!statusOk || busy}
            groups={data?.groups ?? []}
            groupName={selectedGroup?.name ?? null}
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
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setImportPreview(null)}
          onStrategyChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (strategy) =>
            setImportPreview(
              /* 中文注释：是什么：setImportPreview 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImportPreview 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setConfirmAction(null)}
          onConfirm={confirmRequestedAction}
        />
      ) : null}

      {imageViewer ? (
        <ImagePreviewViewer
          viewer={imageViewer}
          onClose={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setImageViewer(null)}
          onMove={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (index) =>
            setImageViewer(
              /* 中文注释：是什么：setImageViewer 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setImageViewer 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (current) => (current ? { ...current, index } : current))
          }
        />
      ) : null}

      {activeMemoryReview ? (
        <MemoryStudyDialog
          review={activeMemoryReview}
          detail={memoryReviewDetail}
          busy={busy}
          answerVisible={memoryAnswerVisible}
          studyError={memoryStudyError}
          noteDraft={memoryNoteDraft}
          visibleLimit={memoryReviewVisibleLimit}
          mediaPageSize={MEDIA_RESULT_PAGE_SIZE}
          textPageSize={MEMORY_REVIEW_PAGE_SIZE}
          fallbackItems={fallbackMemoryReviewItems}
          density={resultDensity}
          displayMode={resultDisplayMode}
          displayConfig={activeResultDisplayConfig}
          displayConfigs={groupDisplayConfigs}
          expandedKeys={expandedResultKeys}
          showDiagnostics={effectiveDisplayDiagnosticsVisible}
          onClose={closeMemoryReview}
          onNoteDraftChange={setMemoryNoteDraft}
          onSaveNote={saveMemoryReviewNote}
          onShowAnswer={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => {
            setMemoryAnswerVisible(true)
            setMemoryStudyError('')
            setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
          }}
          onLoadMorePayload={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setMemoryReviewVisibleLimit(
            /* 中文注释：是什么：setMemoryReviewVisibleLimit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setMemoryReviewVisibleLimit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (limit) => limit + MEDIA_RESULT_PAGE_SIZE)}
          onLoadMoreText={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => setMemoryReviewVisibleLimit(
            /* 中文注释：是什么：setMemoryReviewVisibleLimit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setMemoryReviewVisibleLimit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (limit) => limit + MEMORY_REVIEW_PAGE_SIZE)}
          onRate={rateMemoryReview}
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
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => {
            setMemoryTimeline([])
            setMemoryTimelineTitle('')
          }}
        />
      ) : null}
    </AppShell>
  )
}


export default App
