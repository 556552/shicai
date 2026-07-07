import { readSheet } from 'read-excel-file/browser'
import { backendResourceUrl } from '../backend'
import { yieldToMainThread } from './appRuntime'
import {
  DEFAULT_SMART_SEPARATOR_OPTIONS,
  smartInsertSeparators,
  type SmartSeparatorMode,
  type SmartSeparatorResult,
} from '../documentImport'
import {
  documentOcrQualitySummaryText,
  summarizeDocumentOcrQuality,
  type DocumentOcrItemLike,
} from '../documentOcr'
import {
  type ImportPreviewRow,
  type ImportPreviewState,
} from '../importPreview'
import type { ExtendedOutputFormat } from '../random'
import type {
  RandomCandidate,
  RandomExcludeScope,
  RandomFairnessMode,
  RandomFairnessRule,
  RandomSelection,
  RandomWeightMode,
} from '../randomEngine'
import {
  normalizeDisplayConfig,
  type DisplayFieldMapping,
  type MaterialGroupDisplayConfig,
  type ResultDisplayMode,
} from '../displayEngine'
import type {
  MaterialAsset,
  MediaHistoryItem,
  MediaHistoryPayload,
  PreviewImage,
  ResultDensity,
  ResultPayloadMeta,
} from '../resultTypes'
import type {
  ImportCapacityResult as ImportCapacityResultBase,
  ImportCleanupScope as ImportCleanupScopeBase,
  ImportItemStatus as ImportItemStatusBase,
  ImportReportFilter as ImportReportFilterBase,
  ImportSessionStatus as ImportSessionStatusBase,
  ImportTaskItem as ImportTaskItemBase,
  ImportTaskSession as ImportTaskSessionBase,
} from './importTypes'
import type {
  MemoryAlgorithmMode as MemoryAlgorithmModeBase,
  MemoryData as MemoryDataBase,
  MemoryPauseState as MemoryPauseStateBase,
  MemoryRating as MemoryRatingBase,
  MemoryReview as MemoryReviewBase,
} from './memoryTypes'

export type ImportCapacityResult = ImportCapacityResultBase
export type ImportCleanupScope = ImportCleanupScopeBase
export type ImportItemStatus = ImportItemStatusBase
export type ImportReportFilter = ImportReportFilterBase
export type ImportSessionStatus = ImportSessionStatusBase
export type ImportTaskItem = ImportTaskItemBase
export type ImportTaskSession = ImportTaskSessionBase
export type MemoryAlgorithmMode = MemoryAlgorithmModeBase
export type MemoryData = MemoryDataBase
export type MemoryPauseState = MemoryPauseStateBase
export type MemoryRating = MemoryRatingBase
export type MemoryReview = MemoryReviewBase
export type {
  MemoryDayCount,
  MemoryProgress,
  MemoryProgressGroup,
  MemoryProgressState,
  MemoryState,
  MemorySummary,
} from './memoryTypes'

export type DbConfig = {
  host: string
  port: number
  user: string
  password: string
  database: string
}

export type ConnectionStatus = {
  ok: boolean
  message: string
}

export type AppSettings = {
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
  memoryAlgorithmMode: MemoryAlgorithmMode
  memoryDesiredRetention: number
  memoryPlanGroupIds: number[]
  memoryPlanTags: string[]
  memoryPausedStates: MemoryPauseState[]
  memoryPausedGroupIds: number[]
}

export type SmartSeparatorSettings = {
  separator: string
  minChars: number
  maxChars: number
  smartMode: SmartSeparatorMode
}

export type SmartSeparatorPreviewState = {
  sourceText: string
  settings: SmartSeparatorSettings
  result: SmartSeparatorResult
}

export type MaterialGroup = {
  id: number
  name: string
  displayConfig: MaterialGroupDisplayConfig
  displayFeedback?: DisplayConfigFeedback | null
  archived?: boolean
  archivedAt?: string | null
  createdAt: string
  updatedAt: string
  itemCount: number
  enabledCount?: number
}

export type MaterialItem = {
  id: number
  groupId: number
  itemType: MediaHistoryItem['itemType']
  title: string | null
  value: string
  tags?: string[]
  enabled: boolean
  weight: number
  contentHash: string | null
  note?: string | null
  favorite?: boolean
  pinned?: boolean
  sourceMeta?: Record<string, unknown> | null
  importSessionId?: number | null
  assetCount: number
  createdAt: string
  updatedAt: string
}

export type MaterialDetail = {
  item: MaterialItem
  assets: MaterialAsset[]
}

export type MaterialDetailViewer = MaterialDetail & {
  loading: boolean
  errorMessage?: string
}

export type MaterialVersionAssetSnapshot = {
  id: number
  itemId: number
  assetType: string
  fileName: string
  filePath: string
  mimeType: string
  fileSize: number
  contentHash: string | null
  sourceMeta?: Record<string, unknown> | null
  thumbnailPath?: string | null
  thumbnailMimeType?: string | null
  thumbnailSize?: number
  sortOrder?: number
  createdAt?: string
}

export type MaterialVersionSnapshot = Omit<MaterialItem, 'assetCount'> & {
  assetCount?: number
  groupName?: string | null
  deletedAt?: string | null
  clientRequestId?: string | null
  clientRequestHash?: string | null
  clientRequestIndex?: number | null
  assets: MaterialVersionAssetSnapshot[]
}

export type MaterialVersionEntry = {
  id: number
  targetType: string
  targetId: number
  action: string
  operationKey: string | null
  actorLabel: string | null
  before: MaterialVersionSnapshot | null
  after: MaterialVersionSnapshot | null
  createdAt: string
}

export type QuoteGroup = {
  id: number
  name: string
  createdAt: string
  updatedAt: string
  itemCount: number
}

export type QuoteItem = {
  id: number
  groupId: number
  value: string
  tags?: string[]
  enabled: boolean
  weight: number
  pinned: boolean
  clickCount: number
  lastClickedAt: string | null
  createdAt: string
  updatedAt: string
}

export type QuoteClickResult = Pick<QuoteItem, 'id' | 'clickCount' | 'lastClickedAt'>

export type TagStat = {
  id?: number
  name: string
  color?: string | null
  groupName?: string | null
  materialCount: number
  quoteCount: number
}

export type TagCenterSource = 'all' | 'material' | 'quote' | 'mixed' | 'unused'

export type TagCenterQuery = {
  limit?: number
  searchTerm?: string
  source?: TagCenterSource
}

export type TagCenterEntry = TagStat & {
  materialGroupCount: number
  quoteGroupCount: number
  totalCount: number
}

export type TagCenterResult = {
  tags: TagCenterEntry[]
  total: number
  summary: {
    materialCount: number
    quoteCount: number
  }
}

