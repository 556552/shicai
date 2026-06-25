import {
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  CalendarDays,
  Check,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  Database,
  Download,
  FileText,
  History,
  ImagePlus,
  Layers,
  ListPlus,
  Maximize2,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Save,
  Search,
  Settings,
  Shuffle,
  Trash2,
  Upload,
  Undo2,
  X,
} from 'lucide-react'
import {
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { readSheet } from 'read-excel-file/browser'
import './App.css'
import { DocumentImportDialog } from './DocumentImportDialog'
import {
  callBackend,
  clearAccessToken,
  downloadBackupZipFromBrowser,
  downloadTextFileFromBrowser,
  isBrowserRuntime,
  loadOpsStatusFromBrowser,
  pickBinaryFileFromBrowser,
  restoreBackupZipFromBrowser,
  saveAccessToken,
} from './backend'
import {
  DEFAULT_SMART_SEPARATOR_OPTIONS,
  smartInsertSeparators,
  type DocumentImportDraft,
  type DocumentSaveResult,
  type SmartSeparatorMode,
  type SmartSeparatorResult,
} from './documentImport'
import {
  buildImportPreviewRows,
  importAcceptedCount,
  importPreviewCounts,
  mergeTaggedText,
  type ImportConflictStrategy,
  type ImportPreviewRow,
  type ImportPreviewState,
  type ImportTarget,
} from './importPreview'
import {
  aggregateWeightedItems as aggregateWeightedMaterials,
  createSeededRandom,
  createWeightedSampler,
  formatResult,
  parseResultForFullscreen,
  type ExtendedOutputFormat,
  weightedPick,
  weightedSampleWithoutRepeat,
  type WeightedValue,
} from './random'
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
  DISPLAY_PRESETS,
  displayCopyText,
  displayModeLabel,
  normalizeDisplayConfig,
  type DisplayFieldMapping,
  type DisplayItem,
  type MaterialGroupDisplayConfig,
  type ResultDisplayMode,
} from './displayEngine'
import type {
  ImageViewerState,
  MaterialAsset,
  MediaHistoryItem,
  MediaHistoryPayload,
  PreviewImage,
  ResultDensity,
  ResultPayloadMeta,
} from './resultTypes'

type DbConfig = {
  host: string
  port: number
  user: string
  password: string
  database: string
}

type ConnectionStatus = {
  ok: boolean
  message: string
}

type AppSettings = {
  defaultGroupId: number | null
  defaultAllowRepeat: boolean
  defaultOutputFormat: ExtendedOutputFormat
  autoDeduplicate: boolean
  includeIndex: boolean
  resultDisplayMode: ResultDisplayMode
  resultDensity: ResultDensity
  theme: string
  language: string
  memoryEnabled: boolean
  memoryAutoAddHistory: boolean
  memoryNotifyTime: string
  memoryMaxDailyReviews: number
  memoryDesiredRetention: number
}

type SmartSeparatorSettings = {
  separator: string
  minChars: number
  maxChars: number
  smartMode: SmartSeparatorMode
}

type SmartSeparatorPreviewState = {
  sourceText: string
  settings: SmartSeparatorSettings
  result: SmartSeparatorResult
}

type MaterialGroup = {
  id: number
  name: string
  displayConfig: MaterialGroupDisplayConfig
  createdAt: string
  updatedAt: string
  itemCount: number
}

type MaterialItem = {
  id: number
  groupId: number
  itemType: MediaHistoryItem['itemType']
  title: string | null
  value: string
  tags?: string[]
  enabled: boolean
  weight: number
  contentHash: string | null
  assetCount: number
  createdAt: string
  updatedAt: string
}

type MaterialDetail = {
  item: MaterialItem
  assets: MaterialAsset[]
}

type MaterialDetailViewer = MaterialDetail & {
  loading: boolean
  errorMessage?: string
}

type QuoteGroup = {
  id: number
  name: string
  createdAt: string
  updatedAt: string
  itemCount: number
}

type QuoteItem = {
  id: number
  groupId: number
  value: string
  tags?: string[]
  enabled: boolean
  weight: number
  pinned: boolean
  createdAt: string
  updatedAt: string
}

type TagStat = {
  name: string
  materialCount: number
  quoteCount: number
}

type GenerationHistory = {
  id: number
  groupId: number | null
  groupName: string | null
  sourceLabel: string | null
  countRequested: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  includeIndex: boolean
  favorite?: boolean
  ruleSnapshot?: GenerationRuleSnapshot | null
  hasMedia: boolean
  resultPreview: string
  resultLength: number
  createdAt: string
}

type HistoryResultDetail = {
  text: string
  payload: MediaHistoryPayload | null
  assets: MaterialAsset[]
}

type SaveGenerationHistoryResult = {
  historyId: number
  data: AppData
}

type GenerationRuleSnapshot = {
  countRequested: number
  allowRepeat: boolean
  includeIndex: boolean
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  useMixedGroups: boolean
  groupRatios: Record<number, number>
  randomSeed: string
  excludePreviousResult: boolean
  activeMixedGroupIds: number[]
  groupId: number | null
  sourceLabel: string | null
}

type ServerOpsStatus = {
  ok: boolean
  service: string
  startedAt: string
  time: string
  uptimeSeconds: number
  database: {
    ok: boolean
    latencyMs?: number
    host?: string
    database?: string
    message?: string
  }
  disk: {
    ok: boolean
    freeBytes?: number
    totalBytes?: number
    usedPercent?: number
    message?: string
  }
  backup: {
    kind: string
    successfulAt: string
    assetBytes: number
    warningCount: number
  } | null
  backupFiles?: Array<{
    name: string
    path: string
    sizeBytes: number
    modifiedAt: string
    hasChecksum: boolean
  }>
  restoreDrills?: string[]
  alertHistory?: Array<{
    time: string
    ok: boolean
    statusCode: number
    alerts: string[]
  }>
  imageStorage?: {
    ok: boolean
    fileCount: number
    totalBytes: number
    message?: string
  }
  displayObservations?: {
    ok: boolean
    totalCount: number
    feedbackCount: number
    expandCount?: number
    lowQualityCount: number
    averageScore: number
    message?: string
    topRiskFlags: Array<{ flag: string; count: number }>
    recent: Array<{
      eventType: string
      itemKey: string | null
      kind: string | null
      preferredMode: string | null
      qualityScore: number
      riskFlags: string[]
      createdAt: string
    }>
  }
  alerts?: Array<{
    code: string
    level: string
    message: string
  }>
  logs: {
    accessLogPath: string
    errorLogPath: string
    auditLogPath?: string
  }
}

type GenerationPreset = {
  id: number
  name: string
  countRequested: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  includeIndex: boolean
  createdAt: string
  updatedAt: string
}

type MemorySummary = {
  totalPlans: number
  totalReviews: number
  reviewedCount: number
  pendingCount: number
  dueCount: number
  overdueCount: number
  todayDueCount: number
  leechCount: number
  recallRate: number
  completionRate: number
  shouldNotify: boolean
  notificationDate: string
  notificationText: string
}

type MemoryReview = {
  id: number
  planId: number
  historyId: number
  stage: number
  intervalMinutes: number
  intervalLabel: string
  dueAt: string
  status: 'pending' | 'reviewed' | 'skipped' | 'postponed'
  reviewedAt: string | null
  postponedUntil: string | null
  effectiveDueAt: string
  groupId: number | null
  groupName: string | null
  sourceLabel: string | null
  countRequested: number
  outputFormat: ExtendedOutputFormat
  includeIndex: boolean
  memoryState: 'learning' | 'review' | 'relearning'
  difficulty: number
  stabilityDays: number
  desiredRetention: number
  reviewCount: number
  lapseCount: number
  algorithmVersion: string
  retrievability: number
  rating: MemoryRating | null
  resultPreview: string
  resultLength: number
  historyCreatedAt: string
}

type MemoryDayCount = {
  date: string
  count: number
}

type MemoryData = {
  summary: MemorySummary
  dueReviews: MemoryReview[]
  upcomingReviews: MemoryReview[]
  dayCounts: MemoryDayCount[]
}

type AppData = {
  dbConfig: DbConfig
  status: ConnectionStatus
  settings: AppSettings
  groups: MaterialGroup[]
  activeGroupId: number | null
  items: MaterialItem[]
  history: GenerationHistory[]
  presets: GenerationPreset[]
  quoteGroups: QuoteGroup[]
  quoteItems: QuoteItem[]
  tagStats?: TagStat[]
  memory: MemoryData
}

type MutationResult = {
  message: string
  data: AppData
}

type ImportCapacityResult = {
  ok: boolean
  freeBytes: number
  totalBytes: number
  stagingBytes: number
  requiredBytes: number
  watermarkBytes: number
  warning: string
}

type ImportSessionStatus =
  | 'pending'
  | 'preparing'
  | 'queued'
  | 'running'
  | 'paused'
  | 'cancelled'
  | 'failed'
  | 'completed'
  | 'rolled_back'

type ImportItemStatus =
  | 'draft'
  | 'rendered'
  | 'compressed'
  | 'uploaded'
  | 'saved'
  | 'skipped'
  | 'failed'
  | 'rolled_back'

type ImportTaskItem = {
  id: number
  sessionId: number
  clientItemId: string
  targetGroupId: number | null
  status: ImportItemStatus
  itemType: string
  title: string
  textPreview: string
  tags: string[]
  sourceMeta: Record<string, unknown> | null
  materialItemId: number | null
  stagingFilePath: string
  errorMessage: string
  retryCount: number
  sortOrder: number
  updatedAt: string
}

type ImportTaskSession = {
  id: number
  sessionKey: string
  targetGroupId: number | null
  targetGroupName: string | null
  status: ImportSessionStatus
  sourceType: string
  sourceFileName: string
  sourceFileSize: number
  sourceFileHash: string
  config: Record<string, unknown> | null
  targetPolicy: Record<string, unknown> | null
  priority: number
  lockedBy: string | null
  lockedAt: string | null
  heartbeatAt: string | null
  nextRetryAt: string | null
  retryCount: number
  totalCount: number
  preparedCount: number
  uploadedCount: number
  savedCount: number
  skippedCount: number
  failedCount: number
  estimatedBytes: number
  checkpoint: Record<string, unknown> | null
  errorMessage: string
  startedAt: string | null
  completedAt: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
  items: ImportTaskItem[]
}

type ImportReportFilter = 'all' | ImportItemStatus | 'pending'
type ImportCleanupScope = 'finished' | 'failed' | 'all'

type LastSave = {
  groupId: number
  itemIds: number[]
  values: string[]
}

type MaterialInputMode = 'lines' | 'complex'

type ComplexMaterialDraft = {
  id: string
  title: string
  text: string
  images: File[]
  tags?: string[]
  sourceLabel?: string
  pageNumber?: number
  targetGroupId?: number
}

type ComplexSaveDraft = Pick<ComplexMaterialDraft, 'title' | 'text' | 'images' | 'tags' | 'sourceLabel' | 'pageNumber' | 'targetGroupId'>

type ComplexMaterialPayload = {
  title: string
  text: string
  tags?: string[]
  images: Array<{
    fileName: string
    mimeType: string
    dataBase64: string
  }>
}

type ResultSource = {
  historyId: number | null
  label: string
}

type MaterialStatusFilter = 'all' | 'enabled' | 'disabled'
type MaterialTypeFilter = 'all' | MediaHistoryItem['itemType'] | 'multiline'
type MaterialWeightFilter = 'all' | 'zero' | 'positive' | 'heavy'
type MaterialSortMode = 'updated_desc' | 'created_desc' | 'weight_desc' | 'weight_asc' | 'type_asc'
type HistorySortMode = 'newest' | 'oldest' | 'count_desc' | 'length_desc'
type HistoryQueryPayload = {
  groupId: number | null
  selectedGroupId: number | null
  groupFilter: string
  searchTerm: string
  date: string
  favoriteOnly: boolean
  sortMode: HistorySortMode
}
type QuoteStatusFilter = 'all' | 'enabled' | 'disabled' | 'pinned'
type QuoteSortMode = 'updated_desc' | 'created_desc' | 'weight_desc' | 'weight_asc' | 'pinned_first'
type PwaInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}
type UploadProgress = {
  done: number
  total: number
  label: string
  phase?: string
  cancelable?: boolean
}
type ImportResult = {
  fileName: string
  content: string
}

type RightTab = 'generator' | 'mysql' | 'history' | 'memory'
type MobileView = 'groups' | 'materials' | RightTab
type AccessState = 'checking' | 'locked' | 'unlocked'
type MemoryRating = 'again' | 'hard' | 'good' | 'easy'

type ConfirmAction = {
  eyebrow: string
  title: string
  description: string
  confirmText: string
  danger?: boolean
  onConfirm: () => Promise<void> | void
}

function previewImagesFromAssets(assets: MaterialAsset[]): PreviewImage[] {
  return assets
    .filter((asset): asset is MaterialAsset & { dataUrl: string } => Boolean(asset.dataUrl))
    .map((asset) => ({
      src: asset.dataUrl,
      fileName: asset.fileName,
      fileSize: asset.fileSize,
    }))
}

type AccessStatus = {
  required: boolean
  authenticated: boolean
}

type AccessVerification = {
  token: string
  message: string
}

type BackupAssetData = {
  fileName: string
  mimeType: string
  fileSize?: number
  contentHash?: string | null
  sortOrder?: number
  assetPath?: string
  dataBase64?: string
}

type BackupData = {
  version: number
  exportedAt: string
  assetBytes?: number
  warnings?: string[]
  defaultGroupName: string | null
  settings: AppSettings
  groups: Array<{
    name: string
    items: Array<{
      backupId?: string
      itemType?: string
      title?: string | null
      value?: string
      enabled?: boolean
      weight?: number
      contentHash?: string | null
      assets?: BackupAssetData[]
    }>
  }>
  quoteGroups?: Array<{
    name: string
    items?: Array<{
      value: string
      enabled?: boolean
      weight?: number
      pinned?: boolean
    }>
  }>
  history: Array<{
    backupId?: string
    groupName: string | null
    sourceLabel?: string | null
    countRequested: number
    allowRepeat: boolean
    outputFormat: ExtendedOutputFormat
    outputTemplate?: string
    includeIndex: boolean
    result: string
    resultItemKeys?: string[]
    media?: {
      sequence: string[]
      items: Array<{
        sourceKey: string
        itemType: string
        title?: string | null
        text?: string
        assets?: BackupAssetData[]
      }>
    } | null
    createdAt: string
  }>
  presets?: GenerationPreset[]
  memoryPlans?: Array<Record<string, unknown>>
  memoryReviews?: Array<Record<string, unknown>>
  memoryReviewLogs?: Array<Record<string, unknown>>
}

const DEFAULT_DB_CONFIG: DbConfig = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: 'random_token_studio',
}

const OUTPUT_FORMATS: Array<{ value: ExtendedOutputFormat; label: string }> = [
  { value: 'lines', label: '逐行' },
  { value: 'comma', label: '逗号' },
  { value: 'space', label: '空格' },
  { value: 'tab', label: '制表符' },
  { value: 'table', label: '表格' },
  { value: 'template', label: '模板' },
]

const SAMPLE_TEXT = [
  '1',
  '2',
  '3',
  '1.1',
  '1.2',
  '1.3.1',
  '第一',
  '第二',
  '第三',
  '第三点一',
  'first',
  'second',
].join('\n')

const MAX_GENERATION_COUNT = 10000
const MAX_COMPLEX_MATERIAL_ITEMS = 2500
const MAX_COMPLEX_IMAGE_BATCH_ITEMS = 120
const MAX_COMPLEX_BATCH_BYTES = 48 * 1024 * 1024
const MEDIA_RESULT_PAGE_SIZE = 100
const COMPACT_RESULT_PAGE_SIZE = 200
const MATERIAL_DETAIL_CACHE_LIMIT = 80
const DEFAULT_TEMPLATE = '{序号}. {内容}'
const MEMORY_REVIEW_PAGE_SIZE = 300
const IMPORT_PRIORITY_OPTIONS = [
  { value: 0, label: '普通' },
  { value: 10, label: '高' },
  { value: 50, label: '紧急' },
]
const IMPORT_CLEANUP_SCOPES: Record<ImportCleanupScope, { label: string; statuses: ImportSessionStatus[] }> = {
  finished: { label: '已结束', statuses: ['completed', 'cancelled', 'rolled_back'] },
  failed: { label: '失败任务', statuses: ['failed'] },
  all: { label: '全部非活动', statuses: ['completed', 'cancelled', 'failed', 'rolled_back'] },
}
const IMPORT_PENDING_ITEM_STATUSES = new Set<ImportItemStatus>(['draft', 'rendered', 'compressed', 'uploaded'])
const MEMORY_NOTICE_KEY = 'random-token-studio-memory-notice-date'
const HISTORY_FAVORITES_KEY = 'random-token-studio-history-favorites'
const DISPLAY_DIAGNOSTICS_KEY = 'random-token-studio-display-diagnostics'
const DISPLAY_FEEDBACK_KEY = 'random-token-studio-display-feedback'
const SMART_SEPARATOR_SETTINGS_KEY = 'random-token-studio-smart-separator-settings'
const IMPORT_FILE_ACCEPT =
  '.txt,.csv,.tsv,.json,.xlsx,text/plain,text/csv,text/tab-separated-values,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const IMAGE_OPTIMIZE_MIN_BYTES = 10 * 1024
