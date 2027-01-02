import { decodeImportText } from '../decodeImportText'
import { backendResourceUrl } from '../backend'
import { yieldToMainThread } from './appRuntime'
import {
  DEFAULT_SMART_SEPARATOR_OPTIONS,
  smartInsertSeparators,
  type SmartSeparatorMode,
  type SmartSeparatorResult,
} from '../documentImport'
import {
  type ImportPreviewRow,
  type ImportPreviewState,
} from '../importPreview'
import type {
  CustomFieldFilter,
  CustomFieldSort,
  CustomFieldValue,
  MaterialFieldSchema,
} from '../customFields'
import { createCustomFieldEvaluator, normalizeMaterialFieldSchema } from '../customFields'
import type { ExtendedOutputFormat } from '../random'
import type { SourceArtifactDraft } from '../sourceArtifact'
import type {
  RandomCandidate,
  RandomExcludeScope,
  RandomFairnessMode,
  RandomFairnessRule,
  RandomSelection,
  RandomWeightMode,
} from '../randomEngine'
import {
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
  MemoryCardCandidate as MemoryCardCandidateBase,
  MemoryCardDetail as MemoryCardDetailBase,
  MemoryCardDraft as MemoryCardDraftBase,
  MemoryData as MemoryDataBase,
  MemoryPauseState as MemoryPauseStateBase,
  MemoryRating as MemoryRatingBase,
  MemoryReview as MemoryReviewBase,
} from './memoryTypes'
import type { GenerationPreset, GenerationSourceScope } from './generationSource'
import type { SmartViewRule } from './smartViews'
import { MAX_COMPLEX_IMAGE_BATCH_ITEMS } from './importTaskSupport'
import type { DisplayConfigFeedback } from './displayConfigSupport'
import { normalizeNestedMarkdownFences } from '../markdownUtils'
import type { MaterialRelationType } from './materialRelations'
import { runImportImageWorker } from './importImageWorkerPool'

export type {
  DisplayConfigFeedback,
  DisplayConfigIssue,
  DisplayConfigSuggestion,
  DisplayConfigSuggestionAction,
} from './displayConfigSupport'
export {
  displayConfigStringList,
  displayFieldRole,
  displayFieldSourceDetail,
  editableDisplayConfig,
  formatFieldMappings,
  normalizeEditableFieldMappings,
  parseFieldMappings,
  repeatedValues,
  splitDisplayConfigList,
  templatePlaceholders,
  uniqueValues,
  updateDisplayFieldSourceDetail,
  validateDisplayConfigDraft,
} from './displayConfigSupport'

export {
  IMPORT_PENDING_ITEM_STATUSES,
  IMPORT_PRIORITY_OPTIONS,
  MAX_COMPLEX_IMAGE_BATCH_ITEMS,
  csvCell,
  importItemOcrLabel,
  importItemPageNumber,
  importItemStatusCounts,
  importItemStatusLabel,
  importPriorityLabel,
  importReportFilterMatches,
  importReportSearchMatches,
  importSessionOcrQuality,
  importSessionReportCsv,
  importSessionReportPayload,
  importSessionWithFallbackItems,
  importTaskSearchMatches,
  importTaskStatusLabel,
  materialSourceDetails,
  materialSourceLabel,
  materialSourceSearchText,
  mergeImportReportSessionFromList,
  normalizedImportPriority,
  sameImportSessionSummaries,
  upsertImportSession,
} from './importTaskSupport'

export type ImportCapacityResult = ImportCapacityResultBase
export type ImportCleanupScope = ImportCleanupScopeBase
export type ImportItemStatus = ImportItemStatusBase
export type ImportReportFilter = ImportReportFilterBase
export type ImportSessionStatus = ImportSessionStatusBase
export type ImportTaskItem = ImportTaskItemBase
export type ImportTaskSession = ImportTaskSessionBase
export type MemoryAlgorithmMode = MemoryAlgorithmModeBase
export type MemoryCardCandidate = MemoryCardCandidateBase
export type MemoryCardDetail = MemoryCardDetailBase
export type MemoryCardDraft = MemoryCardDraftBase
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
  driver: 'sqlite' | 'mysql'
  path: string
  host: string
  port: number
  user: string
  password: string
  database: string
  configLocked?: boolean
}

export type ConnectionStatus = {
  ok: boolean
  message: string
}

export type AppSettings = {
  defaultGroupId: number | null
  generationSourceScope?: GenerationSourceScope | null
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
  memoryWebPushEnabled: boolean
  memoryDesktopNotificationsEnabled: boolean
  memoryAppleNotificationsEnabled: boolean
  memoryQuietHoursEnabled: boolean
  memoryQuietStart: string
  memoryQuietEnd: string
  memorySnoozeMinutes: number
  memoryReminderSnoozedUntil: string | null
  memoryMaxDailyReviews: number
  memoryAlgorithmMode: MemoryAlgorithmMode
  memoryDesiredRetention: number
  memoryPlanGroupIds: number[]
  memoryPlanTags: string[]
  memoryPausedStates: MemoryPauseState[]
  memoryPausedGroupIds: number[]
  materialOutline?: { collapsedIds: number[]; branches: Record<string, boolean> } | null
  pinnedMaterialGroupIds?: number[]
  materialGroupOrderIds?: number[]
  pinnedMaterialCategoryIds?: number[]
  quoteSpotlightMode?: 'daily' | 'random' | 'fixed'
  quoteSpotlightVisibility?: 'auto' | 'compact' | 'hidden'
  quoteSpotlightGroupId?: number | null
  quoteSpotlightFixedQuoteId?: number | null
  quoteSpotlightUpdatedAt?: string | null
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
  description?: string
  categoryId?: number | null
  /** 内容能力独立于层级；旧库缺省为 direct，mixed 同时保存素材和子库。 */
  parentGroupId?: number | null
  contentMode?: 'direct' | 'modules' | 'mixed'
  moduleCount?: number
  availableModuleCount?: number
  aggregateItemCount?: number
  aggregateEnabledCount?: number
  sortOrder?: number
  displayConfig: MaterialGroupDisplayConfig
  fieldSchema?: MaterialFieldSchema
  displayFeedback?: DisplayConfigFeedback | null
  archived?: boolean
  archivedAt?: string | null
  createdAt: string
  updatedAt: string
  itemCount: number
  enabledCount?: number
  /** 有效正文 UTF-8 字节与按路径去重的附件/原文件/资源字节，不含缩略图和历史修订。 */
  sizeBytes?: number
  /** 库信息、有效素材与原文件的最近更新时间；保留 updatedAt 原有的库信息语义。 */
  lastUpdatedAt?: string
}