export type GenerationHistory = {
  id: number
  groupId: number | null
  groupName: string | null
  sourceLabel: string | null
  resultName?: string | null
  resultSet?: boolean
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

export type HistoryResultDetail = {
  text: string
  payload: MediaHistoryPayload | null
  assets: MaterialAsset[]
}

export type SaveGenerationHistoryResult = {
  historyId: number
  data: AppData
}

export type GenerationRuleSnapshot = {
  countRequested: number
  allowRepeat: boolean
  includeIndex: boolean
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  useMixedGroups: boolean
  groupRatios: Record<number, number>
  randomSeed: string
  randomWeightMode?: RandomWeightMode
  randomFairnessMode?: RandomFairnessMode
  randomFairnessConfig?: RandomFairnessRule
  randomTagFilter?: string
  randomTypeFilter?: string
  randomTagQuotaText?: string
  randomTypeQuotaText?: string
  randomGroupQuotas?: Record<number, number>
  recentHistoryExcludeCount?: number
  excludePreviousResult: boolean
  randomExcludeScope?: RandomExcludeScope
  activeMixedGroupIds: number[]
  groupId: number | null
  sourceLabel: string | null
}

export type ServerOpsStatus = {
  ok: boolean
  service: string
  startedAt: string
  time: string
  uptimeSeconds: number
  version?: {
    current: string
    latestKnown: string | null
    upgradeAvailable: boolean
    releaseNotesUrl: string | null
    checkedAt: string
    message: string
  }
  migration?: {
    ok: boolean
    currentVersion: number
    latestVersion: number
    pendingCount: number
    appliedCount: number
    latestAppliedAt: string | null
    message?: string
    migrations: Array<{
      version: number
      name: string
      status: string
      appliedAt: string | null
    }>
  }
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
  remoteBackup?: {
    enabled: boolean
    ok: boolean
    provider: string
    destination: string
    successfulAt: string | null
    checkedAt: string | null
    lagHours: number | null
    message: string
  }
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
  mediaConsistency?: {
    ok: boolean
    status: string
    referencedFileCount: number
    checkedFileCount: number
    missingCount: number
    orphanCount: number
    sizeMismatchCount?: number
    createdAt: string | null
    message?: string
    missingFiles?: Array<{ filePath: string; fileSize: number; referenceCount?: number }>
    orphanFiles?: Array<{ filePath: string; fileSize: number; modifiedAt?: string }>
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
  accessFailures?: AccessFailureRecord[]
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

export type AccessFailureRecord = {
  key: string
  count: number
  locked: boolean
  retryAfterSeconds: number
  expiresAt: string
}

export type DataQualityIssue = {
  severity: 'critical' | 'warning' | 'info' | string
  code: string
  label: string
  count: number
  suggestion: string
}

export type DuplicateContentGroup = {
  source: 'material' | 'quote' | string
  duplicateKey: string
  itemCount: number
  groupCount: number
  preview: string
  samples: string[]
}

export type DataDiagnostics = {
  checkedAt: string
  quality: {
    score: number
    checkedAt: string
    summary: {
      materialGroups: { total: number; active: number; archived: number; deleted: number }
      materialItems: { active: number; disabled: number; zeroWeight: number; empty: number; imported: number }
      quoteItems: { active: number; disabled: number; zeroWeight: number; empty: number }
      history: { active: number; empty: number; mediaResults: number }
      recycleEntries: number
    }
    issues: DataQualityIssue[]
  }
  duplicates: {
    totalGroups: number
    duplicateItemCount: number
    groups: DuplicateContentGroup[]
  }
  media: Omit<MediaConsistencyReport, 'checkedAt'> & {
    checkedAt: string | null
  }
  accessFailures: AccessFailureRecord[]
}

export type DiagnosticBundleExport = {
  fileName: string
  mimeType: string
  content: string
}

export type RandomStatsRow = {
  itemId: number
  groupId: number
  itemType: MediaHistoryItem['itemType']
  title: string | null
  value: string
  enabled: boolean
  weight: number
  uniqueKey: string
  hitCount: number
  missRounds: number
  lastHitHistoryId: number | null
  lastHitAt: string | null
  updatedAt: string | null
}

export type RandomStatsMutationResult = {
  deletedCount: number
  message: string
}

export type RandomSimulationRow = {
  itemId: number | string
  value: string
  hits: number
  rate: number
  expectedRate: number
  deviation: number
}

export type RecycleEntry = {
  targetType: string
  targetId: number
  label: string
  summary: string
  deletedBy: string | null
  deletedAt: string
}

export type OperationJournalEntry = {
  id: number
  operationKey: string
  action: string
  targetType: string
  actorLabel: string | null
  reversible: boolean
  status: 'active' | 'undone' | string
  summary: string | null
  createdAt: string
  undoneAt: string | null
}

export type MediaConsistencyReport = {
  status: string
  referencedFileCount: number
  checkedFileCount: number
  missingCount: number
  orphanCount: number
  sizeMismatchCount: number
  missingFiles?: Array<{ filePath: string; fileSize: number; referenceCount?: number }>
  orphanFiles?: Array<{ filePath: string; fileSize: number; modifiedAt?: string }>
  sizeMismatches?: Array<{ filePath: string; fileSize: number; diskSize?: number; referenceCount?: number }>
  checkedAt?: string
}

export type GenerationPreset = {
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

export type AppData = {
  dbConfig: DbConfig
  status: ConnectionStatus
  settings: AppSettings
  groups: MaterialGroup[]
  activeGroupId: number | null
  items: MaterialItem[]
  materialPage?: PageMeta
  history: GenerationHistory[]
  historyPage?: PageMeta
  presets: GenerationPreset[]
  quoteGroups: QuoteGroup[]
  quoteItems: QuoteItem[]
  tagStats?: TagStat[]
  memory: MemoryData
}

export type MutationResult = {
  message: string
  data: AppData
}

export type LastSave = {
  groupId: number
  itemIds: number[]
  values: string[]
}

export type MaterialInputMode = 'lines' | 'complex'

export type ComplexMaterialDraft = {
  id: string
  title: string
  text: string
  images: File[]
  tags?: string[]
  sourceLabel?: string
  pageNumber?: number
  targetGroupId?: number
  sourceMeta?: Record<string, unknown>
}

export type ComplexSaveDraft = Pick<ComplexMaterialDraft, 'title' | 'text' | 'images' | 'tags' | 'sourceLabel' | 'pageNumber' | 'targetGroupId' | 'sourceMeta'>

export type ComplexMaterialPayload = {
  title: string
  text: string
  tags?: string[]
  sourceMeta?: Record<string, unknown>
  images: Array<{
    fileName: string
    mimeType: string
    dataBase64: string
    thumbnailMimeType?: string
    thumbnailDataBase64?: string
  }>
}

export type ResultSource = {
  historyId: number | null
  label: string
}

export type MaterialStatusFilter = 'all' | 'enabled' | 'disabled' | 'favorite' | 'pinned'
export type MaterialTypeFilter = 'all' | MediaHistoryItem['itemType'] | 'multiline'
export type MaterialWeightFilter = 'all' | 'zero' | 'positive' | 'heavy'
export type MaterialSortMode = 'updated_desc' | 'created_desc' | 'weight_desc' | 'weight_asc' | 'type_asc'
export type MaterialItemMetaPatch = Partial<Pick<MaterialItem, 'note' | 'favorite' | 'pinned'>>
export type HistorySortMode = 'newest' | 'oldest' | 'count_desc' | 'length_desc'
export type PageMeta = {
  total: number
  limit: number
  offset: number
  hasMore: boolean
}
export type PagedResult<T> = PageMeta & {
  items: T[]
}
export type MaterialQueryPayload = {
  groupId: number | null
  searchTerm: string
  statusFilter: MaterialStatusFilter
  typeFilter: MaterialTypeFilter
  weightFilter: MaterialWeightFilter
  tagFilter: string
  sourceFilter?: string
  sortMode: MaterialSortMode
  limit?: number
  offset?: number
}
export type HistoryQueryPayload = {
  groupId: number | null
  selectedGroupId: number | null
  groupFilter: string
  searchTerm: string
  date: string
  beforeDate?: string
  favoriteOnly: boolean
  sortMode: HistorySortMode
  limit?: number
  offset?: number
}
export type QuoteStatusFilter = 'all' | 'enabled' | 'disabled' | 'pinned'
export type QuoteSortMode = 'updated_desc' | 'created_desc' | 'weight_desc' | 'weight_asc' | 'pinned_first'
export type PwaInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}
export type UploadProgress = {
  done: number
  total: number
  label: string
  phase?: string
  cancelable?: boolean
}
export type ImportResult = {
  fileName: string
  content: string
}

export type RightTab = 'generator' | 'mysql' | 'history' | 'memory'
export type MobileView = 'groups' | 'materials' | 'backgrounds' | 'imports' | RightTab
export type AccessState = 'checking' | 'locked' | 'unlocked'

export type ConfirmAction = {
  eyebrow: string
  title: string
  description: string
  confirmText: string
  danger?: boolean
  onConfirm: () => Promise<boolean | void> | boolean | void
}

// 中文注释：是什么：previewImagesFromAssets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 previewImagesFromAssets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function previewImagesFromAssets(assets: MaterialAsset[]): PreviewImage[] {
  return assets
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((asset) => ({
      asset,
      src: materialAssetImageSrc(asset, 'full'),
    }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((item) => Boolean(item.src))
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map(({ asset, src }) => ({
      src,
      thumbnailSrc: materialAssetImageSrc(asset, 'thumbnail') || src,
      fileName: asset.fileName,
      fileSize: asset.fileSize,
    }))
}

// 中文注释：是什么：materialAssetImageSrc 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialAssetImageSrc 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialAssetImageSrc(asset: MaterialAsset | null | undefined, preferred: 'full' | 'thumbnail' = 'full') {
  if (!asset || typeof asset !== 'object') return ''
  try {
    const source =
      preferred === 'thumbnail'
        ? asset.thumbnailUrl || asset.url || asset.dataUrl
        : asset.url || asset.dataUrl || asset.thumbnailUrl
    return typeof source === 'string' ? backendResourceUrl(source) : ''
  } catch {
    return ''
  }
}

export type AccessStatus = {
  required: boolean
  authenticated: boolean
  readOnly?: boolean
  writable?: boolean
}

export type AccessVerification = {
  token: string
  message: string
}

export type BackupAssetData = {
  fileName: string
  mimeType: string
  fileSize?: number
  contentHash?: string | null
  sortOrder?: number
  assetPath?: string
  dataBase64?: string
}

export type BackupBackgroundAssetData = BackupAssetData & {
  backupId?: string
  title?: string | null
  palette?: Record<string, string> | null
  tags?: string[]
  enabled?: boolean
  weight?: number
  motionPreset?: string
  createdAt?: string | null
  updatedAt?: string | null
}

export type BackupData = {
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
  backgroundAssets?: BackupBackgroundAssetData[]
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

export const DEFAULT_DB_CONFIG: DbConfig = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: 'random_token_studio',
}

export const OUTPUT_FORMATS: Array<{ value: ExtendedOutputFormat; label: string }> = [
  { value: 'lines', label: '逐行' },
  { value: 'comma', label: '逗号' },
  { value: 'space', label: '空格' },
  { value: 'tab', label: '制表符' },
  { value: 'table', label: '表格' },
  { value: 'template', label: '模板' },
]

export const RANDOM_FAIRNESS_MODES: Array<{ value: RandomFairnessMode; label: string }> = [
  { value: 'off', label: '纯随机' },
  { value: 'cooldown', label: '冷却' },
  { value: 'decay', label: '近期降权' },
  { value: 'pity', label: '长期保底' },
  { value: 'balanced', label: '均衡' },
]

export const RANDOM_WEIGHT_MODES: Array<{ value: RandomWeightMode; label: string }> = [
  { value: 'item', label: '按素材权重' },
  { value: 'equal', label: '等概率' },
]

export const RANDOM_EXCLUDE_SCOPES: Array<{ value: RandomExcludeScope; label: string }> = [
  { value: 'itemId', label: '按素材' },
  { value: 'uniqueKey', label: '按内容' },
  { value: 'both', label: '素材或内容' },
]

export const SAMPLE_TEXT = [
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

export const MAX_GENERATION_COUNT = 10000
// Keep user-provided weights bounded before they reach sorting and random selection paths.
const MAX_RANDOM_WEIGHT = 1_000_000
export const MAX_COMPLEX_MATERIAL_ITEMS = 2500
export const MAX_IMAGES_PER_MATERIAL = 1000
export const MAX_COMPLEX_IMAGE_BATCH_ITEMS = 120
export const MAX_COMPLEX_BATCH_BYTES = 48 * 1024 * 1024
export const MEDIA_RESULT_PAGE_SIZE = 40
export const COMPACT_RESULT_PAGE_SIZE = 80
export const MATERIAL_DETAIL_CACHE_LIMIT = 80
export const DEFAULT_TEMPLATE = '{序号}. {内容}'
export const MEMORY_REVIEW_PAGE_SIZE = 80
export const IMPORT_PRIORITY_OPTIONS = [
  { value: 0, label: '普通' },
  { value: 10, label: '高' },
  { value: 50, label: '紧急' },
]
export const IMPORT_CLEANUP_SCOPES: Record<ImportCleanupScope, { label: string; statuses: ImportSessionStatus[] }> = {
  finished: { label: '已结束', statuses: ['completed', 'cancelled', 'rolled_back'] },
  failed: { label: '失败任务', statuses: ['failed'] },
  all: { label: '全部非活动', statuses: ['completed', 'cancelled', 'failed', 'rolled_back'] },
}
export const IMPORT_PENDING_ITEM_STATUSES = new Set<ImportItemStatus>(['draft', 'rendered', 'compressed', 'uploaded'])
export const MEMORY_NOTICE_KEY = 'random-token-studio-memory-notice-date'
export const HISTORY_FAVORITES_KEY = 'random-token-studio-history-favorites'
export const DISPLAY_DIAGNOSTICS_KEY = 'random-token-studio-display-diagnostics'
export const DISPLAY_FEEDBACK_KEY = 'random-token-studio-display-feedback'
export const SMART_SEPARATOR_SETTINGS_KEY = 'random-token-studio-smart-separator-settings'
export const IMPORT_FILE_ACCEPT =
  '.txt,.csv,.tsv,.json,.xlsx,text/plain,text/csv,text/tab-separated-values,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const IMAGE_OPTIMIZE_MIN_BYTES = 10 * 1024
export const IMAGE_OPTIMIZE_MAX_DIMENSION = 1920
export const IMAGE_OPTIMIZE_QUALITY = 0.86
export const IMAGE_THUMBNAIL_MAX_DIMENSION = 360
export const IMAGE_THUMBNAIL_QUALITY = 0.72
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

// 中文注释：是什么：readLocalStorageItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readLocalStorageItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function readLocalStorageItem(key: string) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

// 中文注释：是什么：writeLocalStorageItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeLocalStorageItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writeLocalStorageItem(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 存储不可用时保持内存流程继续，避免浏览器隐私策略导致功能中断。
  }
}

// 中文注释：是什么：readStoredNumberSet 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readStoredNumberSet 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function readStoredNumberSet(key: string) {
  if (typeof window === 'undefined') return new Set<number>()
  try {
    const values = JSON.parse(readLocalStorageItem(key) ?? '[]')
    if (!Array.isArray(values)) return new Set<number>()
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return new Set(values.map(Number).filter((value) => Number.isFinite(value)))
  } catch {
    return new Set<number>()
  }
}

// 中文注释：是什么：writeStoredNumberSet 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeStoredNumberSet 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function writeStoredNumberSet(key: string, values: Set<number>) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(key, JSON.stringify([...values]))
}