const IMAGE_OPTIMIZE_MAX_DIMENSION = 1920
const IMAGE_OPTIMIZE_QUALITY = 0.86
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [dbConfig, setDbConfig] = useState<DbConfig>(DEFAULT_DB_CONFIG)
  const [opsStatus, setOpsStatus] = useState<ServerOpsStatus | null>(null)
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
  const [editingQuoteId, setEditingQuoteId] = useState<number | null>(null)
  const [editingQuoteValue, setEditingQuoteValue] = useState('')
  const [editingQuoteWeight, setEditingQuoteWeight] = useState(1)
  const [materialInputMode, setMaterialInputMode] = useState<MaterialInputMode>('lines')
  const [bulkInput, setBulkInput] = useState(SAMPLE_TEXT)
  const [complexTitle, setComplexTitle] = useState('')
  const [complexText, setComplexText] = useState('')
  const [smartSeparatorSettings, setSmartSeparatorSettings] = useState<SmartSeparatorSettings>(() => readSmartSeparatorSettings())
  const [complexSeparator, setComplexSeparator] = useState(() => smartSeparatorSettings.separator)
  const [smartSeparatorPreview, setSmartSeparatorPreview] = useState<SmartSeparatorPreviewState | null>(null)
  const [complexImages, setComplexImages] = useState<File[]>([])
  const [complexDrafts, setComplexDrafts] = useState<ComplexMaterialDraft[]>([])
  const [documentImportOpen, setDocumentImportOpen] = useState(false)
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
  const [materialDetailExpandedKeys, setMaterialDetailExpandedKeys] = useState<Set<string>>(() => new Set())
  const [searchTerm, setSearchTerm] = useState('')
  const [materialStatusFilter, setMaterialStatusFilter] = useState<MaterialStatusFilter>('all')
  const [materialTypeFilter, setMaterialTypeFilter] = useState<MaterialTypeFilter>('all')
  const [materialWeightFilter, setMaterialWeightFilter] = useState<MaterialWeightFilter>('all')
  const [materialTagFilter, setMaterialTagFilter] = useState('')
  const [materialSortMode, setMaterialSortMode] = useState<MaterialSortMode>('updated_desc')
  const [editingItemId, setEditingItemId] = useState<number | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [editingWeight, setEditingWeight] = useState(1)
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(() => new Set())
  const [moveTargetGroupId, setMoveTargetGroupId] = useState<number | null>(null)
  const [batchTagValue, setBatchTagValue] = useState('')
  const [lastSave, setLastSave] = useState<LastSave | null>(null)
  const [generationCount, setGenerationCount] = useState(100)
  const [allowRepeat, setAllowRepeat] = useState(true)
  const [includeIndex, setIncludeIndex] = useState(false)
  const [autoDeduplicate, setAutoDeduplicate] = useState(true)
  const [outputFormat, setOutputFormat] = useState<ExtendedOutputFormat>('lines')
  const [outputTemplate, setOutputTemplate] = useState(DEFAULT_TEMPLATE)
  const [useMixedGroups, setUseMixedGroups] = useState(false)
  const [groupRatios, setGroupRatios] = useState<Record<number, number>>({})
  const [selectedMixedGroupIds, setSelectedMixedGroupIds] = useState<Set<number>>(() => new Set())
  const [randomSeed, setRandomSeed] = useState('')
  const [excludePreviousResult, setExcludePreviousResult] = useState(false)
  const [lastGeneratedItemIds, setLastGeneratedItemIds] = useState<Set<number>>(() => new Set())
  const [resultText, setResultText] = useState('')
  const [resultCount, setResultCount] = useState(0)
  const [resultDisplayFormat, setResultDisplayFormat] = useState<ExtendedOutputFormat>('lines')
  const [resultDisplayIncludeIndex, setResultDisplayIncludeIndex] = useState(false)
  const [resultMediaPayload, setResultMediaPayload] = useState<MediaHistoryPayload | null>(null)
  const [resultMediaAssets, setResultMediaAssets] = useState<MaterialAsset[]>([])
  const [resultMediaVisibleLimit, setResultMediaVisibleLimit] = useState(MEDIA_RESULT_PAGE_SIZE)
  const [resultSource, setResultSource] = useState<ResultSource | null>(null)
  const [resultDensity, setResultDensity] = useState<ResultDensity>('standard')
  const [resultDisplayMode, setResultDisplayMode] = useState<ResultDisplayMode>('auto')
  const [displayDiagnosticsVisible, setDisplayDiagnosticsVisible] = useState(() =>
    readStoredBoolean(DISPLAY_DIAGNOSTICS_KEY, false),
  )
  const [expandedResultKeys, setExpandedResultKeys] = useState<Set<string>>(() => new Set())
  const [isResultFullscreen, setIsResultFullscreen] = useState(false)
  const [rightTab, setRightTab] = useState<RightTab>('generator')
  const [historySearchTerm, setHistorySearchTerm] = useState('')
  const [historyGroupFilter, setHistoryGroupFilter] = useState('current')
  const [historyDateFilter, setHistoryDateFilter] = useState('')
  const [historyFavoriteOnly, setHistoryFavoriteOnly] = useState(false)
  const [historySortMode, setHistorySortMode] = useState<HistorySortMode>('newest')
  const [favoriteHistoryIds, setFavoriteHistoryIds] = useState<Set<number>>(() =>
    readStoredNumberSet(HISTORY_FAVORITES_KEY),
  )
  const [mobileView, setMobileView] = useState<MobileView>('generator')
  const [accessState, setAccessState] = useState<AccessState>(
    isBrowserRuntime() ? 'checking' : 'unlocked',
  )
  const [accessPassword, setAccessPassword] = useState('')
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null)
  const [presetName, setPresetName] = useState('')
  const [memoryTimeline, setMemoryTimeline] = useState<MemoryReview[]>([])
  const [memoryTimelineTitle, setMemoryTimelineTitle] = useState('')
  const [memoryActionNotice, setMemoryActionNotice] = useState('')
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  const [pwaPrompt, setPwaPrompt] = useState<PwaInstallPromptEvent | null>(null)
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreviewState | null>(null)
  const [importSessions, setImportSessions] = useState<ImportTaskSession[]>([])
  const [importReportSession, setImportReportSession] = useState<ImportTaskSession | null>(null)
  const [importReportFilter, setImportReportFilter] = useState<ImportReportFilter>('all')
  const [importCleanupScope, setImportCleanupScope] = useState<ImportCleanupScope>('finished')
  const [activeMemoryReview, setActiveMemoryReview] = useState<MemoryReview | null>(null)
  const [memoryReviewText, setMemoryReviewText] = useState('')
  const [memoryReviewDetail, setMemoryReviewDetail] = useState<HistoryResultDetail | null>(null)
  const [memoryAnswerVisible, setMemoryAnswerVisible] = useState(false)
  const [memoryStudyError, setMemoryStudyError] = useState('')
  const [memoryReviewVisibleLimit, setMemoryReviewVisibleLimit] = useState(MEMORY_REVIEW_PAGE_SIZE)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const bulkTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexTextAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexImageInputRef = useRef<HTMLInputElement | null>(null)
  const complexEditorImageInputRef = useRef<HTMLInputElement | null>(null)
  const saveCancelRequestedRef = useRef(false)
  const confirmDialogKeyboardRef = useRef({
    confirm: () => {},
    cancel: () => {},
  })
  const complexDraftGroupRef = useRef<number | null>(null)
  const bulkInputGroupRef = useRef<number | null>(null)
  const bulkInputSnapshotRef = useRef(SAMPLE_TEXT)
  const autoLoadedHistoryGroupRef = useRef<number | null>(null)
  const currentImportSessionRef = useRef<ImportTaskSession | null>(null)
  const materialDetailCacheRef = useRef(new Map<string, MaterialDetail>())
  const materialDetailTriggerRef = useRef<HTMLElement | null>(null)
  const materialDetailDialogRef = useRef<HTMLDivElement | null>(null)
  const browserMode = isBrowserRuntime()
  const browserAddress = typeof window === 'undefined' ? '' : window.location.origin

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
      setConfirmAction(null)
    },
  }

  function focusAfterStateUpdate(element: HTMLElement | null) {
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

    window.requestAnimationFrame(() => {
      try {
        element.focus({ preventScroll: true })
      } catch {
        element.focus()
      }
      scrollParents.forEach((snapshot) => {
        snapshot.element.scrollLeft = snapshot.left
        snapshot.element.scrollTop = snapshot.top
      })
      window.scrollTo(windowScroll.x, windowScroll.y)
    })
  }

  const applyData = useCallback((next: AppData) => {
    const groupChanged = bulkInputGroupRef.current !== next.activeGroupId
    const nextBulkInput = materialsTextForGroup(next.items, next.activeGroupId)
    bulkInputGroupRef.current = next.activeGroupId
    setBulkInput((current) => {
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
    setGroupRatios((current) => {
      const nextRatios = { ...current }
      next.groups.forEach((group) => {
        nextRatios[group.id] ??= 1
      })
      return nextRatios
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
  }, [])

  const loadDataForGroup = useCallback(async (groupId: number | null) => {
    try {
      const next = await callBackend<AppData>('load_app_data', { groupId })
      applyData(next)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }, [applyData])

  useEffect(() => {
    if (!browserMode) {
      return
    }

    let cancelled = false
    callBackend<AccessStatus>('access_status')
      .then((status) => {
        if (cancelled) return
        setAccessState(!status.required || status.authenticated ? 'unlocked' : 'locked')
      })
      .catch((error) => {
        if (cancelled) return
        clearAccessToken()
        setAccessState('locked')
        setNotice(errorMessage(error))
      })

    return () => {
      cancelled = true
    }
  }, [browserMode])

  useEffect(() => {
    if (accessState !== 'unlocked') return
    const timer = window.setTimeout(() => {
      loadDataForGroup(null)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [accessState, loadDataForGroup])

  useEffect(() => {
    if (!browserMode) return

    const handleOnline = () => {
      setIsOnline(true)
      setNotice('网络已恢复，正在刷新数据')
      void loadDataForGroup(selectedGroupId)
    }
    const handleOffline = () => {
      setIsOnline(false)
      setNotice('网络已断开，已进入离线浏览模式')
    }
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setPwaPrompt(event as PwaInstallPromptEvent)
    }
    const handleAppInstalled = () => {
      setPwaPrompt(null)
      setNotice('已安装到桌面')
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [browserMode, loadDataForGroup, selectedGroupId])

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

  useEffect(() => {
    if (!isResultFullscreen && !activeMemoryReview && !complexEditorItem && !imageViewer) return

    const previousOverflow = document.body.style.overflow
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsResultFullscreen(false)
        setActiveMemoryReview(null)
        setMemoryReviewText('')
        setMemoryReviewDetail(null)
        setMemoryAnswerVisible(false)
        setMemoryStudyError('')
        setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
        setComplexEditorItem(null)
        setImageViewer(null)
      }
    }

    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeMemoryReview, complexEditorItem, imageViewer, isResultFullscreen])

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
      }, 0)
      return () => {
        cancelled = true
        window.clearTimeout(timer)
      }
    }

    let cancelled = false
    callBackend<HistoryResultDetail>('load_history_detail', { id: latestHistory.id })
      .then((detail) => {
        if (cancelled) return
        applyHistoryDetail(latestHistory, detail)
        setResultSource({
          historyId: latestHistory.id,
          label: `当前素材库上次历史：${historySourceName(latestHistory)} · ${latestHistory.createdAt}`,
        })
      })
      .catch((error) => {
        if (!cancelled) {
          autoLoadedHistoryGroupRef.current = null
          setNotice(`历史记录加载失败：${errorMessage(error)}`)
        }
      })

    return () => {
      cancelled = true
    }
  }, [data?.activeGroupId, data?.history, data?.status.ok, selectedGroupId])

  useEffect(() => {
    const summary = data?.memory.summary
    if (!summary?.shouldNotify || !summary.notificationDate || !summary.notificationText) return
    if (window.localStorage.getItem(MEMORY_NOTICE_KEY) === summary.notificationDate) return
    window.localStorage.setItem(MEMORY_NOTICE_KEY, summary.notificationDate)
    const timer = window.setTimeout(() => setNotice(summary.notificationText), 0)
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('蓍蔡复习提醒', { body: summary.notificationText })
    }
    return () => window.clearTimeout(timer)
  }, [data?.memory.summary])

  useEffect(() => {
    if (accessState !== 'unlocked' || !data?.status.ok) return
    const timer = window.setInterval(() => {
      loadDataForGroup(selectedGroupId)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [accessState, data?.status.ok, loadDataForGroup, selectedGroupId])

  useEffect(() => {
    if (!browserMode || accessState !== 'unlocked') return
    const timer = window.setTimeout(() => {
      loadOpsStatusFromBrowser<ServerOpsStatus>()
        .then(setOpsStatus)
        .catch(() => undefined)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [accessState, browserMode])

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
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setUploadProgress(null)
      setBusy(false)
    }
  }

  function cancelCurrentSave() {
    saveCancelRequestedRef.current = true
    setNotice('正在取消保存，当前文件或批次处理完成后会停止')
  }

  function requestConfirm(action: ConfirmAction) {
    setConfirmAction(action)
  }

  function openImageViewer(images: PreviewImage[], index: number) {
    const available = images.filter((image) => image.src)
    if (!available.length) return
    setImageViewer({
      images: available,
      index: Math.min(Math.max(0, index), available.length - 1),
    })
  }

  async function confirmRequestedAction() {
    const action = confirmAction
    if (!action) return
    await action.onConfirm()
    setConfirmAction(null)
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

  useEffect(() => {
    if (!materialDetailViewer) return
    const frame = window.requestAnimationFrame(() => {
      const dialog = materialDetailDialogRef.current
      const firstFocusable = dialog ? focusableElements(dialog)[0] : null
      const focusTarget = firstFocusable ?? dialog
      focusTarget?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [materialDetailViewer?.item.id])

  const historyQueryPayload = useMemo<HistoryQueryPayload>(() => ({
    groupId: selectedGroupId,
    selectedGroupId,
    groupFilter: historyGroupFilter,
    searchTerm: historySearchTerm,
    date: historyDateFilter,
    favoriteOnly: historyFavoriteOnly,
    sortMode: historySortMode,
  }), [
    historyDateFilter,
    historyFavoriteOnly,
    historyGroupFilter,
    historySearchTerm,
    historySortMode,
    selectedGroupId,
  ])

  const selectedHistory = useMemo(() => {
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
    () => uniqueTags(currentItems.flatMap(materialTags)),
    [currentItems],
  )

  const filteredItems = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase()
    return currentItems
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
    materialSortMode,
    materialStatusFilter,
    materialTagFilter,
    materialTypeFilter,
    materialWeightFilter,
    searchTerm,
  ])

  const enabledItems = useMemo(
    () => currentItems.filter((item) => item.enabled),
    [currentItems],
  )

  const availableUniqueValueCount = useMemo(
    () => aggregateWeightedMaterials(buildWeightedPool(enabledItems)).length,
    [enabledItems],
  )

  const activeMixedGroupIds = useMemo(() => {
    if (!data) return []
    return data.groups
      .filter((group) => selectedMixedGroupIds.has(group.id) && normalizedWeight(groupRatios[group.id] ?? 1) > 0)
      .map((group) => group.id)
  }, [data, groupRatios, selectedMixedGroupIds])

  const selectedPreset = useMemo(
    () => data?.presets.find((preset) => preset.id === selectedPresetId) ?? null,
    [data?.presets, selectedPresetId],
  )

  const selectedQuoteGroup = useMemo(
    () => data?.quoteGroups.find((group) => group.id === selectedQuoteGroupId) ?? null,
    [data?.quoteGroups, selectedQuoteGroupId],
  )

  const quoteItemsForGroup = useMemo(() => {
    if (!data || selectedQuoteGroupId === null) return []
    return data.quoteItems.filter((item) => item.groupId === selectedQuoteGroupId)
  }, [data, selectedQuoteGroupId])

  const enabledQuoteItems = useMemo(
    () => quoteItemsForGroup.filter((item) => item.enabled && item.value.trim()),
    [quoteItemsForGroup],
  )

  const quoteTagOptions = useMemo(
    () => uniqueTags(quoteItemsForGroup.flatMap(quoteTags)),
    [quoteItemsForGroup],
  )

  const quoteWeightSummary = useMemo(() => {
    const enabled = quoteItemsForGroup.filter((item) => item.enabled)
    const totalWeight = enabled.reduce((sum, item) => sum + normalizedWeight(item.weight), 0)
    const pinnedCount = quoteItemsForGroup.filter((item) => item.pinned).length
    return { totalWeight, pinnedCount }
  }, [quoteItemsForGroup])

  const filteredQuoteItems = useMemo(() => {
    const keyword = quoteSearchTerm.trim().toLowerCase()
    return quoteItemsForGroup
      .filter((item) => {
        if (quoteStatusFilter === 'enabled' && !item.enabled) return false
        if (quoteStatusFilter === 'disabled' && item.enabled) return false
        if (quoteStatusFilter === 'pinned' && !item.pinned) return false
        const tags = quoteTags(item)
        if (quoteTagFilter && !tags.includes(quoteTagFilter)) return false
        if (!keyword) return true
        return item.value.toLowerCase().includes(keyword) || tags.some((tag) => tag.includes(keyword.replace(/^#/, '')))
      })
      .sort((left, right) => {
        if (quoteSortMode === 'created_desc') return timeValue(right.createdAt) - timeValue(left.createdAt)
        if (quoteSortMode === 'weight_desc') return normalizedWeight(right.weight) - normalizedWeight(left.weight)
        if (quoteSortMode === 'weight_asc') return normalizedWeight(left.weight) - normalizedWeight(right.weight)
        if (quoteSortMode === 'pinned_first') return Number(right.pinned) - Number(left.pinned)
        return timeValue(right.updatedAt) - timeValue(left.updatedAt)
      })
  }, [quoteItemsForGroup, quoteSearchTerm, quoteSortMode, quoteStatusFilter, quoteTagFilter])

  const currentQuote = useMemo(
    () => data?.quoteItems.find((item) => item.id === currentQuoteId) ?? null,
    [currentQuoteId, data?.quoteItems],
  )

  const fallbackResultItems = useMemo(
    () => parseResultForFullscreen(resultText, resultDisplayFormat, resultDisplayIncludeIndex),
    [resultText, resultDisplayFormat, resultDisplayIncludeIndex],
  )
  const complexTextSummary = useMemo(() => formatTextStats(complexText), [complexText])
  const complexEditorTextSummary = useMemo(
    () => formatTextStats(complexEditorText),
    [complexEditorText],
  )

  const memorySummary = data?.memory.summary
  const maxMemoryDayCount = useMemo(
    () => Math.max(1, ...(data?.memory.dayCounts.map((day) => day.count) ?? [0])),
    [data?.memory.dayCounts],
  )
  const fallbackMemoryReviewItems = useMemo(() => {
    if (!activeMemoryReview || !memoryAnswerVisible) return []
    return parseResultForFullscreen(
      memoryReviewText,
      activeMemoryReview.outputFormat,
      activeMemoryReview.includeIndex,
    )
  }, [activeMemoryReview, memoryAnswerVisible, memoryReviewText])
  const visibleMemoryReviewItems = useMemo(
    () => fallbackMemoryReviewItems.slice(0, memoryReviewVisibleLimit),
    [fallbackMemoryReviewItems, memoryReviewVisibleLimit],
  )
  const hiddenMemoryReviewCount = Math.max(
    0,
    fallbackMemoryReviewItems.length - visibleMemoryReviewItems.length,
  )
  const hasMemoryPayload = Boolean(memoryReviewDetail?.payload)
  const memoryPayloadTotal = memoryReviewDetail?.payload?.sequence.length ?? 0
  const visibleMemoryPayloadCount = Math.min(memoryReviewVisibleLimit, memoryPayloadTotal)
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

  useEffect(() => {
    if (!enabledQuoteItems.length) {
      const timer = window.setTimeout(() => setCurrentQuoteId(null), 0)
      return () => window.clearTimeout(timer)
    }
    if (currentQuoteId && enabledQuoteItems.some((item) => item.id === currentQuoteId)) {
      return
    }
    const pinnedQuote = enabledQuoteItems.find((item) => item.pinned)
    const nextQuoteId = (pinnedQuote ?? weightedPick(enabledQuoteItems)).id
    const timer = window.setTimeout(() => setCurrentQuoteId(nextQuoteId), 0)
    return () => window.clearTimeout(timer)
  }, [currentQuoteId, enabledQuoteItems])

  const statusOk = data?.status.ok ?? false
  const activeImportStatuses: ImportSessionStatus[] = ['pending', 'preparing', 'queued', 'running', 'paused', 'failed', 'cancelled']
  const runningImportSessions = importSessions.filter((session) =>
    activeImportStatuses.includes(session.status),
  )
  const recentImportSessions = importSessions.filter((session) => !activeImportStatuses.includes(session.status)).slice(0, 5)
  const visibleImportSessions = [
    ...runningImportSessions.slice(0, 3),
    ...recentImportSessions,
  ]
  const importReportItems = useMemo(
    () => importReportSession?.items.filter((item) => importReportFilterMatches(item, importReportFilter)) ?? [],
    [importReportFilter, importReportSession],
  )
  const importReportCounts = useMemo(
    () => importItemStatusCounts(importReportSession?.items ?? []),
    [importReportSession],
  )

  const refreshImportSessions = useCallback(async () => {
    if (!statusOk) return
    try {
      const sessions = await callBackend<ImportTaskSession[]>('list_import_sessions', { limit: 30 })
      setImportSessions(sessions)
      setImportReportSession((current) =>
        current ? sessions.find((session) => session.id === current.id) ?? null : null,
      )
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }, [statusOk])

  async function rollbackImportSession(session: ImportTaskSession) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('rollback_import_session', {
        sessionId: session.id,
      })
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
      const updated = await callBackend<ImportTaskSession>('enqueue_import_session', {
        sessionId: session.id,
        priority,
      })
      setImportReportSession((current) => (current?.id === updated.id ? importSessionWithFallbackItems(updated, current) : current))
      setNotice('导入任务已加入后台队列')
      await refreshImportSessions()
    })
  }

  async function updateImportSessionPriority(session: ImportTaskSession, priority: number) {
    await runAction(async () => {
      const updated = await callBackend<ImportTaskSession>('update_import_session_priority', {
        sessionId: session.id,
        priority,
      })
      setImportSessions((current) => upsertImportSession(current, updated))
      setImportReportSession((current) => (current?.id === updated.id ? importSessionWithFallbackItems(updated, current) : current))
      setNotice(`导入任务优先级已设为${importPriorityLabel(priority)}`)
    })
  }

  async function pauseImportSession(session: ImportTaskSession) {
    await runAction(async () => {
      await callBackend<ImportTaskSession>('pause_import_session', {
        sessionId: session.id,
      })
      setNotice('导入任务已暂停')
      await refreshImportSessions()
    })
  }

  async function cancelImportSession(session: ImportTaskSession) {
    await runAction(async () => {
      await callBackend<ImportTaskSession>('cancel_import_session', {
        sessionId: session.id,
      })
      setNotice('导入任务已取消，已保存内容可撤回，未保存项仍保留记录')
      await refreshImportSessions()
    })
  }

  async function retryFailedImportSession(session: ImportTaskSession) {
    await runAction(async () => {
      await callBackend<ImportTaskSession>('retry_failed_import_items', {
        sessionId: session.id,
      })
      setNotice('失败项已重新加入后台队列')
      await refreshImportSessions()
    })
  }

  async function retryImportItem(session: ImportTaskSession, item: ImportTaskItem) {
    await runAction(async () => {
      const updated = await callBackend<ImportTaskSession>('retry_import_item', {
        sessionId: session.id,
        itemId: item.id,
      })
      setImportReportSession((current) => importSessionWithFallbackItems(updated, current))
      setNotice('该失败项已重新加入后台队列')
      await refreshImportSessions()
    })
  }

  async function cleanupImportSessions() {
    const config = IMPORT_CLEANUP_SCOPES[importCleanupScope]
    requestConfirm({
      eyebrow: '清理导入任务',
      title: config.label,
      description: '会隐藏匹配的导入任务记录，并清理对应暂存文件；已导入素材不会被删除。',
      confirmText: '确认清理',
      danger: importCleanupScope !== 'finished',
      onConfirm: async () => {
        await runAction(async () => {
          const result = await callBackend<{ deletedCount: number; message: string }>('cleanup_import_sessions', {
            statuses: config.statuses,
            includeStaging: true,
          })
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
    const timer = window.setTimeout(() => void refreshImportSessions(), 0)
    return () => window.clearTimeout(timer)
  }, [refreshImportSessions, statusOk])

  useEffect(() => {
    if (!statusOk || rightTab !== 'history') return
    let cancelled = false
    callBackend<GenerationHistory[]>('load_history', historyQueryPayload)
      .then((history) => {
        if (cancelled) return
        setData((current) => current ? { ...current, history } : current)
      })
      .catch((error) => {
        if (!cancelled) setNotice(errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [historyQueryPayload, rightTab, statusOk])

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

  function loadMoreResults() {
    setResultMediaVisibleLimit((current) =>
      Math.min(resultDisplayTotal, current + resultPageSize),
    )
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

  function applyHistoryDetail(entry: GenerationHistory, detail: HistoryResultDetail, fullscreen = false) {
    setExpandedResultKeys(new Set())
    setResultText(detail.text)
    setResultCount(detail.payload?.sequence.length ?? entry.countRequested)
    setResultDisplayFormat(entry.outputFormat)
    setResultDisplayIncludeIndex(entry.includeIndex)
    setResultMediaPayload(detail.payload)
    setResultMediaAssets(detail.payload ? detail.assets : [])
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
    setLastGeneratedItemIds(new Set(detail.payload?.sequence ?? []))
    setResultSource({
      historyId: entry.id,
      label: `历史记录：${historySourceName(entry)} · ${entry.createdAt}`,
    })
    if (fullscreen) setIsResultFullscreen(true)
  }

  async function refreshData() {
    await loadDataForGroup(selectedGroupId)
  }

  async function initializeDb() {
    await runAction(async () => {
      const next = await callBackend<AppData>('initialize_database', { config: dbConfig })
      applyData(next)
      setNotice('MySQL 已准备好')
    })
  }

  async function testDb() {
    await runAction(async () => {
      const status = await callBackend<ConnectionStatus>('test_connection', { config: dbConfig })
      setNotice(status.message)
    })
  }

  async function refreshOpsStatus() {
    if (!browserMode) {
      setNotice('桌面模式不需要服务器运维状态')
      return
    }
    await runAction(async () => {
      const status = await loadOpsStatusFromBrowser<ServerOpsStatus>()
      setOpsStatus(status)
      setNotice(status.ok ? '服务器状态正常' : '服务器状态需要检查')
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
      const next = await callBackend<AppData>('save_app_settings', { settings: nextSettings })
      applyData(next)
    } catch (error) {
      setNotice(errorMessage(error))
    }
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
      await callBackend('record_display_observation', payload)
    } catch {
      appendStoredDisplayFeedback(payload)
    }
  }

  async function selectGroup(groupId: number) {
    if (!data?.status.ok || busy || groupId === selectedGroupId) return
    await runAction(async () => {
      const settings: AppSettings = {
        ...data.settings,
        autoDeduplicate,
        defaultAllowRepeat: allowRepeat,
        defaultOutputFormat: outputFormat,
        includeIndex,
        defaultGroupId: groupId,
      }
      const next = await callBackend<AppData>('save_app_settings', { settings })
      applyData(next)
    })
  }

  async function createGroup() {
    if (!newGroupName.trim()) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('create_group', { name: newGroupName })
      setNewGroupName('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function renameGroup() {
    if (renamingGroupId === null || !renameValue.trim()) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('rename_group', {
        id: renamingGroupId,
        name: renameValue,
      })
      setRenamingGroupId(null)
      setRenameValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function saveGroupDisplayConfig() {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    await runAction(async () => {
      const displayConfig = editableDisplayConfig(activeGroupDisplayConfig)
      const result = await callBackend<MutationResult>('save_group_display_config', {
        id: selectedGroup.id,
        displayConfig,
      })
      setGroupDisplayConfigDraft(null)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function confirmDeleteGroup() {
    if (!pendingDeleteGroup) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('delete_group', { id: pendingDeleteGroup.id })
      setPendingDeleteGroup(null)
      applyData(result.data)
      setNotice(result.message)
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

    await runAction(async () => {
      const result = await callBackend<MutationResult>('add_items', {
        groupId: activeGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
      })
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
        if (!existing.has(key) && next.length < 30) {
          existing.add(key)
          next.push(file)
        }
      }
      if (accepted.length && next.length >= 30) {
        setNotice('单条素材最多选择 30 张图片')
      }
      return next
    })
  }

  function clipboardImageFiles(event: ClipboardEvent, prefix: string) {
    const files: File[] = []
    const items = Array.from(event.clipboardData?.items ?? [])
    for (const [index, item] of items.entries()) {
      if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
      const file = item.getAsFile()
      if (!file) continue
      const fileName = file.name || `${prefix}-${dateStamp()}-${index + 1}${imageFileExtension(file.type)}`
      files.push(new File([file], fileName, { type: file.type, lastModified: Date.now() }))
    }
    return files
  }

  function handleComplexPaste(event: ClipboardEvent) {
    const files = clipboardImageFiles(event, 'pasted-image')
    if (!files.length) return
    event.preventDefault()
    addComplexImages(files)
    setNotice(`已粘贴 ${files.length} 张图片`)
  }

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

  function closeMaterialDetailViewer(restoreFocus = true) {
    const trigger = materialDetailTriggerRef.current
    setMaterialDetailViewer(null)
    setMaterialDetailExpandedKeys(new Set())
    materialDetailTriggerRef.current = null
    if (restoreFocus && trigger?.isConnected) {
      window.requestAnimationFrame(() => focusAfterStateUpdate(trigger))
    }
  }

  async function openMaterialDetailViewer(item: MaterialItem, trigger: HTMLElement | null) {
    materialDetailTriggerRef.current = trigger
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
      const detail = await callBackend<MaterialDetail>('get_material_detail', { id: item.id })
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

  function editMaterialFromDetail() {
    const item = materialDetailViewer?.item
    if (!item) return
    closeMaterialDetailViewer(false)
    beginMaterialEdit(item)
  }

  function beginMaterialEdit(item: MaterialItem) {
    if (isComplexMaterial(item)) {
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
    setComplexEditorLoading(true)
    try {
      const detail = await callBackend<MaterialDetail>('get_material_detail', { id: item.id })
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

  function addComplexEditorImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setNotice(warning)
    setComplexEditorNewImages((current) => {
      const available = Math.max(0, 30 - complexEditorAssets.length)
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
        setNotice('单条素材最多保留 30 张图片')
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
      const result = await callBackend<MutationResult>('update_complex_item', {
        id: itemId,
        title: complexEditorTitle,
        text: complexEditorText,
        enabled: complexEditorEnabled,
        weight: normalizedWeight(complexEditorWeight),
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
    const session = await callBackend<ImportTaskSession>('create_import_session', {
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
      },
      targetPolicy: { mode: hasPerItemTarget ? 'per_item' : 'single', fallbackGroupId: activeGroupId },
      totalCount: drafts.length,
      estimatedBytes: estimated.requestBytes,
      checkpoint: { savedCount: 0, batchIndex: 0 },
    })
    const items = drafts.map((draft, index) => ({
      clientItemId: importClientItemId(index),
      targetGroupId: draft.targetGroupId ?? activeGroupId,
      status: draft.images.length ? 'compressed' : 'draft',
      itemType: draft.images.length ? (draft.text.trim() ? 'mixed' : 'image') : 'text',
      title: draft.title,
      textPreview: draft.text,
      tags: draft.tags ?? [],
      sourceMeta: {
        sourceLabel: draft.sourceLabel ?? sourceFileName,
        pageNumber: draft.pageNumber ?? null,
        imageCount: draft.images.length,
        targetGroupId: draft.targetGroupId ?? activeGroupId,
      },
      originalSize: draft.images.reduce((sum, file) => sum + file.size, 0),
      compressedSize: draft.images.reduce((sum, file) => sum + file.size, 0),
      sortOrder: index,
    }))
    await callBackend('upsert_import_items', {
      sessionId: session.id,
      items: await enrichImportItemsWithWorker(drafts, items),
    })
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
      const updated = await callBackend<ImportTaskSession>('update_import_session', {
        sessionId: session.id,
        ...payload,
      })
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
      await callBackend('stage_import_item_asset', {
        sessionId: session.id,
        clientItemId,
        assetIndex,
        fileName: image.fileName,
        mimeType: image.mimeType,
        dataBase64: image.dataBase64,
      })
      uploadedImages += 1
      setUploadProgress({
        done: Math.min(progress.totalSteps, progress.processedItems + uploadedImages),
        total: progress.totalSteps,
        label: file.name,
        phase: `正在暂存第 ${progress.batchIndex + 1}/${progress.batchTotal} 批`,
        cancelable: true,
      })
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
    const storageWarning = await importStorageWarning(drafts)
    if (storageWarning) {
      setNotice(storageWarning)
      return { ok: false, savedCount: 0, failedMessage: storageWarning }
    }
    let savedCount = 0
    let failedMessage = ''
    let cancelled = false
    let skippedCount = 0
    let queued = false
    let importTask: Awaited<ReturnType<typeof createImportTaskForDrafts>> | null = null
    let activeImportSession: ImportTaskSession | null = null
    saveCancelRequestedRef.current = false
    await runAction(async () => {
      let uploadedImages = 0
      let processedItems = 0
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
      await callBackend<ImportTaskSession>('enqueue_import_session', {
        sessionId: importTask.session.id,
      })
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
    return { ok: queued && !cancelled, savedCount: queued ? drafts.length : savedCount, cancelled }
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
    if (!saveResult.savedCount) return
    setComplexDrafts((current) => current.slice(saveResult.savedCount))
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
    return saveComplexDraftEntries(
      drafts,
      selectedGroupId,
      `已从文档直接保存 ${drafts.length} 条素材`,
    )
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
      const result = await callBackend<MutationResult>('batch_delete_items', {
        ids: lastSave.itemIds,
        groupId: lastSave.groupId,
      })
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
      const textImport = await callBackend<ImportResult | null>('import_text_file')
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
          result = await callBackend<MutationResult>('update_item', {
            id: item.id,
            value: nextValue,
            enabled: nextEnabled,
            weight: nextWeight,
          })
          updatedCount += 1
        }
        if (values.length) {
          result = await callBackend<MutationResult>('add_items', {
            groupId: selectedGroupId,
            rawText: values.join('\n'),
            autoDeduplicate: preview.strategy !== 'keep',
          })
        }
        if (!result) {
          result = {
            message: '没有内容需要更新',
            data: await callBackend<AppData>('load_app_data', { groupId: selectedGroupId }),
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
          result = await callBackend<MutationResult>('update_quote', {
            id: quote.id,
            value: nextValue,
            enabled: nextEnabled,
            weight: nextWeight,
            pinned: quote.pinned,
            materialGroupId: selectedGroupId,
          })
          updatedCount += 1
        }
        if (values.length) {
          result = await callBackend<MutationResult>('add_quotes', {
            groupId: selectedQuoteGroupId,
            rawText: values.join('\n'),
            autoDeduplicate: preview.strategy !== 'keep',
            materialGroupId: selectedGroupId,
          })
        }
        if (!result) {
          result = {
            message: '没有内容需要更新',
            data: await callBackend<AppData>('load_app_data', { groupId: selectedGroupId }),
          }
        }
        applyData(result.data)
        setNotice(importResultMessage(preview, values.length, updatedCount, result.message))
      }
      setImportPreview(null)
    })
  }

  async function importText() {
    await openImportPreview('materials')
  }

  async function saveItem(id: number, enabled: boolean) {
    if (!editingValue.trim()) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('update_item', {
        id,
        value: editingValue,
        enabled,
        weight: normalizedWeight(editingWeight),
      })
      setEditingItemId(null)
      setEditingValue('')
      setEditingWeight(1)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function toggleItem(item: MaterialItem) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('update_item', {
        id: item.id,
        value: item.value,
        enabled: !item.enabled,
        weight: item.weight,
      })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function deleteItem(item: MaterialItem) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('delete_item', { id: item.id })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestDeleteItem(item: MaterialItem) {
    requestConfirm({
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
      const result = await callBackend<MutationResult>('batch_update_items', {
        ids,
        enabled,
        groupId: selectedGroupId,
      })
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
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
      const result = await callBackend<MutationResult>('batch_delete_items', {
        ids,
        groupId: selectedGroupId,
      })
      setPendingBatchDeleteIds([])
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function moveSelectedItems() {
    const ids = [...selectedItemIds]
    if (!ids.length || moveTargetGroupId === null) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('move_items', {
        ids,
        targetGroupId: moveTargetGroupId,
        groupId: selectedGroupId,
      })
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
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

    await runAction(async () => {
      let result: MutationResult | null = null
      let updatedCount = 0
      for (const item of textItems) {
        const nextValue = mergeTaggedText(item.value, `#${tag}`)
        if (nextValue.trim() === item.value.trim()) continue
        result = await callBackend<MutationResult>('update_item', {
          id: item.id,
          value: nextValue,
          enabled: item.enabled,
          weight: item.weight,
        })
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
      const result = await callBackend<MutationResult>('clear_group_items', {
        groupId: pendingClearGroup.id,
      })
      setPendingClearGroup(null)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function generate() {
    const count = Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1))
    if (count > MAX_GENERATION_COUNT) {
      setNotice(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
      return
    }

    await runAction(async () => {
      let sourceItems = enabledItems
      const historyGroupId: number | null = useMixedGroups ? null : selectedGroupId

      if (useMixedGroups) {
        if (activeMixedGroupIds.length === 0) {
          setNotice('请至少设置一个素材库比例')
          return
        }
        sourceItems = await callBackend<MaterialItem[]>('load_items_for_groups', {
          groupIds: activeMixedGroupIds,
        })
      }

      const weightedPool = buildWeightedPool(sourceItems, useMixedGroups ? groupRatios : undefined)
      if (weightedPool.length === 0) {
        setNotice(useMixedGroups ? '混合素材库没有可用素材' : '当前素材库没有可用素材')
        return
      }

      const filteredWeightedPool = excludePreviousResult
        ? weightedPool.filter((entry) => !lastGeneratedItemIds.has(entry.item.id))
        : weightedPool
      if (!filteredWeightedPool.length) {
        setNotice('排除上次结果后没有可用素材')
        return
      }

      const uniqueWeightedItems = aggregateWeightedMaterials(filteredWeightedPool)
      if (!allowRepeat && count > uniqueWeightedItems.length) {
        setNotice(`不重复模式最多生成 ${uniqueWeightedItems.length} 条`)
        return
      }

      const seed = randomSeed.trim()
      const random = seed ? createSeededRandom(seed) : undefined
      const weightedSampler = createWeightedSampler(filteredWeightedPool, random)
      const selections = allowRepeat
        ? Array.from({ length: count }, () => weightedSampler.pick())
        : weightedSampleWithoutRepeat(uniqueWeightedItems, count, random)
      const values = selections.map((selection) => selection.value)
      const resultItemIds = selections.map((selection) => selection.item.id)
      const resultMeta: ResultPayloadMeta = {
        algorithm: 'weighted-v2',
        generatedAt: new Date().toISOString(),
        allowRepeat,
        mixedMode: useMixedGroups,
        candidateCount: filteredWeightedPool.length,
        uniqueCandidateCount: uniqueWeightedItems.length,
        sourceGroupCount: useMixedGroups ? activeMixedGroupIds.length : 1,
        seed: seed || undefined,
        excludePreviousResult,
      }
      const ruleSnapshot: GenerationRuleSnapshot = {
        countRequested: count,
        allowRepeat,
        includeIndex,
        outputFormat,
        outputTemplate,
        useMixedGroups,
        groupRatios,
        randomSeed: seed,
        excludePreviousResult,
        activeMixedGroupIds,
        groupId: historyGroupId,
        sourceLabel: useMixedGroups ? '混合素材库' : null,
      }
      const generatedPayload = resultPayloadFromSelections(selections, resultMeta)

      const text = formatResult(values, outputFormat, includeIndex, outputTemplate)
      clearResultMedia()
      setExpandedResultKeys(new Set())
      setResultText(text)
      setResultCount(values.length)
      setResultDisplayFormat(outputFormat)
      setResultDisplayIncludeIndex(includeIndex)
      setResultMediaPayload(generatedPayload)
      setResultMediaAssets([])
      setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
      setLastGeneratedItemIds(new Set(resultItemIds))
      setResultSource({
        historyId: null,
        label: `本次生成：${useMixedGroups ? '混合素材库' : selectedGroup?.name ?? '当前素材库'}`,
      })
      setNotice(`已生成 ${values.length} 条`)

      if (statusOk) {
        try {
          const saved = await callBackend<SaveGenerationHistoryResult>('save_generation_history', {
            groupId: historyGroupId,
            sourceLabel: useMixedGroups ? '混合素材库' : null,
            countRequested: count,
            allowRepeat,
            outputFormat,
            includeIndex,
            result: text,
            resultItemIds,
            resultMeta,
            ruleSnapshot,
          })
          applyData(saved.data)
          setResultSource({
            historyId: saved.historyId,
            label: `本次生成：${useMixedGroups ? '混合素材库' : selectedGroup?.name ?? '当前素材库'}`,
          })
          const detail = await callBackend<HistoryResultDetail>('load_history_detail', {
            id: saved.historyId,
          })
          setResultMediaPayload(detail.payload ?? generatedPayload)
          setResultMediaAssets(detail.assets)
          setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
        } catch (error) {
          setNotice(`已生成，历史保存失败：${errorMessage(error)}`)
        }
      }
    })
  }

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

  async function exportResult(text = resultText) {
    if (!text.trim()) return
    const fileName = `random-results-${dateStamp()}.txt`
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, text)
      setNotice(`已下载：${exportedName}`)
      return
    }

    await runAction(async () => {
      const exportedPath = await callBackend<string | null>('export_text_file', {
        fileName,
        content: text,
      })
      if (exportedPath) {
        setNotice(`已导出：${exportedPath}`)
      }
    })
  }

  async function deleteHistory(id: number) {
    await runAction(async () => {
      const next = await callBackend<AppData>('delete_history', { id, groupId: selectedGroupId })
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
    requestConfirm({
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
      const next = await callBackend<AppData>('clear_history', historyQueryPayload)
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
    requestConfirm({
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
      const result = await callBackend<AccessVerification>('verify_access', {
        password: accessPassword,
      })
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
    persistSettings({
      defaultAllowRepeat: preset.allowRepeat,
      defaultOutputFormat: preset.outputFormat,
      includeIndex: preset.includeIndex,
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
      const result = await callBackend<MutationResult>('save_preset', {
        name,
        countRequested: generationCount,
        allowRepeat,
        outputFormat,
        outputTemplate,
        includeIndex,
        groupId: selectedGroupId,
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
      const result = await callBackend<MutationResult>('delete_preset', {
        id: selectedPreset.id,
        groupId: selectedGroupId,
      })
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
    requestConfirm({
      eyebrow: '删除规则预设',
      title: selectedPreset.name,
      description: '确认删除这个规则预设？不会影响素材、历史或当前生成结果。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: deletePreset,
    })
  }

  async function loadHistoryResult(entry: GenerationHistory) {
    return callBackend<string>('load_history_result', { id: entry.id })
  }

  async function loadHistoryDetail(entry: GenerationHistory) {
    return callBackend<HistoryResultDetail>('load_history_detail', { id: entry.id })
  }

  async function copyHistory(entry: GenerationHistory) {
    await runAction(async () => {
      const text = await loadHistoryResult(entry)
      await copyResult(text)
    })
  }

  async function exportHistory(entry: GenerationHistory) {
    await runAction(async () => {
      const text = await loadHistoryResult(entry)
      await exportResult(text)
    })
  }

  async function toggleHistoryFavorite(entry: GenerationHistory) {
    const nextFavorite = !historyFavorite(entry, favoriteHistoryIds)
    await runAction(async () => {
      const result = await callBackend<MutationResult>('toggle_history_favorite', {
        id: entry.id,
        favorite: nextFavorite,
        groupId: selectedGroupId,
      })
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

  async function applyHistoryRule(entry: GenerationHistory) {
    const snapshot = entry.ruleSnapshot
    const groupId = snapshot?.groupId ?? entry.groupId
    const knownGroupIds = new Set(data?.groups.map((group) => group.id) ?? [])
    if (groupId && data?.groups.some((group) => group.id === groupId)) {
      if (groupId !== selectedGroupId) await selectGroup(groupId)
      else void persistSettings({ defaultGroupId: groupId })
    }
    setGenerationCount(snapshot?.countRequested ?? entry.countRequested)
    setAllowRepeat(snapshot?.allowRepeat ?? entry.allowRepeat)
    setOutputFormat(snapshot?.outputFormat ?? entry.outputFormat)
    setIncludeIndex(snapshot?.includeIndex ?? entry.includeIndex)
    setOutputTemplate(snapshot?.outputTemplate ?? outputTemplate)
    setUseMixedGroups(snapshot?.useMixedGroups ?? Boolean(entry.sourceLabel))
    setRandomSeed(snapshot?.randomSeed ?? '')
    setExcludePreviousResult(snapshot?.excludePreviousResult ?? false)
    if (snapshot?.groupRatios) setGroupRatios(snapshot.groupRatios)
    if (snapshot?.activeMixedGroupIds?.length) {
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
    setRightTab('generator')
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
      const exportedPath = await callBackend<string | null>('export_text_file', {
        fileName,
        content,
      })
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

  async function beginMemoryReview(review: MemoryReview) {
    await runAction(async () => {
      const detail = await callBackend<HistoryResultDetail>('load_history_detail', {
        id: review.historyId,
      })
      setActiveMemoryReview(review)
      setMemoryReviewText(detail.text)
      setMemoryReviewDetail(detail)
      setMemoryAnswerVisible(false)
      setMemoryStudyError('')
      setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
      setNotice('请先主动回忆，再显示内容')
    })
  }

  function closeMemoryReview() {
    setActiveMemoryReview(null)
    setMemoryReviewText('')
    setMemoryReviewDetail(null)
    setMemoryAnswerVisible(false)
    setMemoryStudyError('')
    setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
  }

  async function rateMemoryReview(rating: MemoryRating) {
    if (!activeMemoryReview || !memoryAnswerVisible || busy) return
    setBusy(true)
    setMemoryStudyError('')
    try {
      const result = await callBackend<MutationResult>('rate_memory_review', {
        id: activeMemoryReview.id,
        rating,
        requestId: randomId(),
        groupId: selectedGroupId,
      })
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

  async function undoLastMemoryReview() {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('undo_last_memory_review', {
        groupId: selectedGroupId,
      })
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function updateMemoryReview(review: MemoryReview, status: MemoryReview['status']) {
    const postponedUntil =
      status === 'postponed' ? nextMemoryNotifyDateTime(data?.settings.memoryNotifyTime) : null
    await runAction(async () => {
      const result = await callBackend<MutationResult>('update_memory_review_status', {
        id: review.id,
        status,
        postponedUntil,
        groupId: selectedGroupId,
      })
      applyData(result.data)
      const message =
        status === 'postponed' && postponedUntil
          ? `已推迟到 ${postponedUntil.slice(0, 16)} 复习`
          : result.message
      setMemoryActionNotice(message)
      setNotice(message)
    })
  }

  async function backfillMemory() {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('backfill_memory_plans', {
        groupId: selectedGroupId,
      })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function loadMemoryTimeline(review: MemoryReview) {
    await runAction(async () => {
      const timeline = await callBackend<MemoryReview[]>('load_memory_timeline', {
        historyId: review.historyId,
      })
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
      const backup = await callBackend<BackupData>('create_backup')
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

      const exportedPath = await callBackend<string | null>('export_text_file', {
        fileName,
        content,
      })
      if (exportedPath) {
        setNotice(`已导出备份：${exportedPath}；${backupSummary}${warningSummary}`)
      }
    })
  }

  async function importBackup() {
    requestConfirm({
      eyebrow: '恢复备份',
      title: '覆盖当前数据',
      description: '导入备份会覆盖当前素材库、素材、历史、语录、记忆和设置。请确认已经导出当前数据后再继续。',
      confirmText: '确认恢复',
      danger: true,
      onConfirm: restoreBackupFromFile,
    })
  }

  async function restoreBackupFromFile() {
    await runAction(async () => {
      if (browserMode) {
        const imported = await pickBinaryFileFromBrowser(
          '.zip,.json,application/zip,application/json,text/plain',
        )
        if (!imported) return

        if (imported.fileName.toLowerCase().endsWith('.zip') || imported.type.includes('zip')) {
          const result = await restoreBackupZipFromBrowser<MutationResult>(imported.content)
          applyData(result.data)
          setNotice(result.message)
          return
        }

        let backup: BackupData
        try {
          backup = JSON.parse(new TextDecoder().decode(imported.content)) as BackupData
        } catch {
          throw new Error('备份文件格式不正确')
        }
        const result = await callBackend<MutationResult>('restore_backup', { backup })
        applyData(result.data)
        setNotice(result.message)
        return
      }

      const imported = await callBackend<ImportResult | null>('import_text_file')
      if (!imported) return

      let backup: BackupData
      try {
        backup = JSON.parse(imported.content) as BackupData
      } catch {
        throw new Error('备份文件格式不正确')
      }

      const result = await callBackend<MutationResult>('restore_backup', { backup })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function refreshQuote(forceRandom = true) {
    if (!enabledQuoteItems.length) {
      setNotice('当前语录库没有可用语录')
      return
    }
    const pinnedQuotes = forceRandom ? [] : enabledQuoteItems.filter((item) => item.pinned)
    const pool = pinnedQuotes.length ? pinnedQuotes : enabledQuoteItems
    setCurrentQuoteId(weightedPick(pool).id)
  }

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

  async function copyCurrentQuote() {
    if (!currentQuote?.value.trim()) return
    await copyResult(currentQuote.value)
  }

  async function createQuoteGroup() {
    const name = newQuoteGroupName.trim()
    if (!name) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('create_quote_group', {
        name,
        materialGroupId: selectedGroupId,
      })
      setNewQuoteGroupName('')
      applyData(result.data)
      const nextGroup = result.data.quoteGroups.find((group) => group.name === name)
      setSelectedQuoteGroupId(nextGroup?.id ?? result.data.quoteGroups[0]?.id ?? null)
      setNotice(result.message)
    })
  }

  async function renameQuoteGroup() {
    if (renamingQuoteGroupId === null || !renameQuoteGroupValue.trim()) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('rename_quote_group', {
        id: renamingQuoteGroupId,
        name: renameQuoteGroupValue,
        materialGroupId: selectedGroupId,
      })
      setRenamingQuoteGroupId(null)
      setRenameQuoteGroupValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function deleteQuoteGroup(group: QuoteGroup) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('delete_quote_group', {
        id: group.id,
        materialGroupId: selectedGroupId,
      })
      if (selectedQuoteGroupId === group.id) {
        const fallback = result.data.quoteGroups.find((item) => item.id !== group.id)
        setSelectedQuoteGroupId(fallback?.id ?? result.data.quoteGroups[0]?.id ?? null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestDeleteQuoteGroup(group: QuoteGroup) {
    requestConfirm({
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

    await runAction(async () => {
      const result = await callBackend<MutationResult>('add_quotes', {
        groupId: selectedQuoteGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
        materialGroupId: selectedGroupId,
      })
      setQuoteInput('')
      applyData(result.data)
      setNotice(formatQuoteSaveNotice(valuesToSave.length, duplicateValues))
    })
  }

  async function importQuotes() {
    await openImportPreview('quotes')
  }

  async function updateQuoteItem(quote: QuoteItem, partial: Partial<QuoteItem>) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('update_quote', {
        id: quote.id,
        value: partial.value ?? quote.value,
        enabled: partial.enabled ?? quote.enabled,
        weight: partial.weight ?? quote.weight,
        pinned: partial.pinned ?? quote.pinned,
        materialGroupId: selectedGroupId,
      })
      applyData(result.data)
      setNotice(result.message)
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
      const result = await callBackend<MutationResult>('delete_quote', {
        id: quote.id,
        materialGroupId: selectedGroupId,
      })
      if (currentQuoteId === quote.id) {
        setCurrentQuoteId(null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestDeleteQuoteItem(quote: QuoteItem) {
    requestConfirm({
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
      const exportedPath = await callBackend<string | null>('export_text_file', {
        fileName,
        content,
      })
      if (exportedPath) {
        setNotice(`已导出语录：${exportedPath}`)
      }
    })
  }

  function showMobileView(view: MobileView) {
    setMobileView(view)
    if (view === 'generator' || view === 'mysql' || view === 'history' || view === 'memory') {
      setRightTab(view)
    }
  }

  if (browserMode && accessState !== 'unlocked') {
    return (
      <main className="app-shell access-shell">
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
              <input
                type="password"
                value={accessPassword}
                onChange={(event) => setAccessPassword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') verifyAccess()
                }}
                placeholder="访问密码"
                autoFocus
              />
              <button className="generate-button" onClick={verifyAccess} disabled={busy}>
                <Play size={18} fill="currentColor" />
                <span>进入</span>
              </button>
            </>
          ) : null}

          {notice ? <div className="access-notice">{notice}</div> : null}
        </section>
      </main>
    )
  }

  return (
    <main className={`app-shell mobile-view-${mobileView}`}>
      <header className="topbar">
        <div>
          <BrandTitle />
          <div className={statusOk ? 'status status-ok' : 'status status-bad'}>
            <Database size={15} />
            <span>{data?.status.message ?? '正在读取配置'}</span>
          </div>
        </div>
        <section className="quote-widget" aria-label="随机语录">
          <Quote size={18} />
          <div className="quote-widget-body">
            <span>{selectedQuoteGroup?.name ?? '语录库'}</span>
            <strong>{currentQuote?.value ?? '暂无语录，点击管理添加'}</strong>
          </div>
          <select
            value={selectedQuoteGroupId ?? ''}
            onChange={(event) => {
              setSelectedQuoteGroupId(Number(event.target.value) || null)
              setCurrentQuoteId(null)
            }}
            disabled={!statusOk || busy || !data?.quoteGroups.length}
            title="选择语录库"
          >
            {data?.quoteGroups.length ? (
              data.quoteGroups.map((group) => (
                <option value={group.id} key={group.id}>
                  {group.name}
                </option>
              ))
            ) : (
              <option value="">暂无语录库</option>
            )}
          </select>
          <button
            className="icon-button"
            title="随机刷新语录"
            onClick={() => refreshQuote(true)}
            disabled={!statusOk || busy || !enabledQuoteItems.length}
          >
            <RefreshCw size={17} />
          </button>
          <button
            className="icon-button"
            title="每日一句"
            onClick={refreshDailyQuote}
            disabled={!statusOk || busy || !enabledQuoteItems.length}
          >
            <CalendarDays size={17} />
          </button>
          <button
            className="icon-button"
            title="复制当前语录"
            onClick={copyCurrentQuote}
            disabled={!currentQuote}
          >
            <Copy size={17} />
          </button>
          <button
            className="icon-button"
            title="管理语录库"
            onClick={() => setQuoteManagerOpen(true)}
            disabled={!statusOk || busy}
          >
            <BookOpen size={17} />
          </button>
        </section>
        <div className="topbar-actions">
          {browserMode ? (
            <button className="text-button" title="安装到桌面或主屏幕" onClick={installPwa}>
              <Download size={17} />
              <span>安装</span>
            </button>
          ) : null}
          <button className="icon-button" title="刷新" onClick={refreshData} disabled={busy}>
            <RefreshCw size={18} />
          </button>
          <button
            className="text-button"
            onClick={() => showMobileView('mysql')}
            disabled={busy}
          >
            <Settings size={17} />
            <span>MySQL</span>
          </button>
        </div>
      </header>

      {!isOnline ? (
        <div className="connection-banner offline">
          <span>网络已断开，当前只能浏览已缓存页面；恢复网络后会自动重试刷新。</span>
          <button className="text-button" onClick={refreshData} disabled={busy}>
            <RefreshCw size={17} />
            <span>重试</span>
          </button>
        </div>
      ) : null}

      {uploadProgress ? (
        <div className="upload-progress" role="status">
          <span>
            {uploadProgress.phase ?? '正在处理图片'} {uploadProgress.done} / {uploadProgress.total}
            {uploadProgress.label ? `：${uploadProgress.label}` : ''}
          </span>
          <progress value={uploadProgress.done} max={Math.max(1, uploadProgress.total)} />
          {uploadProgress.cancelable ? (
            <button className="text-button danger-text" onClick={cancelCurrentSave}>
              <X size={15} />
              <span>取消</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {visibleImportSessions.length ? (
        <section className="import-task-panel" aria-label="导入任务中心">
          <div className="import-task-panel-head">
            <strong>导入任务</strong>
            <small>活动 {runningImportSessions.length} · 最近 {recentImportSessions.length}</small>
            <select
              className="filter-select import-cleanup-select"
              value={importCleanupScope}
              onChange={(event) => setImportCleanupScope(event.target.value as ImportCleanupScope)}
              disabled={busy}
              title="清理范围"
            >
              {Object.entries(IMPORT_CLEANUP_SCOPES).map(([value, config]) => (
                <option value={value} key={value}>{config.label}</option>
              ))}
            </select>
            <button className="icon-button compact" title="批量清理任务" onClick={cleanupImportSessions} disabled={busy}>
              <Trash2 size={14} />
            </button>
            <button className="icon-button compact" title="刷新任务" onClick={refreshImportSessions} disabled={busy}>
              <RefreshCw size={14} />
            </button>
          </div>
          <div className="import-task-list">
            {visibleImportSessions.map((session) => (
              <article className="import-task-item" key={session.id}>
                <div>
                  <strong>{session.sourceFileName || `导入任务 ${session.id}`}</strong>
                  <small>
                    {importTaskStatusLabel(session.status)} · {session.savedCount}/{session.totalCount}
                    {` · ${importPriorityLabel(session.priority)}`}
                    {session.failedCount ? ` · 失败 ${session.failedCount}` : ''}
                    {session.skippedCount ? ` · 跳过 ${session.skippedCount}` : ''}
                  </small>
                  <small>
                    更新 {session.updatedAt}
                    {session.retryCount ? ` · 重试 ${session.retryCount}` : ''}
                    {session.heartbeatAt ? ` · 心跳 ${session.heartbeatAt}` : ''}
                  </small>
                  {session.errorMessage ? <small>{session.errorMessage}</small> : null}
                  <progress value={session.savedCount + session.skippedCount} max={Math.max(1, session.totalCount)} />
                </div>
                <div className="button-row">
                  <select
                    className="filter-select import-priority-select"
                    value={normalizedImportPriority(session.priority)}
                    onChange={(event) => updateImportSessionPriority(session, Number(event.target.value))}
                    disabled={busy || session.status === 'completed' || session.status === 'rolled_back'}
                    title="队列优先级"
                  >
                    {IMPORT_PRIORITY_OPTIONS.map((option) => (
                      <option value={option.value} key={option.value}>{option.label}</option>
                    ))}
                  </select>
                  {session.status === 'failed' || session.status === 'cancelled' || session.status === 'paused' ? (
                    <button className="text-button" onClick={() => resumeImportSession(session)} disabled={busy}>
                      <RefreshCw size={15} />
                      <span>后台运行</span>
                    </button>
                  ) : null}
                  {session.status === 'queued' || session.status === 'running' || session.status === 'preparing' ? (
                    <button className="text-button" onClick={() => pauseImportSession(session)} disabled={busy}>
                      <Pause size={15} />
                      <span>暂停</span>
                    </button>
                  ) : null}
                  {session.status === 'queued' || session.status === 'running' || session.status === 'preparing' ? (
                    <button className="text-button danger-text" onClick={() => cancelImportSession(session)} disabled={busy}>
                      <X size={15} />
                      <span>取消</span>
                    </button>
                  ) : null}
                  {session.failedCount ? (
                    <button className="text-button" onClick={() => retryFailedImportSession(session)} disabled={busy}>
                      <RefreshCw size={15} />
                      <span>重试失败</span>
                    </button>
                  ) : null}
                  <button className="text-button" onClick={() => setImportReportSession(session)} disabled={busy}>
                    <FileText size={15} />
                    <span>报告</span>
                  </button>
                  {session.savedCount ? (
                    <button className="text-button danger-text" onClick={() => rollbackImportSession(session)} disabled={busy}>
                      <Trash2 size={15} />
                      <span>撤回</span>
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {notice ? (
        <div className="notice">
          <span>{notice}</span>
          <button className="icon-button quiet" title="关闭" onClick={() => setNotice('')}>
            <X size={16} />
          </button>
        </div>
      ) : null}

      <nav className="mobile-nav" aria-label="手机页面">
        <button
          className={mobileView === 'groups' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('groups')}
        >
          <Layers size={18} />
          <span>素材库</span>
        </button>
        <button
          className={mobileView === 'materials' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('materials')}
        >
          <FileText size={18} />
          <span>素材</span>
        </button>
        <button
          className={mobileView === 'generator' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('generator')}
        >
          <Shuffle size={18} />
          <span>生成</span>
        </button>
        <button
          className={mobileView === 'history' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('history')}
        >
          <History size={18} />
          <span>历史</span>
        </button>
        <button
          className={mobileView === 'memory' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('memory')}
        >
          <Brain size={18} />
          <span>记忆</span>
        </button>
        <button
          className={mobileView === 'mysql' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('mysql')}
        >
          <Database size={18} />
          <span>MySQL</span>
        </button>
      </nav>

      <section className="workspace">
        <aside className="panel group-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">素材库</span>
              <strong>{data?.groups.length ?? 0}</strong>
            </div>
            <Layers size={18} />
          </div>

          <div className="group-create">
            <input
              value={newGroupName}
              onChange={(event) => setNewGroupName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') createGroup()
              }}
              placeholder="新素材库"
              disabled={!statusOk || busy}
            />
            <button className="icon-button primary" title="新增素材库" onClick={createGroup}>
              <Plus size={18} />
            </button>
          </div>

          <div className="group-list">
            {data?.groups.map((group) => (
              <div
                className={group.id === selectedGroupId ? 'group-row active' : 'group-row'}
                key={group.id}
              >
                {renamingGroupId === group.id ? (
                  <input
                    className="inline-input"
                    value={renameValue}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') renameGroup()
                      if (event.key === 'Escape') setRenamingGroupId(null)
                    }}
                    autoFocus
                  />
                ) : (
                  <button
                    className="group-main"
                    onClick={() => selectGroup(group.id)}
                    disabled={busy}
                  >
                    <span>{group.name}</span>
                    <small>{group.itemCount}</small>
                  </button>
                )}

                <div className="row-actions">
                  {renamingGroupId === group.id ? (
                    <>
                      <button className="icon-button compact" title="保存" onClick={renameGroup}>
                        <Check size={15} />
                      </button>
                      <button
                        className="icon-button compact"
                        title="取消"
                        onClick={() => setRenamingGroupId(null)}
                      >
                        <X size={15} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="icon-button compact"
                        title="重命名"
                        onClick={() => {
                          setRenamingGroupId(group.id)
                          setRenameValue(group.name)
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        className="icon-button compact danger"
                        title="删除"
                        disabled={busy}
                        onClick={() => setPendingDeleteGroup(group)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="panel material-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">素材内容</span>
              <strong>{selectedGroup?.name ?? '未连接'}</strong>
            </div>
            <div className="stat-strip">
              <span>{currentItems.length} 条</span>
              <span>{enabledItems.length} 可用</span>
            </div>
          </div>

          <div className="bulk-area">
            <div className="material-input-tabs" role="tablist" aria-label="素材添加方式">
              <button
                className={materialInputMode === 'lines' ? 'active' : ''}
                onClick={() => setMaterialInputMode('lines')}
                type="button"
              >
                <ListPlus size={16} />
                <span>按行添加</span>
              </button>
              <button
                className={materialInputMode === 'complex' ? 'active' : ''}
                onClick={() => setMaterialInputMode('complex')}
                type="button"
              >
                <ImagePlus size={16} />
                <span>复杂素材</span>
              </button>
            </div>

            {materialInputMode === 'lines' ? (
              <>
                <textarea
                  ref={bulkTextareaRef}
                  value={bulkInput}
                  onChange={(event) => setBulkInput(event.target.value)}
                  spellCheck={false}
                  disabled={!statusOk || busy}
                />
                <div className="toolbar split">
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={autoDeduplicate}
                      onChange={(event) => {
                        setAutoDeduplicate(event.target.checked)
                        persistSettings({ autoDeduplicate: event.target.checked })
                      }}
                    />
                    <span>自动去重</span>
                  </label>
                  <div className="button-row">
                    <button className="text-button" onClick={importText} disabled={!statusOk || busy}>
                      <Upload size={17} />
                      <span>导入</span>
                    </button>
                    {lastSave?.groupId === selectedGroupId && lastSave.itemIds.length ? (
                      <button
                        className="text-button"
                        onClick={undoLastSave}
                        disabled={!statusOk || busy}
                        title={`撤回上次新增的 ${lastSave.itemIds.length} 条素材`}
                      >
                        <Undo2 size={17} />
                        <span>撤回保存</span>
                      </button>
                    ) : null}
                    <button
                      className="text-button primary"
                      onClick={addMaterials}
                      disabled={!statusOk || busy}
                    >
                      <Save size={17} />
                      <span>保存</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="complex-material-editor" onPaste={handleComplexPaste}>
                <input
                  value={complexTitle}
                  onChange={(event) => setComplexTitle(event.target.value)}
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
                  <textarea
                    ref={complexTextAreaRef}
                    className="code-textarea"
                    value={complexText}
                    onChange={(event) => setComplexText(event.target.value)}
                    onKeyDown={handleComplexTextKeyDown}
                    placeholder="输入任意格式、多行文本；这里的内容可以作为一条完整素材"
                    spellCheck={false}
                    disabled={!statusOk || busy}
                  />
                </div>

                <div className="complex-split-row">
                  <input
                    value={complexSeparator}
                    onChange={(event) => setComplexSeparator(event.target.value)}
                    onKeyDown={handleComplexSeparatorKeyDown}
                    placeholder="分隔符"
                    disabled={!statusOk || busy}
                  />
                  <button
                    className="text-button"
                    onClick={smartSeparateComplexText}
                    disabled={!statusOk || busy || !complexText.trim()}
                    title="识别标题、编号、问答和空行后写入分隔符"
                  >
                    <Brain size={17} />
                    <span>智能分隔</span>
                  </button>
                  <button
                    className="text-button"
                    onClick={splitComplexTextIntoDrafts}
                    disabled={!statusOk || busy || !complexText.trim()}
                  >
                    <ListPlus size={17} />
                    <span>按分隔符拆分加入</span>
                  </button>
                </div>

                <div className="complex-document-import">
                  <button
                    className="text-button"
                    onClick={() => setDocumentImportOpen(true)}
                    disabled={!statusOk || busy}
                  >
                    <FileText size={17} />
                    <span>导入 Markdown / PDF 拆分</span>
                  </button>
                  <small>支持文本块、PDF 整页图片、框选裁剪、固定高度切片和打乱后保存。</small>
                </div>

                <div
                  className={isDraggingImages ? 'image-drop-zone dragging' : 'image-drop-zone'}
                  tabIndex={0}
                  onDragEnter={(event) => {
                    event.preventDefault()
                    setIsDraggingImages(true)
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={(event) => {
                    event.preventDefault()
                    if (event.currentTarget === event.target) setIsDraggingImages(false)
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    setIsDraggingImages(false)
                    addComplexImages(Array.from(event.dataTransfer.files))
                  }}
                >
                  <ImagePlus size={22} />
                  <span>拖拽图片到这里，点击后也可以直接粘贴图片，或从电脑/手机相册选择多张图片</span>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => complexImageInputRef.current?.click()}
                    disabled={!statusOk || busy}
                  >
                    <ImagePlus size={17} />
                    <span>选择图片</span>
                  </button>
                  <input
                    ref={complexImageInputRef}
                    className="visually-hidden"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    onChange={(event) => {
                      addComplexImages(Array.from(event.target.files ?? []))
                      event.target.value = ''
                    }}
                  />
                </div>

                {complexImages.length ? (
                  <div className="selected-image-list">
                    {complexImages.map((file, index) => (
                      <div key={`${file.name}-${file.size}-${file.lastModified}`}>
                        <span>{file.name}</span>
                        <small>{formatFileSize(file.size)}</small>
                        <button
                          className="icon-button compact danger"
                          title="移除图片"
                          onClick={() =>
                            setComplexImages((current) =>
                              current.filter((_, imageIndex) => imageIndex !== index),
                            )
                          }
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                <button
                  className="text-button"
                  onClick={addCurrentComplexDraft}
                  disabled={!statusOk || busy || (!complexText.trim() && !complexImages.length)}
                >
                  <Plus size={17} />
                  <span>作为一条素材加入待保存列表</span>
                </button>

                {complexDrafts.length ? (
                  <div
                    className="complex-draft-list"
                    tabIndex={0}
                    onKeyDown={handleComplexDraftListKeyDown}
                  >
                    <strong>待保存 {complexDrafts.length} 条</strong>
                    {complexDrafts.map((draft, index) => {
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
                              <input
                                className="complex-draft-title-input"
                                value={draft.title}
                                placeholder={draftTitle}
                                maxLength={200}
                                aria-label={`第 ${index + 1} 条待保存素材名称`}
                                onChange={(event) => updateComplexDraftTitle(draft.id, event.target.value)}
                              />
                              <small>
                                {draft.text ? formatTextStats(draft.text) : ''}
                                {draft.text && draft.images.length ? ' · ' : ''}
                                {draft.images.length ? `${draft.images.length} 张图片` : ''}
                              </small>
                            </div>
                            <button
                              className="icon-button compact"
                              type="button"
                              title={isExpanded ? '收起预览' : '展开预览'}
                              onClick={() => toggleComplexDraftPreview(draft.id)}
                            >
                              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </button>
                          </div>
                          <button
                            className="icon-button compact danger"
                            title="移除待保存素材"
                            onClick={() => removeComplexDraft(draft.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                          {isExpanded ? (
                            <div className="complex-draft-preview">
                              {draft.text ? <pre>{draft.text}</pre> : null}
                              {draft.images.length ? (
                                <div className="complex-draft-images">
                                  {draft.images.map((image) => (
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
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={autoDeduplicate}
                      onChange={(event) => {
                        setAutoDeduplicate(event.target.checked)
                        persistSettings({ autoDeduplicate: event.target.checked })
                      }}
                    />
                    <span>自动去重</span>
                  </label>
                  <button
                    className="text-button primary"
                    onClick={saveComplexMaterials}
                    disabled={!statusOk || busy || !complexDrafts.length}
                  >
                    <Save size={17} />
                    <span>保存 {complexDrafts.length} 条</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="list-tools">
            <label className="search-box">
              <Search size={17} />
              <input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="搜索素材"
              />
            </label>
            <select
              className="filter-select"
              value={materialStatusFilter}
              onChange={(event) => setMaterialStatusFilter(event.target.value as MaterialStatusFilter)}
              title="启用状态"
            >
              <option value="all">全部状态</option>
              <option value="enabled">仅启用</option>
              <option value="disabled">仅停用</option>
            </select>
            <select
              className="filter-select"
              value={materialTypeFilter}
              onChange={(event) => setMaterialTypeFilter(event.target.value as MaterialTypeFilter)}
              title="素材类型"
            >
              <option value="all">全部类型</option>
              <option value="text">文本</option>
              <option value="multiline">多行文本</option>
              <option value="image">单图</option>
              <option value="gallery">多图</option>
              <option value="mixed">图文</option>
            </select>
            <select
              className="filter-select"
              value={materialWeightFilter}
              onChange={(event) => setMaterialWeightFilter(event.target.value as MaterialWeightFilter)}
              title="权重筛选"
            >
              <option value="all">全部权重</option>
              <option value="zero">权重 0</option>
              <option value="positive">权重大于 0</option>
              <option value="heavy">权重 ≥ 2</option>
            </select>
            <select
              className="filter-select"
              value={materialTagFilter}
              onChange={(event) => setMaterialTagFilter(event.target.value)}
              title="标签筛选"
            >
              <option value="">全部标签</option>
              {materialTagOptions.map((tag) => (
                <option value={tag} key={tag}>
                  #{tag}
                </option>
              ))}
            </select>
            <select
              className="filter-select"
              value={materialSortMode}
              onChange={(event) => setMaterialSortMode(event.target.value as MaterialSortMode)}
              title="排序"
            >
              <option value="updated_desc">最近更新</option>
              <option value="created_desc">最近添加</option>
              <option value="weight_desc">权重高到低</option>
              <option value="weight_asc">权重低到高</option>
              <option value="type_asc">按类型</option>
            </select>
            <button
              className="text-button"
              onClick={selectAllFilteredItems}
              disabled={!filteredItems.length}
            >
              <Check size={17} />
              <span>全选</span>
            </button>
            <button
              className="icon-button danger"
              title={selectedItemIds.size ? `删除已选 ${selectedItemIds.size} 条素材` : '清空当前素材库'}
              onClick={requestClearGroupItems}
              disabled={!statusOk || busy || currentItems.length === 0}
            >
              <Trash2 size={18} />
            </button>
          </div>

          {selectedItemIds.size ? (
            <div className="batch-tools">
              <strong>已选 {selectedItemIds.size} 条</strong>
              <div className="button-row">
                <button className="text-button" onClick={() => batchUpdateItems(true)} disabled={busy}>
                  <Check size={17} />
                  <span>启用</span>
                </button>
                <button className="text-button" onClick={() => batchUpdateItems(false)} disabled={busy}>
                  <X size={17} />
                  <span>停用</span>
                </button>
                <select
                  value={moveTargetGroupId ?? ''}
                  onChange={(event) => setMoveTargetGroupId(Number(event.target.value) || null)}
                >
                  <option value="">移动到</option>
                  {data?.groups
                    .filter((group) => group.id !== selectedGroupId)
                    .map((group) => (
                      <option value={group.id} key={group.id}>
                        {group.name}
                      </option>
                    ))}
                </select>
                <button
                  className="text-button"
                  onClick={moveSelectedItems}
                  disabled={moveTargetGroupId === null || busy}
                >
                  <Layers size={17} />
                  <span>移动</span>
                </button>
                <input
                  className="inline-input tag-input"
                  value={batchTagValue}
                  onChange={(event) => setBatchTagValue(event.target.value)}
                  placeholder="标签"
                  title="给已选文本素材批量打标签"
                />
                <button
                  className="text-button"
                  onClick={tagSelectedItems}
                  disabled={!batchTagValue.trim() || busy}
                >
                  <Plus size={17} />
                  <span>打标签</span>
                </button>
                <button
                  className="text-button danger-text"
                  onClick={requestBatchDeleteItems}
                  disabled={busy}
                >
                  <Trash2 size={17} />
                  <span>删除</span>
                </button>
                <button className="icon-button" title="取消选择" onClick={() => setSelectedItemIds(new Set())}>
                  <X size={17} />
                </button>
              </div>
            </div>
          ) : null}

          <div className="material-list">
            {filteredItems.length === 0 ? (
              <div className="empty-state">暂无素材</div>
            ) : (
              filteredItems.map((item) => (
                <div className={item.enabled ? 'material-row' : 'material-row muted'} key={item.id}>
                  <label className="select-box" title="选择素材">
                    <input
                      type="checkbox"
                      checked={selectedItemIds.has(item.id)}
                      onChange={() => toggleSelectItem(item.id)}
                    />
                  </label>
                  <label className="switch" title="是否参与随机">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={() => toggleItem(item)}
                    />
                    <span />
                  </label>

                  {editingItemId === item.id ? (
                    <input
                      className="inline-input material-edit"
                      value={editingValue}
                      onChange={(event) => setEditingValue(event.target.value)}
                      onKeyDown={(event) => {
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
                      onClick={(event) => void openMaterialDetailViewer(item, event.currentTarget)}
                      onKeyDown={(event) => {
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
                          ? ` · ${materialTags(item).map((tag) => `#${tag}`).join(' ')}`
                          : ''}
                      </small>
                    </div>
                  )}

                  {editingItemId === item.id ? (
                    <input
                      className="inline-input weight-edit"
                      type="number"
                      min={0}
                      step={0.1}
                      value={editingWeight}
                      onChange={(event) => setEditingWeight(Number(event.target.value))}
                      title="权重"
                    />
                  ) : null}

                  <div className="row-actions">
                    {editingItemId === item.id ? (
                      <>
                        <button
                          className="icon-button compact"
                          title="保存"
                          onClick={() => saveItem(item.id, item.enabled)}
                        >
                          <Check size={15} />
                        </button>
                        <button
                          className="icon-button compact"
                          title="取消"
                          onClick={() => setEditingItemId(null)}
                        >
                          <X size={15} />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="icon-button compact"
                          title={isComplexMaterial(item) ? '编辑并预览复杂素材' : '编辑'}
                          onClick={() => beginMaterialEdit(item)}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          className="icon-button compact danger"
                          title="删除"
                          onClick={() => requestDeleteItem(item)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="panel side-panel">
          <div className="tabs">
            <button
              className={rightTab === 'generator' ? 'tab active' : 'tab'}
              onClick={() => setRightTab('generator')}
            >
              <Shuffle size={16} />
              <span>生成</span>
            </button>
            <button
              className={rightTab === 'mysql' ? 'tab active' : 'tab'}
              onClick={() => setRightTab('mysql')}
            >
              <Database size={16} />
              <span>MySQL</span>
            </button>
            <button
              className={rightTab === 'history' ? 'tab active' : 'tab'}
              onClick={() => setRightTab('history')}
            >
              <History size={16} />
              <span>历史</span>
            </button>
            <button
              className={rightTab === 'memory' ? 'tab active' : 'tab'}
              onClick={() => setRightTab('memory')}
            >
              <Brain size={16} />
              <span>记忆</span>
            </button>
          </div>

          {rightTab === 'generator' ? (
            <div className="tab-page generator-page">
              <div className="preset-panel">
                <label>
                  <span>规则预设</span>
                  <select
                    value={selectedPresetId ?? ''}
                    onChange={(event) => {
                      const presetId = Number(event.target.value)
                      const preset = data?.presets.find((item) => item.id === presetId)
                      if (preset) {
                        applyPreset(preset)
                      } else {
                        setSelectedPresetId(null)
                      }
                    }}
                  >
                    <option value="">选择预设</option>
                    {data?.presets.map((preset) => (
                      <option value={preset.id} key={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>预设名称</span>
                  <input
                    value={presetName}
                    onChange={(event) => setPresetName(event.target.value)}
                    placeholder="例如：常用 100 条"
                  />
                </label>
                <div className="button-row stretch">
                  <button className="text-button" onClick={savePreset} disabled={!statusOk || busy}>
                    <Save size={17} />
                    <span>保存预设</span>
                  </button>
                  <button
                    className="text-button danger-text"
                    onClick={requestDeletePreset}
                    disabled={!statusOk || busy || !selectedPreset}
                  >
                    <Trash2 size={17} />
                    <span>删除</span>
                  </button>
                </div>
              </div>

              <div className="form-grid">
                <label>
                  <span>生成数量</span>
                  <input
                    type="number"
                    min={1}
                    max={MAX_GENERATION_COUNT}
                    value={generationCount}
                    onChange={(event) => setGenerationCount(Number(event.target.value))}
                  />
                </label>
                <label>
                  <span>输出格式</span>
                  <select
                    value={outputFormat}
                    onChange={(event) => {
                      const value = event.target.value as ExtendedOutputFormat
                      setOutputFormat(value)
                      persistSettings({ defaultOutputFormat: value })
                    }}
                  >
                    {OUTPUT_FORMATS.map((format) => (
                      <option value={format.value} key={format.value}>
                        {format.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {outputFormat === 'template' ? (
                <label className="template-box">
                  <span>输出模板</span>
                  <input
                    value={outputTemplate}
                    onChange={(event) => setOutputTemplate(event.target.value)}
                    placeholder="{序号}. {内容}"
                  />
                </label>
              ) : null}

              <div className="rule-panel">
                <label>
                  <span>固定随机种子</span>
                  <input
                    value={randomSeed}
                    onChange={(event) => setRandomSeed(event.target.value)}
                    placeholder="留空则每次随机"
                  />
                </label>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={excludePreviousResult}
                    onChange={(event) => setExcludePreviousResult(event.target.checked)}
                  />
                  <span>排除上次结果</span>
                </label>
                <small>
                  当前候选 {useMixedGroups ? '按素材库比例计算' : `${enabledItems.length} 条`}；固定种子可复现同一规则下的生成结果。
                </small>
              </div>

              {selectedGroup && activeGroupDisplayConfig ? (
                <div className="display-config-panel">
                  <div className="display-config-head">
                    <div>
                      <strong>素材库展示配置</strong>
                      <small>{selectedGroup.name} · 影响自动展示算法</small>
                    </div>
                    <button
                      className="text-button"
                      type="button"
                      onClick={applySelectedDisplayPreset}
                      disabled={!statusOk || busy}
                    >
                      <Undo2 size={16} />
                      <span>应用预设</span>
                    </button>
                    <button
                      className="text-button"
                      type="button"
                      onClick={saveGroupDisplayConfig}
                      disabled={!statusOk || busy}
                    >
                      <Save size={16} />
                      <span>保存</span>
                    </button>
                  </div>
                  <div className="display-config-grid">
                    <label>
                      <span>展示预设</span>
                      <select
                        value={activeGroupDisplayConfig.presetId ?? 'default'}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            presetId: event.target.value as MaterialGroupDisplayConfig['presetId'],
                          }))
                        }
                      >
                        {DISPLAY_PRESETS.map((preset) => (
                          <option value={preset.id} key={preset.id}>
                            {preset.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>默认模式</span>
                      <select
                        value={activeGroupDisplayConfig.defaultMode ?? 'auto'}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            defaultMode: event.target.value as ResultDisplayMode,
                          }))
                        }
                      >
                        {(['auto', 'card', 'list', 'table', 'raw'] as const).map((mode) => (
                          <option value={mode} key={mode}>
                            {displayModeLabel(mode)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={activeGroupDisplayConfig.preferReaderForLongText !== false}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            preferReaderForLongText: event.target.checked,
                          }))
                        }
                      />
                      <span>长文本优先阅读模式</span>
                    </label>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={Boolean(activeGroupDisplayConfig.forceRawWhenLowConfidence)}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            forceRawWhenLowConfidence: event.target.checked,
                          }))
                        }
                      />
                      <span>低置信度自动原文</span>
                    </label>
                    <label>
                      <span>字段标签</span>
                      <input
                        value={(activeGroupDisplayConfig.fieldLabels ?? []).join('，')}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            fieldLabels: splitDisplayConfigList(event.target.value),
                          }))
                        }
                        placeholder="编号，模块，动作，结果"
                      />
                    </label>
                    <label>
                      <span>字段映射</span>
                      <input
                        value={formatFieldMappings(activeGroupDisplayConfig.fieldMappings)}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            fieldMappings: parseFieldMappings(event.target.value),
                          }))
                        }
                        placeholder="0:编号:id，1:模块:module，2:动作:action"
                      />
                    </label>
                    <label>
                      <span>字段来源</span>
                      <select
                        value={activeGroupDisplayConfig.fieldSource?.type ?? 'auto'}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => {
                            const editable = editableDisplayConfig(current)
                            return {
                              ...editable,
                              fieldSource: {
                                ...editable.fieldSource,
                                type: event.target.value as NonNullable<MaterialGroupDisplayConfig['fieldSource']>['type'],
                              },
                            }
                          })
                        }
                      >
                        <option value="auto">自动识别</option>
                        <option value="separator">按分隔符</option>
                        <option value="line">按行</option>
                        <option value="regex">按正则</option>
                        <option value="json">按 JSON</option>
                      </select>
                    </label>
                    <label>
                      <span>分隔符</span>
                      <select
                        value={activeGroupDisplayConfig.fieldSource?.separator ?? 'auto'}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => {
                            const editable = editableDisplayConfig(current)
                            return {
                              ...editable,
                              fieldSource: {
                                ...editable.fieldSource,
                                separator: event.target.value as NonNullable<MaterialGroupDisplayConfig['fieldSource']>['separator'],
                              },
                            }
                          })
                        }
                        disabled={(activeGroupDisplayConfig.fieldSource?.type ?? 'auto') !== 'separator'}
                      >
                        <option value="auto">自动</option>
                        <option value="tab">Tab</option>
                        <option value="space">空格</option>
                        <option value="comma">逗号</option>
                        <option value="pipe">竖线</option>
                        <option value="custom">自定义</option>
                      </select>
                    </label>
                    <label>
                      <span>自定义分隔/正则</span>
                      <input
                        value={displayFieldSourceDetail(activeGroupDisplayConfig)}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => updateDisplayFieldSourceDetail(current, event.target.value))
                        }
                        placeholder="自定义分隔符，或正则捕获表达式"
                      />
                    </label>
                    <label>
                      <span>动作词</span>
                      <input
                        value={(activeGroupDisplayConfig.actionWords ?? []).join('，')}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            actionWords: splitDisplayConfigList(event.target.value),
                          }))
                        }
                        placeholder="新增，编辑，查询，导入"
                      />
                    </label>
                    <label>
                      <span>结果词</span>
                      <input
                        value={(activeGroupDisplayConfig.resultWords ?? []).join('，')}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            resultWords: splitDisplayConfigList(event.target.value),
                          }))
                        }
                        placeholder="形成，支撑，提升，沉淀"
                      />
                    </label>
                    <label>
                      <span>标题模板</span>
                      <input
                        value={activeGroupDisplayConfig.templates?.title ?? ''}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            templates: {
                              ...editableDisplayConfig(current).templates,
                              title: event.target.value,
                            },
                          }))
                        }
                        placeholder="{{编号}} {{模块}}"
                      />
                    </label>
                    <label>
                      <span>摘要模板</span>
                      <input
                        value={activeGroupDisplayConfig.templates?.summary ?? ''}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            templates: {
                              ...editableDisplayConfig(current).templates,
                              summary: event.target.value,
                            },
                          }))
                        }
                        placeholder="{{动作}} -> {{结果}}"
                      />
                    </label>
                    <label>
                      <span>复制模板</span>
                      <input
                        value={activeGroupDisplayConfig.templates?.copy ?? ''}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            templates: {
                              ...editableDisplayConfig(current).templates,
                              copy: event.target.value,
                            },
                          }))
                        }
                        placeholder="{{编号}} {{模块}} - {{动作}} -> {{结果}}"
                      />
                    </label>
                    <label>
                      <span>阅读行距</span>
                      <select
                        value={activeGroupDisplayConfig.reader?.lineHeight ?? 'standard'}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            reader: {
                              ...editableDisplayConfig(current).reader,
                              lineHeight: event.target.value as NonNullable<MaterialGroupDisplayConfig['reader']>['lineHeight'],
                            },
                          }))
                        }
                      >
                        <option value="compact">紧凑</option>
                        <option value="standard">标准</option>
                        <option value="relaxed">舒展</option>
                      </select>
                    </label>
                    <label>
                      <span>阅读字号</span>
                      <select
                        value={activeGroupDisplayConfig.reader?.fontScale ?? 'standard'}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            reader: {
                              ...editableDisplayConfig(current).reader,
                              fontScale: event.target.value as NonNullable<MaterialGroupDisplayConfig['reader']>['fontScale'],
                            },
                          }))
                        }
                      >
                        <option value="small">小</option>
                        <option value="standard">标准</option>
                        <option value="large">大</option>
                      </select>
                    </label>
                    <label>
                      <span>高亮词</span>
                      <input
                        value={(activeGroupDisplayConfig.reader?.highlightKeywords ?? []).join('，')}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            reader: {
                              ...editableDisplayConfig(current).reader,
                              highlightKeywords: splitDisplayConfigList(event.target.value),
                            },
                          }))
                        }
                        placeholder="风险，重点，答案"
                      />
                    </label>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={Boolean(activeGroupDisplayConfig.featureFlags?.diagnostics)}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            featureFlags: {
                              ...editableDisplayConfig(current).featureFlags,
                              diagnostics: event.target.checked,
                            },
                          }))
                        }
                      />
                      <span>素材库默认诊断</span>
                    </label>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={activeGroupDisplayConfig.featureFlags?.visualScoring !== false}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            featureFlags: {
                              ...editableDisplayConfig(current).featureFlags,
                              visualScoring: event.target.checked,
                            },
                          }))
                        }
                      />
                      <span>启用视觉质量评分</span>
                    </label>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={activeGroupDisplayConfig.featureFlags?.worker !== false}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            featureFlags: {
                              ...editableDisplayConfig(current).featureFlags,
                              worker: event.target.checked,
                            },
                          }))
                        }
                      />
                      <span>Web Worker 异步排版</span>
                    </label>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={activeGroupDisplayConfig.featureFlags?.safeRenderer !== false}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            featureFlags: {
                              ...editableDisplayConfig(current).featureFlags,
                              safeRenderer: event.target.checked,
                            },
                          }))
                        }
                      />
                      <span>安全渲染兜底</span>
                    </label>
                    <label>
                      <span>算法版本</span>
                      <select
                        value={activeGroupDisplayConfig.algorithmVariant ?? 'stable'}
                        onChange={(event) =>
                          updateGroupDisplayConfigDraft((current) => ({
                            ...editableDisplayConfig(current),
                            algorithmVariant: event.target.value as MaterialGroupDisplayConfig['algorithmVariant'],
                          }))
                        }
                      >
                        <option value="stable">稳定版</option>
                        <option value="next">下一版灰度</option>
                      </select>
                    </label>
                  </div>
                  {activeDisplayConfigIssues.length ? (
                    <div className="display-config-issues">
                      {activeDisplayConfigIssues.map((issue) => (
                        <span className={issue.level} key={issue.message}>
                          {issue.message}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="mix-panel">
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={useMixedGroups}
                    onChange={(event) => setUseMixedGroups(event.target.checked)}
                  />
                  <span>多素材库混合</span>
                </label>

                {useMixedGroups ? (
                  <div className="mix-list">
                    {data?.groups.map((group) => (
                      <label className="mix-row" key={group.id}>
                        <span>
                          <input
                            type="checkbox"
                            checked={selectedMixedGroupIds.has(group.id)}
                            onChange={(event) =>
                              setSelectedMixedGroupIds((current) => {
                                const next = new Set(current)
                                if (event.target.checked) next.add(group.id)
                                else next.delete(group.id)
                                return next
                              })
                            }
                          />
                          {group.name}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={groupRatios[group.id] ?? 1}
                          onChange={(event) =>
                            setGroupRatios((current) => ({
                              ...current,
                              [group.id]: Number(event.target.value),
                            }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="option-grid">
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={allowRepeat}
                    onChange={(event) => {
                      setAllowRepeat(event.target.checked)
                      persistSettings({ defaultAllowRepeat: event.target.checked })
                    }}
                  />
                  <span>允许重复</span>
                </label>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={includeIndex}
                    onChange={(event) => {
                      setIncludeIndex(event.target.checked)
                      persistSettings({ includeIndex: event.target.checked })
                    }}
                  />
                  <span>带序号</span>
                </label>
              </div>

              <button
                className="generate-button"
                onClick={generate}
                disabled={
                  !statusOk ||
                  busy ||
                  (useMixedGroups ? activeMixedGroupIds.length === 0 : enabledItems.length === 0)
                }
              >
                <Play size={20} fill="currentColor" />
                <span>生成</span>
              </button>
              <p className="helper-text">
                {useMixedGroups
                  ? `混合素材库 ${activeMixedGroupIds.length} 个`
                  : `可用素材 ${enabledItems.length} 条，去重后 ${availableUniqueValueCount} 条`}
              </p>

              <div className="result-header">
                <div>
                  <span className="eyebrow">结果</span>
                  <strong>{resultCount} 条</strong>
                  {resultSource ? <span className="result-source">{resultSource.label}</span> : null}
                </div>
                <div className="button-row result-actions">
                  <ResultDisplayModeToggle mode={resultDisplayMode} onChange={updateResultDisplayMode} />
                  <ResultDensityToggle density={resultDensity} onChange={updateResultDensity} />
                  <button
                    className={displayDiagnosticsVisible ? 'text-button active' : 'text-button'}
                    type="button"
                    onClick={() => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
                  >
                    <Settings size={17} />
                    <span>诊断</span>
                  </button>
                  <button
                    className="icon-button"
                    title="全屏预览"
                    onClick={() => setIsResultFullscreen(true)}
                    disabled={!resultText}
                  >
                    <Maximize2 size={18} />
                  </button>
                  <button
                    className="icon-button"
                    title="复制"
                    onClick={() => copyResult()}
                    disabled={!resultText}
                  >
                    <Copy size={18} />
                  </button>
                  <button
                    className="icon-button"
                    title="导出"
                    onClick={() => exportResult()}
                    disabled={!resultText}
                  >
                    <Download size={18} />
                  </button>
                </div>
              </div>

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
                  />
                  <LoadMoreButton
                    hiddenCount={hiddenResultCount}
                    pageSize={resultPageSize}
                    onLoad={loadMoreResults}
                  />
                </>
              )}
            </div>
          ) : null}

          {rightTab === 'mysql' ? (
            <div className="tab-page mysql-page">
              <div className="form-grid mysql-grid">
                <label>
                  <span>主机</span>
                  <input
                    value={dbConfig.host}
                    onChange={(event) =>
                      setDbConfig((current) => ({ ...current, host: event.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>端口</span>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={dbConfig.port}
                    onChange={(event) =>
                      setDbConfig((current) => ({
                        ...current,
                        port: Number(event.target.value),
                      }))
                    }
                  />
                </label>
                <label>
                  <span>用户</span>
                  <input
                    value={dbConfig.user}
                    onChange={(event) =>
                      setDbConfig((current) => ({ ...current, user: event.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>密码</span>
                  <input
                    type="password"
                    value={dbConfig.password}
                    onChange={(event) =>
                      setDbConfig((current) => ({ ...current, password: event.target.value }))
                    }
                  />
                </label>
                <label className="wide">
                  <span>数据库</span>
                  <input
                    value={dbConfig.database}
                    onChange={(event) =>
                      setDbConfig((current) => ({ ...current, database: event.target.value }))
                    }
                  />
                </label>
              </div>

              <div className="button-row stretch">
                <button className="text-button" onClick={testDb} disabled={busy}>
                  <RefreshCw size={17} />
                  <span>测试</span>
                </button>
                <button className="text-button primary" onClick={initializeDb} disabled={busy}>
                  <Database size={17} />
                  <span>保存并初始化</span>
                </button>
              </div>

              <div className="schema-box">
                <FileText size={18} />
                <span>
                  material_groups / material_items / material_assets / generation_history /
                  generation_history_assets / generation_presets / memory_plans / memory_reviews /
                  quote_groups / quote_items / app_settings
                </span>
              </div>

              <div className="schema-box warning">
                <Settings size={18} />
                <span>密码会保存在本机配置文件中，界面和手机接口不会回显已保存密码。</span>
              </div>

              {browserMode ? (
                <div className="schema-box">
                  <Database size={18} />
                  <span>
                    当前为手机浏览器模式。手机和电脑连接同一 Wi-Fi 后，使用当前地址访问：
                    {browserAddress}
                  </span>
                </div>
              ) : null}

              <div className="backup-panel">
                <div>
                  <strong>备份 / 恢复</strong>
                  <span>导出或恢复全部素材库、图片素材、历史、规则和设置。</span>
                </div>
                <div className="button-row stretch">
                  <button className="text-button" onClick={exportBackup} disabled={!statusOk || busy}>
                    <Download size={17} />
                    <span>导出备份</span>
                  </button>
                  <button className="text-button" onClick={importBackup} disabled={!statusOk || busy}>
                    <Upload size={17} />
                    <span>导入恢复</span>
                  </button>
                </div>
              </div>

              <div className="ops-panel">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">服务器运维</span>
                    <strong>{opsStatus?.ok ? '运行正常' : '状态待检查'}</strong>
                  </div>
                  <button className="icon-button" title="刷新服务器状态" onClick={refreshOpsStatus} disabled={busy}>
                    <RefreshCw size={17} />
                  </button>
                </div>
                {opsStatus ? (
                  <>
                    {opsStatus.alerts?.length ? (
                      <div className="ops-alert-list">
                        {opsStatus.alerts.map((alert) => (
                          <span key={alert.code}>{alert.message}</span>
                        ))}
                      </div>
                    ) : null}
                      <div className="ops-grid">
                      <div>
                        <span>数据库</span>
                        <strong>{opsStatus.database.ok ? '正常' : '异常'}</strong>
                        <em>
                          {opsStatus.database.ok
                            ? `${opsStatus.database.latencyMs ?? 0} ms`
                            : opsStatus.database.message ?? '连接失败'}
                        </em>
                      </div>
                      <div>
                        <span>磁盘</span>
                        <strong>{opsStatus.disk.ok ? '正常' : '空间不足'}</strong>
                        <em>
                          剩余 {formatFileSize(opsStatus.disk.freeBytes ?? 0)} · 已用{' '}
                          {opsStatus.disk.usedPercent ?? 0}%
                        </em>
                      </div>
                      <div>
                        <span>最近备份</span>
                        <strong>{opsStatus.backup?.successfulAt ?? '暂无记录'}</strong>
                        <em>
                          {opsStatus.backup
                            ? `${opsStatus.backup.kind} · 图片 ${formatFileSize(opsStatus.backup.assetBytes)}`
                            : '请先执行一次备份'}
                        </em>
                      </div>
                      <div>
                        <span>日志</span>
                        <strong>access.log / error.log / audit.log</strong>
                        <em>请求 ID 可对应错误提示和操作审计</em>
                      </div>
                        <div>
                          <span>图片存储</span>
                          <strong>{formatFileSize(opsStatus.imageStorage?.totalBytes ?? 0)}</strong>
                          <em>
                            {opsStatus.imageStorage?.ok
                              ? `${opsStatus.imageStorage.fileCount} 个去重文件`
                              : opsStatus.imageStorage?.message ?? '未读取'}
                          </em>
                        </div>
                        <div>
                          <span>展示质量</span>
                          <strong>{opsStatus.displayObservations?.averageScore ?? 0} 分</strong>
                          <em>
                            {opsStatus.displayObservations?.ok
                              ? `7 天 ${opsStatus.displayObservations.totalCount} 次 · 反馈 ${opsStatus.displayObservations.feedbackCount} 次`
                              : opsStatus.displayObservations?.message ?? '暂无数据'}
                          </em>
                        </div>
                      </div>
                      {opsStatus.displayObservations?.ok && opsStatus.displayObservations.totalCount ? (
                        <div className="ops-list display-observation-list">
                          <strong>展示问题反馈</strong>
                          <span>
                            低分 {opsStatus.displayObservations.lowQualityCount} 次 · 展开原文{' '}
                            {opsStatus.displayObservations.expandCount ?? 0} 次
                          </span>
                          {opsStatus.displayObservations.topRiskFlags.length ? (
                            <span>
                              风险原因：
                              {opsStatus.displayObservations.topRiskFlags.map((item) => `${item.flag} ×${item.count}`).join('，')}
                            </span>
                          ) : null}
                          {opsStatus.displayObservations.recent.slice(0, 3).map((entry) => (
                            <span key={`${entry.createdAt}:${entry.itemKey}:${entry.eventType}`}>
                              {entry.createdAt.slice(0, 16)} · {entry.eventType} · {entry.kind ?? 'unknown'} ·{' '}
                              {entry.preferredMode ?? 'auto'} · {entry.qualityScore} 分
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {opsStatus.backupFiles?.length ? (
                        <div className="ops-list">
                          <strong>最近备份文件</strong>
                          {opsStatus.backupFiles.slice(0, 5).map((file) => (
                            <span key={file.path}>
                              {file.name} · {formatFileSize(file.sizeBytes)} ·{' '}
                              {file.hasChecksum ? '已校验' : '缺少校验'} · {file.modifiedAt.slice(0, 16)}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {opsStatus.restoreDrills?.length ? (
                        <div className="ops-list">
                          <strong>恢复预检查记录</strong>
                          {opsStatus.restoreDrills.slice(0, 5).map((entry) => (
                            <span key={entry}>{entry}</span>
                          ))}
                      </div>
                    ) : null}
                    {opsStatus.alertHistory?.length ? (
                      <div className="ops-list">
                        <strong>告警发送记录</strong>
                        {opsStatus.alertHistory.slice(0, 5).map((entry) => (
                          <span key={`${entry.time}:${entry.alerts.join(',')}`}>
                            {entry.time.slice(0, 16)} · {entry.ok ? '发送成功' : '发送失败'} ·{' '}
                            {entry.alerts.join(', ') || '无告警'}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="empty-state">点击刷新读取服务器状态</div>
                )}
              </div>
            </div>
          ) : null}

          {rightTab === 'history' ? (
            <div className="tab-page history-page">
              <div className="history-tools">
                <strong>{selectedHistory.length} 条历史</strong>
                <label className="search-box">
                  <Search size={17} />
                  <input
                    value={historySearchTerm}
                    onChange={(event) => setHistorySearchTerm(event.target.value)}
                    placeholder="搜索历史"
                  />
                </label>
                <select
                  className="filter-select"
                  value={historyGroupFilter}
                  onChange={(event) => setHistoryGroupFilter(event.target.value)}
                  title="历史来源"
                >
                  <option value="current">当前素材库</option>
                  <option value="all">全部来源</option>
                  <option value="mixed">混合素材库</option>
                  {data?.groups.map((group) => (
                    <option value={`group:${group.id}`} key={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
                <input
                  className="filter-select"
                  type="date"
                  value={historyDateFilter}
                  onChange={(event) => setHistoryDateFilter(event.target.value)}
                  title="按日期筛选"
                />
                <select
                  className="filter-select"
                  value={historySortMode}
                  onChange={(event) => setHistorySortMode(event.target.value as HistorySortMode)}
                  title="历史排序"
                >
                  <option value="newest">最新优先</option>
                  <option value="oldest">最早优先</option>
                  <option value="count_desc">数量最多</option>
                  <option value="length_desc">内容最长</option>
                </select>
                <label className="toggle compact-toggle">
                  <input
                    type="checkbox"
                    checked={historyFavoriteOnly}
                    onChange={(event) => setHistoryFavoriteOnly(event.target.checked)}
                  />
                  <span>收藏</span>
                </label>
                <button
                  className="icon-button"
                  title="导出当前筛选历史"
                  onClick={exportFilteredHistory}
                  disabled={!selectedHistory.length}
                >
                  <Download size={18} />
                </button>
                <button
                  className="icon-button danger"
                  title="清空历史"
                  onClick={requestClearHistory}
                  disabled={!selectedHistory.length}
                >
                  <Trash2 size={18} />
                </button>
              </div>
              <div className="history-list">
                {selectedHistory.length ? (
                  selectedHistory.map((entry) => (
                    <article className="history-row" key={entry.id}>
                      <div>
                        <strong>{entry.sourceLabel ?? entry.groupName ?? '未知来源'}</strong>
                        <span>
                          {entry.createdAt} · {entry.countRequested} 条 ·{' '}
                          {entry.allowRepeat ? '可重复' : '不重复'}
                          {entry.hasMedia ? ' · 图文' : ''} · 预览{' '}
                          {Math.min(entry.resultLength, entry.resultPreview.length)} /{' '}
                          {entry.resultLength} 字符
                        </span>
                      </div>
                      <pre>{entry.resultPreview}</pre>
                      <div className="button-row">
                        <button
                          className={historyFavorite(entry, favoriteHistoryIds) ? 'icon-button primary' : 'icon-button'}
                          title={historyFavorite(entry, favoriteHistoryIds) ? '取消收藏' : '收藏历史'}
                          onClick={() => void toggleHistoryFavorite(entry)}
                        >
                          <Pin size={17} />
                        </button>
                        <button
                          className="icon-button"
                          title="应用这次历史的生成规则"
                          onClick={() => void applyHistoryRule(entry)}
                        >
                          <Settings size={17} />
                        </button>
                        <button
                          className="icon-button"
                          title="查看完整结果"
                          onClick={() => openHistory(entry)}
                        >
                          <Maximize2 size={17} />
                        </button>
                        <button
                          className="icon-button"
                          title="复制"
                          onClick={() => copyHistory(entry)}
                        >
                          <Copy size={17} />
                        </button>
                        <button
                          className="icon-button"
                          title="导出"
                          onClick={() => exportHistory(entry)}
                        >
                          <Download size={17} />
                        </button>
                        <button
                          className="icon-button danger"
                          title="删除"
                          onClick={() => requestDeleteHistory(entry)}
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <div className="empty-state">当前素材库暂无历史</div>
                )}
              </div>
            </div>
          ) : null}

          {rightTab === 'memory' ? (
            <div className="tab-page memory-page">
              <section className="memory-settings">
                <div>
                  <span className="eyebrow">个人记忆</span>
                  <strong>主动回忆，自适应间隔，19 点汇总</strong>
                </div>
                <div className="memory-setting-grid">
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={data?.settings.memoryEnabled ?? true}
                      onChange={(event) => persistSettings({ memoryEnabled: event.target.checked })}
                    />
                    <span>启用记忆</span>
                  </label>
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={data?.settings.memoryAutoAddHistory ?? true}
                      onChange={(event) =>
                        persistSettings({ memoryAutoAddHistory: event.target.checked })
                      }
                    />
                    <span>生成后自动加入</span>
                  </label>
                  <label>
                    <span>汇总时间</span>
                    <input
                      type="time"
                      value={data?.settings.memoryNotifyTime ?? '19:00'}
                      onChange={(event) => persistSettings({ memoryNotifyTime: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>每日展示上限</span>
                    <input
                      type="number"
                      min={10}
                      max={500}
                      value={data?.settings.memoryMaxDailyReviews ?? 50}
                      onChange={(event) =>
                        persistSettings({ memoryMaxDailyReviews: Number(event.target.value) })
                      }
                    />
                  </label>
                  <label>
                    <span>目标记忆率</span>
                    <select
                      value={data?.settings.memoryDesiredRetention ?? 0.9}
                      onChange={(event) =>
                        persistSettings({ memoryDesiredRetention: Number(event.target.value) })
                      }
                    >
                      <option value={0.85}>轻松 85%</option>
                      <option value={0.9}>均衡 90%</option>
                      <option value={0.93}>强化 93%</option>
                      <option value={0.95}>高强度 95%</option>
                    </select>
                  </label>
                </div>
                <div className="button-row">
                  <button className="text-button" onClick={requestMemoryNotificationPermission}>
                    <Bell size={17} />
                    <span>开启浏览器通知</span>
                  </button>
                  <button className="text-button" onClick={backfillMemory} disabled={!statusOk || busy}>
                    <Clock3 size={17} />
                    <span>旧历史加入记忆</span>
                  </button>
                  <button className="text-button" onClick={undoLastMemoryReview} disabled={!statusOk || busy}>
                    <Undo2 size={17} />
                    <span>撤销最近反馈</span>
                  </button>
                </div>
              </section>

              <section className="memory-section">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">难记项专项</span>
                    <strong>{leechReviews.length} 条需要重点复习</strong>
                  </div>
                  <Brain size={18} />
                </div>
                <div className="memory-upcoming-list">
                  {leechReviews.length ? (
                    leechReviews.map((review) => (
                      <button
                        className="memory-upcoming-row"
                        key={review.id}
                        onClick={() => loadMemoryTimeline(review)}
                      >
                        <span>{review.effectiveDueAt}</span>
                        <strong>{memorySourceName(review)}</strong>
                        <em>忘记 {review.lapseCount} 次</em>
                      </button>
                    ))
                  ) : (
                    <div className="empty-state">暂无难记项</div>
                  )}
                </div>
              </section>

              <section className="memory-summary-grid">
                <div className="memory-stat">
                  <span>待复习</span>
                  <strong>{memorySummary?.dueCount ?? 0}</strong>
                </div>
                <div className="memory-stat">
                  <span>逾期</span>
                  <strong>{memorySummary?.overdueCount ?? 0}</strong>
                </div>
                <div className="memory-stat">
                  <span>计划</span>
                  <strong>{memorySummary?.totalPlans ?? 0}</strong>
                </div>
                <div className="memory-stat">
                  <span>实际记得</span>
                  <strong>{memorySummary?.recallRate ?? 0}%</strong>
                </div>
                <div className="memory-stat">
                  <span>难记项</span>
                  <strong>{memorySummary?.leechCount ?? 0}</strong>
                </div>
                <div className="memory-stat">
                  <span>已反馈</span>
                  <strong>{memorySummary?.reviewedCount ?? 0}</strong>
                </div>
              </section>

              <section className="memory-curve-card">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">自适应记忆曲线</span>
                    <strong>反馈越准确，下一次间隔越适合个人</strong>
                  </div>
                  <Bell size={18} />
                </div>
                <svg className="memory-curve" viewBox="0 0 320 120" role="img">
                  <path d="M18 22 C 62 46, 72 86, 96 94 C 126 74, 135 54, 154 34 C 184 58, 196 88, 220 96 C 252 76, 272 50, 302 26" />
                  {[18, 96, 154, 220, 302].map((x, index) => (
                    <circle cx={x} cy={[22, 94, 34, 96, 26][index]} r="4" key={x} />
                  ))}
                </svg>
                <div className="memory-intervals">
                  {['新学习', '10分钟', '困难 30分', '记得 1天', '熟练 3天', '动态增长'].map(
                    (label) => (
                      <span key={label}>{label}</span>
                    ),
                  )}
                </div>
              </section>

              <section className="memory-section">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">今日与逾期</span>
                    <strong>{data?.memory.dueReviews.length ?? 0} 条待处理</strong>
                  </div>
                  <button className="icon-button" title="刷新" onClick={refreshData} disabled={busy}>
                    <RefreshCw size={17} />
                  </button>
                </div>

                <div className="memory-review-list">
                  {memoryActionNotice ? (
                    <div className="memory-action-notice" role="status">
                      <Clock3 size={16} />
                      <span>{memoryActionNotice}</span>
                      <button
                        className="icon-button quiet"
                        title="关闭提示"
                        aria-label="关闭提示"
                        onClick={() => setMemoryActionNotice('')}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  ) : null}
                  {data?.memory.dueReviews.length ? (
                    data.memory.dueReviews.map((review) => (
                      <article className="memory-review-row" key={review.id}>
                        <div className="memory-review-main">
                          <strong>{memorySourceName(review)}</strong>
                          <span>
                            第 {review.reviewCount + 1} 次 · {review.intervalLabel} · 到期{' '}
                            {review.effectiveDueAt}
                          </span>
                          <div className="memory-review-metrics">
                            <span>记忆概率 {Math.round(review.retrievability)}%</span>
                            <span>难度 {review.difficulty.toFixed(1)}</span>
                            <span>稳定性 {review.stabilityDays.toFixed(1)} 天</span>
                            {review.lapseCount >= 5 ? <strong>难记项</strong> : null}
                          </div>
                          <p className="memory-hidden-answer">内容已隐藏，请先尝试主动回忆。</p>
                        </div>
                        <div className="button-row">
                          <button
                            className="text-button primary"
                            title="开始主动回忆"
                            aria-label="开始主动回忆"
                            onClick={() => beginMemoryReview(review)}
                            disabled={busy}
                          >
                            <Play size={17} />
                            <span>开始复习</span>
                          </button>
                          <button
                            className="icon-button"
                            title="查看完整复习时间轴"
                            aria-label="查看完整复习时间轴"
                            onClick={() => loadMemoryTimeline(review)}
                            disabled={busy}
                          >
                            <CalendarDays size={17} />
                          </button>
                          <button
                            className="text-button memory-postpone-button"
                            title={`推迟到明天 ${data?.settings.memoryNotifyTime ?? '19:00'} 复习`}
                            aria-label={`推迟到明天 ${data?.settings.memoryNotifyTime ?? '19:00'} 复习`}
                            onClick={() => updateMemoryReview(review, 'postponed')}
                            disabled={busy}
                          >
                            <Clock3 size={17} />
                            <span>明日 {data?.settings.memoryNotifyTime ?? '19:00'}</span>
                          </button>
                          <button
                            className="text-button"
                            title="暂停这条记忆"
                            aria-label="暂停这条记忆"
                            onClick={() => updateMemoryReview(review, 'skipped')}
                            disabled={busy}
                          >
                            <X size={17} />
                            <span>暂停</span>
                          </button>
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className="empty-state">暂无到期复习</div>
                  )}
                </div>
              </section>

              <section className="memory-section">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">未来 30 天</span>
                    <strong>复习数量</strong>
                  </div>
                  <BarChart3 size={18} />
                </div>
                <div className="memory-bars">
                  {data?.memory.dayCounts.length ? (
                    data.memory.dayCounts.map((day) => (
                      <div className="memory-bar-row" key={day.date}>
                        <span>{day.date.slice(5)}</span>
                        <div>
                          <i style={{ width: `${Math.max(6, (day.count / maxMemoryDayCount) * 100)}%` }} />
                        </div>
                        <strong>{day.count}</strong>
                      </div>
                    ))
                  ) : (
                    <div className="empty-state">暂无未来复习任务</div>
                  )}
                </div>
              </section>

              <section className="memory-section">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">即将到期</span>
                    <strong>{data?.memory.upcomingReviews.length ?? 0} 条</strong>
                  </div>
                  <Clock3 size={18} />
                </div>
                <div className="memory-upcoming-list">
                  {data?.memory.upcomingReviews.length ? (
                    data.memory.upcomingReviews.map((review) => (
                      <button
                        className="memory-upcoming-row"
                        key={review.id}
                        onClick={() => loadMemoryTimeline(review)}
                      >
                        <span>{review.effectiveDueAt}</span>
                        <strong>{memorySourceName(review)}</strong>
                        <em>预计记忆 {Math.round(review.retrievability)}%</em>
                      </button>
                    ))
                  ) : (
                    <div className="empty-state">暂无即将到期任务</div>
                  )}
                </div>
              </section>

            </div>
          ) : null}
        </section>
      </section>

      {isResultFullscreen ? (
        <section className="result-fullscreen" role="dialog" aria-modal="true">
          <div className="result-fullscreen-panel">
            <header className="result-fullscreen-header">
              <div>
                <span className="eyebrow">结果预览</span>
                <strong>{resultCount} 条</strong>
              </div>
              <div className="button-row">
                <ResultDisplayModeToggle mode={resultDisplayMode} onChange={updateResultDisplayMode} />
                <ResultDensityToggle density={resultDensity} onChange={updateResultDensity} />
                <button
                  className={displayDiagnosticsVisible ? 'text-button active' : 'text-button'}
                  type="button"
                  onClick={() => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
                >
                  <Settings size={17} />
                  <span>诊断</span>
                </button>
                <button
                  className="text-button"
                  onClick={() => copyResult()}
                  disabled={!resultText}
                >
                  <Copy size={17} />
                  <span>复制</span>
                </button>
                <button
                  className="text-button"
                  onClick={() => exportResult()}
                  disabled={!resultText}
                >
                  <Download size={17} />
                  <span>导出</span>
                </button>
                <button
                  className="icon-button"
                  title="关闭"
                  onClick={() => setIsResultFullscreen(false)}
                >
                  <X size={20} />
                </button>
              </div>
            </header>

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
        </section>
      ) : null}

      {smartSeparatorPreview ? (
        <SmartSeparatorPreviewDialog
          preview={smartSeparatorPreview}
          onApply={applySmartSeparatorPreview}
          onCancel={() => setSmartSeparatorPreview(null)}
          onChange={updateSmartSeparatorPreview}
          onSaveSettings={saveSmartSeparatorSettings}
        />
      ) : null}

      {importReportSession ? (
        <section className="import-report-overlay" role="dialog" aria-modal="true" aria-label="导入报告">
          <div className="import-report-dialog">
            <header className="import-report-header">
              <div>
                <span className="eyebrow">导入报告</span>
                <strong>{importReportSession.sourceFileName || `导入任务 ${importReportSession.id}`}</strong>
                <small>
                  {importTaskStatusLabel(importReportSession.status)} · 成功 {importReportSession.savedCount} · 跳过 {importReportSession.skippedCount} · 失败 {importReportSession.failedCount}
                </small>
              </div>
              <div className="button-row">
                {importReportSession.failedCount ? (
                  <button className="text-button" onClick={() => retryFailedImportSession(importReportSession)} disabled={busy}>
                    <RefreshCw size={17} />
                    <span>重试失败</span>
                  </button>
                ) : null}
                <button className="text-button" onClick={() => exportImportSessionReport(importReportSession, 'json')}>
                  <Download size={17} />
                  <span>JSON</span>
                </button>
                <button className="text-button" onClick={() => exportImportSessionReport(importReportSession, 'csv', importReportItems)}>
                  <Download size={17} />
                  <span>CSV</span>
                </button>
                <button className="icon-button" title="关闭" onClick={() => setImportReportSession(null)}>
                  <X size={20} />
                </button>
              </div>
            </header>
            <div className="import-report-stats">
              <span>总数 {importReportSession.totalCount}</span>
              <span>已暂存 {importReportSession.uploadedCount}</span>
              <span>优先级 {importPriorityLabel(importReportSession.priority)}</span>
              <span>重试 {importReportSession.retryCount}</span>
              <span>预计 {formatFileSize(importReportSession.estimatedBytes)}</span>
              <span>素材库 {importReportSession.targetGroupName ?? importReportSession.targetGroupId ?? '未指定'}</span>
              {importReportSession.startedAt ? <span>开始 {importReportSession.startedAt}</span> : null}
              {importReportSession.completedAt ? <span>完成 {importReportSession.completedAt}</span> : null}
              {importReportSession.nextRetryAt ? <span>下次重试 {importReportSession.nextRetryAt}</span> : null}
            </div>
            {importReportSession.errorMessage ? <div className="notice compact">{importReportSession.errorMessage}</div> : null}
            <div className="import-report-tools">
              <select
                className="filter-select"
                value={importReportFilter}
                onChange={(event) => setImportReportFilter(event.target.value as ImportReportFilter)}
              >
                <option value="all">全部 {importReportSession.items.length}</option>
                <option value="failed">失败 {importReportCounts.failed}</option>
                <option value="pending">待处理 {importReportCounts.pending}</option>
                <option value="saved">已保存 {importReportCounts.saved}</option>
                <option value="skipped">已跳过 {importReportCounts.skipped}</option>
                <option value="rolled_back">已撤回 {importReportCounts.rolled_back}</option>
              </select>
              <small>
                {importReportItems.length} 条明细
                {importReportSession.lockedBy ? ` · ${importReportSession.lockedBy}` : ''}
                {importReportSession.lockedAt ? ` · 锁定 ${importReportSession.lockedAt}` : ''}
                {importReportSession.heartbeatAt ? ` · 心跳 ${importReportSession.heartbeatAt}` : ''}
              </small>
            </div>
            <div className="import-report-list">
              {importReportItems.length ? importReportItems.map((item) => (
                <article className={`import-report-item ${item.status}`} key={item.id}>
                  <div>
                    <strong>{item.title || item.clientItemId}</strong>
                    <small>
                      {importItemStatusLabel(item.status)} · {item.itemType}
                      {item.targetGroupId ? ` · 库 ${item.targetGroupId}` : ''}
                      {importItemPageNumber(item.sourceMeta) ? ` · 第 ${importItemPageNumber(item.sourceMeta)} 页` : ''}
                      {item.retryCount ? ` · 重试 ${item.retryCount}` : ''}
                    </small>
                  </div>
                  {item.status === 'failed' ? (
                    <button className="text-button" onClick={() => retryImportItem(importReportSession, item)} disabled={busy}>
                      <RefreshCw size={15} />
                      <span>重试此项</span>
                    </button>
                  ) : null}
                  {item.errorMessage ? <p>{item.errorMessage}</p> : item.textPreview ? <p>{item.textPreview}</p> : null}
                </article>
              )) : (
                <div className="empty-state">暂无匹配明细</div>
              )}
            </div>
          </div>
        </section>
      ) : null}

      {materialDetailViewer ? (
        <section
          className="material-detail-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="素材详情"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeMaterialDetailViewer()
          }}
        >
          <div
            className="material-detail-dialog"
            ref={materialDetailDialogRef}
            tabIndex={-1}
            onKeyDown={handleMaterialDetailKeyDown}
          >
            <header className="material-detail-header">
              <div>
                <span className="eyebrow">{materialTypeLabel(materialDetailViewer.item)}</span>
                <strong>
                  {materialDetailViewer.item.title?.trim() || materialValuePreview(materialDetailViewer.item.value)}
                </strong>
                <small>
                  权重 {normalizedWeight(materialDetailViewer.item.weight)}
                  {materialTags(materialDetailViewer.item).length
                    ? ` · ${materialTags(materialDetailViewer.item).map((tag) => `#${tag}`).join(' ')}`
                    : ''}
                </small>
              </div>
              <div className="button-row">
                <button className="text-button" type="button" onClick={editMaterialFromDetail}>
                  <Pencil size={17} />
                  <span>编辑</span>
                </button>
                <button
                  className={displayDiagnosticsVisible ? 'text-button active' : 'text-button'}
                  type="button"
                  onClick={() => updateDisplayDiagnosticsVisible(!displayDiagnosticsVisible)}
                >
                  <Settings size={17} />
                  <span>诊断</span>
                </button>
                <button className="icon-button" title="关闭" onClick={() => closeMaterialDetailViewer()}>
                  <X size={20} />
                </button>
              </div>
            </header>

            <div className="material-detail-body">
              {materialDetailViewer.errorMessage ? (
                <div className="material-detail-error" role="alert">
                  <div>
                    <strong>素材详情读取失败</strong>
                    <span>{materialDetailViewer.errorMessage}</span>
                  </div>
                  <button className="text-button" type="button" onClick={retryMaterialDetailViewer}>
                    <RefreshCw size={16} />
                    <span>重试</span>
                  </button>
                </div>
              ) : null}
              {materialDetailViewer.loading ? (
                <div className="empty-state">正在读取素材详情...</div>
              ) : materialDetailPayload ? (
                <MediaResultGrid
                  payload={materialDetailPayload}
                  assets={materialDetailViewer.assets}
                  visibleLimit={1}
                  density="standard"
                  displayMode="auto"
                  displayConfig={activeResultDisplayConfig}
                  displayConfigs={groupDisplayConfigs}
                  expandedKeys={materialDetailExpandedKeys}
                  showDiagnostics={effectiveDisplayDiagnosticsVisible}
                  onCopyDisplay={copyDisplayItem}
                  onToggleExpanded={toggleMaterialDetailExpanded}
                  fullscreen
                  onOpenImage={openImageViewer}
                />
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {complexEditorItem ? (
        <section
          className="material-editor-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="编辑复杂素材"
          onPaste={handleComplexEditorPaste}
        >
          <div className="material-editor-dialog">
            <header className="material-editor-header">
              <div>
                <span className="eyebrow">{materialTypeLabel(complexEditorItem)}</span>
                <strong>编辑复杂素材</strong>
              </div>
              <button className="icon-button" title="关闭" onClick={closeComplexMaterialEditor}>
                <X size={20} />
              </button>
            </header>

            <div className="material-editor-body">
              <div className="material-editor-fields">
                <label>
                  <span>素材标题</span>
                  <input
                    value={complexEditorTitle}
                    onChange={(event) => setComplexEditorTitle(event.target.value)}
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
                    <textarea
                      className="code-textarea"
                      value={complexEditorText}
                      onChange={(event) => setComplexEditorText(event.target.value)}
                      placeholder="整段文本会继续作为一条素材"
                      spellCheck={false}
                      disabled={complexEditorLoading}
                    />
                  </div>
                </label>
                <div className="material-editor-options">
                  <label className="check-option">
                    <input
                      type="checkbox"
                      checked={complexEditorEnabled}
                      onChange={(event) => setComplexEditorEnabled(event.target.checked)}
                    />
                    <span>参与随机</span>
                  </label>
                  <label>
                    <span>权重</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={complexEditorWeight}
                      onChange={(event) => setComplexEditorWeight(Number(event.target.value))}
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
                  <button
                    className="text-button"
                    onClick={() => complexEditorImageInputRef.current?.click()}
                    disabled={complexEditorLoading || complexEditorAssets.length + complexEditorNewImages.length >= 30}
                  >
                    <ImagePlus size={17} />
                    <span>添加图片</span>
                  </button>
                </div>

                {complexEditorLoading ? (
                  <div className="empty-state">正在读取素材详情...</div>
                ) : complexEditorAssets.length || complexEditorNewImages.length ? (
                  <div className="material-image-grid">
                    {complexEditorAssets.map((asset, index) => (
                      <figure className="material-image-tile" key={asset.id}>
                        {asset.dataUrl ? (
                          <img
                            src={asset.dataUrl}
                            alt={asset.fileName}
                            loading="lazy"
                            decoding="async"
                            onClick={() =>
                              openImageViewer(
                                previewImagesFromAssets(complexEditorAssets),
                                previewImagesFromAssets(complexEditorAssets).findIndex((item) => item.src === asset.dataUrl),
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
                          <button
                            className="icon-button compact"
                            title="上移图片"
                            onClick={() => moveComplexEditorAsset(index, -1)}
                            disabled={index === 0}
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            className="icon-button compact"
                            title="下移图片"
                            onClick={() => moveComplexEditorAsset(index, 1)}
                            disabled={index === complexEditorAssets.length - 1}
                          >
                            <ArrowDown size={14} />
                          </button>
                        </div>
                        <button
                          className="icon-button compact danger"
                          title="移除图片"
                          onClick={() =>
                            requestConfirm({
                              eyebrow: '移除素材图片',
                              title: asset.fileName,
                              description: '确认从这条复杂素材中移除这张图片？需要点击保存后才会真正生效。',
                              confirmText: '确认移除',
                              danger: true,
                              onConfirm: () =>
                                setComplexEditorAssets((current) =>
                                  current.filter((entry) => entry.id !== asset.id),
                                ),
                            })
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </figure>
                    ))}
                    {complexEditorNewImages.map((file, index) => (
                      <figure
                        className="material-image-tile material-image-new"
                        key={`${file.name}:${file.size}:${file.lastModified}`}
                      >
                        <LocalImagePreview
                          file={file}
                          onOpen={(source) =>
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
                          <button
                            className="icon-button compact"
                            title="上移图片"
                            onClick={() => moveComplexEditorNewImage(index, -1)}
                            disabled={index === 0}
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            className="icon-button compact"
                            title="下移图片"
                            onClick={() => moveComplexEditorNewImage(index, 1)}
                            disabled={index === complexEditorNewImages.length - 1}
                          >
                            <ArrowDown size={14} />
                          </button>
                        </div>
                        <button
                          className="icon-button compact danger"
                          title="移除图片"
                          onClick={() =>
                            setComplexEditorNewImages((current) =>
                              current.filter((_, currentIndex) => currentIndex !== index),
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </figure>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state material-image-empty">当前没有图片</div>
                )}

                <div
                  className={isDraggingEditorImages ? 'image-drop-zone dragging' : 'image-drop-zone'}
                  tabIndex={0}
                  onDragEnter={(event) => {
                    event.preventDefault()
                    setIsDraggingEditorImages(true)
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={(event) => {
                    event.preventDefault()
                    if (event.currentTarget === event.target) setIsDraggingEditorImages(false)
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    setIsDraggingEditorImages(false)
                    addComplexEditorImages(Array.from(event.dataTransfer.files))
                  }}
                >
                  <Upload size={22} />
                  <span>拖拽图片到这里，点击后也可以直接粘贴图片，或从电脑、手机相册选择</span>
                  <button className="text-button" onClick={() => complexEditorImageInputRef.current?.click()}>
                    选择图片
                  </button>
                </div>
                <input
                  ref={complexEditorImageInputRef}
                  className="visually-hidden"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  onChange={(event) => {
                    addComplexEditorImages(Array.from(event.target.files ?? []))
                    event.currentTarget.value = ''
                  }}
                />
              </div>
            </div>

            <footer className="material-editor-footer">
              <span>删除图片、追加图片等修改仅在保存后生效</span>
              <div className="button-row">
                <button className="text-button" onClick={closeComplexMaterialEditor}>
                  取消
                </button>
                <button
                  className="text-button primary"
                  onClick={saveComplexMaterialEditor}
                  disabled={busy || complexEditorLoading}
                >
                  <Save size={17} />
                  <span>保存修改</span>
                </button>
              </div>
            </footer>
          </div>
        </section>
      ) : null}

      {quoteManagerOpen ? (
        <section className="quote-manager-overlay" role="dialog" aria-modal="true">
          <div className="quote-manager">
            <header className="quote-manager-header">
              <div>
                <span className="eyebrow">语录库</span>
                <strong>随机语录管理</strong>
              </div>
              <button
                className="icon-button"
                title="关闭"
                onClick={() => setQuoteManagerOpen(false)}
              >
                <X size={20} />
              </button>
            </header>

            <div className="quote-manager-body">
              <aside className="quote-group-panel">
                <div className="group-create">
                  <input
                    value={newQuoteGroupName}
                    onChange={(event) => setNewQuoteGroupName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') createQuoteGroup()
                    }}
                    placeholder="新语录库"
                  />
                  <button
                    className="icon-button primary"
                    title="新增语录库"
                    onClick={createQuoteGroup}
                    disabled={busy || !newQuoteGroupName.trim()}
                  >
                    <Plus size={18} />
                  </button>
                </div>

                <div className="quote-group-list">
                  {data?.quoteGroups.map((group) => (
                    <div
                      className={group.id === selectedQuoteGroupId ? 'quote-group-row active' : 'quote-group-row'}
                      key={group.id}
                      onClick={() => {
                        setSelectedQuoteGroupId(group.id)
                        setCurrentQuoteId(null)
                      }}
                    >
                      <div className="quote-group-main">
                        {renamingQuoteGroupId === group.id ? (
                          <input
                            value={renameQuoteGroupValue}
                            onChange={(event) => setRenameQuoteGroupValue(event.target.value)}
                            onKeyDown={(event) => {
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
                            <button
                              className="icon-button compact primary"
                              title="保存"
                              onClick={(event) => {
                                event.stopPropagation()
                                renameQuoteGroup()
                              }}
                            >
                              <Check size={15} />
                            </button>
                            <button
                              className="icon-button compact"
                              title="取消"
                              onClick={(event) => {
                                event.stopPropagation()
                                setRenamingQuoteGroupId(null)
                              }}
                            >
                              <X size={15} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              className="icon-button compact"
                              title="重命名"
                              onClick={(event) => {
                                event.stopPropagation()
                                setRenamingQuoteGroupId(group.id)
                                setRenameQuoteGroupValue(group.name)
                              }}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              className="icon-button compact danger"
                              title="删除语录库"
                              onClick={(event) => {
                                event.stopPropagation()
                                requestDeleteQuoteGroup(group)
                              }}
                              disabled={busy || (data?.quoteGroups.length ?? 0) <= 1}
                            >
                              <Trash2 size={15} />
                            </button>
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

                <textarea
                  className="quote-input"
                  value={quoteInput}
                  onChange={(event) => setQuoteInput(event.target.value)}
                  placeholder="批量输入语录，一行一句"
                  spellCheck={false}
                />

                <div className="toolbar split">
                  <span className="helper-text">保存时自动跳过当前语录库内重复内容</span>
                  <div className="button-row">
                    <button
                      className="text-button"
                      onClick={importQuotes}
                      disabled={busy || !selectedQuoteGroup}
                    >
                      <Upload size={17} />
                      <span>导入</span>
                    </button>
                    <button
                      className="text-button"
                      onClick={exportQuoteGroup}
                      disabled={busy || !quoteItemsForGroup.length}
                    >
                      <Download size={17} />
                      <span>导出</span>
                    </button>
                    <button
                      className="text-button primary"
                      onClick={addQuotes}
                      disabled={busy || !selectedQuoteGroup || !quoteInput.trim()}
                    >
                      <Save size={17} />
                      <span>保存语录</span>
                    </button>
                  </div>
                </div>

                <div className="list-tools quote-list-tools">
                  <label className="search-box">
                    <Search size={17} />
                    <input
                      value={quoteSearchTerm}
                      onChange={(event) => setQuoteSearchTerm(event.target.value)}
                      placeholder="搜索语录"
                    />
                  </label>
                  <select
                    className="filter-select"
                    value={quoteStatusFilter}
                    onChange={(event) => setQuoteStatusFilter(event.target.value as QuoteStatusFilter)}
                    title="语录状态"
                  >
                    <option value="all">全部状态</option>
                    <option value="enabled">仅启用</option>
                    <option value="disabled">仅停用</option>
                    <option value="pinned">仅固定</option>
                  </select>
                  <select
                    className="filter-select"
                    value={quoteTagFilter}
                    onChange={(event) => setQuoteTagFilter(event.target.value)}
                    title="语录标签"
                  >
                    <option value="">全部标签</option>
                    {quoteTagOptions.map((tag) => (
                      <option value={tag} key={tag}>
                        #{tag}
                      </option>
                    ))}
                  </select>
                  <select
                    className="filter-select"
                    value={quoteSortMode}
                    onChange={(event) => setQuoteSortMode(event.target.value as QuoteSortMode)}
                    title="语录排序"
                  >
                    <option value="updated_desc">最近更新</option>
                    <option value="created_desc">最近添加</option>
                    <option value="weight_desc">权重高到低</option>
                    <option value="weight_asc">权重低到高</option>
                    <option value="pinned_first">固定优先</option>
                  </select>
                  <button
                    className="text-button"
                    onClick={() => refreshQuote(true)}
                    disabled={!enabledQuoteItems.length}
                  >
                    <Shuffle size={17} />
                    <span>随机</span>
                  </button>
                </div>

                <div className="quote-item-list">
                  {filteredQuoteItems.length ? (
                    filteredQuoteItems.map((quote) => (
                      <article className="quote-item-row" key={quote.id}>
                        <label className="switch">
                          <input
                            type="checkbox"
                            checked={quote.enabled}
                            onChange={(event) =>
                              updateQuoteItem(quote, { enabled: event.target.checked })
                            }
                            disabled={busy}
                          />
                          <span />
                        </label>

                        <div className="quote-item-content">
                          {editingQuoteId === quote.id ? (
                            <div className="quote-edit-form">
                              <textarea
                                value={editingQuoteValue}
                                onChange={(event) => setEditingQuoteValue(event.target.value)}
                                spellCheck={false}
                                autoFocus
                              />
                              <label>
                                <span>权重</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={0.1}
                                  value={editingQuoteWeight}
                                  onChange={(event) =>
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
                                {quote.pinned ? ' · 已固定' : ''}
                                {quoteTags(quote).length
                                  ? ` · ${quoteTags(quote).map((tag) => `#${tag}`).join(' ')}`
                                  : ''}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="row-actions">
                          {editingQuoteId === quote.id ? (
                            <>
                              <button
                                className="icon-button compact primary"
                                title="保存"
                                onClick={() => saveEditingQuote(quote)}
                                disabled={busy || !editingQuoteValue.trim()}
                              >
                                <Check size={15} />
                              </button>
                              <button
                                className="icon-button compact"
                                title="取消"
                                onClick={() => setEditingQuoteId(null)}
                                disabled={busy}
                              >
                                <X size={15} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                className={quote.pinned ? 'icon-button compact primary' : 'icon-button compact'}
                                title={quote.pinned ? '取消固定' : '固定显示'}
                                onClick={() => updateQuoteItem(quote, { pinned: !quote.pinned })}
                                disabled={busy}
                              >
                                <Pin size={15} />
                              </button>
                              <button
                                className="icon-button compact"
                                title="编辑"
                                onClick={() => startEditQuote(quote)}
                                disabled={busy}
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                className="icon-button compact danger"
                                title="删除"
                                onClick={() => requestDeleteQuoteItem(quote)}
                                disabled={busy}
                              >
                                <Trash2 size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className="empty-state">暂无语录</div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </section>
      ) : null}

      {documentImportOpen ? (
        <DocumentImportDialog
          disabled={!statusOk || busy}
          groups={data?.groups ?? []}
          groupName={selectedGroup?.name ?? null}
          selectedGroupId={selectedGroupId}
          onAddDrafts={addDocumentDrafts}
          onClose={() => setDocumentImportOpen(false)}
          onNotice={setNotice}
          onSaveDrafts={saveDocumentDrafts}
        />
      ) : null}

      {importPreview ? (
        <ImportPreviewDialog
          preview={importPreview}
          busy={busy}
          onCancel={() => setImportPreview(null)}
          onStrategyChange={(strategy) =>
            setImportPreview((current) => (current ? { ...current, strategy } : current))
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
          onCancel={() => setPendingDeleteGroup(null)}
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
          onCancel={() => setPendingBatchDeleteIds([])}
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
          onCancel={() => setPendingClearGroup(null)}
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
          onCancel={() => setConfirmAction(null)}
          onConfirm={confirmRequestedAction}
        />
      ) : null}

      {imageViewer ? (
        <ImagePreviewViewer
          viewer={imageViewer}
          onClose={() => setImageViewer(null)}
          onMove={(index) =>
            setImageViewer((current) => (current ? { ...current, index } : current))
          }
        />
      ) : null}

      {activeMemoryReview ? (
        <section
          className="memory-study-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="主动回忆"
        >
          <div className="memory-study-panel">
            <header className="memory-study-header">
              <div>
                <span className="eyebrow">主动回忆</span>
                <strong>{memorySourceName(activeMemoryReview)}</strong>
                <p>
                  记忆概率 {Math.round(activeMemoryReview.retrievability)}% · 难度{' '}
                  {activeMemoryReview.difficulty.toFixed(1)} · 已复习{' '}
                  {activeMemoryReview.reviewCount} 次
                </p>
              </div>
              <button
                className="icon-button"
                title="关闭复习"
                aria-label="关闭复习"
                onClick={closeMemoryReview}
                disabled={busy}
              >
                <X size={20} />
              </button>
            </header>

            {!memoryAnswerVisible ? (
              <div className="memory-recall-prompt">
                <Brain size={40} />
                <strong>先不要看内容</strong>
                <p>请回忆这次历史中包含的知识点。完成回忆后再显示答案。</p>
                <button
                  className="text-button primary"
                  onClick={() => {
                    setMemoryAnswerVisible(true)
                    setMemoryStudyError('')
                    setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
                  }}
                >
                  <BookOpen size={18} />
                  <span>显示内容</span>
                </button>
              </div>
            ) : (
              <>
                {hasMemoryPayload && memoryReviewDetail?.payload ? (
                  <div className="memory-answer-media">
                    <MediaResultGrid
                      payload={memoryReviewDetail.payload}
                      assets={memoryReviewDetail.assets}
                      visibleLimit={memoryReviewVisibleLimit}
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
                    {visibleMemoryPayloadCount < memoryPayloadTotal ? (
                      <button
                        className="memory-show-more"
                        onClick={() =>
                          setMemoryReviewVisibleLimit((limit) => limit + MEDIA_RESULT_PAGE_SIZE)
                        }
                      >
                        继续显示{' '}
                        {Math.min(MEDIA_RESULT_PAGE_SIZE, memoryPayloadTotal - visibleMemoryPayloadCount)}{' '}
                        条，剩余 {memoryPayloadTotal - visibleMemoryPayloadCount} 条
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="memory-answer-grid">
                    <TextResultPreview
                      items={fallbackMemoryReviewItems}
                      visibleLimit={memoryReviewVisibleLimit}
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
                    {hiddenMemoryReviewCount ? (
                      <button
                        className="memory-show-more"
                        onClick={() =>
                          setMemoryReviewVisibleLimit((limit) => limit + MEMORY_REVIEW_PAGE_SIZE)
                        }
                      >
                        继续显示 {Math.min(MEMORY_REVIEW_PAGE_SIZE, hiddenMemoryReviewCount)} 条，
                        剩余 {hiddenMemoryReviewCount} 条
                      </button>
                    ) : null}
                  </div>
                )}
                <footer className="memory-rating-bar">
                  <div>
                    <span>根据刚才的真实回忆情况选择</span>
                    <strong>反馈将决定下一次复习时间</strong>
                    {hasMemoryPayload && memoryPayloadTotal > visibleMemoryPayloadCount ? (
                      <small>已先显示 {visibleMemoryPayloadCount} / {memoryPayloadTotal} 条</small>
                    ) : fallbackMemoryReviewItems.length > visibleMemoryReviewItems.length ? (
                      <small>已先显示 {visibleMemoryReviewItems.length} / {fallbackMemoryReviewItems.length} 条</small>
                    ) : null}
                    {memoryStudyError ? <em>{memoryStudyError}</em> : null}
                  </div>
                  <div className="memory-rating-buttons">
                    <button className="memory-rating again" onClick={() => rateMemoryReview('again')} disabled={busy}>
                      <X size={17} />
                      <span>忘记</span>
                      <em>10 分钟</em>
                    </button>
                    <button className="memory-rating hard" onClick={() => rateMemoryReview('hard')} disabled={busy}>
                      <Clock3 size={17} />
                      <span>困难</span>
                      <em>较快再练</em>
                    </button>
                    <button className="memory-rating good" onClick={() => rateMemoryReview('good')} disabled={busy}>
                      <Check size={17} />
                      <span>记得</span>
                      <em>正常间隔</em>
                    </button>
                    <button className="memory-rating easy" onClick={() => rateMemoryReview('easy')} disabled={busy}>
                      <Brain size={17} />
                      <span>熟练</span>
                      <em>延长间隔</em>
                    </button>
                  </div>
                </footer>
              </>
            )}
          </div>
        </section>
      ) : null}

      {memoryTimeline.length ? (
        <section className="confirm-overlay" role="dialog" aria-modal="true" aria-label="完整复习时间轴">
          <div className="confirm-dialog memory-timeline-dialog">
            <div className="memory-section-head">
              <div>
                <span className="eyebrow">完整时间轴</span>
                <strong>{memoryTimelineTitle}</strong>
              </div>
              <button
                className="icon-button"
                title="关闭时间轴"
                aria-label="关闭时间轴"
                onClick={() => {
                  setMemoryTimeline([])
                  setMemoryTimelineTitle('')
                }}
              >
                <X size={17} />
              </button>
            </div>
            <div className="memory-timeline">
              {memoryTimeline.map((review) => (
                <div className={`memory-timeline-node ${review.status}`} key={review.id}>
                  <span>{review.stage}</span>
                  <div>
                    <strong>
                      {review.rating ? `${memoryRatingLabel(review.rating)} · ` : ''}
                      {review.intervalLabel}
                    </strong>
                    <em>{review.effectiveDueAt}</em>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </main>
  )
}

function BrandTitle() {
  return (
    <h1 className="brand-title">
      <span>蓍蔡</span>
      <small>shī cài</small>
    </h1>
  )
}

function SmartSeparatorPreviewDialog({
  preview,
  onApply,
  onCancel,
  onChange,
  onSaveSettings,
}: {
  preview: SmartSeparatorPreviewState
  onApply: () => void
  onCancel: () => void
  onChange: (partial: Partial<SmartSeparatorSettings>) => void
  onSaveSettings: (settings: SmartSeparatorSettings) => void
}) {
  const { result, settings } = preview
  const previewBlocks = result.blockDetails.slice(0, 80)

  return (
    <section className="confirm-overlay smart-separator-overlay" role="dialog" aria-modal="true" aria-label="智能分隔预览">
      <div className="confirm-dialog smart-separator-dialog">
        <header className="smart-separator-header">
          <div>
            <span className="eyebrow">智能分隔预览</span>
            <strong>{result.blockCount} 条文本块</strong>
            <small>
              新增 {result.insertedCount} 个分隔符 · 置信度 {smartSeparatorConfidenceLabel(result.confidence)}
            </small>
          </div>
          <button className="icon-button" title="关闭" onClick={onCancel}>
            <X size={18} />
          </button>
        </header>

        <div className="smart-separator-controls">
          <label>
            <span>拆分模式</span>
            <select
              value={settings.smartMode}
              onChange={(event) => onChange({ smartMode: event.target.value as SmartSeparatorMode })}
            >
              <option value="conservative">{smartSeparatorModeLabel('conservative')}</option>
              <option value="balanced">{smartSeparatorModeLabel('balanced')}</option>
              <option value="aggressive">{smartSeparatorModeLabel('aggressive')}</option>
            </select>
          </label>
          <label>
            <span>分隔符</span>
            <input
              value={settings.separator}
              onChange={(event) => onChange({ separator: event.target.value })}
            />
          </label>
          <label>
            <span>最小字数</span>
            <input
              type="number"
              min={0}
              value={settings.minChars}
              onChange={(event) => onChange({ minChars: Number(event.target.value) })}
            />
          </label>
          <label>
            <span>最大字数</span>
            <input
              type="number"
              min={80}
              value={settings.maxChars}
              onChange={(event) => onChange({ maxChars: Number(event.target.value) })}
            />
          </label>
        </div>

        {result.warning ? <div className={`smart-separator-warning ${result.confidence}`}>{result.warning}</div> : null}

        <div className="smart-separator-list">
          {previewBlocks.map((block, index) => (
            <article key={`${index}-${block.text.slice(0, 24)}`}>
              <span>{index + 1}</span>
              <div>
                <em>{block.reasonLabel} · {smartSeparatorConfidenceLabel(block.confidence)} · {block.score} 分</em>
                <p>{block.text}</p>
              </div>
            </article>
          ))}
          {result.blockDetails.length > previewBlocks.length ? (
            <div className="import-preview-more">仅预览前 {previewBlocks.length} 条，其余会按同一规则处理。</div>
          ) : null}
        </div>

        <div className="button-row stretch">
          <button className="text-button" onClick={onCancel}>
            <X size={17} />
            <span>取消</span>
          </button>
          <button className="text-button" onClick={() => onSaveSettings(settings)}>
            <Save size={17} />
            <span>保存配置</span>
          </button>
          <button className="text-button primary" onClick={onApply} disabled={!result.blockCount}>
            <Check size={17} />
            <span>应用分隔</span>
          </button>
        </div>
      </div>
    </section>
  )
}

function ConfirmDialog({
  eyebrow,
  title,
  description,
  confirmText,
  danger = false,
  busy = false,
  onCancel,
  onConfirm,
}: {
  eyebrow: string
  title: string
  description: string
  confirmText: string
  danger?: boolean
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <section className="confirm-overlay" role="dialog" aria-modal="true">
      <div className="confirm-dialog">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <strong>{title}</strong>
          <p>{description}</p>
        </div>
        <div className="button-row stretch">
          <button className="text-button" onClick={onCancel} disabled={busy}>
            <X size={17} />
            <span>取消</span>
          </button>
          <button
            className={danger ? 'text-button danger-text' : 'text-button primary'}
            onClick={onConfirm}
            disabled={busy}
          >
            {danger ? <Trash2 size={17} /> : <Check size={17} />}
            <span>{confirmText}</span>
          </button>
        </div>
      </div>
    </section>
  )
}

function ImportPreviewDialog({
  preview,
  busy,
  onCancel,
  onStrategyChange,
  onConfirm,
}: {
  preview: ImportPreviewState
  busy: boolean
  onCancel: () => void
  onStrategyChange: (strategy: ImportConflictStrategy) => void
  onConfirm: () => void
}) {
  const counts = importPreviewCounts(preview.rows)
  const acceptedCount = importAcceptedCount(preview, counts)
  return (
    <section className="confirm-overlay" role="dialog" aria-modal="true">
      <div className="confirm-dialog import-preview-dialog">
        <div>
          <span className="eyebrow">{preview.target === 'materials' ? '素材导入预览' : '语录导入预览'}</span>
          <strong>{preview.fileName}</strong>
          <p>
            共 {preview.rows.length} 条；新增 {counts.newCount} 条，已存在 {counts.existingCount}{' '}
            条，文件内重复 {counts.duplicateCount} 条。
          </p>
        </div>

        <label className="template-box">
          <span>冲突处理</span>
          <select
            value={preview.strategy}
            onChange={(event) => onStrategyChange(event.target.value as ImportConflictStrategy)}
          >
            <option value="skip">跳过已存在和文件内重复</option>
            <option value="keep">保留重复并直接导入</option>
            <option value="merge">合并已有项标签</option>
            <option value="replace">覆盖已有项文本</option>
          </select>
        </label>

        <div className="import-preview-list">
          {preview.rows.slice(0, 80).map((row, index) => (
            <div className={`import-preview-row ${row.status}`} key={`${row.value}:${index}`}>
              <span>{importRowStatusLabel(row.status)}</span>
              <strong>{row.value}</strong>
            </div>
          ))}
          {preview.rows.length > 80 ? (
            <div className="import-preview-more">仅预览前 80 条，其余会按同一规则处理。</div>
          ) : null}
        </div>

        <div className="button-row stretch">
          <button className="text-button" onClick={onCancel} disabled={busy}>
            <X size={17} />
            <span>取消</span>
          </button>
          <button className="text-button primary" onClick={onConfirm} disabled={busy || acceptedCount === 0}>
            <Check size={17} />
            <span>确认处理 {acceptedCount} 条</span>
          </button>
        </div>
      </div>
    </section>
  )
}

function readStoredNumberSet(key: string) {
  if (typeof window === 'undefined') return new Set<number>()
  try {
    const values = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(values)) return new Set<number>()
    return new Set(values.map(Number).filter((value) => Number.isFinite(value)))
  } catch {
    return new Set<number>()
  }
}

function writeStoredNumberSet(key: string, values: Set<number>) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(key, JSON.stringify([...values]))
}

function readStoredBoolean(key: string, fallback: boolean) {
  if (typeof window === 'undefined') return fallback
  return window.localStorage.getItem(key) === 'true' ? true : fallback
}

function writeStoredBoolean(key: string, value: boolean) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(key, value ? 'true' : 'false')
}

function readSmartSeparatorSettings(): SmartSeparatorSettings {
  if (typeof window === 'undefined') return normalizeSmartSeparatorSettings({})
  try {
    const raw = JSON.parse(window.localStorage.getItem(SMART_SEPARATOR_SETTINGS_KEY) ?? '{}')
    return normalizeSmartSeparatorSettings(raw && typeof raw === 'object' ? raw : {})
  } catch {
    return normalizeSmartSeparatorSettings({})
  }
}

function writeSmartSeparatorSettings(settings: SmartSeparatorSettings) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(SMART_SEPARATOR_SETTINGS_KEY, JSON.stringify(normalizeSmartSeparatorSettings(settings)))
}

function createSmartSeparatorPreview(sourceText: string, settings: SmartSeparatorSettings): SmartSeparatorPreviewState {
  const normalized = normalizeSmartSeparatorSettings(settings)
  return {
    sourceText,
    settings: normalized,
    result: smartInsertSeparators(sourceText, normalized),
  }
}

function normalizeSmartSeparatorSettings(source: Partial<SmartSeparatorSettings>): SmartSeparatorSettings {
  const maxChars = clampIntegerValue(
    Number(source.maxChars ?? DEFAULT_SMART_SEPARATOR_OPTIONS.maxChars),
    80,
    50000,
    DEFAULT_SMART_SEPARATOR_OPTIONS.maxChars,
  )
  const minChars = clampIntegerValue(
    Number(source.minChars ?? DEFAULT_SMART_SEPARATOR_OPTIONS.minChars),
    0,
    10000,
    DEFAULT_SMART_SEPARATOR_OPTIONS.minChars,
  )
  const smartMode = source.smartMode === 'conservative' ||
    source.smartMode === 'balanced' ||
    source.smartMode === 'aggressive'
    ? source.smartMode
    : DEFAULT_SMART_SEPARATOR_OPTIONS.smartMode

  return {
    separator: `${source.separator ?? DEFAULT_SMART_SEPARATOR_OPTIONS.separator}`.trim() || DEFAULT_SMART_SEPARATOR_OPTIONS.separator,
    minChars: Math.min(minChars, maxChars),
    maxChars,
    smartMode,
  }
}

function smartSeparatorModeLabel(mode: SmartSeparatorMode) {
  if (mode === 'conservative') return '保守'
  if (mode === 'aggressive') return '激进'
  return '均衡'
}

function smartSeparatorConfidenceLabel(confidence: SmartSeparatorResult['confidence']) {
  if (confidence === 'high') return '高'
  if (confidence === 'medium') return '中'
  return '低'
}

function smartSeparatorNotice(result: SmartSeparatorResult, overflow: boolean) {
  const base = result.blockCount < 2
    ? '未识别到需要加入分隔符的位置'
    : result.insertedCount
      ? `已智能加入 ${result.insertedCount} 个分隔符，预计 ${result.blockCount} 条文本块`
      : `已识别 ${result.blockCount} 条文本块，分隔符已整理`
  const overflowText = overflow ? `，超过一次最多 ${MAX_COMPLEX_MATERIAL_ITEMS} 条` : ''
  const warningText = result.warning ? `；${result.warning}` : ''
  return `${base}${overflowText}${warningText}`
}

function clampIntegerValue(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function appendStoredDisplayFeedback(payload: Record<string, unknown>) {
  if (typeof window === 'undefined') return
  try {
    const current = JSON.parse(window.localStorage.getItem(DISPLAY_FEEDBACK_KEY) ?? '[]')
    const values = Array.isArray(current) ? current : []
    values.unshift(payload)
    window.localStorage.setItem(DISPLAY_FEEDBACK_KEY, JSON.stringify(values.slice(0, 200)))
  } catch {
    window.localStorage.setItem(DISPLAY_FEEDBACK_KEY, JSON.stringify([payload]))
  }
}

function historyFavorite(entry: GenerationHistory, localFavorites: Set<number>) {
  return Boolean(entry.favorite) || localFavorites.has(entry.id)
}

function moveArrayItem<T>(items: T[], fromIndex: number, toIndex: number) {
  if (toIndex < 0 || toIndex >= items.length || fromIndex === toIndex) return items
  const next = [...items]
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)
  return next
}

function timeValue(value: string) {
  const timestamp = Date.parse(value.replace(' ', 'T'))
  return Number.isFinite(timestamp) ? timestamp : 0
}

function uniqueTags(tags: string[]) {
  return [...new Set(tags.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, 'zh-Hans-CN'),
  )
}

function taggedWords(...parts: Array<string | null | undefined>) {
  const text = parts.filter(Boolean).join('\n')
  const tags: string[] = []
  const pattern = /(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g
  let match = pattern.exec(text)
  while (match) {
    tags.push(match[2].toLowerCase())
    match = pattern.exec(text)
  }
  return uniqueTags(tags)
}

function normalizeTagInput(value: string) {
  const tag = value.trim().replace(/^#+/, '').toLowerCase()
  return /^[A-Za-z0-9_\-\u4e00-\u9fa5]{1,32}$/.test(tag) ? tag : ''
}

function splitDisplayConfigList(value: string) {
  return value
    .split(/[\n,，、;；|]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

type DisplayConfigIssue = {
  level: 'warning' | 'error'
  message: string
}

function validateDisplayConfigDraft(config: MaterialGroupDisplayConfig): DisplayConfigIssue[] {
  const issues: DisplayConfigIssue[] = []
  const mappings = config.fieldMappings ?? []
  const labels = [...(config.fieldLabels ?? []), ...mappings.map((mapping) => mapping.label)].filter(Boolean)
  const duplicateIndexes = repeatedValues(mappings.map((mapping) => String(mapping.index)))
  const duplicateLabels = repeatedValues(labels)
  const templates = [config.templates?.title, config.templates?.summary, config.templates?.copy].filter(Boolean) as string[]
  const placeholders = templates.flatMap(templatePlaceholders)
  const knownPlaceholders = new Set(['index', 'title', 'rawText', 'kind', '序号', '标题', '原文', '类型', ...labels])
  const fieldSource = config.fieldSource ?? {}

  if (config.defaultMode === 'raw' && (mappings.length || templates.length || (config.fieldLabels ?? []).length)) {
    issues.push({ level: 'warning', message: '默认原文模式会弱化字段映射和模板效果，只有复制模板仍会生效。' })
  }
  if (config.defaultMode === 'table' && !mappings.length && !(config.fieldLabels ?? []).length) {
    issues.push({ level: 'warning', message: '表格模式建议配置字段标签或字段映射，否则只能按自动分列兜底。' })
  }
  if (duplicateIndexes.length) {
    issues.push({ level: 'warning', message: `字段映射存在重复列：${duplicateIndexes.join('、')}。` })
  }
  if (duplicateLabels.length) {
    issues.push({ level: 'warning', message: `字段标签重复：${duplicateLabels.join('、')}。` })
  }
  const unknownPlaceholders = uniqueValues(placeholders.filter((name) => !knownPlaceholders.has(name)))
  if (unknownPlaceholders.length) {
    issues.push({ level: 'warning', message: `模板占位符未匹配字段：${unknownPlaceholders.join('、')}。` })
  }
  if (config.algorithmVariant === 'next' && config.featureFlags?.safeRenderer === false) {
    issues.push({ level: 'warning', message: '灰度算法建议保持安全渲染兜底开启，便于单条异常时回退原文。' })
  }
  if (fieldSource.type === 'regex' && !fieldSource.pattern?.trim()) {
    issues.push({ level: 'warning', message: '正则字段来源需要填写捕获表达式，否则会退回自动识别。' })
  }
  if (fieldSource.type === 'separator' && fieldSource.separator === 'custom' && !fieldSource.customSeparator?.trim()) {
    issues.push({ level: 'warning', message: '自定义分隔符为空时会退回自动分隔。' })
  }
  if (config.forceRawWhenLowConfidence === false && config.defaultMode !== 'raw') {
    issues.push({ level: 'warning', message: '低置信度原文兜底关闭后，复杂内容可能需要手动查看原文。' })
  }
  return issues
}

function templatePlaceholders(template: string) {
  const names: string[] = []
  const pattern = /\{\{\s*([^{}\s]+)\s*\}\}/g
  let match = pattern.exec(template)
  while (match) {
    names.push(match[1])
    match = pattern.exec(template)
  }
  return names
}

function repeatedValues(values: string[]) {
  const counts = new Map<string, number>()
  values.map((value) => value.trim()).filter(Boolean).forEach((value) => {
    counts.set(value, (counts.get(value) ?? 0) + 1)
  })
  return [...counts.entries()].filter(([, count]) => count > 1).map(([value]) => value)
}

function uniqueValues(values: string[]) {
  return [...new Set(values)]
}

function parseFieldMappings(value: string): DisplayFieldMapping[] {
  const mappings: DisplayFieldMapping[] = []
  for (const entry of value.split(/[\n,，、;；|]/)) {
    const parts = entry.trim().split(/[:：=]/).map((part) => part.trim()).filter(Boolean)
    if (parts.length < 2) continue
    const index = Number(parts[0])
    if (!Number.isInteger(index)) continue
    const visible = parts[3] === 'hide' ? false : undefined
    const maxLines = Number(parts[4])
    mappings.push({
      index,
      label: parts[1],
      role: displayFieldRole(parts[2]),
      sourceKey: parts[3] && parts[3] !== 'hide' ? parts[3] : undefined,
      visible,
      maxLines: Number.isInteger(maxLines) && maxLines > 0 ? maxLines : undefined,
    })
    if (mappings.length >= 24) break
  }
  return mappings
}

function formatFieldMappings(value: MaterialGroupDisplayConfig['fieldMappings']) {
  return (value ?? []).map((mapping) => [
    mapping.index,
    mapping.label,
    mapping.role,
    mapping.visible === false ? 'hide' : mapping.sourceKey,
    mapping.maxLines,
  ].filter((item) => item !== undefined && item !== '').join(':')).join('，')
}

function displayFieldRole(value: string | undefined): DisplayFieldMapping['role'] {
  return value === 'id' ||
    value === 'title' ||
    value === 'module' ||
    value === 'action' ||
    value === 'object' ||
    value === 'result' ||
    value === 'note'
    ? value
    : undefined
}

function displayFieldSourceDetail(config: MaterialGroupDisplayConfig) {
  const source = config.fieldSource ?? {}
  return source.type === 'regex' ? source.pattern ?? '' : source.customSeparator ?? ''
}

function updateDisplayFieldSourceDetail(config: MaterialGroupDisplayConfig, value: string): MaterialGroupDisplayConfig {
  const editable = editableDisplayConfig(config)
  const type = editable.fieldSource?.type ?? 'auto'
  return {
    ...editable,
    fieldSource: {
      ...editable.fieldSource,
      pattern: type === 'regex' ? value : editable.fieldSource?.pattern ?? '',
      customSeparator: type === 'regex' ? editable.fieldSource?.customSeparator ?? '' : value,
    },
  }
}

function editableDisplayConfig(config: MaterialGroupDisplayConfig | null | undefined): MaterialGroupDisplayConfig {
  const base = normalizeDisplayConfig({
    version: config?.version,
    presetId: config?.presetId,
    defaultMode: config?.defaultMode,
    preferReaderForLongText: config?.preferReaderForLongText,
    forceRawWhenLowConfidence: config?.forceRawWhenLowConfidence,
    actionWords: [],
    resultWords: [],
    fieldLabels: [],
    fieldMappings: [],
    fieldSource: config?.fieldSource,
    templates: config?.templates,
    reader: config?.reader,
    featureFlags: config?.featureFlags,
  })
  return {
    version: base.version,
    presetId: base.presetId,
    defaultMode: base.defaultMode,
    preferReaderForLongText: base.preferReaderForLongText,
    forceRawWhenLowConfidence: base.forceRawWhenLowConfidence,
    actionWords: displayConfigStringList(config?.actionWords, 80),
    resultWords: displayConfigStringList(config?.resultWords, 80),
    fieldLabels: displayConfigStringList(config?.fieldLabels, 12),
    fieldMappings: normalizeEditableFieldMappings(config?.fieldMappings),
    fieldSource: base.fieldSource,
    templates: {
      title: config?.templates?.title ?? '',
      summary: config?.templates?.summary ?? '',
      copy: config?.templates?.copy ?? '',
    },
    reader: {
      fontScale: base.reader.fontScale,
      lineHeight: base.reader.lineHeight,
      highlightKeywords: displayConfigStringList(config?.reader?.highlightKeywords, 24),
      showOutline: Boolean(config?.reader?.showOutline),
    },
    featureFlags: {
      diagnostics: Boolean(config?.featureFlags?.diagnostics),
      visualScoring: config?.featureFlags?.visualScoring !== false,
      worker: config?.featureFlags?.worker !== false,
      safeRenderer: config?.featureFlags?.safeRenderer !== false,
    },
    algorithmVariant: config?.algorithmVariant === 'next' ? 'next' : 'stable',
  }
}

function displayConfigStringList(value: unknown, limit: number) {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => `${item ?? ''}`.trim())
    .filter(Boolean)
    .slice(0, limit)
}

function normalizeEditableFieldMappings(value: unknown): DisplayFieldMapping[] {
  if (!Array.isArray(value)) return []
  const mappings: DisplayFieldMapping[] = []
  for (const mapping of value) {
    const source = mapping && typeof mapping === 'object' ? mapping as DisplayFieldMapping : null
    if (!source) continue
    const index = Number(source.index)
    const label = `${source.label ?? ''}`.trim()
    if (!Number.isInteger(index) || index < 0 || !label) continue
    mappings.push({
      index,
      label,
      role: source.role,
      sourceKey: `${source.sourceKey ?? ''}`.trim() || undefined,
      visible: source.visible !== false,
      maxLines: Number.isInteger(Number(source.maxLines)) && Number(source.maxLines) > 0
        ? Number(source.maxLines)
        : undefined,
    })
    if (mappings.length >= 24) break
  }
  return mappings
}

function materialTags(item: Pick<MaterialItem, 'title' | 'value' | 'tags'>) {
  return uniqueTags([...(item.tags ?? []), ...taggedWords(item.title, item.value)])
}

function quoteTags(item: Pick<QuoteItem, 'value' | 'tags'>) {
  return uniqueTags([...(item.tags ?? []), ...taggedWords(item.value)])
}

function matchesMaterialType(item: MaterialItem, filter: MaterialTypeFilter) {
  if (filter === 'all') return true
  if (filter === 'multiline') return item.itemType === 'text' && /\r|\n/.test(item.value)
  return item.itemType === filter
}

function matchesWeight(weight: number, filter: MaterialWeightFilter) {
  const value = normalizedWeight(weight)
  if (filter === 'zero') return value === 0
  if (filter === 'positive') return value > 0
  if (filter === 'heavy') return value >= 2
  return true
}

function normalizeImportedText(content: string, fileName: string) {
  const trimmed = content.trim()
  const looksLikeJson = /\.json$/i.test(fileName) || /^[{[]/.test(trimmed)
  if (!trimmed || !looksLikeJson) return content
  try {
    const values = importedTextValues(JSON.parse(trimmed))
    return values.length ? values.join('\n') : content
  } catch {
    return content
  }
}

async function importedValuesFromBinary(imported: {
  fileName: string
  content: ArrayBuffer
  type: string
}) {
  if (/\.xlsx$/i.test(imported.fileName)) {
    const file = new File([imported.content], imported.fileName, {
      type:
        imported.type ||
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const rows = await readSheet(file)
    return rows
      .map((row) => row.map(importCellValue).filter(Boolean).join('\t').trim())
      .filter(Boolean)
  }

  const content = new TextDecoder('utf-8').decode(imported.content)
  return parseMaterialLines(normalizeImportedText(content, imported.fileName))
}

function importCellValue(value: unknown) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return `${value}`.trim()
}

function importResultMessage(
  preview: ImportPreviewState,
  insertedCount: number,
  updatedCount: number,
  fallback: string,
) {
  if (preview.strategy === 'merge' || preview.strategy === 'replace') {
    return `导入完成：新增 ${insertedCount} 条，更新 ${updatedCount} 条`
  }
  return fallback
}

function importRowStatusLabel(status: ImportPreviewRow['status']) {
  if (status === 'existing') return '已存在'
  if (status === 'duplicate') return '重复'
  return '新增'
}

function importedTextValues(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : []
  if (Array.isArray(value)) return value.flatMap(importedTextValues)
  if (!value || typeof value !== 'object') return []

  const record = value as Record<string, unknown>
  const direct = ['value', 'text', 'quote', 'content', 'title']
    .map((key) => record[key])
    .find((entry) => typeof entry === 'string' && entry.trim())
  if (typeof direct === 'string') return [direct.trim()]

  const nestedKeys = ['items', 'materials', 'quotes', 'groups', 'data']
  return nestedKeys.flatMap((key) => importedTextValues(record[key]))
}

function randomId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }

  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
      16,
      20,
    )}-${hex.slice(20)}`
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

type WeightedMaterial = WeightedValue & {
  item: MaterialItem
  uniqueKey: string
}

function resultPayloadFromSelections(
  selections: WeightedMaterial[],
  meta?: ResultPayloadMeta,
): MediaHistoryPayload {
  const items: Record<string, MediaHistoryItem> = {}
  const sequence = selections.map((selection) => {
    const item = selection.item
    const itemId = item.id
    if (!items[String(itemId)]) {
      items[String(itemId)] = {
        itemId,
        groupId: item.groupId,
        itemType: item.itemType,
        title: item.title,
        text: item.itemType === 'image' || item.itemType === 'gallery' ? '' : item.value,
        assetIds: [],
      }
    }
    return itemId
  })

  return {
    version: 2,
    sequence,
    items,
    meta,
  }
}

function materialPayloadFromItem(item: MaterialItem, assets: MaterialAsset[]): MediaHistoryPayload {
  return {
    version: 2,
    sequence: [item.id],
    items: {
      [String(item.id)]: {
        itemId: item.id,
        groupId: item.groupId,
        itemType: item.itemType,
        title: item.title,
        text: item.itemType === 'image' || item.itemType === 'gallery' ? '' : item.value,
        assetIds: assets.map((asset) => asset.id),
      },
    },
  }
}

function materialDetailCacheKey(item: Pick<MaterialItem, 'id' | 'updatedAt' | 'assetCount' | 'contentHash'>) {
  return [item.id, item.updatedAt, item.assetCount, item.contentHash ?? ''].join(':')
}

function rememberMaterialDetail(cache: Map<string, MaterialDetail>, key: string, detail: MaterialDetail) {
  cache.delete(key)
  cache.set(key, detail)
  while (cache.size > MATERIAL_DETAIL_CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value
    if (!oldestKey) break
    cache.delete(oldestKey)
  }
}

function focusableElements(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((element) =>
      !element.hasAttribute('disabled') &&
      element.getAttribute('aria-hidden') !== 'true' &&
      element.tabIndex !== -1 &&
      element.offsetParent !== null,
    )
}

function normalizedWeight(value: unknown) {
  const weight = Number(value)
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(weight * 1000) / 1000
}

function buildWeightedPool(items: MaterialItem[], groupRatios?: Record<number, number>) {
  const candidates = items
    .filter((item) => item.enabled)
    .map((item) => ({
      value: item.value,
      weight: normalizedWeight(item.weight),
      groupRatio: normalizedWeight(groupRatios?.[item.groupId] ?? 1),
      item,
      uniqueKey: item.contentHash || `${item.itemType}:${item.value}`,
    }))
    .filter((item) => item.value.trim() && item.weight > 0 && item.groupRatio > 0)

  if (!groupRatios) {
    return candidates.map((candidate) => ({
      value: candidate.value,
      weight: candidate.weight,
      item: candidate.item,
      uniqueKey: candidate.uniqueKey,
    }))
  }

  const groupWeightTotals = new Map<number, number>()
  candidates.forEach((candidate) => {
    groupWeightTotals.set(
      candidate.item.groupId,
      (groupWeightTotals.get(candidate.item.groupId) ?? 0) + candidate.weight,
    )
  })

  return candidates
    .map(({ groupRatio, ...candidate }) => {
      const groupWeightTotal = groupWeightTotals.get(candidate.item.groupId) ?? 0
      return {
        ...candidate,
        weight: groupWeightTotal > 0 ? (candidate.weight / groupWeightTotal) * groupRatio : 0,
      }
    })
    .filter((item) => item.weight > 0)
}

function materialsTextForGroup(items: MaterialItem[], groupId: number | null) {
  if (groupId === null) return ''
  return items
    .filter((item) => item.groupId === groupId && item.itemType === 'text')
    .slice()
    .reverse()
    .map((item) => item.value)
    .join('\n')
}

function materialTypeLabel(item: Pick<MaterialItem, 'itemType' | 'value'>) {
  if (item.itemType === 'image') return '单图素材'
  if (item.itemType === 'gallery') return '多图素材'
  if (item.itemType === 'mixed') return '图文素材'
  return item.value.includes('\n') ? '多行文本' : '文本'
}

function isComplexMaterial(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  return item.itemType !== 'text' || Boolean(item.title) || /\r|\n/.test(item.value)
}

function materialListPreview(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  const value = item.value.trim()
  if (value) return value
  return item.title?.trim() || materialTypeLabel(item)
}

function materialListTooltip(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  return [item.title?.trim(), item.value.trim()].filter(Boolean).join('\n\n') || materialTypeLabel(item)
}

function materialValuePreview(value: string) {
  return (
    value
      .split(/\r\n|\r|\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? '未命名素材'
  )
}

function complexDraftTitle(draft: ComplexMaterialDraft) {
  if (draft.text) return materialValuePreview(draft.text).slice(0, 80)
  if (draft.images.length === 1) return draft.images[0].name
  if (draft.images.length > 1) return `图片组 ${draft.images.length} 张`
  return '未命名素材'
}

function complexDraftTooltip(draft: ComplexMaterialDraft) {
  return [
    draft.title.trim(),
    draft.text.trim(),
    ...draft.images.map((image) => image.name),
  ].filter(Boolean).join('\n\n')
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatTextStats(text: string) {
  const normalized = text.replace(/\r\n|\r/g, '\n')
  const lineCount = normalized ? normalized.split('\n').length : 0
  return `${lineCount} 行 / ${text.length} 字符`
}

function imageFileExtension(mimeType: string) {
  if (mimeType === 'image/jpeg') return '.jpg'
  if (mimeType === 'image/png') return '.png'
  if (mimeType === 'image/webp') return '.webp'
  if (mimeType === 'image/gif') return '.gif'
  return '.png'
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(`${reader.result ?? ''}`)
    reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`))
    reader.readAsDataURL(file)
  })
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(`${reader.result ?? ''}`)
    reader.onerror = () => reject(new Error('无法读取优化后的图片'))
    reader.readAsDataURL(blob)
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number) {
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

function replaceImageExtension(fileName: string, mimeType: string) {
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp'
  const baseName = fileName.replace(/\.[^.]+$/, '')
  return `${baseName || 'image'}.${extension}`
}

async function loadImageElement(file: File) {
  const url = URL.createObjectURL(file)
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error(`无法优化图片：${file.name}`))
      image.src = url
    })
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

function canvasHasTransparency(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] < 255) return true
  }
  return false
}

async function optimizeImageWithWorker(file: File) {
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null
  }
  try {
    const worker = new Worker(new URL('./importWorker.ts', import.meta.url), { type: 'module' })
    const result = await new Promise<{ blob: Blob; fileName: string; mimeType: string }>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('图片压缩超时'))
      }, 45_000)
      worker.onmessage = (event: MessageEvent<{ type: string; blob?: Blob; fileName?: string; mimeType?: string; message?: string }>) => {
        window.clearTimeout(timer)
        worker.terminate()
        if (event.data.type === 'error') {
          reject(new Error(event.data.message || '图片压缩失败'))
          return
        }
        if (event.data.type !== 'optimizedImage' || !event.data.blob) {
          reject(new Error('图片压缩返回异常'))
          return
        }
        resolve({
          blob: event.data.blob,
          fileName: event.data.fileName ?? file.name,
          mimeType: event.data.mimeType ?? event.data.blob.type,
        })
      }
      worker.onerror = (event) => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(event.error ?? new Error(event.message))
      }
      worker.postMessage({
        type: 'optimizeImage',
        file,
        maxDimension: IMAGE_OPTIMIZE_MAX_DIMENSION,
        minBytes: IMAGE_OPTIMIZE_MIN_BYTES,
        quality: IMAGE_OPTIMIZE_QUALITY,
      })
    })
    return {
      fileName: result.fileName,
      mimeType: result.mimeType,
      dataBase64: await blobToDataUrl(result.blob),
    }
  } catch {
    return null
  }
}

async function optimizedImageUpload(file: File): Promise<ComplexMaterialPayload['images'][number]> {
  if (file.type === 'image/gif' || file.size < IMAGE_OPTIMIZE_MIN_BYTES) {
    return {
      fileName: file.name,
      mimeType: file.type,
      dataBase64: await fileToDataUrl(file),
    }
  }

  try {
    const workerResult = await optimizeImageWithWorker(file)
    if (workerResult) return workerResult

    const image = await loadImageElement(file)
    const scale = Math.min(
      1,
      IMAGE_OPTIMIZE_MAX_DIMENSION / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height),
    )
    const width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale))
    const height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('当前浏览器不支持图片优化')
    context.drawImage(image, 0, 0, width, height)

    // 有透明通道的图片保持 PNG，避免丢失透明背景；其他图片优先尝试 WebP。
    const targetMimeType =
      file.type === 'image/png' && canvasHasTransparency(canvas) ? 'image/png' : 'image/webp'
    const optimizedBlob = await canvasToBlob(canvas, targetMimeType, IMAGE_OPTIMIZE_QUALITY)
    if (!optimizedBlob || optimizedBlob.size >= file.size) {
      return {
        fileName: file.name,
        mimeType: file.type,
        dataBase64: await fileToDataUrl(file),
      }
    }

    const mimeType = optimizedBlob.type || targetMimeType
    return {
      fileName: replaceImageExtension(file.name, mimeType),
      mimeType,
      dataBase64: await blobToDataUrl(optimizedBlob),
    }
  } catch {
    return {
      fileName: file.name,
      mimeType: file.type,
      dataBase64: await fileToDataUrl(file),
    }
  }
}

function validateMaterialImages(files: File[]) {
  const accepted: File[] = []
  const rejected: string[] = []
  for (const file of files) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      rejected.push(`${file.name}（格式不支持）`)
    } else if (file.size > 10 * 1024 * 1024) {
      rejected.push(`${file.name}（超过 10MB）`)
    } else {
      accepted.push(file)
    }
  }
  return {
    accepted,
    warning: rejected.length ? `已跳过：${formatValuePreview(rejected, 4)}` : '',
  }
}

async function materialImagePayloads(
  files: File[],
  onProgress?: (done: number, total: number, label: string) => void,
  isCancelled?: () => boolean,
): Promise<ComplexMaterialPayload['images']> {
  const images: ComplexMaterialPayload['images'] = []
  for (const [index, file] of files.entries()) {
    if (isCancelled?.()) break
    images.push(await optimizedImageUpload(file))
    onProgress?.(index + 1, files.length, file.name)
  }
  return images
}

function complexDraftBatches<T extends Pick<ComplexMaterialDraft, 'text' | 'images'>>(drafts: T[]) {
  const batches: T[][] = []
  let current: T[] = []
  let currentBytes = 0
  let currentImageItems = 0

  for (const draft of drafts) {
    const imageBytes = draft.images.reduce((sum, file) => sum + file.size, 0)
    const estimatedBytes = imageBytes * 1.35 + draft.text.length * 4
    const imageItemCount = draft.images.length ? 1 : 0
    const maxItems = imageItemCount ? MAX_COMPLEX_IMAGE_BATCH_ITEMS : MAX_COMPLEX_MATERIAL_ITEMS
    const shouldFlush =
      current.length > 0 &&
      (current.length >= maxItems ||
        currentBytes + estimatedBytes > MAX_COMPLEX_BATCH_BYTES ||
        currentImageItems + imageItemCount > MAX_COMPLEX_IMAGE_BATCH_ITEMS)
    if (shouldFlush) {
      batches.push(current)
      current = []
      currentBytes = 0
      currentImageItems = 0
    }
    current.push(draft)
    currentBytes += estimatedBytes
    currentImageItems += imageItemCount
  }
  if (current.length) batches.push(current)
  return batches
}

function estimateComplexDrafts(drafts: ComplexSaveDraft[]) {
  const imageBytes = drafts.reduce(
    (sum, draft) => sum + draft.images.reduce((total, file) => total + file.size, 0),
    0,
  )
  const textBytes = drafts.reduce((sum, draft) => sum + draft.text.length * 4 + draft.title.length * 2, 0)
  return {
    imageBytes,
    requestBytes: Math.round(imageBytes * 1.35 + textBytes),
  }
}

async function importStorageWarning(drafts: ComplexSaveDraft[]) {
  const estimate = estimateComplexDrafts(drafts)
  try {
    const status = await callBackend<ImportCapacityResult>('check_import_capacity', {
      estimatedBytes: estimate.requestBytes,
    })
    if (status && status.ok === false) {
      return status.warning || `后端可用空间不足，预计需要 ${formatFileSize(status.requiredBytes)}`
    }
  } catch {
    // 容量接口不可用时保留原有浏览器侧检查，避免阻断旧服务端。
  }
  if (!estimate.imageBytes || !navigator.storage?.estimate) return ''
  try {
    const storage = await navigator.storage.estimate()
    const quota = storage.quota ?? 0
    const usage = storage.usage ?? 0
    if (!quota) return ''
    const remaining = Math.max(0, quota - usage)
    const required = Math.ceil(estimate.imageBytes * 1.8)
    if (remaining < required) {
      return `当前浏览器可用空间不足，预计需要 ${formatFileSize(required)}，剩余约 ${formatFileSize(remaining)}，请分批导入或清理空间`
    }
  } catch {
    return ''
  }
  return ''
}

function importSourceName(drafts: ComplexSaveDraft[]) {
  const source = drafts.find((draft) => draft.sourceLabel)?.sourceLabel
  if (source) return source.split(' · ')[0].trim() || '文档导入'
  if (drafts.some((draft) => draft.images.length)) return '图片文档导入'
  return '文本导入'
}

function importClientItemId(index: number) {
  return `item-${String(index + 1).padStart(5, '0')}`
}

async function enrichImportItemsWithWorker<T extends Record<string, unknown>>(drafts: ComplexSaveDraft[], items: T[]) {
  if (typeof Worker === 'undefined' || !globalThis.crypto?.subtle) return items
  try {
    const worker = new Worker(new URL('./importWorker.ts', import.meta.url), { type: 'module' })
    const result = await new Promise<Array<{ contentHash: string; originalSize: number }>>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('导入分析超时'))
      }, 30_000)
      worker.onmessage = (event: MessageEvent<{ type: string; items: Array<{ contentHash: string; originalSize: number }> }>) => {
        window.clearTimeout(timer)
        worker.terminate()
        resolve(event.data.items)
      }
      worker.onerror = (event) => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(event.error ?? new Error(event.message))
      }
      worker.postMessage({
        type: 'analyzeDrafts',
        drafts: drafts.map((draft) => ({
          text: draft.text,
          images: draft.images,
        })),
      })
    })
    return items.map((item, index) => ({
      ...item,
      contentHash: result[index]?.contentHash ?? item.contentHash,
      originalSize: result[index]?.originalSize ?? item.originalSize,
    }))
  } catch {
    return items
  }
}

function importSessionReportPayload(session: ImportTaskSession, items = session.items) {
  return {
    id: session.id,
    sessionKey: session.sessionKey,
    status: session.status,
    sourceFileName: session.sourceFileName,
    sourceFileSize: session.sourceFileSize,
    sourceFileHash: session.sourceFileHash,
    targetGroupId: session.targetGroupId,
    targetGroupName: session.targetGroupName,
    priority: session.priority,
    retryCount: session.retryCount,
    lockedBy: session.lockedBy,
    lockedAt: session.lockedAt,
    heartbeatAt: session.heartbeatAt,
    nextRetryAt: session.nextRetryAt,
    totalCount: session.totalCount,
    preparedCount: session.preparedCount,
    uploadedCount: session.uploadedCount,
    savedCount: session.savedCount,
    skippedCount: session.skippedCount,
    failedCount: session.failedCount,
    estimatedBytes: session.estimatedBytes,
    errorMessage: session.errorMessage,
    checkpoint: session.checkpoint,
    config: session.config,
    targetPolicy: session.targetPolicy,
    startedAt: session.startedAt,
    completedAt: session.completedAt,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    items: items.map((item) => ({
      id: item.id,
      clientItemId: item.clientItemId,
      status: item.status,
      itemType: item.itemType,
      title: item.title,
      targetGroupId: item.targetGroupId,
      materialItemId: item.materialItemId,
      retryCount: item.retryCount,
      errorMessage: item.errorMessage,
      sourceMeta: item.sourceMeta,
      textPreview: item.textPreview.slice(0, 500),
      stagingFilePath: item.stagingFilePath,
      updatedAt: item.updatedAt,
    })),
  }
}

function importSessionReportCsv(session: ImportTaskSession, items: ImportTaskItem[]) {
  const rows = [
    [
      'sessionId',
      'sessionKey',
      'sourceFileName',
      'clientItemId',
      'status',
      'itemType',
      'title',
      'targetGroupId',
      'materialItemId',
      'retryCount',
      'errorMessage',
      'pageNumber',
      'updatedAt',
      'textPreview',
    ],
    ...items.map((item) => [
      session.id,
      session.sessionKey,
      session.sourceFileName,
      item.clientItemId,
      importItemStatusLabel(item.status),
      item.itemType,
      item.title,
      item.targetGroupId ?? '',
      item.materialItemId ?? '',
      item.retryCount,
      item.errorMessage,
      importItemPageNumber(item.sourceMeta),
      item.updatedAt,
      item.textPreview.slice(0, 500),
    ]),
  ]
  return rows.map((row) => row.map(csvCell).join(',')).join('\n')
}

function csvCell(value: unknown) {
  const text = `${value ?? ''}`.replace(/\r\n|\r|\n/g, ' ')
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function importTaskStatusLabel(status: ImportSessionStatus) {
  const labels: Record<ImportSessionStatus, string> = {
    pending: '等待中',
    preparing: '准备中',
    queued: '排队中',
    running: '进行中',
    paused: '已暂停',
    cancelled: '已取消',
    failed: '失败',
    completed: '已完成',
    rolled_back: '已撤回',
  }
  return labels[status] ?? status
}

function importItemStatusLabel(status: ImportItemStatus) {
  const labels: Record<ImportItemStatus, string> = {
    draft: '待准备',
    rendered: '已渲染',
    compressed: '已压缩',
    uploaded: '已暂存',
    saved: '已保存',
    skipped: '已跳过',
    failed: '失败',
    rolled_back: '已撤回',
  }
  return labels[status] ?? status
}

function importReportFilterMatches(item: ImportTaskItem, filter: ImportReportFilter) {
  if (filter === 'all') return true
  if (filter === 'pending') return IMPORT_PENDING_ITEM_STATUSES.has(item.status)
  return item.status === filter
}

function importItemStatusCounts(items: ImportTaskItem[]) {
  const counts: Record<ImportItemStatus | 'pending', number> = {
    draft: 0,
    rendered: 0,
    compressed: 0,
    uploaded: 0,
    saved: 0,
    skipped: 0,
    failed: 0,
    rolled_back: 0,
    pending: 0,
  }
  for (const item of items) {
    counts[item.status] += 1
    if (IMPORT_PENDING_ITEM_STATUSES.has(item.status)) counts.pending += 1
  }
  return counts
}

function importSessionWithFallbackItems(
  session: ImportTaskSession,
  fallback?: ImportTaskSession | null,
) {
  const maybeItems = (session as ImportTaskSession & { items?: ImportTaskItem[] }).items
  return {
    ...session,
    items: Array.isArray(maybeItems) ? maybeItems : fallback?.items ?? [],
  }
}

function upsertImportSession(current: ImportTaskSession[], session: ImportTaskSession) {
  const existing = current.find((item) => item.id === session.id)
  const updated = importSessionWithFallbackItems(session, existing)
  return [updated, ...current.filter((item) => item.id !== session.id)].slice(0, 30)
}

function normalizedImportPriority(priority: number) {
  const value = Number.isFinite(priority) ? priority : 0
  return IMPORT_PRIORITY_OPTIONS.reduce((closest, option) =>
    Math.abs(option.value - value) < Math.abs(closest.value - value) ? option : closest,
  ).value
}

function importPriorityLabel(priority: number) {
  const normalized = normalizedImportPriority(priority)
  return IMPORT_PRIORITY_OPTIONS.find((option) => option.value === normalized)?.label ?? '普通'
}

function importItemPageNumber(sourceMeta: Record<string, unknown> | null) {
  const value = sourceMeta?.pageNumber
  if (typeof value === 'number' || typeof value === 'string') return value
  return ''
}

function parseMaterialLines(rawText: string) {
  return rawText
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function formatSaveNotice(addedCount: number, duplicateValues: string[]) {
  const parts: string[] = []
  if (addedCount > 0) {
    parts.push(`已新增 ${addedCount} 条素材`)
  }
  if (duplicateValues.length) {
    parts.push(`已跳过重复 ${duplicateValues.length} 条：${formatValuePreview(duplicateValues)}`)
  }
  return parts.join('；') || '没有新增素材'
}

function formatQuoteSaveNotice(addedCount: number, duplicateValues: string[]) {
  const parts: string[] = []
  if (addedCount > 0) {
    parts.push(`已新增 ${addedCount} 条语录`)
  }
  if (duplicateValues.length) {
    parts.push(`已跳过重复 ${duplicateValues.length} 条：${formatValuePreview(duplicateValues)}`)
  }
  return parts.join('；') || '没有新增语录'
}

function formatValuePreview(values: string[], limit = 8) {
  const preview = values.slice(0, limit).join('、')
  if (values.length <= limit) return preview
  return `${preview} 等 ${values.length} 条`
}

function historySourceName(entry: GenerationHistory) {
  return entry.sourceLabel ?? entry.groupName ?? '未知来源'
}

function memorySourceName(review: MemoryReview) {
  return review.sourceLabel ?? review.groupName ?? '未知来源'
}

function memoryRatingLabel(rating: MemoryRating) {
  return {
    again: '忘记',
    hard: '困难',
    good: '记得',
    easy: '熟练',
  }[rating]
}

function nextMemoryNotifyDateTime(notifyTime = '19:00') {
  const [hour, minute] = /^\d{2}:\d{2}$/.test(notifyTime)
    ? notifyTime.split(':').map(Number)
    : [19, 0]
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(hour, minute, 0, 0)
  const pad = (value: number) => value.toString().padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:00`
}

function copyTextWithTemporaryTextarea(text: string) {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', 'true')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()

  try {
    document.execCommand('copy')
  } finally {
    document.body.removeChild(textarea)
  }
}

function dateStamp() {
  const date = new Date()
  const pad = (value: number) => value.toString().padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('')
}

function errorMessage(error: unknown) {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : ''
  if (/登录已过期|请先输入手机访问密码/.test(message)) return '登录已过期，请重新输入访问密码'
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|Access denied|ER_ACCESS_DENIED_ERROR|connect/i.test(message)) {
    return '数据库连接失败，请检查 MySQL 地址、账号、密码和服务器网络'
  }
  if (/请求内容过大|too large|payload/i.test(message)) {
    return '文件或备份过大，请分批处理或先清理图片后重试'
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    return '无法连接服务器，请检查网络后重试'
  }
  return message || '操作失败'
}

export default App