export type MaterialCategory = {
  id: number
  name: string
  parentId: number | null
  sortOrder: number
  directGroupCount: number
  directItemCount: number
  groupCount: number
  itemCount: number
  childCount: number
  depth: number
  createdAt: string
  updatedAt: string
}

export type MaterialItem = {
  id: number
  revision: number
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
  customFields?: Record<string, CustomFieldValue>
  customFieldGroup?: string
  importSessionId?: number | null
  assetCount: number
  sequenceNumber?: number
  createdAt: string
  updatedAt: string
}

export type MaterialDetail = {
  item: MaterialItem
  assets: MaterialAsset[]
  sourceArtifact?: MaterialSourceArtifact | null
  relationSummary?: {
    outgoingCount: number
    incomingCount: number
    total: number
  }
}

export type MaterialSourceArtifact = SourceArtifactDraft & {
  revision: number
  manifestSha256: string
  byteLength: number
  createdAt: string
  integrityVerified?: boolean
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

export type ObjectVersionFieldChange = {
  path: string
  label: string
  before: unknown
  after: unknown
}

export type ObjectVersionEntry = {
  id: number
  targetType: string
  targetId: number
  targetKey: string
  targetLabel: string
  action: string
  operationKey: string | null
  actorLabel: string | null
  sourceDevice: string | null
  changes: ObjectVersionFieldChange[]
  changesLoaded?: boolean
  canRestore: boolean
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
  revision: number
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
export type QuoteWriteItem = Pick<QuoteItem, 'value' | 'enabled' | 'weight' | 'pinned'> & { tags?: string[] }
export type QuoteExportFormat = 'text' | 'json'
export type QuoteGroupExport = { content: string; total: number }

export type QuotePage = PagedResult<QuoteItem> & {
  groupTotal: number
  enabledCount: number
  totalWeight: number
  pinnedCount: number
  tags: string[]
}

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
  revision: number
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
  data?: AppData
  resultPayload?: unknown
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
  randomCustomFieldFilterText?: string
  randomCustomFieldQuotaText?: string
  randomGroupQuotas?: Record<number, number>
  recentHistoryExcludeCount?: number
  excludePreviousResult: boolean
  randomExcludeScope?: RandomExcludeScope
  activeMixedGroupIds: number[]
  groupId: number | null
  sourceLabel: string | null
  sourceScope?: GenerationSourceScope | null
  sourceMeta?: Record<string, unknown>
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
  importQueue?: {
    ok: boolean
    queued: number
    running: number
    failed: number
    stale: number
    oldestQueuedAt: string | null
    message?: string
    recentFailures: Array<{
      id: number
      sourceFileName: string
      errorMessage: string
      updatedAt: string | null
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
  memory?: {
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
    hashMismatchCount?: number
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
  performance?: {
    enabled: boolean
    ok: boolean
    release?: string | null
    minimumSamples?: number
    historicalSampleCount?: number
    sampleCount: number
    sessionCount: number
    latestAt: string | null
    retentionDays: number
    message?: string
    metrics: Record<string, PerformanceMetricSummary>
    releases: Array<{
      release: string
      latestAt: string | null
      sampleCount: number
      sessionCount: number
      metrics: Record<string, PerformanceMetricSummary>
    }>
    days: Array<{
      day: string
      sampleCount: number
      metrics: Record<string, PerformanceMetricSummary>
    }>
    alerts: Array<{
      code: string
      level: string
      message: string
      metric: string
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
    performanceMetricsLogPath?: string
  }
}

export type ManagedBackupCounts = {
  personalKnowledge?: number
  materialGroups: number
  materialItems: number
  materialAssets: number
  quoteGroups: number
  quoteItems: number
  history: number
  backgroundAssets: number
  memoryPlans: number
}

export type ManagedBackupSummary = {
  id: string
  fileName: string
  createdAt: string
  sizeBytes: number
  includesMedia: boolean
  assetBytes: number
  warningCount: number
  summary: ManagedBackupCounts | null
  verification: {
    status: 'unchecked' | 'valid' | 'invalid'
    checkedAt: string | null
    message: string
    checksum: string | null
  }
  lastRestoredAt: string | null
}

export type ManagedBackupPreview = {
  backup: ManagedBackupSummary
  checksum: string
  current: ManagedBackupCounts
  incoming: ManagedBackupCounts
  differences: Array<{
    key: keyof ManagedBackupCounts
    label: string
    current: number
    incoming: number
    delta: number
  }>
  warnings: string[]
}

type PerformanceMetricSummary = {
  count: number
  p75: number | null
  poorCount: number
  poorRate: number
  rating: 'good' | 'needs-improvement' | 'poor'
  unit: 'millisecond' | 'score'
}

export type AccessFailureRecord = {
  key: string
  count: number
  locked: boolean
  retryAfterSeconds: number
  expiresAt: string
}

export type DataQualityIssue = {
  severity: 'critical' | 'warning' | 'info' | (string & Record<never, never>)
  code: string
  label: string
  count: number
  suggestion: string
}

export type DuplicateContentGroup = {
  source: 'material' | 'quote' | (string & Record<never, never>)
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
  status: 'active' | 'undone' | (string & Record<never, never>)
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
  hashMismatchCount: number
  missingFiles?: Array<{ filePath: string; fileSize: number; referenceCount?: number }>
  orphanFiles?: Array<{ filePath: string; fileSize: number; modifiedAt?: string }>
  sizeMismatches?: Array<{ filePath: string; fileSize: number; diskSize?: number; referenceCount?: number }>
  hashMismatches?: Array<{ filePath: string; fileSize: number; actualHash?: string; referenceCount?: number }>
  checkedAt?: string
}

export type AppData = {
  dbConfig: DbConfig
  importPolicy?: DocumentImportPolicy
  status: ConnectionStatus
  settings: AppSettings
  categories?: MaterialCategory[]
  groups: MaterialGroup[]
  activeGroupId: number | null
  items: MaterialItem[]
  materialPage?: PageMeta
  history: GenerationHistory[]
  historyPage?: PageMeta
  defaultHistory?: Pick<AppData, 'history' | 'historyPage'> | null
  historyCatalogTotal?: number
  presets: GenerationPreset[]
  quoteGroups: QuoteGroup[]
  quoteItems: QuoteItem[]
  quoteItemsTotal?: number
  quoteItemsTruncated?: boolean
  tagStats?: TagStat[]
  memory: MemoryData
  deferredResources?: AppDataResourceName[]
}

export type DocumentImportPolicy = {
  maxFileBytes: number | null
  maxTotalBytes: number | null
  maxPreviewItems: number | null
  maxPreviewImageBytes: number | null
  maxDirectSaveImageBytes: number | null
  rangeChunkBytes: number
}

export const DEFAULT_DOCUMENT_IMPORT_POLICY: DocumentImportPolicy = Object.freeze({
  maxFileBytes: null,
  maxTotalBytes: null,
  maxPreviewItems: null,
  maxPreviewImageBytes: null,
  maxDirectSaveImageBytes: null,
  rangeChunkBytes: 1024 * 1024,
})

export type MutationResult = {
  groupId?: number
  outcomes?: Array<{ clientId: string; status: 'saved' | 'duplicate'; itemId: number }>
  message: string
  createdCategoryId?: number
  insertedIds?: number[]
  insertedValues?: string[]
  revision?: number
  data: AppData
  response?: {
    mode: 'invalidation'
    change: unknown
  }
}

export type InvalidationMutationResult = Omit<MutationResult, 'data'> & {
  data?: AppData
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
  sourceArtifact?: SourceArtifactDraft
}

export type ComplexSaveDraft = Pick<ComplexMaterialDraft, 'title' | 'text' | 'images' | 'tags' | 'sourceLabel' | 'pageNumber' | 'targetGroupId' | 'sourceMeta' | 'sourceArtifact'>

export type ComplexMaterialPayload = {
  clientId?: string
  title: string
  text: string
  tags?: string[]
  sourceMeta?: Record<string, unknown>
  sourceArtifact?: SourceArtifactDraft
  customFields?: Record<string, CustomFieldValue>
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
  /** 临时结果的来源标记随结果保留，切换生成范围后也不能意外写入历史。 */
  temporary?: boolean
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
  nextCursor?: string | null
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
  /** 创建时间的最近天数；省略时保留全部时间范围。 */
  createdWithinDays?: number
  sortMode: MaterialSortMode
  customFieldFilters?: CustomFieldFilter[]
  customFieldSort?: CustomFieldSort | null
  customFieldGroupBy?: string
  limit?: number
  offset?: number
  cursor?: string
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
  cursor?: string
}
export type QuoteStatusFilter = 'all' | 'enabled' | 'disabled' | 'pinned'
export type QuoteSortMode = 'updated_desc' | 'created_desc' | 'weight_desc' | 'weight_asc' | 'pinned_first'
export type QuotePageQuery = {
  groupId: number
  searchTerm: string
  statusFilter: QuoteStatusFilter
  tagFilter: string
  sortMode: QuoteSortMode
  limit?: number
  offset?: number
  cursor?: string
}
export type AppDataResourceName = 'history' | 'materials' | 'memory' | 'quotes' | 'settings' | 'tags'
export type AppDataResourceResponse = {
  resources: {
    history?: Pick<AppData, 'history' | 'historyPage' | 'historyCatalogTotal'>
    materials?: Pick<AppData, 'activeGroupId'> & Partial<Pick<AppData, 'categories' | 'groups' | 'items' | 'materialPage'>>
    memory?: Pick<AppData, 'memory'>
    quotes?: Pick<AppData, 'quoteGroups' | 'quoteItems' | 'quoteItemsTotal' | 'quoteItemsTruncated'>
    settings?: Pick<AppData, 'presets' | 'settings'>
    tags?: Pick<AppData, 'tagStats'>
  }
  versions: Partial<Record<AppDataResourceName, number>>
}
export type AppDataResourceRequest = {
  resources: AppDataResourceName[]
  versions: Partial<Record<AppDataResourceName, number>>
  groupId: number | null
  includeMaterialPage?: boolean
  includeCatalog?: boolean
  includeDisplayFeedback?: boolean
  materialQuery?: MaterialQueryPayload
  historyQuery?: HistoryQueryPayload
}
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
export type MobileView = 'groups' | 'materials' | 'exam' | 'knowledge' | 'bazi' | 'competition' | RightTab
export type AccessState = 'checking' | 'locked' | 'unlocked'

export type ConfirmAction = {
  /** 可选数据摘要由业务端提供，确认面板只负责通用布局。 */
  metrics?: Array<{ label: string; value: number | string; detail?: string }>
  details?: Array<{ label: string; value: number | string }>
  notice?: string
  dialogClassName?: string
  eyebrow: string
  title: string
  description: string
  confirmText: string
  danger?: boolean
  onConfirm: () => Promise<boolean | void> | boolean | void
}

export function previewImagesFromAssets(assets: MaterialAsset[]): PreviewImage[] {
  return assets
    .map((asset) => ({
      asset,
      src: materialAssetImageSrc(asset, 'full'),
    }))
    .filter((item) => Boolean(item.src))
    .map(({ asset, src }) => ({
      src,
      thumbnailSrc: materialAssetImageSrc(asset, 'thumbnail') || src,
      fileName: asset.fileName,
      fileSize: asset.fileSize,
    }))
}

export function materialAssetImageSrc(asset: MaterialAsset | null | undefined, preferred: 'full' | 'thumbnail' = 'full') {
  if (!asset || typeof asset !== 'object') return ''
  try {
    const source =
      preferred === 'thumbnail'
        ? asset.thumbnailUrl || asset.url || asset.dataUrl
        : asset.url || asset.dataUrl || asset.thumbnailUrl
    return typeof source === 'string' ? backendResourceUrl(source, 'image') : ''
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
  includesMedia?: boolean
  assetBytes?: number
  warnings?: string[]
  defaultGroupName: string | null
  settings: AppSettings
  categories?: Array<{
    backupId?: string
    name: string
    parentBackupId?: string | null
    createdAt?: string | null
    updatedAt?: string | null
    sortOrder?: number
  }>
  groups: Array<{
    backupId?: string
    name: string
    categoryBackupId?: string | null
    categoryName?: string | null
    createdAt?: string | null
    updatedAt?: string | null
    sortOrder?: number
    archived?: boolean
    archivedAt?: string | null
    displayConfig?: MaterialGroupDisplayConfig
    fieldSchema?: MaterialFieldSchema
    items: Array<{
      backupId?: string
      itemType?: string
      title?: string | null
      value?: string
      enabled?: boolean
      weight?: number
      createdAt?: string | null
      updatedAt?: string | null
      contentHash?: string | null
      sourceMeta?: Record<string, unknown> | null
      sourceArtifacts?: MaterialSourceArtifact[]
      customFields?: Record<string, CustomFieldValue>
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
  personalKnowledge?: Array<{ kind: 'ai' | 'exam'; entries: Array<Record<string, unknown>> }>
  configTemplates?: Array<Record<string, unknown>>
  autoTagRules?: Array<Record<string, unknown>>
  tags?: Array<Record<string, unknown>>
  presets?: GenerationPreset[]
  smartViews?: Array<{
    backupId?: string
    name: string
    description?: string
    rule: Omit<SmartViewRule, 'groupIds'> & { groupBackupIds?: string[] }
    createdAt?: string | null
    updatedAt?: string | null
  }>
  memoryCards?: Array<Record<string, unknown>>
  memoryPlans?: Array<Record<string, unknown>>
  memoryReviews?: Array<Record<string, unknown>>
  memoryReviewLogs?: Array<Record<string, unknown>>
  learningSessions?: Array<Record<string, unknown>>
  competitionRuns?: Array<Record<string, unknown>>
  competitionCohorts?: Array<Record<string, unknown>>
  learningAttempts?: Array<Record<string, unknown>>
  actionCounters?: Array<Record<string, unknown>>
  timerSessions?: Array<Record<string, unknown>>
  timerPreferences?: { hapticsEnabled?: boolean; notificationsEnabled?: boolean; soundEnabled?: boolean }
  feedbackPreferences?: Record<string, unknown> | null
  feedbackEvents?: Array<Record<string, unknown>>
  materialRelationTypes?: MaterialRelationType[]
  materialRelations?: Array<{
    sourceItemBackupId: string
    targetItemBackupId: string
    typeKey: string
    context?: string
    metadata?: Record<string, unknown> | null
  }>
}

export const DEFAULT_DB_CONFIG: DbConfig = {
  driver: 'sqlite',
  path: 'server-data/random-token-studio.sqlite3',
  host: '',
  port: 0,
  user: '',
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
  { value: 'pity', label: '未中加权' },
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
  '梳理本周最重要、最需要推进的一件事',
  '从真实用户反馈中提取一个可验证的问题',
  '为新功能写出成功标准和失败边界',
  '把复杂流程缩短为三个清晰步骤',
  '复盘一次决策：证据、假设与结果分别是什么',
  '找出当前方案中最难恢复的数据操作',
  '设计一个不依赖特定客户名称的通用配置',
  '用一句话向新用户解释产品的核心价值',
  '列出上线前必须覆盖的移动端关键路径',
  '选择一个高频操作并减少一次不必要点击',
  '记录今天学到的概念，并用自己的话解释',
  '随机抽取一条素材，把它改写成可执行任务',
].join('\n')

export const DEFAULT_GENERATION_COUNT = 100
export const MAX_GENERATION_COUNT = 10000
// Keep user-provided weights bounded before they reach sorting and random selection paths.
const MAX_RANDOM_WEIGHT = 1_000_000
export const MAX_COMPLEX_MATERIAL_ITEMS = 2500
export const MAX_IMAGES_PER_MATERIAL = 2000
export const MAX_COMPLEX_BATCH_BYTES = 48 * 1024 * 1024
export const MEDIA_RESULT_PAGE_SIZE = 40
export const COMPACT_RESULT_PAGE_SIZE = 80
export const MATERIAL_DETAIL_CACHE_LIMIT = 80
export const MATERIAL_DETAIL_CACHE_MAX_BYTES = 32 * 1024 * 1024
export const MATERIAL_DETAIL_CACHE_MAX_ENTRY_BYTES = 8 * 1024 * 1024
export const DEFAULT_TEMPLATE = '{序号}. {内容}'
export const MEMORY_REVIEW_PAGE_SIZE = 80
export const IMPORT_CLEANUP_SCOPES: Record<ImportCleanupScope, { label: string; statuses: ImportSessionStatus[] }> = {
  finished: { label: '已结束', statuses: ['completed', 'cancelled', 'rolled_back'] },
  failed: { label: '失败任务', statuses: ['failed'] },
  all: { label: '全部非活动', statuses: ['completed', 'cancelled', 'failed', 'rolled_back'] },
}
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
  'details > summary:first-of-type',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function readLocalStorageItem(key: string) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeLocalStorageItem(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 存储不可用时保持内存流程继续，避免浏览器隐私策略导致功能中断。
  }
}

export function readStoredNumberSet(key: string) {
  if (typeof window === 'undefined') return new Set<number>()
  try {
    const values: unknown = JSON.parse(readLocalStorageItem(key) ?? '[]')
    if (!Array.isArray(values)) return new Set<number>()
    return new Set(values.map(Number).filter((value) => Number.isFinite(value)))
  } catch {
    return new Set<number>()
  }
}

export function writeStoredNumberSet(key: string, values: Set<number>) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(key, JSON.stringify([...values]))
}

export function readStoredBoolean(key: string, fallback: boolean) {
  if (typeof window === 'undefined') return fallback
  return readLocalStorageItem(key) === 'true' ? true : fallback
}

export function writeStoredBoolean(key: string, value: boolean) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(key, value ? 'true' : 'false')
}

export function readSmartSeparatorSettings(): SmartSeparatorSettings {
  if (typeof window === 'undefined') return normalizeSmartSeparatorSettings({})
  try {
    const raw: unknown = JSON.parse(readLocalStorageItem(SMART_SEPARATOR_SETTINGS_KEY) ?? '{}')
    return normalizeSmartSeparatorSettings(raw && typeof raw === 'object' && !Array.isArray(raw)
      ? raw
      : {})
  } catch {
    return normalizeSmartSeparatorSettings({})
  }
}

export function writeSmartSeparatorSettings(settings: SmartSeparatorSettings) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(SMART_SEPARATOR_SETTINGS_KEY, JSON.stringify(normalizeSmartSeparatorSettings(settings)))
}

export function createSmartSeparatorPreview(sourceText: string, settings: SmartSeparatorSettings): SmartSeparatorPreviewState {
  const normalized = normalizeSmartSeparatorSettings(settings)
  return {
    sourceText,
    settings: normalized,
    result: smartInsertSeparators(sourceText, normalized),
  }
}

export function normalizeSmartSeparatorSettings(source: unknown): SmartSeparatorSettings {
  const safeSource = source && typeof source === 'object' && !Array.isArray(source)
    ? source as Partial<SmartSeparatorSettings>
    : {}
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

export function smartSeparatorModeLabel(mode: SmartSeparatorMode) {
  if (mode === 'conservative') return '保守'
  if (mode === 'aggressive') return '激进'
  return '均衡'
}

export function smartSeparatorConfidenceLabel(confidence: SmartSeparatorResult['confidence']) {
  if (confidence === 'high') return '高'
  if (confidence === 'medium') return '中'
  return '低'
}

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

export function clampIntegerValue(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function appendStoredDisplayFeedback(payload: Record<string, unknown>) {
  if (typeof window === 'undefined') return
  try {
    const current: unknown = JSON.parse(readLocalStorageItem(DISPLAY_FEEDBACK_KEY) ?? '[]')
    const values = Array.isArray(current) ? current : []
    values.unshift(payload)
    writeLocalStorageItem(DISPLAY_FEEDBACK_KEY, JSON.stringify(values.slice(0, 200)))
  } catch {
    writeLocalStorageItem(DISPLAY_FEEDBACK_KEY, JSON.stringify([payload]))
  }
}

export function historyFavorite(entry: GenerationHistory, localFavorites: Set<number>) {
  return Boolean(entry.favorite) || localFavorites.has(entry.id)
}

export function moveArrayItem<T>(items: T[], fromIndex: number, toIndex: number) {
  if (toIndex < 0 || toIndex >= items.length || fromIndex === toIndex) return items
  const next = [...items]
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)
  return next
}

export function timeValue(value: string) {
  const timestamp = Date.parse(safeText(value).replace(' ', 'T'))
  return Number.isFinite(timestamp) ? timestamp : 0
}

export function uniqueTags(tags: string[]) {
  const sourceTags = Array.isArray(tags) ? tags : []
  return [...new Set(sourceTags.map(safeText).filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, 'zh-Hans-CN'),
  )
}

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

export function normalizeTagInput(value: string) {
  const tag = safeText(value).trim().replace(/^#+/, '').toLowerCase()
  return /^[A-Za-z0-9_\-\u4e00-\u9fa5]{1,32}$/.test(tag) ? tag : ''
}

export function materialTags(item: Pick<MaterialItem, 'title' | 'value' | 'tags'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'title' | 'value' | 'tags'>
  return uniqueTags([...(Array.isArray(source.tags) ? source.tags : []), ...taggedWords(source.title, source.value)])
}

export function quoteTags(item: Pick<QuoteItem, 'value' | 'tags'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<QuoteItem, 'value' | 'tags'>
  return uniqueTags([...(Array.isArray(source.tags) ? source.tags : []), ...taggedWords(source.value)])
}

export function matchesMaterialType(item: MaterialItem, filter: MaterialTypeFilter) {
  const source = item && typeof item === 'object' ? item : {} as MaterialItem
  if (filter === 'all') return true
  const value = safeText(source.value)
  if (filter === 'multiline') return source.itemType === 'text' && /\r|\n/.test(value)
  return source.itemType === filter
}

export function matchesWeight(weight: number, filter: MaterialWeightFilter) {
  const value = normalizedWeight(weight)
  if (filter === 'zero') return value === 0
  if (filter === 'positive') return value > 0
  if (filter === 'heavy') return value >= 2
  return true
}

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

export async function importedValuesFromBinary(imported: {
  fileName: string
  content: ArrayBuffer
  type: string
}) {
  if (/\.xlsx$/i.test(imported.fileName)) {
    const { readSheet } = await import('read-excel-file/browser')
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

  const content = decodeImportText(imported.content)
  return parseMaterialLines(normalizeImportedText(content, imported.fileName))
}

export function importCellValue(value: unknown) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return safeText(value).trim()
}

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

export function importRowStatusLabel(status: ImportPreviewRow['status']) {
  if (status === 'existing') return '已存在'
  if (status === 'duplicate') return '重复'
  return '新增'
}

export function importedTextValues(value: unknown): string[] {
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

export function randomId() {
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

export function resultPayloadFromSelections(
  selections: RandomSelection<MaterialItem>[],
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
        ...(Array.isArray(item.tags) ? { tags: [...item.tags] } : {}),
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
        ...(Array.isArray(item.tags) ? { tags: [...item.tags] } : {}),
        text: item.itemType === 'image' || item.itemType === 'gallery' ? '' : item.value,
        assetIds: assets.map((asset) => asset.id),
      },
    },
  }
}

export function materialDetailCacheKey(item: Pick<MaterialItem, 'id' | 'revision' | 'updatedAt' | 'assetCount' | 'contentHash'>) {
  // 轻量写入只回传修订号；同秒保存也不能复用写入前的收藏、备注或启停状态。
  return [item.id, item.revision ?? '', item.updatedAt, item.assetCount, item.contentHash ?? ''].join(':')
}

export type MaterialDetailCacheLimits = {
  maxEntries?: number
  maxBytes?: number
  maxEntryBytes?: number
}

// 中文注释：详情同时包含正文、附件 data URL 和无损来源，按浏览器实际字符串内存粗略计费，避免只限制条数时被少量超大素材占满内存。
export function materialDetailCacheByteSize(detail: MaterialDetail) {
  return cachedValueByteSize(detail, new WeakSet<object>())
}

export function rememberMaterialDetail(
  cache: Map<string, MaterialDetail>,
  key: string,
  detail: MaterialDetail,
  limits: MaterialDetailCacheLimits = {},
) {
  const maxEntries = normalizedCacheLimit(limits.maxEntries, MATERIAL_DETAIL_CACHE_LIMIT)
  const maxBytes = normalizedCacheLimit(limits.maxBytes, MATERIAL_DETAIL_CACHE_MAX_BYTES)
  const maxEntryBytes = normalizedCacheLimit(limits.maxEntryBytes, MATERIAL_DETAIL_CACHE_MAX_ENTRY_BYTES)
  cache.delete(key)
  const detailBytes = materialDetailCacheByteSize(detail)
  if (!maxEntries || !maxBytes || detailBytes > Math.min(maxEntryBytes, maxBytes)) return

  let totalBytes = detailBytes
  for (const cached of cache.values()) totalBytes += materialDetailCacheByteSize(cached)
  cache.set(key, detail)

  while (cache.size > maxEntries || totalBytes > maxBytes) {
    const oldestKey = cache.keys().next().value
    if (oldestKey === undefined) break
    const oldest = cache.get(oldestKey)
    cache.delete(oldestKey)
    if (oldest) totalBytes -= materialDetailCacheByteSize(oldest)
  }
}

function normalizedCacheLimit(value: number | undefined, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback
}

function cachedValueByteSize(value: unknown, seen: WeakSet<object>): number {
  if (value === null || value === undefined) return 0
  if (typeof value === 'string') return value.length * 2
  if (typeof value === 'number' || typeof value === 'boolean') return 8
  if (typeof value !== 'object' || seen.has(value)) return 0
  seen.add(value)

  if (Array.isArray(value)) {
    let total = 24
    for (const entry of value as unknown[]) total += cachedValueByteSize(entry, seen)
    return total
  }
  return 32 + Object.entries(value).reduce(
    (total, [field, fieldValue]) => total + field.length * 2 + cachedValueByteSize(fieldValue, seen),
    0,
  )
}

export function focusableElements(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((element) =>
      // :disabled 包含 fieldset 继承禁用（保留首个 legend 例外），隐藏子树不参与 Tab 循环。
      !element.matches(':disabled') &&
      !element.closest('[hidden], [inert], [aria-hidden="true"], details:not([open]) > :not(summary:first-of-type)') &&
      element.tabIndex >= 0 &&
      // fixed 控件的 offsetParent 可为空；实际布局盒与可见性才决定是否可聚焦。
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility === 'visible',
    )
}

export function normalizedWeight(value: unknown) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

export function materialRandomCandidates(items: MaterialItem[], groups?: Array<Pick<MaterialGroup, 'id' | 'fieldSchema'>>, filters?: { fieldId: string }[]): RandomCandidate<MaterialItem>[] {
  const sourceItems = Array.isArray(items) ? items.filter((item): item is MaterialItem => Boolean(item && typeof item === 'object')) : []
  // 大目录只规范化本批素材涉及的字段定义。
  const ids = new Set(sourceItems.map((item) => item.groupId))
  const required = filters && new Set(filters.map((filter) => filter.fieldId))
  const schemas = new Map((groups ?? []).filter((group) => ids.has(group.id)).map((group) => {
    const schema = normalizeMaterialFieldSchema(group.fieldSchema)
    return [group.id, { schema, formulas: schema.fields.filter((field) => field.type === 'formula' && (!required || required.has(field.id))) }] as const
  }))
  return sourceItems.map((item) => {
    const plan = schemas.get(item.groupId)
    const customFields = { ...(item.customFields ?? {}) }
    if (plan?.formulas.length) {
      const evaluate = createCustomFieldEvaluator(item, plan.schema)
      for (const field of plan.formulas) customFields[field.id] = evaluate(field)
    }
    return {
    id: item.id,
    groupId: item.groupId,
    value: safeText(item.value),
    weight: item.weight,
    enabled: item.enabled,
    uniqueKey: safeText(item.contentHash) || `${item.groupId}:id:${item.id}`,
    tags: materialTags(item),
    itemType: item.itemType,
    customFields,
    item,
  }})
}

/** 当前语录库若是空的，改到第一条有内容的库，避免顶栏一直停在空默认库。 */
export function preferredQuoteGroupId(
  current: number | null,
  groups: Array<{ id: number; itemCount?: number }>,
  catalogReady = true,
) {
  // 中文注释：目录尚未到达时不要清掉已选库，否则管理弹窗会画成「未选择」。
  if (!groups.length) return catalogReady ? null : current
  const currentGroup = groups.find((group) => group.id === current)
  if (currentGroup && (currentGroup.itemCount ?? 0) > 0) return currentGroup.id
  return groups.find((group) => (group.itemCount ?? 0) > 0)?.id ?? groups[0]?.id ?? null
}

const DEFERRED_APP_RESOURCE_PATCH_NAMES = ['history', 'memory', 'quotes', 'tags'] as const

export function settleDeferredResources<T extends { deferredResources?: AppDataResourceName[] }>(
  current: T,
  loaded: Partial<Record<AppDataResourceName, boolean>>,
) {
  const pending = current.deferredResources
  if (!pending?.length) return current
  const remaining = pending.filter((name) => !loaded[name])
  if (remaining.length === pending.length) return current
  return { ...current, deferredResources: remaining.length ? remaining : undefined }
}

/** 把冷启动后补齐的资源写进快照，只清掉真正到达的延迟项。 */
export function applyDeferredAppResourcePatches<T extends { deferredResources?: AppDataResourceName[] }>(
  current: T | null | undefined,
  patches: Partial<Record<(typeof DEFERRED_APP_RESOURCE_PATCH_NAMES)[number], object | undefined>>,
) {
  const pending = current?.deferredResources
  if (!current || !pending?.length) return current
  const loaded: Partial<Record<AppDataResourceName, boolean>> = {}
  let next = current
  for (const name of DEFERRED_APP_RESOURCE_PATCH_NAMES) {
    const patch = patches[name]
    if (!patch || !pending.includes(name)) continue
    next = { ...next, ...patch }
    loaded[name] = true
  }
  return settleDeferredResources(next, loaded)
}

/** 添加框只保留未保存草稿，切库或草稿已写入后清空，不再灌入整库旧文。 */
export function nextMaterialComposerDraft(current: string, snapshot: string, groupChanged: boolean) {
  const draft = typeof current === 'string' ? current : ''
  if (!groupChanged && draft !== SAMPLE_TEXT && draft !== snapshot) return draft
  return ''
}

export function materialsTextForGroup(items: MaterialItem[], groupId: number | null) {
  if (groupId === null) return ''
  const sourceItems = Array.isArray(items) ? items.filter((item): item is MaterialItem => Boolean(item && typeof item === 'object')) : []
  return sourceItems
    .filter((item) => item.groupId === groupId && item.itemType === 'text')
    .slice()
    .reverse()
    .map((item) => safeText(item.value))
    .join('\n')
}

export function materialTypeLabel(item: Pick<MaterialItem, 'itemType' | 'value'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'itemType' | 'value'>
  if (source.itemType === 'image') return '单图素材'
  if (source.itemType === 'gallery') return '多图素材'
  if (source.itemType === 'mixed') return '图文素材'
  return safeText(source.value).includes('\n') ? '多行文本' : '文本'
}

export function isComplexMaterial(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'itemType' | 'title' | 'value'>
  return source.itemType !== 'text' || Boolean(safeText(source.title)) || /\r|\n/.test(safeText(source.value))
}

export function materialListPreview(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'itemType' | 'title' | 'value'>
  const value = safeText(source.value).trim()
  if (value) return value
  return safeText(source.title).trim() || materialTypeLabel(source)
}

/** 与 history-helpers 列表预览 SUBSTRING 500 对齐；超过时服务端会再拼 '...'。 */
export const HISTORY_LIST_PREVIEW_MAX_CHARS = 500

export function formattedMarkdownPreview(source: string, maxChars = 12000) {
  const text = normalizeNestedMarkdownFences(safeText(source)).replace(/\r\n?/g, '\n').trim()
  const limit = Number.isFinite(maxChars) ? Math.max(64, Math.floor(maxChars)) : 12000
  if (!text) return ''

  const lines = text.split('\n')
  let offset = 0
  let safeEnd = 0
  let openingFence = ''
  let completedFences = 0
  let truncated = false

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineEnd = offset + line.length + (index < lines.length - 1 ? 1 : 0)
    if (lineEnd > limit) {
      truncated = true
      break
    }

    const fenceMatch = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fenceMatch) {
      const fence = fenceMatch[1]
      const suffix = fenceMatch[2].trim()
      const closesCurrentFence = Boolean(
        openingFence &&
        !suffix &&
        fence[0] === openingFence[0] &&
        fence.length >= openingFence.length,
      )
      if (closesCurrentFence) {
        openingFence = ''
        completedFences += 1
      } else if (!openingFence) {
        if (completedFences >= 1) {
          truncated = true
          break
        }
        openingFence = fence
      }
    }

    offset = lineEnd
    if (!openingFence) safeEnd = offset
  }

  if (openingFence) truncated = true
  if (!truncated) return text

  // 列表只展示完整 Markdown 块；宁可少显示一段，也不截断围栏导致代码或 Mermaid 再次乱码。
  if (safeEnd) return `${text.slice(0, safeEnd).trimEnd()}\n\n…`
  const preview = openingFence ? '' : text.slice(0, limit).trimEnd()
  return preview ? `${preview}\n\n…` : '> 内容较长，点击查看完整内容。'
}

export function materialListFormattedPreview(
  item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>,
  maxChars = 12000,
) {
  return formattedMarkdownPreview(materialListPreview(item), maxChars) || materialTypeLabel(item)
}

export function historyListFormattedPreview(
  preview: string,
  resultLength = 0,
  maxChars = HISTORY_LIST_PREVIEW_MAX_CHARS,
) {
  const raw = safeText(preview)
  const truncatedByServer = resultLength > HISTORY_LIST_PREVIEW_MAX_CHARS && (raw.endsWith('...') || raw.endsWith('…'))
  const source = truncatedByServer ? raw.replace(/(?:\.\.\.|…)$/, '') : raw
  return formattedMarkdownPreview(source, maxChars) || '> 内容较长，点击查看完整内容。'
}

const LIST_PREVIEW_RICH_MARKDOWN = /(?:^|\n)\s{0,3}(?:#{1,6}\s+\S|>\s+\S|(?:[-*+]|\d+[.)])\s+\S|(?:-{3,}|\*{3,}|_{3,})\s*(?:\n|$)|`{3,}|~{3,})|(?:\*\*|__|~~)[^\n]+?(?:\*\*|__|~~)|!?\[(?:[^\]]{0,160})\]\(|<(?:audio|details|img|mark|sub|summary|sup|table|video)\b|(?:^|\n)\s*\|.+\|\s*\n\s*\|?\s*:?-{3,}/i

/** 纯文本列表预览不必挂懒加载 Markdown，避免短句一直停在「正在整理预览…」。 */
export function previewNeedsRichMarkdown(source: string) {
  return LIST_PREVIEW_RICH_MARKDOWN.test(safeText(source))
}

export function materialListTooltip(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  const source = item && typeof item === 'object' ? item : {} as Pick<MaterialItem, 'itemType' | 'title' | 'value'>
  return [safeText(source.title).trim(), safeText(source.value).trim()].filter(Boolean).join('\n\n') || materialTypeLabel(source)
}

export function materialValuePreview(value: string) {
  return (
    safeText(value)
      .split(/\r\n|\r|\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? '未命名素材'
  )
}

export function complexDraftTitle(draft: ComplexMaterialDraft) {
  const source = draft && typeof draft === 'object' ? draft : {} as ComplexMaterialDraft
  const images = Array.isArray(source.images) ? source.images : []
  if (safeText(source.text)) return materialValuePreview(source.text).slice(0, 80)
  if (images.length === 1) return safeText(images[0]?.name) || '未命名素材'
  if (images.length > 1) return `图片组 ${images.length} 张`
  return '未命名素材'
}

export function complexDraftTooltip(draft: ComplexMaterialDraft) {
  const source = draft && typeof draft === 'object' ? draft : {} as ComplexMaterialDraft
  const images = Array.isArray(source.images) ? source.images : []
  return [
    safeText(source.title).trim(),
    safeText(source.text).trim(),
    ...images.map((image) => safeText(image?.name)),
  ].filter(Boolean).join('\n\n')
}

export function formatFileSize(bytes: number) {
  const value = Math.max(0, safeNumber(bytes) ?? 0)
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

export function formatTextStats(text: string) {
  const sourceText = safeText(text)
  const normalized = sourceText.replace(/\r\n|\r/g, '\n')
  const lineCount = normalized ? normalized.split('\n').length : 0
  return `${lineCount} 行 / ${sourceText.length} 字符`
}

export function imageFileExtension(mimeType: string) {
  const type = safeText(mimeType)
  if (type === 'image/jpeg') return '.jpg'
  if (type === 'image/png') return '.png'
  if (type === 'image/webp') return '.webp'
  if (type === 'image/gif') return '.gif'
  return '.png'
}

export function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error(`无法读取图片：${file.name}`))
    }
    reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`))
    reader.readAsDataURL(file)
  })
}

export function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('无法读取优化后的图片'))
    }
    reader.onerror = () => reject(new Error('无法读取优化后的图片'))
    reader.readAsDataURL(blob)
  })
}

export function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number) {
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

export function replaceImageExtension(fileName: string, mimeType: string) {
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp'
  const baseName = fileName.replace(/\.[^.]+$/, '')
  return `${baseName || 'image'}.${extension}`
}

export async function loadImageElement(file: File) {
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

async function imageThumbnailBlob(file: File) {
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
      thumbnailBlob: blob,
    }
  } catch {
    return null
  }
}

export function canvasHasTransparency(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] < 255) return true
  }
  return false
}

export async function optimizeImageWithWorker(file: File) {
  try {
    const response = await runImportImageWorker({
      type: 'optimizeImage',
      file,
      maxDimension: IMAGE_OPTIMIZE_MAX_DIMENSION,
      minBytes: IMAGE_OPTIMIZE_MIN_BYTES,
      quality: IMAGE_OPTIMIZE_QUALITY,
    }, 45_000)
    if (!response || response.type !== 'optimizedImage' || !(response.blob instanceof Blob)) {
      throw new Error('图片压缩返回异常')
    }
    const result = {
      blob: response.blob,
      fileName: typeof response.fileName === 'string' ? response.fileName : file.name,
      mimeType: typeof response.mimeType === 'string' ? response.mimeType : response.blob.type,
    }
    return {
      fileName: result.fileName,
      mimeType: result.mimeType,
      blob: result.blob,
    }
  } catch {
    return null
  }
}

export type BinaryImageUpload = {
  fileName: string
  mimeType: string
  blob: Blob
  thumbnailMimeType?: string
  thumbnailBlob?: Blob
}

export async function optimizedImageBinaryUpload(file: File, options: { preserveOriginal?: boolean } = {}): Promise<BinaryImageUpload> {
  const thumbnail = await imageThumbnailBlob(file)
  if (options.preserveOriginal || file.type === 'image/gif' || file.size < IMAGE_OPTIMIZE_MIN_BYTES) {
    return {
      fileName: file.name,
      mimeType: file.type,
      blob: file,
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
        blob: file,
        ...(thumbnail ?? {}),
      }
    }

    const mimeType = optimizedBlob.type || targetMimeType
    return {
      fileName: replaceImageExtension(file.name, mimeType),
      mimeType,
      blob: optimizedBlob,
      ...(thumbnail ?? {}),
    }
  } catch {
    return {
      fileName: file.name,
      mimeType: file.type,
      blob: file,
      ...(thumbnail ?? {}),
    }
  }
}

export async function imageThumbnailUpload(file: File) {
  const thumbnail = await imageThumbnailBlob(file)
  return thumbnail
    ? {
        thumbnailMimeType: thumbnail.thumbnailMimeType,
        thumbnailDataBase64: await blobToDataUrl(thumbnail.thumbnailBlob),
      }
    : null
}

export async function optimizedImageUpload(file: File, options?: { preserveOriginal?: boolean }): Promise<ComplexMaterialPayload['images'][number]> {
  const image = await optimizedImageBinaryUpload(file, options)
  return {
    fileName: image.fileName,
    mimeType: image.mimeType,
    dataBase64: await blobToDataUrl(image.blob),
    ...(image.thumbnailBlob
      ? {
          thumbnailMimeType: image.thumbnailMimeType,
          thumbnailDataBase64: await blobToDataUrl(image.thumbnailBlob),
        }
      : {}),
  }
}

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

export async function materialImagePayloads(
  files: File[],
  onProgress?: (done: number, total: number, label: string) => void,
  isCancelled?: () => boolean,
): Promise<ComplexMaterialPayload['images']> {
  const images: ComplexMaterialPayload['images'] = []
  for (const [index, file] of files.entries()) {
    if (isCancelled?.()) break
    images.push(await optimizedImageUpload(file, { preserveOriginal: true }))
    onProgress?.(index + 1, files.length, file.name)
    if ((index + 1) % 4 === 0) await yieldToMainThread()
  }
  return images
}

export function complexDraftBatches<T extends Pick<ComplexMaterialDraft, 'text' | 'images'>>(drafts: T[]) {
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

export function estimateComplexDrafts(drafts: ComplexSaveDraft[]) {
  const imageBytes = drafts.reduce(
    (sum, draft) => sum + draft.images.reduce((total, file) => total + file.size, 0),
    0,
  )
  const textBytes = drafts.reduce((sum, draft) => sum + draft.text.length * 4 + draft.title.length * 2
    + (draft.sourceArtifact ? JSON.stringify(draft.sourceArtifact).length * 2 : 0), 0)
  return {
    imageBytes,
    requestBytes: Math.round(imageBytes * 1.35 + textBytes),
  }
}

export type ImportCapacityChecker = (estimatedBytes: number) => Promise<ImportCapacityResult>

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

export function importSourceName(drafts: ComplexSaveDraft[]) {
  const source = drafts.find((draft) => draft.sourceLabel)?.sourceLabel
  if (source) return source.split(' · ')[0].trim() || '文档导入'
  if (drafts.some((draft) => draft.images.length)) return '图片文档导入'
  return '文本导入'
}

export function importClientItemId(index: number) {
  return `item-${String(index + 1).padStart(5, '0')}`
}

export async function enrichImportItemsWithWorker<T extends Record<string, unknown>>(drafts: ComplexSaveDraft[], items: T[]) {
  if (!globalThis.crypto?.subtle) return items
  try {
    const imageCount = drafts.reduce((sum, draft) => sum + draft.images.length, 0)
    const response = await runImportImageWorker({
      type: 'analyzeDrafts',
      drafts: drafts.map((draft) => ({ text: draft.text, images: draft.images })),
    }, Math.max(30_000, imageCount * 3_000))
    if (!response || response.type !== 'analyzedDrafts' || !Array.isArray(response.items)) return items
    const result = response.items as Array<{ contentHash: string; originalSize: number }>
    return items.map((item, index) => ({
      ...item,
      contentHash: result[index]?.contentHash ?? item.contentHash,
      originalSize: result[index]?.originalSize ?? item.originalSize,
    }))
  } catch {
    return items
  }
}

export function parseMaterialLines(rawText: string) {
  return safeText(rawText)
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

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

export function formatValuePreview(values: string[], limit = 8) {
  const sourceValues = Array.isArray(values) ? values.map(safeText).filter(Boolean) : []
  const safeLimit = Math.max(1, Math.floor(safeNumber(limit) ?? 8))
  const preview = sourceValues.slice(0, safeLimit).join('、')
  if (sourceValues.length <= safeLimit) return preview
  return `${preview} 等 ${sourceValues.length} 条`
}

export function historySourceName(entry: GenerationHistory) {
  const source = entry && typeof entry === 'object' ? entry : {} as GenerationHistory
  return safeText(source.sourceLabel) || safeText(source.groupName) || '未知来源'
}

/** 卡片标题用生成范围，不用带时间戳的结果文件名。 */
export function historyCardTitle(entry: Pick<GenerationHistory, 'sourceLabel' | 'groupName' | 'countRequested' | 'resultName'>) {
  const source = historySourceName(entry as GenerationHistory)
  const count = Math.max(0, Math.floor(Number(entry?.countRequested) || 0))
  if (source !== '未知来源') return count > 0 ? `${source} · ${count} 条` : source
  return safeText(entry?.resultName).trim() || '未命名来源'
}

export function memorySourceName(review: MemoryReview) {
  const source = review && typeof review === 'object' ? review : {} as MemoryReview
  return safeText(source.front) || safeText(source.sourceLabel) || safeText(source.groupName) || '未知来源'
}

export function memoryRatingLabel(rating: MemoryRating) {
  return {
    again: '忘记',
    hard: '困难',
    good: '记得',
    easy: '熟练',
  }[rating]
}

export function nextMemoryNotifyDateTime(notifyTime = '19:00') {
  const [hour, minute] = /^\d{2}:\d{2}$/.test(notifyTime)
    ? notifyTime.split(':').map(Number)
    : [19, 0]
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(hour, minute, 0, 0)
  const pad = (value: number) => value.toString().padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:00`
}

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
    return document.execCommand('copy')
  } finally {
    document.body.removeChild(textarea)
  }
}

export function dateStamp() {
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

export function errorMessage(error: unknown) {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : ''
  if (/登录已过期|请先输入手机访问密码/.test(message)) return '登录已过期，请重新输入访问密码'
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|Access denied|ER_ACCESS_DENIED_ERROR|connect/i.test(message)) {
    return '素材库暂时无法连接，请稍后重试或在系统设置检查连接'
  }
  if (/请求内容过大|too large|payload/i.test(message)) {
    return '文件或备份过大，请分批处理或先清理图片后重试'
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    return '无法连接服务器，请检查网络后重试'
  }
  return message || '操作失败'
}