// 中文注释：是什么：readStoredBoolean 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readStoredBoolean 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function readStoredBoolean(key: string, fallback: boolean) {
  if (typeof window === 'undefined') return fallback
  return readLocalStorageItem(key) === 'true' ? true : fallback
}

// 中文注释：是什么：writeStoredBoolean 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeStoredBoolean 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function writeStoredBoolean(key: string, value: boolean) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(key, value ? 'true' : 'false')
}

// 中文注释：是什么：readSmartSeparatorSettings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readSmartSeparatorSettings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function readSmartSeparatorSettings(): SmartSeparatorSettings {
  if (typeof window === 'undefined') return normalizeSmartSeparatorSettings({})
  try {
    const raw = JSON.parse(readLocalStorageItem(SMART_SEPARATOR_SETTINGS_KEY) ?? '{}')
    return normalizeSmartSeparatorSettings(raw && typeof raw === 'object' ? raw : {})
  } catch {
    return normalizeSmartSeparatorSettings({})
  }
}

// 中文注释：是什么：writeSmartSeparatorSettings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeSmartSeparatorSettings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function writeSmartSeparatorSettings(settings: SmartSeparatorSettings) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(SMART_SEPARATOR_SETTINGS_KEY, JSON.stringify(normalizeSmartSeparatorSettings(settings)))
}

// 中文注释：是什么：createSmartSeparatorPreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createSmartSeparatorPreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function createSmartSeparatorPreview(sourceText: string, settings: SmartSeparatorSettings): SmartSeparatorPreviewState {
  const normalized = normalizeSmartSeparatorSettings(settings)
  return {
    sourceText,
    settings: normalized,
    result: smartInsertSeparators(sourceText, normalized),
  }
}

// 中文注释：是什么：normalizeSmartSeparatorSettings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSmartSeparatorSettings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeSmartSeparatorSettings(source: Partial<SmartSeparatorSettings>): SmartSeparatorSettings {
  const safeSource = source && typeof source === 'object' ? source : {}
  const maxChars = clampIntegerValue(
    safeNumber(safeSource.maxChars) ?? DEFAULT_SMART_SEPARATOR_OPTIONS.maxChars,
    80,
    50000,
    DEFAULT_SMART_SEPARATOR_OPTIONS.maxChars,
  )
  const minChars = clampIntegerValue(
    safeNumber(safeSource.minChars) ?? DEFAULT_SMART_SEPARATOR_OPTIONS.minChars,
    0,
    10000,
    DEFAULT_SMART_SEPARATOR_OPTIONS.minChars,
  )
  const smartMode = safeSource.smartMode === 'conservative' ||
    safeSource.smartMode === 'balanced' ||
    safeSource.smartMode === 'aggressive'
    ? safeSource.smartMode
    : DEFAULT_SMART_SEPARATOR_OPTIONS.smartMode

  return {
    separator: safeText(safeSource.separator).trim() || DEFAULT_SMART_SEPARATOR_OPTIONS.separator,
    minChars: Math.min(minChars, maxChars),
    maxChars,
    smartMode,
  }
}

// 中文注释：是什么：smartSeparatorModeLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 smartSeparatorModeLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function smartSeparatorModeLabel(mode: SmartSeparatorMode) {
  if (mode === 'conservative') return '保守'
  if (mode === 'aggressive') return '激进'
  return '均衡'
}

// 中文注释：是什么：smartSeparatorConfidenceLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 smartSeparatorConfidenceLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function smartSeparatorConfidenceLabel(confidence: SmartSeparatorResult['confidence']) {
  if (confidence === 'high') return '高'
  if (confidence === 'medium') return '中'
  return '低'
}

// 中文注释：是什么：smartSeparatorNotice 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 smartSeparatorNotice 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function smartSeparatorNotice(result: SmartSeparatorResult, overflow: boolean) {
  const base = result.blockCount < 2
    ? '未识别到需要加入分隔符的位置'
    : result.insertedCount
      ? `已智能加入 ${result.insertedCount} 个分隔符，预计 ${result.blockCount} 条文本块`
      : `已识别 ${result.blockCount} 条文本块，分隔符已整理`
  const overflowText = overflow ? `，超过一次最多 ${MAX_COMPLEX_MATERIAL_ITEMS} 条` : ''
  const warningText = result.warning ? `；${result.warning}` : ''
  return `${base}${overflowText}${warningText}`
}

// 中文注释：是什么：clampIntegerValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clampIntegerValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function clampIntegerValue(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

// 中文注释：是什么：appendStoredDisplayFeedback 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appendStoredDisplayFeedback 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function appendStoredDisplayFeedback(payload: Record<string, unknown>) {
  if (typeof window === 'undefined') return
  try {
    const current = JSON.parse(readLocalStorageItem(DISPLAY_FEEDBACK_KEY) ?? '[]')
    const values = Array.isArray(current) ? current : []
    values.unshift(payload)
    writeLocalStorageItem(DISPLAY_FEEDBACK_KEY, JSON.stringify(values.slice(0, 200)))
  } catch {
    writeLocalStorageItem(DISPLAY_FEEDBACK_KEY, JSON.stringify([payload]))
  }
}

// 中文注释：是什么：historyFavorite 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyFavorite 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function historyFavorite(entry: GenerationHistory, localFavorites: Set<number>) {
  return Boolean(entry.favorite) || localFavorites.has(entry.id)
}

// 中文注释：是什么：moveArrayItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 moveArrayItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function moveArrayItem<T>(items: T[], fromIndex: number, toIndex: number) {
  if (toIndex < 0 || toIndex >= items.length || fromIndex === toIndex) return items
  const next = [...items]
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)
  return next
}

// 中文注释：是什么：timeValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 timeValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function timeValue(value: string) {
  const timestamp = Date.parse(safeText(value).replace(' ', 'T'))
  return Number.isFinite(timestamp) ? timestamp : 0
}

// 中文注释：是什么：uniqueTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 uniqueTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function uniqueTags(tags: string[]) {
  const sourceTags = Array.isArray(tags) ? tags : []
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...new Set(sourceTags.map(safeText).filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, 'zh-Hans-CN'),
  )
}

// 中文注释：是什么：taggedWords 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 taggedWords 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function taggedWords(...parts: unknown[]) {
  const text = parts.map(safeText).filter(Boolean).join('\n')
  const tags: string[] = []
  const pattern = /(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g
  let match = pattern.exec(text)
  while (match) {
    tags.push(match[2].toLowerCase())
    match = pattern.exec(text)
  }
  return uniqueTags(tags)
}

// 中文注释：是什么：normalizeTagInput 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeTagInput 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeTagInput(value: string) {
  const tag = safeText(value).trim().replace(/^#+/, '').toLowerCase()
  return /^[A-Za-z0-9_\-\u4e00-\u9fa5]{1,32}$/.test(tag) ? tag : ''
}

// 中文注释：是什么：splitDisplayConfigList 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitDisplayConfigList 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function splitDisplayConfigList(value: string) {
  return safeText(value)
    .split(/[\n,，、;；|]/)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item) => item.trim())
    .filter(Boolean)
}

export type DisplayConfigIssue = {
  level: 'warning' | 'error'
  message: string
}

export type DisplayConfigSuggestionAction =
  | 'set_table_mode'
  | 'set_field_mapping'
  | 'enable_reader'
  | 'enable_raw_fallback'
  | 'enable_diagnostics'

export type DisplayConfigSuggestion = {
  code: string
  level: 'info' | 'warning'
  title: string
  message: string
  action?: DisplayConfigSuggestionAction
}

export type DisplayConfigFeedback = {
  observationWindowDays: number
  totalCount: number
  feedbackCount: number
  expandCount: number
  copyCount: number
  lowQualityCount: number
  averageScore: number
  topPreferredMode: string | null
  topKind: string | null
  topRiskFlags: Array<{ flag: string; count: number }>
  suggestions: DisplayConfigSuggestion[]
}

// 中文注释：是什么：validateDisplayConfigDraft 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 validateDisplayConfigDraft 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function validateDisplayConfigDraft(config: MaterialGroupDisplayConfig): DisplayConfigIssue[] {
  const source = config && typeof config === 'object' ? config : {} as MaterialGroupDisplayConfig
  const issues: DisplayConfigIssue[] = []
  const mappings = normalizeEditableFieldMappings(source.fieldMappings)
  const fieldLabels = displayConfigStringList(source.fieldLabels, 40)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const labels = [...fieldLabels, ...mappings.map((mapping) => mapping.label)].filter(Boolean)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const duplicateIndexes = repeatedValues(mappings.map((mapping) => String(mapping.index)))
  const duplicateLabels = repeatedValues(labels)
  const templates = [source.templates?.title, source.templates?.summary, source.templates?.copy].map(safeText).filter(Boolean)
  const placeholders = templates.flatMap(templatePlaceholders)
  const knownPlaceholders = new Set(['index', 'title', 'rawText', 'kind', '序号', '标题', '原文', '类型', ...labels])
  const fieldSource = source.fieldSource && typeof source.fieldSource === 'object' ? source.fieldSource : {}

  if (source.defaultMode === 'raw' && (mappings.length || templates.length || fieldLabels.length)) {
    issues.push({ level: 'warning', message: '默认原文模式会弱化字段映射和模板效果，只有复制模板仍会生效。' })
  }
  if (source.defaultMode === 'table' && !mappings.length && !fieldLabels.length) {
    issues.push({ level: 'warning', message: '表格模式建议配置字段标签或字段映射，否则只能按自动分列兜底。' })
  }
  if (duplicateIndexes.length) {
    issues.push({ level: 'warning', message: `字段映射存在重复列：${duplicateIndexes.join('、')}。` })
  }
  if (duplicateLabels.length) {
    issues.push({ level: 'warning', message: `字段标签重复：${duplicateLabels.join('、')}。` })
  }
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const unknownPlaceholders = uniqueValues(placeholders.filter((name) => !knownPlaceholders.has(name)))
  if (unknownPlaceholders.length) {
    issues.push({ level: 'warning', message: `模板占位符未匹配字段：${unknownPlaceholders.join('、')}。` })
  }
  if (source.algorithmVariant === 'next' && source.featureFlags?.safeRenderer === false) {
    issues.push({ level: 'warning', message: '灰度算法建议保持安全渲染兜底开启，便于单条异常时回退原文。' })
  }
  if (source.markdown?.renderMermaid !== false && source.featureFlags?.safeRenderer === false) {
    issues.push({ level: 'warning', message: 'Mermaid 流程图建议保持安全渲染兜底开启，便于失败时回退原文。' })
  }
  if (fieldSource.type === 'regex' && !safeText(fieldSource.pattern).trim()) {
    issues.push({ level: 'warning', message: '正则字段来源需要填写捕获表达式，否则会退回自动识别。' })
  }
  if (fieldSource.type === 'separator' && fieldSource.separator === 'custom' && !safeText(fieldSource.customSeparator).trim()) {
    issues.push({ level: 'warning', message: '自定义分隔符为空时会退回自动分隔。' })
  }
  if (source.forceRawWhenLowConfidence === false && source.defaultMode !== 'raw') {
    issues.push({ level: 'warning', message: '低置信度原文兜底关闭后，复杂内容可能需要手动查看原文。' })
  }
  return issues
}

// 中文注释：是什么：templatePlaceholders 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 templatePlaceholders 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function templatePlaceholders(template: string) {
  const names: string[] = []
  const pattern = /\{\{\s*([^{}\s]+)\s*\}\}/g
  let match = pattern.exec(safeText(template))
  while (match) {
    names.push(match[1])
    match = pattern.exec(template)
  }
  return names
}

// 中文注释：是什么：repeatedValues 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 repeatedValues 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function repeatedValues(values: string[]) {
  const counts = new Map<string, number>()
  const sourceValues = Array.isArray(values) ? values : []
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  sourceValues.map((value) => safeText(value).trim()).filter(Boolean).forEach((value) => {
    counts.set(value, (counts.get(value) ?? 0) + 1)
  })
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...counts.entries()].filter(([, count]) => count > 1).map(([value]) => value)
}

// 中文注释：是什么：uniqueValues 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 uniqueValues 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function uniqueValues(values: string[]) {
  const sourceValues = Array.isArray(values) ? values : []
  return [...new Set(sourceValues.map(safeText).filter(Boolean))]
}

// 中文注释：是什么：parseFieldMappings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseFieldMappings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function parseFieldMappings(value: string): DisplayFieldMapping[] {
  const mappings: DisplayFieldMapping[] = []
  for (const entry of safeText(value).split(/[\n,，、;；|]/)) {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：formatFieldMappings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatFieldMappings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function formatFieldMappings(value: MaterialGroupDisplayConfig['fieldMappings']) {
  const mappings = Array.isArray(value) ? value : []
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return mappings.map((mapping) => {
    const source = mapping && typeof mapping === 'object' ? mapping : {} as DisplayFieldMapping
    return [
      source.index,
      source.label,
      source.role,
      source.visible === false ? 'hide' : source.sourceKey,
      source.maxLines,
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ].filter((item) => item !== undefined && item !== '').join(':')
  }).join('，')
}

// 中文注释：是什么：displayFieldRole 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayFieldRole 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function displayFieldRole(value: string | undefined): DisplayFieldMapping['role'] {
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

// 中文注释：是什么：displayFieldSourceDetail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayFieldSourceDetail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function displayFieldSourceDetail(config: MaterialGroupDisplayConfig) {
  const sourceConfig = config && typeof config === 'object' ? config : {} as MaterialGroupDisplayConfig
  const source = sourceConfig.fieldSource && typeof sourceConfig.fieldSource === 'object' ? sourceConfig.fieldSource : {}
  return source.type === 'regex' ? safeText(source.pattern) : safeText(source.customSeparator)
}

// 中文注释：是什么：updateDisplayFieldSourceDetail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateDisplayFieldSourceDetail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function updateDisplayFieldSourceDetail(config: MaterialGroupDisplayConfig, value: string): MaterialGroupDisplayConfig {
  const editable = editableDisplayConfig(config)
  const type = editable.fieldSource?.type ?? 'auto'
  const detail = safeText(value)
  return {
    ...editable,
    fieldSource: {
      ...editable.fieldSource,
      pattern: type === 'regex' ? detail : editable.fieldSource?.pattern ?? '',
      customSeparator: type === 'regex' ? editable.fieldSource?.customSeparator ?? '' : detail,
    },
  }
}

// 中文注释：是什么：editableDisplayConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 editableDisplayConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function editableDisplayConfig(config: MaterialGroupDisplayConfig | null | undefined): MaterialGroupDisplayConfig {
  const source = config && typeof config === 'object' ? config : undefined
  const base = normalizeDisplayConfig({
    version: source?.version,
    presetId: source?.presetId,
    defaultMode: source?.defaultMode,
    preferReaderForLongText: source?.preferReaderForLongText,
    forceRawWhenLowConfidence: source?.forceRawWhenLowConfidence,
    actionWords: [],
    resultWords: [],
    fieldLabels: [],
    fieldMappings: [],
    fieldSource: source?.fieldSource,
    templates: source?.templates,
    reader: source?.reader,
    markdown: source?.markdown,
    featureFlags: source?.featureFlags,
  })
  return {
    version: base.version,
    presetId: base.presetId,
    defaultMode: base.defaultMode,
    preferReaderForLongText: base.preferReaderForLongText,
    forceRawWhenLowConfidence: base.forceRawWhenLowConfidence,
    actionWords: displayConfigStringList(source?.actionWords, 80),
    resultWords: displayConfigStringList(source?.resultWords, 80),
    fieldLabels: displayConfigStringList(source?.fieldLabels, 12),
    fieldMappings: normalizeEditableFieldMappings(source?.fieldMappings),
    fieldSource: base.fieldSource,
    templates: {
      title: safeText(source?.templates?.title),
      summary: safeText(source?.templates?.summary),
      copy: safeText(source?.templates?.copy),
    },
    reader: {
      fontScale: base.reader.fontScale,
      lineHeight: base.reader.lineHeight,
      highlightKeywords: displayConfigStringList(source?.reader?.highlightKeywords, 24),
      showOutline: Boolean(source?.reader?.showOutline),
    },
    markdown: {
      enabled: source?.markdown?.enabled !== false,
      autoDetect: source?.markdown?.autoDetect !== false,
      renderMermaid: source?.markdown?.renderMermaid !== false,
      maxRenderChars: base.markdown.maxRenderChars,
      highlightCode: source?.markdown?.highlightCode !== false,
      showLineNumbers: source?.markdown?.showLineNumbers !== false,
      showCodeHeader: source?.markdown?.showCodeHeader !== false,
      maxHighlightChars: base.markdown.maxHighlightChars,
    },
    featureFlags: {
      diagnostics: Boolean(source?.featureFlags?.diagnostics),
      visualScoring: source?.featureFlags?.visualScoring !== false,
      worker: source?.featureFlags?.worker !== false,
      safeRenderer: source?.featureFlags?.safeRenderer !== false,
    },
    algorithmVariant: source?.algorithmVariant === 'next' ? 'next' : 'stable',
  }
}

// 中文注释：是什么：displayConfigStringList 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayConfigStringList 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function displayConfigStringList(value: unknown, limit: number) {
  if (!Array.isArray(value)) return []
  const safeLimit = Math.max(0, Math.floor(safeNumber(limit) ?? 0))
  return value
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item) => safeText(item).trim())
    .filter(Boolean)
    .slice(0, safeLimit)
}

// 中文注释：是什么：normalizeEditableFieldMappings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeEditableFieldMappings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeEditableFieldMappings(value: unknown): DisplayFieldMapping[] {
  if (!Array.isArray(value)) return []
  const mappings: DisplayFieldMapping[] = []
  for (const mapping of value) {
    const source = mapping && typeof mapping === 'object' ? mapping as DisplayFieldMapping : null
    if (!source) continue
    const index = safeNumber(source.index)
    const label = safeText(source.label).trim()
    if (typeof index !== 'number') continue
    if (!Number.isInteger(index) || index < 0 || !label) continue
    const maxLines = safeNumber(source.maxLines)
    const normalized: DisplayFieldMapping = {
      index,
      label,
      role: source.role,
      sourceKey: safeText(source.sourceKey).trim() || undefined,
      visible: source.visible !== false,
    }
    if (typeof maxLines === 'number' && Number.isInteger(maxLines) && maxLines > 0) {
      normalized.maxLines = maxLines
    }
    mappings.push(normalized)
    if (mappings.length >= 24) break
  }
  return mappings
}

// 中文注释：是什么：materialTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialTags(item: Pick<MaterialItem, 'title' | 'value' | 'tags'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'title' | 'value' | 'tags'>
  return uniqueTags([...(Array.isArray(source.tags) ? source.tags : []), ...taggedWords(source.title, source.value)])
}

// 中文注释：是什么：quoteTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quoteTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function quoteTags(item: Pick<QuoteItem, 'value' | 'tags'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<QuoteItem, 'value' | 'tags'>
  return uniqueTags([...(Array.isArray(source.tags) ? source.tags : []), ...taggedWords(source.value)])
}

// 中文注释：是什么：matchesMaterialType 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 matchesMaterialType 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function matchesMaterialType(item: MaterialItem, filter: MaterialTypeFilter) {
  const source = item && typeof item === 'object' ? item : {} as MaterialItem
  if (filter === 'all') return true
  const value = safeText(source.value)
  if (filter === 'multiline') return source.itemType === 'text' && /\r|\n/.test(value)
  return source.itemType === filter
}

// 中文注释：是什么：matchesWeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 matchesWeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function matchesWeight(weight: number, filter: MaterialWeightFilter) {
  const value = normalizedWeight(weight)
  if (filter === 'zero') return value === 0
  if (filter === 'positive') return value > 0
  if (filter === 'heavy') return value >= 2
  return true
}

// 中文注释：是什么：normalizeImportedText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeImportedText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeImportedText(content: string, fileName: string) {
  const sourceContent = safeText(content)
  const trimmed = sourceContent.trim()
  const looksLikeJson = /\.json$/i.test(safeText(fileName)) || /^[{[]/.test(trimmed)
  if (!trimmed || !looksLikeJson) return sourceContent
  try {
    const values = importedTextValues(JSON.parse(trimmed))
    return values.length ? values.join('\n') : sourceContent
  } catch {
    return sourceContent
  }
}

// 中文注释：是什么：importedValuesFromBinary 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importedValuesFromBinary 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function importedValuesFromBinary(imported: {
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
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((row) => row.map(importCellValue).filter(Boolean).join('\t').trim())
      .filter(Boolean)
  }

  const content = new TextDecoder('utf-8').decode(imported.content)
  return parseMaterialLines(normalizeImportedText(content, imported.fileName))
}

// 中文注释：是什么：importCellValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importCellValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importCellValue(value: unknown) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return safeText(value).trim()
}

// 中文注释：是什么：importResultMessage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importResultMessage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importResultMessage(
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

// 中文注释：是什么：importRowStatusLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importRowStatusLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importRowStatusLabel(status: ImportPreviewRow['status']) {
  if (status === 'existing') return '已存在'
  if (status === 'duplicate') return '重复'
  return '新增'
}

// 中文注释：是什么：importedTextValues 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importedTextValues 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importedTextValues(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : []
  if (Array.isArray(value)) return value.flatMap(importedTextValues)
  if (!value || typeof value !== 'object') return []

  const record = value as Record<string, unknown>
  const direct = ['value', 'text', 'quote', 'content', 'title']
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((key) => record[key])
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .find((entry) => typeof entry === 'string' && entry.trim())
  if (typeof direct === 'string') return [direct.trim()]

  const nestedKeys = ['items', 'materials', 'quotes', 'groups', 'data']
  // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return nestedKeys.flatMap((key) => importedTextValues(record[key]))
}

// 中文注释：是什么：randomId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 randomId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function randomId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }

  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
      16,
      20,
    )}-${hex.slice(20)}`
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

// 中文注释：是什么：resultPayloadFromSelections 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resultPayloadFromSelections 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function resultPayloadFromSelections(
  selections: RandomSelection<MaterialItem>[],
  meta?: ResultPayloadMeta,
): MediaHistoryPayload {
  const items: Record<string, MediaHistoryItem> = {}
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：materialPayloadFromItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialPayloadFromItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialPayloadFromItem(item: MaterialItem, assets: MaterialAsset[]): MediaHistoryPayload {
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
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        assetIds: assets.map((asset) => asset.id),
      },
    },
  }
}

// 中文注释：是什么：materialDetailCacheKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialDetailCacheKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialDetailCacheKey(item: Pick<MaterialItem, 'id' | 'updatedAt' | 'assetCount' | 'contentHash'>) {
  return [item.id, item.updatedAt, item.assetCount, item.contentHash ?? ''].join(':')
}

// 中文注释：是什么：rememberMaterialDetail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rememberMaterialDetail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function rememberMaterialDetail(cache: Map<string, MaterialDetail>, key: string, detail: MaterialDetail) {
  cache.delete(key)
  cache.set(key, detail)
  while (cache.size > MATERIAL_DETAIL_CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value
    if (!oldestKey) break
    cache.delete(oldestKey)
  }
}

// 中文注释：是什么：focusableElements 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 focusableElements 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function focusableElements(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((element) =>
      !element.hasAttribute('disabled') &&
      element.getAttribute('aria-hidden') !== 'true' &&
      element.tabIndex !== -1 &&
      element.offsetParent !== null,
    )
}

// 中文注释：是什么：normalizedWeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedWeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizedWeight(value: unknown) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

// 中文注释：是什么：safeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

// 中文注释：是什么：safeJsonStringify 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeJsonStringify 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeJsonStringify(value: unknown) {
  try {
    return JSON.stringify(value ?? {}) ?? '{}'
  } catch {
    return '{}'
  }
}

// 中文注释：是什么：materialRandomCandidates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialRandomCandidates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialRandomCandidates(items: MaterialItem[]): RandomCandidate<MaterialItem>[] {
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const sourceItems = Array.isArray(items) ? items.filter((item): item is MaterialItem => Boolean(item && typeof item === 'object')) : []
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return sourceItems.map((item) => ({
    id: item.id,
    groupId: item.groupId,
    value: safeText(item.value),
    weight: item.weight,
    enabled: item.enabled,
    uniqueKey: safeText(item.contentHash) || `${safeText(item.itemType)}:${safeText(item.value)}`,
    tags: materialTags(item),
    itemType: item.itemType,
    item,
  }))
}

// 中文注释：是什么：materialsTextForGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialsTextForGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialsTextForGroup(items: MaterialItem[], groupId: number | null) {
  if (groupId === null) return ''
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const sourceItems = Array.isArray(items) ? items.filter((item): item is MaterialItem => Boolean(item && typeof item === 'object')) : []
  return sourceItems
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((item) => item.groupId === groupId && item.itemType === 'text')
    .slice()
    .reverse()
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item) => safeText(item.value))
    .join('\n')
}

// 中文注释：是什么：materialTypeLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialTypeLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialTypeLabel(item: Pick<MaterialItem, 'itemType' | 'value'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'itemType' | 'value'>
  if (source.itemType === 'image') return '单图素材'
  if (source.itemType === 'gallery') return '多图素材'
  if (source.itemType === 'mixed') return '图文素材'
  return safeText(source.value).includes('\n') ? '多行文本' : '文本'
}

// 中文注释：是什么：isComplexMaterial 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isComplexMaterial 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function isComplexMaterial(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'itemType' | 'title' | 'value'>
  return source.itemType !== 'text' || Boolean(safeText(source.title)) || /\r|\n/.test(safeText(source.value))
}

// 中文注释：是什么：materialListPreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialListPreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialListPreview(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'itemType' | 'title' | 'value'>
  const value = safeText(source.value).trim()
  if (value) return value
  return safeText(source.title).trim() || materialTypeLabel(source)
}

// 中文注释：是什么：materialListTooltip 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialListTooltip 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialListTooltip(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'itemType' | 'title' | 'value'>
  return [safeText(source.title).trim(), safeText(source.value).trim()].filter(Boolean).join('\n\n') || materialTypeLabel(source)
}

// 中文注释：是什么：materialValuePreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialValuePreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialValuePreview(value: string) {
  return (
    safeText(value)
      .split(/\r\n|\r|\n/)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((line) => line.trim())
      .find(Boolean) ?? '未命名素材'
  )
}

// 中文注释：是什么：complexDraftTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 complexDraftTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function complexDraftTitle(draft: ComplexMaterialDraft) {
  const source = draft && typeof draft === 'object' ? draft : {} as ComplexMaterialDraft
  const images = Array.isArray(source.images) ? source.images : []
  if (safeText(source.text)) return materialValuePreview(source.text).slice(0, 80)
  if (images.length === 1) return safeText(images[0]?.name) || '未命名素材'
  if (images.length > 1) return `图片组 ${images.length} 张`
  return '未命名素材'
}

// 中文注释：是什么：complexDraftTooltip 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 complexDraftTooltip 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function complexDraftTooltip(draft: ComplexMaterialDraft) {
  const source = draft && typeof draft === 'object' ? draft : {} as ComplexMaterialDraft
  const images = Array.isArray(source.images) ? source.images : []
  return [
    safeText(source.title).trim(),
    safeText(source.text).trim(),
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ...images.map((image) => safeText(image?.name)),
  ].filter(Boolean).join('\n\n')
}

// 中文注释：是什么：formatFileSize 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatFileSize 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function formatFileSize(bytes: number) {
  const value = Math.max(0, safeNumber(bytes) ?? 0)
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

// 中文注释：是什么：formatTextStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatTextStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function formatTextStats(text: string) {
  const sourceText = safeText(text)
  const normalized = sourceText.replace(/\r\n|\r/g, '\n')
  const lineCount = normalized ? normalized.split('\n').length : 0
  return `${lineCount} 行 / ${sourceText.length} 字符`
}

// 中文注释：是什么：imageFileExtension 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 imageFileExtension 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function imageFileExtension(mimeType: string) {
  const type = safeText(mimeType)
  if (type === 'image/jpeg') return '.jpg'
  if (type === 'image/png') return '.png'
  if (type === 'image/webp') return '.webp'
  if (type === 'image/gif') return '.gif'
  return '.png'
}

// 中文注释：是什么：fileToDataUrl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 fileToDataUrl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function fileToDataUrl(file: File) {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    reader.onload = () => resolve(`${reader.result ?? ''}`)
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`))
    reader.readAsDataURL(file)
  })
}

// 中文注释：是什么：blobToDataUrl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 blobToDataUrl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function blobToDataUrl(blob: Blob) {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    reader.onload = () => resolve(`${reader.result ?? ''}`)
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    reader.onerror = () => reject(new Error('无法读取优化后的图片'))
    reader.readAsDataURL(blob)
  })
}

// 中文注释：是什么：canvasToBlob 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 canvasToBlob 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number) {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return new Promise<Blob | null>((resolve) => {
    // 中文注释：是什么：toBlob 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 toBlob 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

// 中文注释：是什么：replaceImageExtension 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 replaceImageExtension 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function replaceImageExtension(fileName: string, mimeType: string) {
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp'
  const baseName = fileName.replace(/\.[^.]+$/, '')
  return `${baseName || 'image'}.${extension}`
}

// 中文注释：是什么：loadImageElement 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadImageElement 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function loadImageElement(file: File) {
  const url = URL.createObjectURL(file)
  try {
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      image.onload = () => resolve(image)
      // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      image.onerror = () => reject(new Error(`无法优化图片：${file.name}`))
      image.src = url
    })
  } finally {
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

// 中文注释：是什么：imageThumbnailUpload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 imageThumbnailUpload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function imageThumbnailUpload(file: File) {
  try {
    const image = await loadImageElement(file)
    const scale = Math.min(
      1,
      IMAGE_THUMBNAIL_MAX_DIMENSION / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height),
    )
    const width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale))
    const height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image, 0, 0, width, height)
    const blob = await canvasToBlob(canvas, 'image/webp', IMAGE_THUMBNAIL_QUALITY)
    if (!blob || blob.size >= file.size) return null
    return {
      thumbnailMimeType: blob.type || 'image/webp',
      thumbnailDataBase64: await blobToDataUrl(blob),
    }
  } catch {
    return null
  }
}

// 中文注释：是什么：canvasHasTransparency 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 canvasHasTransparency 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function canvasHasTransparency(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] < 255) return true
  }
  return false
}

// 中文注释：是什么：optimizeImageWithWorker 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 optimizeImageWithWorker 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function optimizeImageWithWorker(file: File) {
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null
  }
  try {
    const worker = new Worker(new URL('../importWorker.ts', import.meta.url), { type: 'module' })
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const result = await new Promise<{ blob: Blob; fileName: string; mimeType: string }>((resolve, reject) => {
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const timer = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('图片压缩超时'))
      }, 45_000)
      // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：optimizedImageUpload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 optimizedImageUpload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function optimizedImageUpload(file: File): Promise<ComplexMaterialPayload['images'][number]> {
  const thumbnail = await imageThumbnailUpload(file)
  if (file.type === 'image/gif' || file.size < IMAGE_OPTIMIZE_MIN_BYTES) {
    return {
      fileName: file.name,
      mimeType: file.type,
      dataBase64: await fileToDataUrl(file),
      ...(thumbnail ?? {}),
    }
  }

  try {
    const workerResult = await optimizeImageWithWorker(file)
    if (workerResult) return { ...workerResult, ...(thumbnail ?? {}) }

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
        ...(thumbnail ?? {}),
      }
    }

    const mimeType = optimizedBlob.type || targetMimeType
    return {
      fileName: replaceImageExtension(file.name, mimeType),
      mimeType,
      dataBase64: await blobToDataUrl(optimizedBlob),
      ...(thumbnail ?? {}),
    }
  } catch {
    return {
      fileName: file.name,
      mimeType: file.type,
      dataBase64: await fileToDataUrl(file),
      ...(thumbnail ?? {}),
    }
  }
}

// 中文注释：是什么：validateMaterialImages 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 validateMaterialImages 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function validateMaterialImages(files: File[]) {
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

// 中文注释：是什么：materialImagePayloads 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialImagePayloads 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function materialImagePayloads(
  files: File[],
  onProgress?: (done: number, total: number, label: string) => void,
  isCancelled?: () => boolean,
): Promise<ComplexMaterialPayload['images']> {
  const images: ComplexMaterialPayload['images'] = []
  for (const [index, file] of files.entries()) {
    if (isCancelled?.()) break
    images.push(await optimizedImageUpload(file))
    onProgress?.(index + 1, files.length, file.name)
    if ((index + 1) % 4 === 0) await yieldToMainThread()
  }
  return images
}

// 中文注释：是什么：complexDraftBatches 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 complexDraftBatches 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function complexDraftBatches<T extends Pick<ComplexMaterialDraft, 'text' | 'images'>>(drafts: T[]) {
  const batches: T[][] = []
  let current: T[] = []
  let currentBytes = 0
  let currentImageItems = 0

  for (const draft of drafts) {
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：estimateComplexDrafts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 estimateComplexDrafts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function estimateComplexDrafts(drafts: ComplexSaveDraft[]) {
  const imageBytes = drafts.reduce(
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    (sum, draft) => sum + draft.images.reduce((total, file) => total + file.size, 0),
    0,
  )
  // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const textBytes = drafts.reduce((sum, draft) => sum + draft.text.length * 4 + draft.title.length * 2, 0)
  return {
    imageBytes,
    requestBytes: Math.round(imageBytes * 1.35 + textBytes),
  }
}

export type ImportCapacityChecker = (estimatedBytes: number) => Promise<ImportCapacityResult>

// 中文注释：是什么：importStorageWarning 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importStorageWarning 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function importStorageWarning(
  drafts: ComplexSaveDraft[],
  checkCapacity?: ImportCapacityChecker,
) {
  const estimate = estimateComplexDrafts(drafts)
  if (checkCapacity) {
    try {
      const status = await checkCapacity(estimate.requestBytes)
      if (status && status.ok === false) {
        return status.warning || `后端可用空间不足，预计需要 ${formatFileSize(status.requiredBytes)}`
      }
    } catch {
      // 容量接口不可用时保留原有浏览器侧检查，避免阻断旧服务端。
    }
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

// 中文注释：是什么：importSourceName 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importSourceName 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importSourceName(drafts: ComplexSaveDraft[]) {
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const source = drafts.find((draft) => draft.sourceLabel)?.sourceLabel
  if (source) return source.split(' · ')[0].trim() || '文档导入'
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (drafts.some((draft) => draft.images.length)) return '图片文档导入'
  return '文本导入'
}

// 中文注释：是什么：importClientItemId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importClientItemId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importClientItemId(index: number) {
  return `item-${String(index + 1).padStart(5, '0')}`
}

// 中文注释：是什么：enrichImportItemsWithWorker 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 enrichImportItemsWithWorker 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function enrichImportItemsWithWorker<T extends Record<string, unknown>>(drafts: ComplexSaveDraft[], items: T[]) {
  if (typeof Worker === 'undefined' || !globalThis.crypto?.subtle) return items
  try {
    const worker = new Worker(new URL('../importWorker.ts', import.meta.url), { type: 'module' })
    const imageCount = drafts.reduce((sum, draft) => sum + draft.images.length, 0)
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const result = await new Promise<Array<{ contentHash: string; originalSize: number }>>((resolve, reject) => {
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const timer = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('导入分析超时'))
      }, Math.max(30_000, imageCount * 3_000))
      // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      worker.onmessage = (event: MessageEvent<{ type: string; items: Array<{ contentHash: string; originalSize: number }> }>) => {
        window.clearTimeout(timer)
        worker.terminate()
        resolve(event.data.items)
      }
      // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      worker.onerror = (event) => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(event.error ?? new Error(event.message))
      }
      worker.postMessage({
        type: 'analyzeDrafts',
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        drafts: drafts.map((draft) => ({
          text: draft.text,
          images: draft.images,
        })),
      })
    })
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return items.map((item, index) => ({
      ...item,
      contentHash: result[index]?.contentHash ?? item.contentHash,
      originalSize: result[index]?.originalSize ?? item.originalSize,
    }))
  } catch {
    return items
  }
}

// 中文注释：是什么：importSessionReportPayload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importSessionReportPayload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importSessionReportPayload(session: ImportTaskSession, items = session.items) {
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：importSessionReportCsv 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importSessionReportCsv 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importSessionReportCsv(session: ImportTaskSession, items: ImportTaskItem[]) {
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => row.map(csvCell).join(',')).join('\n')
}

// 中文注释：是什么：csvCell 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 csvCell 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function csvCell(value: unknown) {
  const text = spreadsheetSafeCell(`${value ?? ''}`.replace(/\r\n|\r|\n/g, ' '))
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function spreadsheetSafeCell(value: string) {
  return /^[\t ]*[=+\-@]/.test(value) ? `'${value}` : value
}

// 中文注释：是什么：importTaskStatusLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importTaskStatusLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importTaskStatusLabel(status: ImportSessionStatus) {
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

// 中文注释：是什么：importItemStatusLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importItemStatusLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importItemStatusLabel(status: ImportItemStatus) {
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

// 中文注释：是什么：importReportFilterMatches 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importReportFilterMatches 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importReportFilterMatches(item: ImportTaskItem, filter: ImportReportFilter) {
  if (filter === 'all') return true
  if (filter === 'pending') return IMPORT_PENDING_ITEM_STATUSES.has(item.status)
  return item.status === filter
}

// 中文注释：是什么：importTaskSearchMatches 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importTaskSearchMatches 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importTaskSearchMatches(session: ImportTaskSession, term: string) {
  const keyword = normalizeSearchTerm(term)
  if (!keyword) return true
  const source = [
    session.id,
    session.sessionKey,
    session.status,
    session.sourceType,
    session.sourceFileName,
    session.sourceFileHash,
    session.targetGroupId,
    session.targetGroupName,
    session.errorMessage,
    JSON.stringify(session.config ?? {}),
    JSON.stringify(session.targetPolicy ?? {}),
    ...session.items.slice(0, 80).flatMap(importTaskItemSearchParts),
  ].join(' ')
  return source.toLowerCase().includes(keyword)
}

// 中文注释：是什么：importReportSearchMatches 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importReportSearchMatches 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importReportSearchMatches(item: ImportTaskItem, term: string) {
  const keyword = normalizeSearchTerm(term)
  if (!keyword) return true
  return importTaskItemSearchParts(item).join(' ').toLowerCase().includes(keyword)
}

// 中文注释：是什么：materialSourceSearchText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialSourceSearchText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function materialSourceSearchText(item: MaterialItem) {
  return [
    item.importSessionId,
    materialSourceLabel(item),
    JSON.stringify(item.sourceMeta ?? {}),
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  ].filter((value) => value !== undefined && value !== null).join(' ')
}

export function materialSourceLabel(item: Pick<MaterialItem, 'sourceMeta' | 'importSessionId'>) {
  const meta = item.sourceMeta && typeof item.sourceMeta === 'object' && !Array.isArray(item.sourceMeta)
    ? item.sourceMeta
    : {}
  const sourceLabel = safeText(meta.sourceLabel).trim()
  if (sourceLabel) return sourceLabel
  const sourceFileName = safeText(meta.sourceFileName).trim()
  if (sourceFileName) return sourceFileName
  const fileName = safeText(meta.fileName).trim()
  if (fileName) return fileName
  if (item.importSessionId) return `导入任务 #${item.importSessionId}`
  return '手动添加'
}

export function materialSourceDetails(item: Pick<MaterialItem, 'sourceMeta' | 'importSessionId'>) {
  const meta = item.sourceMeta && typeof item.sourceMeta === 'object' && !Array.isArray(item.sourceMeta)
    ? item.sourceMeta
    : {}
  const entries = Object.entries(meta)
    .filter(([, value]) => value !== undefined && value !== null && `${value}`.trim())
    .map(([key, value]) => ({ key, value: typeof value === 'object' ? JSON.stringify(value) : `${value}` }))
  if (item.importSessionId) entries.unshift({ key: 'importSessionId', value: `${item.importSessionId}` })
  return entries
}

// 中文注释：是什么：importItemStatusCounts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importItemStatusCounts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importItemStatusCounts(items: ImportTaskItem[]) {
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

// 中文注释：是什么：importSessionWithFallbackItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importSessionWithFallbackItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importSessionWithFallbackItems(
  session: ImportTaskSession,
  fallback?: ImportTaskSession | null,
) {
  const maybeItems = (session as ImportTaskSession & { items?: ImportTaskItem[] }).items
  const fallbackItems = fallback?.id === session.id ? fallback.items : []
  const shouldKeepFallback = Boolean(session.itemsPartial && fallbackItems.length > (maybeItems?.length ?? 0))
  return {
    ...session,
    items: shouldKeepFallback ? fallbackItems : Array.isArray(maybeItems) ? maybeItems : fallbackItems,
    itemsPartial: shouldKeepFallback ? false : session.itemsPartial,
  }
}

export function mergeImportReportSessionFromList(
  current: ImportTaskSession | null,
  sessions: ImportTaskSession[],
) {
  if (!current) return null
  const listed = sessions.find((session) => session.id === current.id)
  return listed ? importSessionWithFallbackItems(listed, current) : current
}

// 中文注释：是什么：upsertImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 upsertImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function upsertImportSession(current: ImportTaskSession[], session: ImportTaskSession) {
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const existing = current.find((item) => item.id === session.id)
  const updated = importSessionWithFallbackItems(session, existing)
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [updated, ...current.filter((item) => item.id !== session.id)].slice(0, 30)
}

// 中文注释：是什么：normalizedImportPriority 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedImportPriority 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizedImportPriority(priority: number) {
  const value = Number.isFinite(priority) ? priority : 0
  // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return IMPORT_PRIORITY_OPTIONS.reduce((closest, option) =>
    Math.abs(option.value - value) < Math.abs(closest.value - value) ? option : closest,
  ).value
}

// 中文注释：是什么：importPriorityLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importPriorityLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importPriorityLabel(priority: number) {
  const normalized = normalizedImportPriority(priority)
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return IMPORT_PRIORITY_OPTIONS.find((option) => option.value === normalized)?.label ?? '普通'
}

// 中文注释：是什么：importItemPageNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importItemPageNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importItemPageNumber(sourceMeta: Record<string, unknown> | null) {
  const value = sourceMeta?.pageNumber
  if (typeof value === 'number' || typeof value === 'string') return value
  return ''
}

// 中文注释：是什么：importItemOcrLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importItemOcrLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importItemOcrLabel(sourceMeta: Record<string, unknown> | null) {
  const item = importItemOcrLike(sourceMeta)
  if (!item.ocrStatus) return ''
  return documentOcrQualitySummaryText(summarizeDocumentOcrQuality([item]))
}

// 中文注释：是什么：importSessionOcrQuality 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importSessionOcrQuality 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importSessionOcrQuality(items: ImportTaskItem[]) {
  const sourceItems = Array.isArray(items) ? items : []
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return summarizeDocumentOcrQuality(sourceItems.map((item) => importItemOcrLike(item?.sourceMeta ?? null)))
}

// 中文注释：是什么：importItemOcrLike 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importItemOcrLike 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importItemOcrLike(sourceMeta: Record<string, unknown> | null): DocumentOcrItemLike {
  const ocr = sourceMeta?.ocr
  if (!ocr || typeof ocr !== 'object') return {}
  const value = ocr as Record<string, unknown>
  const imageCount = Math.min(
    MAX_COMPLEX_IMAGE_BATCH_ITEMS,
    Math.max(0, Math.floor(safeNumber(value.imageCount) ?? 0)),
  )
  return {
    text: typeof sourceMeta?.text === 'string' ? sourceMeta.text : '',
    images: imageCount ? Array.from({ length: imageCount }) : [],
    pageNumber: typeof value.pageNumber === 'number' ? value.pageNumber : undefined,
    ocrStatus: typeof value.status === 'string' ? value.status : undefined,
    ocrConfidence: typeof value.confidence === 'number' ? value.confidence : undefined,
    ocrConfidenceSource: value.confidenceSource === 'engine' || value.confidenceSource === 'estimated' || value.confidenceSource === 'unknown'
      ? value.confidenceSource
      : 'unknown',
    ocrEngine: typeof value.engine === 'string' ? value.engine : undefined,
    ocrMessage: typeof value.message === 'string' ? value.message : undefined,
  }
}

// 中文注释：是什么：normalizeSearchTerm 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSearchTerm 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeSearchTerm(term: string) {
  return safeText(term).trim().toLowerCase()
}

// 中文注释：是什么：importTaskItemSearchParts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importTaskItemSearchParts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importTaskItemSearchParts(item: ImportTaskItem) {
  const source = item && typeof item === 'object' ? item : {} as ImportTaskItem
  return [
    source.id,
    source.sessionId,
    source.clientItemId,
    source.status,
    source.itemType,
    source.title,
    source.textPreview,
    Array.isArray(source.tags) ? source.tags.join(' ') : '',
    source.targetGroupId,
    source.materialItemId,
    source.stagingFilePath,
    source.errorMessage,
    source.retryCount,
    source.sortOrder,
    safeJsonStringify(source.sourceMeta),
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  ].filter((value) => value !== undefined && value !== null)
}

// 中文注释：是什么：parseMaterialLines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseMaterialLines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function parseMaterialLines(rawText: string) {
  return safeText(rawText)
    .split(/\r\n|\r|\n/)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((line) => line.trim())
    .filter(Boolean)
}

// 中文注释：是什么：formatSaveNotice 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatSaveNotice 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function formatSaveNotice(addedCount: number, duplicateValues: string[]) {
  const parts: string[] = []
  const added = Math.max(0, Math.floor(safeNumber(addedCount) ?? 0))
  const duplicates = Array.isArray(duplicateValues) ? duplicateValues : []
  if (added > 0) {
    parts.push(`已新增 ${added} 条素材`)
  }
  if (duplicates.length) {
    parts.push(`已跳过重复 ${duplicates.length} 条：${formatValuePreview(duplicates)}`)
  }
  return parts.join('；') || '没有新增素材'
}

// 中文注释：是什么：formatQuoteSaveNotice 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatQuoteSaveNotice 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function formatQuoteSaveNotice(addedCount: number, duplicateValues: string[]) {
  const parts: string[] = []
  const added = Math.max(0, Math.floor(safeNumber(addedCount) ?? 0))
  const duplicates = Array.isArray(duplicateValues) ? duplicateValues : []
  if (added > 0) {
    parts.push(`已新增 ${added} 条语录`)
  }
  if (duplicates.length) {
    parts.push(`已跳过重复 ${duplicates.length} 条：${formatValuePreview(duplicates)}`)
  }
  return parts.join('；') || '没有新增语录'
}

// 中文注释：是什么：formatValuePreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatValuePreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function formatValuePreview(values: string[], limit = 8) {
  const sourceValues = Array.isArray(values) ? values.map(safeText).filter(Boolean) : []
  const safeLimit = Math.max(1, Math.floor(safeNumber(limit) ?? 8))
  const preview = sourceValues.slice(0, safeLimit).join('、')
  if (sourceValues.length <= safeLimit) return preview
  return `${preview} 等 ${sourceValues.length} 条`
}

// 中文注释：是什么：historySourceName 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historySourceName 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function historySourceName(entry: GenerationHistory) {
  const source = entry && typeof entry === 'object' ? entry : {} as GenerationHistory
  return safeText(source.sourceLabel) || safeText(source.groupName) || '未知来源'
}

// 中文注释：是什么：memorySourceName 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memorySourceName 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function memorySourceName(review: MemoryReview) {
  const source = review && typeof review === 'object' ? review : {} as MemoryReview
  return safeText(source.sourceLabel) || safeText(source.groupName) || '未知来源'
}

// 中文注释：是什么：memoryRatingLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryRatingLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function memoryRatingLabel(rating: MemoryRating) {
  return {
    again: '忘记',
    hard: '困难',
    good: '记得',
    easy: '熟练',
  }[rating]
}

// 中文注释：是什么：nextMemoryNotifyDateTime 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 nextMemoryNotifyDateTime 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function nextMemoryNotifyDateTime(notifyTime = '19:00') {
  const [hour, minute] = /^\d{2}:\d{2}$/.test(notifyTime)
    ? notifyTime.split(':').map(Number)
    : [19, 0]
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(hour, minute, 0, 0)
  // 中文注释：是什么：pad 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pad 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const pad = (value: number) => value.toString().padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:00`
}

// 中文注释：是什么：copyTextWithTemporaryTextarea 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 copyTextWithTemporaryTextarea 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function copyTextWithTemporaryTextarea(text: string) {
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

// 中文注释：是什么：dateStamp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 dateStamp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function dateStamp() {
  const date = new Date()
  // 中文注释：是什么：pad 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pad 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：errorMessage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 errorMessage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function errorMessage(error: unknown) {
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
