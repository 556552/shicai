import { useMemo } from 'react'
import type { ReliableInput, ReliableSession, ReliableSessionSummary, ReliableDraw, ReliableDrawSummary, ReliablePage, ReliablePageQuery } from './reliableRandomClient'
import type { PersonalKnowledgeKind, PersonalKnowledgeResponse } from './personalKnowledgeTypes'
import type { CompetitionInput } from '../../shared/competition.mjs'
import type { CompetitionTrendPage, CompetitionTrendQuery } from '../../shared/competitionTrend.mjs'
import type { AdvanceCompetitionRoundPayload, CompareCompetitionRunPayload, CompetitionCohortState, CompetitionRun, CompetitionRunPage, CompetitionRunQuery } from './competitionBackend'
import { CLIPBOARD_WRITE_PROTOCOL_VERSION } from '../../shared/clipboardCommandSchemas.mjs'
import type { ClipboardState, ClipboardStateResponse } from './clipboardTypes'
import type { ClipboardCollectorDevice, ClipboardCollectorPairing } from './clipboardCollectorTypes'
import { callBackend, stageImportItemAssetBinary, stageImportItemAssetsBinary, type BackendRequestOptions, type BinaryImportAssetRequest } from '../backend'
import { settingsSaveAppData } from '../responseContracts'
import { loadRandomItemStats } from './randomStatsBackend'
import type { ExtendedOutputFormat } from '../random'
import type { RandomCandidate, RandomItemStats, RandomPreviousState, RandomSelectionResult, RandomSelectionRule } from '../randomEngine'
import type { MaterialGroupDisplayConfig } from '../displayEngine'
import type { MaterialAsset, ResultPayloadMeta } from '../resultTypes'
import type { BackgroundAsset, BackgroundAssetPage, BackgroundAssetPatch, BackgroundQueryPayload } from './backgrounds'
import type {
  AccessStatus,
  AccessVerification,
  AppData,
  AppDataResourceRequest,
  AppDataResourceResponse,
  AppSettings,
  BackupData,
  ComplexMaterialPayload,
  ConnectionStatus,
  DataDiagnostics,
  DiagnosticBundleExport,
  DbConfig,
  GenerationHistory,
  GenerationRuleSnapshot,
  HistoryQueryPayload,
  HistoryResultDetail,
  ImportCapacityResult,
  ImportResult,
  ImportSessionStatus,
  ImportTaskSession,
  InvalidationMutationResult,
  MaterialDetail,
  MaterialItemMetaPatch,
  MaterialItem,
  MaterialQueryPayload,
  MaterialVersionEntry,
  ManagedBackupPreview,
  ManagedBackupSummary,
  MediaConsistencyReport,
  MemoryCardCandidate,
  MemoryCardDetail,
  MemoryCardDraft,
  MemoryRating,
  MemoryReview,
  MutationResult,
  ObjectVersionEntry,
  OperationJournalEntry,
  PagedResult,
  QuoteClickResult,
  QuoteExportFormat,
  QuoteGroupExport,
  QuoteItem,
  QuotePage,
  QuotePageQuery,
  QuoteWriteItem,
  RandomStatsMutationResult,
  RandomStatsRow,
  RecycleEntry,
  SaveGenerationHistoryResult,
} from './appSupport'
import { randomId } from './appSupport'
import type { SourceArtifactDraft } from '../sourceArtifact'
import type { GenerationSourceScope } from './generationSource'
import type { MaterialNodeDrawRequest, MaterialNodeDrawResult } from './materialHierarchyTypes'
import type { ArchivedMaterialGroupsPage, ArchivedMaterialGroupsQuery } from './materialArchiveTypes'
import type { RecycleBinPage, RecycleBinQuery } from './recycleBinTypes'
import type { QuoteSpotlightMode, QuoteSpotlightPreference } from './quoteSpotlightPreferences'
import type { AutoTagRule, AutoTagRuleDraft, TagCenterEntry, TagCenterQuery, TagCenterResult } from './tagCenterTypes'
import type {
  GlobalSearchMode,
  GlobalSearchResponse,
  SearchIndexOverview,
  SearchIndexRebuildResult,
} from './globalSearchTypes'
import type { ConfigTemplate, ConfigTemplateMutationResult, ConfigTemplateType } from './configTemplateTypes'
import type { AccessAuditState, AccessModeMutationResult, AccessSessionMutationResult, AccessSessionRevokeMode } from './accessAuditTypes'
import type { SyncConflictServerSnapshot } from './syncConflict'
import type {
  IssueApiTokenResult,
  OpenCapabilitiesState,
  OpenCapabilitySettings,
  OpenWebhookTestResult,
} from './openCapabilitiesTypes'
import type { AnalyticsReport, ProductAnalyticsSettings } from './analyticsTypes'
import type { AutomationState, AutomationTaskKind, AutomationTaskPatch } from './automationTypes'
import type { WebPushConfig, WebPushSubscriptionPayload } from './memoryTypes'
import type { SmartView, SmartViewDraft, SmartViewPreview, SmartViewRule } from './smartViews'
import type { CustomFieldValue, MaterialFieldSchema } from '../customFields'
import type {
  PreparedReleaseUpdate,
  ReleaseCenterState,
  ReleasePolicy,
  ReleasePreflightResult,
} from './releaseCenterTypes'
import type {
  ReadingAnnotation,
  ReadingAnnotationDraft,
  ReadingInsightsResult,
  ReadingState,
  ReadingStatus,
  ReadingWorkspace,
} from './reading'
import type {
  AdvanceLearningSessionPayload,
  LearningOverview,
  LearningSession,
  LearningSourceReference,
  StartLearningSessionPayload,
} from './learningTypes'
import type { FetchedWebDocument } from '../documentReaders'
import type { CodeRepositorySnapshotRequest, CodeRepositorySnapshotResult } from '../codeRepositoryImport'
import type {
  GraphProjectionStatus,
  MaterialGraph,
  MaterialGraphNode,
  MaterialRelation,
  MaterialRelationSuggestions,
  MaterialRelationHealth,
  MaterialRelationHealthQuery,
  MaterialRelationLearningPlan,
  MaterialRelationPath,
  MaterialRelationSummary,
  MaterialRelationType,
  SaveMaterialRelationPayload,
} from './materialRelations'
import type { FeedbackEvent, FeedbackSettings, FeedbackState } from './feedbackSystem'
import type { WorkflowInstallPayload, WorkflowInstallResult, WorkflowLauncherMode, WorkflowLauncherState } from './workflowTypes'
import type { TimerCompletionPolicy, TimerMode, TimerModeFilter, TimerPreferences, TimerRecordPage, TimerState } from './timerTypes'
import type { ActionCounterState } from './actionCounterTypes'
import type {
  LocalAutomationDevice,
  LocalAutomationPairingDraft,
  LocalAutomationPairingResult,
  LocalAutomationPlan,
  LocalAutomationPlanRequest,
  LocalAutomationRecipe,
  LocalAutomationRecipeDraft,
  LocalAutomationRun,
  LocalAutomationState,
} from './localAutomationTypes'

/** 个人知识沿用统一认证与请求作用域；存储模块仅在知识页按需加载。 */
export function loadPersonalKnowledge(kind: PersonalKnowledgeKind, options?: BackendRequestOptions) {
  return callBackend<PersonalKnowledgeResponse>('load_personal_knowledge', { kind }, options)
}

export function savePersonalKnowledge(kind: PersonalKnowledgeKind, expectedRevision: string, entries: readonly unknown[], options?: BackendRequestOptions) {
  return callBackend<PersonalKnowledgeResponse>('save_personal_knowledge', { kind, expectedRevision, entries }, options)
}

export type AutomationStateResponse = AutomationState & { initialized: boolean }

export function useWorkflowBackend() {
  return useMemo(() => ({
    loadState: () => callBackend<WorkflowLauncherState>('load_workflow_launcher_state'),
    install: (payload: WorkflowInstallPayload) => callBackend<WorkflowInstallResult>('install_workflow', payload),
    dismiss: (action: 'dismiss' | 'complete' | 'reset', mode: WorkflowLauncherMode = 'first-run') =>
      callBackend<{ message: string }>('dismiss_workflow_launcher', { action, mode, onboardingVersion: 1 }),
    undo: (instanceId: number, reason = '') =>
      callBackend<{ groupRemoved: boolean; message: string }>('undo_workflow_install', { instanceId, reason }),
  }), [])
}

type ReleaseClientIdentity = {
  clientVersion: string
  clientPlatform: string
}

// 中文注释：更新中心所有入口共用客户端身份，服务端据此统一返回云端兼容判定。
export function useReleaseBackend() {
  return useMemo(() => ({
    load: (client: ReleaseClientIdentity) =>
      callBackend<ReleaseCenterState>('load_release_center', client),
    check: (client: ReleaseClientIdentity) =>
      callBackend<ReleaseCenterState>('check_for_updates', client),
    savePolicy: (policy: ReleasePolicy, client: ReleaseClientIdentity) =>
      callBackend<ReleaseCenterState>('save_release_policy', { policy, ...client }),
    preflight: (client: ReleaseClientIdentity) =>
      callBackend<ReleasePreflightResult>('run_release_preflight', client),
    prepare: (client: ReleaseClientIdentity) =>
      callBackend<PreparedReleaseUpdate>('prepare_release_update', client),
  }), [])
}

export type ProductAnalyticsEvent =
  | 'client_error'
  | 'generation_copied'
  | 'generation_reviewed'
  | 'generation_shared'
  | 'import_closed'
  | 'import_opened'
  | 'import_stage'
  | 'scene_template_applied'
  | 'workflow_installed'
  | 'workflow_launcher_opened'
  | 'workflow_undo'

export type ProductAnalyticsEventContext = {
  correlationId?: string | number | null
  errorKind?: string
  featureKey?: string
  outcome?: 'abandoned' | 'completed' | 'copied_fallback' | 'error' | 'ok' | 'shared'
  step?: 'opened' | 'reading' | 'parsing' | 'preview' | 'saving' | 'queued' | 'completed'
}

/** 产品行为仅提交枚举值和随机关联编号，不携带素材正文、文件名、URL 或错误消息。 */
export function trackProductEvent(event: ProductAnalyticsEvent, context: ProductAnalyticsEventContext = {}) {
  void callBackend('record_product_event', {
    event,
    context: {
      ...context,
      correlationId: context.correlationId == null ? '' : String(context.correlationId),
    },
  }).catch(() => undefined)
}

// 中文注释：自动化中心不是 React 数据源，保留稳定对象供领域 hook 完成初始化迁移、配置更新和手动入队。
export const automationBackend = {
  loadState: () =>
    callBackend<AutomationStateResponse>('load_automation_state'),
  initializeState: (state: AutomationState) =>
    callBackend<AutomationStateResponse>('save_automation_state', { state }),
  updateTask: (kind: AutomationTaskKind, patch: AutomationTaskPatch) =>
    callBackend<AutomationStateResponse>('update_automation_task', { kind, patch }),
  runTask: (kind: AutomationTaskKind) =>
    callBackend<{ message: string; state: AutomationStateResponse }>('run_automation_task', { kind }),
}

// 中文注释：本机自动化中心与 automationBackend 同构——不是 React 数据源，保留稳定对象供领域 hook 调用。
// 这一层的职责是把 hook 侧的位置参数映射成服务端命令的 payload 字段名：
// 服务端读的是 deviceId / planId / runId，而 hook 传的是实体自身的 id，两边不能直接对接。
// 字段名与类型以 shared/localAutomationCommandSchemas.mjs 为准（deviceId 是不透明字符串，其余是正整数）。
export const localAutomationBackend = {
  loadState: () =>
    callBackend<LocalAutomationState>('load_local_automation_state'),
  createRecipe: (recipe: LocalAutomationRecipeDraft) =>
    callBackend<{ recipe: LocalAutomationRecipe }>('create_local_automation_recipe', recipe),
  updateRecipe: (id: number, recipe: LocalAutomationRecipeDraft & { expectedRevision?: number }) =>
    callBackend<{ recipe: LocalAutomationRecipe; cancelledPlanCount: number }>(
      'update_local_automation_recipe',
      { ...recipe, id },
    ),
  deleteRecipe: (id: number) =>
    callBackend<{ deleted: boolean; id: number; cancelledPlanCount: number }>(
      'delete_local_automation_recipe',
      { id },
    ),
  createPairing: (pairing: LocalAutomationPairingDraft) =>
    callBackend<LocalAutomationPairingResult>('create_local_automation_pairing', pairing),
  createPlan: (request: LocalAutomationPlanRequest) =>
    callBackend<{ plan: LocalAutomationPlan }>('create_local_automation_plan', request),
  approvePlan: (planId: number) =>
    callBackend<{ plan: LocalAutomationPlan; run: LocalAutomationRun; reused?: boolean }>(
      'approve_local_automation_plan',
      { planId },
    ),
  cancelRun: (runId: number) =>
    callBackend<{ run: LocalAutomationRun; changed: boolean }>('cancel_local_automation_run', { runId }),
  revokeDevice: (deviceId: string) =>
    callBackend<{ device: LocalAutomationDevice; revoked: boolean }>(
      'revoke_local_automation_device',
      { deviceId },
    ),
}

export type OperationJournalQuery = {
  limit?: number
  from?: string
  to?: string
  actorQuery?: string
  targetType?: string
  action?: string
  status?: string
  reversible?: boolean
}

type ImportSessionUpdatePayload = Partial<Pick<
  ImportTaskSession,
  'status' | 'preparedCount' | 'uploadedCount' | 'savedCount' | 'skippedCount' | 'failedCount' | 'checkpoint' | 'errorMessage'
>>

type ImportItemDraftPayload = {
  clientItemId: string
  targetGroupId: number
  status: string
  itemType: string
  title: string
  text: string
  textPreview: string
  tags: string[]
  sourceMeta: Record<string, unknown>
  sourceArtifact?: SourceArtifactDraft
  originalSize: number
  compressedSize: number
  sortOrder: number
}

type ImportAssetStagePayload = {
  sessionId: number
  clientItemId: string
  assetIndex: number
  fileName: string
  mimeType: string
  dataBase64: string
  thumbnailMimeType?: string
  thumbnailDataBase64?: string
}

type CreateImportSessionPayload = {
  sessionKey: string
  targetGroupId: number
  status: ImportSessionStatus
  sourceType: string
  sourceFileName: string
  sourceFileSize: number
  config: Record<string, unknown>
  targetPolicy: Record<string, unknown>
  totalCount: number
  estimatedBytes: number
  checkpoint: Record<string, unknown>
}

type DisplayObservationPayload = {
  eventType: 'copy' | 'feedback' | 'expand' | 'low_quality'
  itemKey: string
  kind: string
  preferredMode: string
  layoutHint: string
  qualityScore: number
  riskFlags: string[]
  rules: unknown[]
  diagnostics: unknown
  createdAt: string
}

export type SaveHistoryPayload = {
  groupId: number | null
  sourceLabel: string | null
  resultName?: string | null
  resultSet?: boolean
  favorite?: boolean
  countRequested: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  includeIndex: boolean
  result: string
  resultItemIds: number[]
  resultMeta: ResultPayloadMeta
  ruleSnapshot: GenerationRuleSnapshot
}

export type CompactRandomSelectionResult = Pick<
  RandomSelectionResult<unknown>,
  'itemIds' | 'meta' | 'diagnostics'
>

type MemoryExportResult = {
  fileName: string
  mimeType: string
  content: string
}

export function useAccessBackend() {
  return useMemo(() => ({
    loadAccessStatus: () => callBackend<AccessStatus>('access_status'),
    verifyAccess: (password: string) =>
      callBackend<AccessVerification>('verify_access', { password }),
    loadAccessAudit: () =>
      callBackend<AccessAuditState>('load_access_audit'),
    revokeAccessSessions: (mode: AccessSessionRevokeMode, sessionId?: string) =>
      callBackend<AccessSessionMutationResult>('revoke_access_sessions', { mode, sessionId }),
    saveAccessMode: (readOnly: boolean) =>
      callBackend<AccessModeMutationResult>('save_access_mode', { readOnly }),
  }), [])
}

// 中文注释：开放能力命令仅服务浏览器 HTTP 场景，前端统一从这里签发 token 和保存 Webhook。
export function useOpenCapabilitiesBackend() {
  return useMemo(() => ({
    issueApiToken: () =>
      callBackend<IssueApiTokenResult>('issue_api_token'),
    loadOpenCapabilities: () =>
      callBackend<OpenCapabilitiesState>('load_open_capabilities'),
    saveOpenCapabilities: (settings: OpenCapabilitySettings) =>
      callBackend<OpenCapabilitiesState & { message: string }>('save_open_capabilities', { settings }),
    testOpenWebhook: (settings: OpenCapabilitySettings) =>
      callBackend<OpenWebhookTestResult>('test_open_webhook', { settings }),
  }), [])
}

// 中文注释：统计报表属于浏览器服务聚合命令，前端只传时间范围。
export function useAnalyticsBackend() {
  return useMemo(() => ({
    clearProductAnalytics: () =>
      callBackend<{ cleared: number; message: string }>('clear_product_analytics'),
    loadAnalyticsReport: (days = 90) =>
      callBackend<AnalyticsReport>('load_analytics_report', { days }),
    saveProductAnalyticsSettings: (settings: Pick<ProductAnalyticsSettings, 'anonymous' | 'enabled' | 'retentionDays'>) =>
      callBackend<{ settings: ProductAnalyticsSettings; message: string }>('save_product_analytics_settings', { settings }),
  }), [])
}

// 全量保存与偏好补丁共用请求入口，补丁由服务端事务内合并。
async function saveAppSettingsBackend(settings: Partial<AppSettings>, partial = false) {
  return settingsSaveAppData(await callBackend('save_app_settings', { settings, ...(partial ? { partial: true } : {}), requestId: randomId() }))
}

export function useAppBackend() {
  return useMemo(() => ({
    initializeDatabase: (config: DbConfig) =>
      callBackend<AppData>('initialize_database', { config }),
    loadAppData: (groupId: number | null, deferResources = false, options?: BackendRequestOptions) =>
      callBackend<AppData>('load_app_data', { groupId, memorySummary: true, ...(deferResources ? { deferResources: true } : {}) }, options),
    loadAppResources: (request: AppDataResourceRequest, options?: BackendRequestOptions) =>
      callBackend<AppDataResourceResponse>('load_app_resources', { ...request, memorySummary: true }, options),
    globalSearch: (query: string, limit = 8, mode: GlobalSearchMode = 'auto', options?: { signal?: AbortSignal }) =>
      callBackend<GlobalSearchResponse>('global_search', { query, limit, mode }, options),
    loadSearchIndexStatus: () =>
      callBackend<SearchIndexOverview>('load_search_index_status'),
    rebuildSearchIndex: () =>
      callBackend<SearchIndexRebuildResult>('rebuild_search_index'),
    saveAppSettings: (settings: AppSettings) => saveAppSettingsBackend(settings),
    saveAppSettingsPatch: (settings: Partial<AppSettings>) => saveAppSettingsBackend(settings, true),
    testConnection: (config: DbConfig) =>
      callBackend<ConnectionStatus>('test_connection', { config }),
  }), [])
}

// 中文注释：模板中心统一读写随机、展示和导入配置，业务组件不直接依赖具体后端命令名。
export function useConfigTemplateBackend() {
  return useMemo(() => ({
    loadConfigTemplates: () =>
      callBackend<ConfigTemplate[]>('load_config_templates'),
    saveConfigTemplate: (
      templateType: ConfigTemplateType,
      name: string,
      description: string | null,
      config: Record<string, unknown>,
      sourceGroupId: number | null,
    ) => callBackend<ConfigTemplateMutationResult>('save_config_template', {
      templateType,
      name,
      description,
      config,
      sourceGroupId,
    }),
    copyConfigTemplate: (id: number) =>
      callBackend<ConfigTemplateMutationResult>('copy_config_template', { id }),
    deleteConfigTemplate: (id: number) =>
      callBackend<ConfigTemplateMutationResult>('delete_config_template', { id }),
    applyConfigTemplate: (id: number, targetGroupId: number | null, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('apply_config_template', { id, targetGroupId, groupId }),
  }), [])
}

export function useFileBackend() {
  return useMemo(() => ({
    exportTextFile: (fileName: string, content: string) =>
      callBackend<string | null>('export_text_file', { fileName, content }),
    importTextFile: () =>
      callBackend<ImportResult | null>('import_text_file'),
  }), [])
}

export function useDisplayBackend() {
  return useMemo(() => ({
    recordDisplayObservation: (payload: DisplayObservationPayload) =>
      callBackend('record_display_observation', payload),
  }), [])
}

// 兼容概览的最近记录与回收站分页，统一走同一个读取命令。
function loadRecycleBin(query: number): Promise<RecycleEntry[]>
function loadRecycleBin(query: RecycleBinQuery, signal?: AbortSignal): Promise<RecycleBinPage>
function loadRecycleBin(query: number | RecycleBinQuery, signal?: AbortSignal) {
  return callBackend<RecycleEntry[] | RecycleBinPage>('load_recycle_bin', typeof query === 'number' ? { limit: query } : { ...query, paged: true }, { signal })
}

export function useOpsBackend() {
  return useMemo(() => ({
    createBackup: () =>
      callBackend<BackupData>('create_backup'),
    loadOperationJournal: (query: number | OperationJournalQuery = 100) =>
      callBackend<OperationJournalEntry[]>(
        'load_operation_journal',
        typeof query === 'number' ? { limit: query } : query,
      ),
    loadObjectVersions: (query: { targetType?: string; searchTerm?: string; limit?: number; versionId?: number; includeChanges?: boolean } = {}) =>
      callBackend<ObjectVersionEntry[]>('load_object_versions', query),
    loadDataDiagnostics: (duplicateLimit = 40) =>
      callBackend<DataDiagnostics>('load_data_diagnostics', { duplicateLimit }),
    exportDiagnosticBundle: () =>
      callBackend<DiagnosticBundleExport>('export_diagnostic_bundle'),
    loadRecycleBin: (limit = 160) =>
      loadRecycleBin(limit),
    loadRecycleBinPage: (query: RecycleBinQuery = {}, signal?: AbortSignal) =>
      loadRecycleBin(query, signal),
    listManagedBackups: () =>
      callBackend<ManagedBackupSummary[]>('list_managed_backups'),
    previewManagedBackup: (backupId: string) =>
      callBackend<ManagedBackupPreview>('preview_managed_backup', { backupId }),
    verifyManagedBackup: (backupId: string) =>
      callBackend<ManagedBackupSummary>('verify_managed_backup', { backupId }),
    restoreBackup: (backup: BackupData) =>
      callBackend<MutationResult>('restore_backup', { backup }),
    restoreManagedBackup: (backupId: string, expectedChecksum?: string) =>
      callBackend<MutationResult>('restore_managed_backup', { backupId, expectedChecksum }),
    restoreRecycleEntry: (targetType: string, targetId: number, groupId: number | null) =>
      callBackend<MutationResult>('restore_recycle_entry', { targetType, targetId, groupId }),
    restoreObjectVersion: (versionId: number, groupId: number | null) =>
      callBackend<MutationResult>('restore_object_version', { versionId, groupId }),
    runMediaConsistencyCheck: () =>
      callBackend<MediaConsistencyReport>('run_media_consistency_check'),
    undoOperation: (operationId: number, groupId: number | null) =>
      callBackend<MutationResult>('undo_operation', { operationId, groupId }),
  }), [])
}

export function useTagBackend() {
  return useMemo(() => ({
    loadTagCenter: (query: TagCenterQuery) =>
      callBackend<TagCenterResult>('load_tag_center', query),
    loadTagSuggestions: (searchTerm: string, limit = 40) =>
      callBackend<TagCenterEntry[]>('load_tag_suggestions', { searchTerm, limit }),
    renameTag: (name: string, newName: string, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('rename_tag', { name, newName, groupId }),
    mergeTags: (sourceName: string, targetName: string, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('merge_tags', { sourceName, targetName, groupId }),
    deleteTag: (name: string, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('delete_tag', { name, groupId }),
    updateTagMeta: (name: string, color: string | null, groupName: string | null, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('update_tag_meta', { name, color, groupName, groupId }),
    cleanupUnusedTags: (groupId: number | null) =>
      callBackend<InvalidationMutationResult>('cleanup_unused_tags', { groupId }),
    listAutoTagRules: () =>
      callBackend<AutoTagRule[]>('list_auto_tag_rules'),
    saveAutoTagRule: (rule: AutoTagRuleDraft, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('save_auto_tag_rule', { ...rule, groupId }),
    deleteAutoTagRule: (id: number, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('delete_auto_tag_rule', { id, groupId }),
    applyAutoTagRules: (groupId: number | null) =>
      callBackend<InvalidationMutationResult>('apply_auto_tag_rules', { groupId }),
  }), [])
}

export function useImportBackend() {
  return useMemo(() => ({
    cancelImportSession: (sessionId: number) =>
      callBackend<ImportTaskSession>('cancel_import_session', { sessionId }),
    checkImportCapacity: (estimatedBytes: number) =>
      callBackend<ImportCapacityResult>('check_import_capacity', { estimatedBytes }),
    cleanupImportSessions: (statuses: ImportSessionStatus[], includeStaging = true) =>
      callBackend<{ deletedCount: number; message: string }>('cleanup_import_sessions', { statuses, includeStaging }),
    createImportSession: (payload: CreateImportSessionPayload) =>
      callBackend<ImportTaskSession>('create_import_session', payload),
    enqueueImportSession: (sessionId: number, priority?: number) =>
      callBackend<ImportTaskSession>('enqueue_import_session', { sessionId, priority }),
    listImportSessions: (limit: number, searchTerm: string, includeItems = true) =>
      callBackend<ImportTaskSession[]>('list_import_sessions', { includeItems, limit, searchTerm }),
    loadImportSessionDetail: (id: number) =>
      callBackend<ImportTaskSession>('load_import_session_detail', { id }),
    pauseImportSession: (sessionId: number) =>
      callBackend<ImportTaskSession>('pause_import_session', { sessionId }),
    retryFailedImportItems: (sessionId: number) =>
      callBackend<ImportTaskSession>('retry_failed_import_items', { sessionId }),
    retryImportItem: (sessionId: number, itemId: number) =>
      callBackend<ImportTaskSession>('retry_import_item', { sessionId, itemId }),
    rollbackImportSession: (sessionId: number) =>
      callBackend<InvalidationMutationResult>('rollback_import_session', { sessionId }),
    stageImportItemAsset: (payload: ImportAssetStagePayload) =>
      callBackend('stage_import_item_asset', payload),
    stageImportItemAssetBinary: (payload: BinaryImportAssetRequest) =>
      stageImportItemAssetBinary(payload),
    stageImportItemAssetsBinary: (payload: BinaryImportAssetRequest[]) =>
      stageImportItemAssetsBinary(payload),
    updateImportSession: (sessionId: number, payload: ImportSessionUpdatePayload) =>
      callBackend<ImportTaskSession>('update_import_session', { sessionId, ...payload }),
    updateImportSessionPriority: (sessionId: number, priority: number) =>
      callBackend<ImportTaskSession>('update_import_session_priority', { sessionId, priority }),
    upsertImportItems: (sessionId: number, items: ImportItemDraftPayload[]) =>
      callBackend('upsert_import_items', { sessionId, items }),
  }), [])
}

export function useSourceBackend() {
  return useMemo(() => ({
    fetchWebDocument: (url: string, signal?: AbortSignal) =>
      callBackend<FetchedWebDocument>('fetch_web_document', { url }, { signal }),
    snapshotCodeRepository: (payload: CodeRepositorySnapshotRequest, signal?: AbortSignal) =>
      callBackend<CodeRepositorySnapshotResult>('snapshot_code_repository', payload, { signal }),
  }), [])
}

export function useBackgroundBackend() {
  return useMemo(() => ({
    deleteBackgroundAsset: (id: number) =>
      callBackend<{ deletedCount: number; message: string }>('delete_background_asset', { id }),
    getBackgroundAsset: (id: number) =>
      callBackend<BackgroundAsset | null>('get_background_asset', { id }),
    listBackgroundAssets: (query: BackgroundQueryPayload) =>
      callBackend<BackgroundAssetPage>('list_background_assets', query),
    pickBackgroundAsset: (seed: string, previousId: number | null) =>
      callBackend<BackgroundAsset | null>('pick_background_asset', { seed, previousId }),
    updateBackgroundAsset: (id: number, patch: BackgroundAssetPatch) =>
      callBackend<BackgroundAsset>('update_background_asset', { id, ...patch }),
    uploadBackgroundAsset: (payload: Record<string, unknown>) =>
      callBackend<BackgroundAsset>('upload_background_asset', payload),
  }), [])
}

type MaterialGroupPage = { items: MaterialItem[]; bytes: number; limits: { items: number; bytes: number }; nextCursor: string | null }

function loadMaterialGroups(groupIds: number[], includeDisabled: boolean, paged: false): Promise<MaterialItem[]>
function loadMaterialGroups(groupIds: number[], includeDisabled: boolean, paged: true, cursor?: string | null): Promise<MaterialGroupPage>
function loadMaterialGroups(groupIds: number[], includeDisabled: boolean, paged: boolean, cursor?: string | null) {
  return callBackend<MaterialItem[] | MaterialGroupPage>('load_items_for_groups', { groupIds, includeDisabled, paged, cursor })
}

export function useMaterialBackend() {
  return useMemo(() => ({
    addItems: (groupId: number, rawText: string, autoDeduplicate: boolean, requestId?: string) =>
      callBackend<MutationResult>('add_items', { groupId, rawText, autoDeduplicate, ...(requestId ? { requestId } : {}) }),
    addComplexItems: (groupId: number, entries: ComplexMaterialPayload[], autoDeduplicate = true, requestId?: string, clipboardScope?: string) =>
      callBackend<MutationResult>('add_complex_items', { groupId, entries, autoDeduplicate, ...(requestId ? { requestId } : {}), ...(clipboardScope ? { clipboardScope } : {}) }),
    addItemsWithFields: (groupId: number, entries: Array<{
      value: string
      title?: string | null
      enabled?: boolean
      weight?: number
      customFields?: Record<string, CustomFieldValue>
    }>, autoDeduplicate = true) =>
      callBackend<MutationResult>('add_items_with_fields', { groupId, entries, autoDeduplicate }),
    batchDeleteItems: (ids: number[], groupId: number | null) =>
      callBackend<InvalidationMutationResult>('batch_delete_items', { ids, groupId }),
    batchUpdateItems: (ids: number[], enabled: boolean, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('batch_update_items', { ids, enabled, groupId }),
    batchReplaceItems: (ids: number[], groupId: number | null, findText: string, replaceText: string) =>
      callBackend<InvalidationMutationResult>('batch_replace_items', { ids, groupId, findText, replaceText }),
    batchUpdateItemWeights: (ids: number[], groupId: number | null, weight: number) =>
      callBackend<InvalidationMutationResult>('batch_update_item_weights', { ids, groupId, weight }),
    clearGroupItems: (groupId: number) =>
      callBackend<InvalidationMutationResult>('clear_group_items', { groupId }),
    createGroup: (name: string, categoryId?: number | null, description?: string, options?: { contentMode?: 'direct' | 'modules' | 'mixed'; parentGroupId?: number | null; requestId?: string }) =>
      callBackend<MutationResult>('create_group', { name, categoryId: categoryId ?? null, ...(description === undefined ? {} : { description }), ...options }),
    setGroupContentMode: (id: number, contentMode: 'direct' | 'modules' | 'mixed', requestId: string, expectedContentMode?: 'direct' | 'modules' | 'mixed') =>
      callBackend<MutationResult>('set_group_content_mode', { id, contentMode, requestId, ...(expectedContentMode ? { expectedContentMode } : {}) }),
    moveMaterialGroup: (id: number, parentGroupId: number | null, categoryId?: number | null) =>
      callBackend<MutationResult>('move_material_group', { id, parentGroupId, ...(categoryId === undefined ? {} : { categoryId }) }),
    createMaterialCategory: (name: string, parentId: number | null = null, requestId?: string) =>
      callBackend<MutationResult>('create_material_category', { name, parentId, ...(requestId ? { requestId } : {}) }),
    renameMaterialCategory: (id: number, name: string) =>
      callBackend<InvalidationMutationResult>('rename_material_category', { id, name }),
    moveMaterialCategory: (id: number, parentId: number | null, beforeCategoryId: number | null = null) =>
      callBackend<InvalidationMutationResult>('move_material_category', { id, parentId, beforeCategoryId }),
    deleteMaterialCategory: (id: number, strategy: 'promote' | 'subtree' = 'promote', targetCategoryId?: number | null) =>
      callBackend<InvalidationMutationResult>('delete_material_category', { id, strategy, ...(targetCategoryId === undefined ? {} : { targetCategoryId }) }),
    assignGroupsToCategory: (groupIds: number[], categoryId: number | null) =>
      callBackend<InvalidationMutationResult>('assign_groups_to_category', { groupIds, categoryId }),
    copyGroup: (id: number, name?: string) =>
      callBackend<MutationResult>('copy_group', { id, name }),
    deleteGroup: (id: number) =>
      callBackend<InvalidationMutationResult>('delete_group', { id }),
    archiveGroup: (id: number, archived = true) =>
      callBackend<InvalidationMutationResult>('archive_group', { id, archived }),
    loadArchivedMaterialGroups: (query: ArchivedMaterialGroupsQuery = {}) =>
      callBackend<ArchivedMaterialGroupsPage>('load_archived_material_groups', query),
    deleteItem: (id: number) =>
      callBackend<InvalidationMutationResult>('delete_item', { id }),
    getMaterialDetail: (id: number, options?: BackendRequestOptions) =>
      callBackend<MaterialDetail>('get_material_detail', { id }, options),
    loadMaterialPage: (query: MaterialQueryPayload, options?: BackendRequestOptions) =>
      callBackend<PagedResult<MaterialItem>>('load_material_page', query, options),
    loadMaterialVersions: (targetId: number, limit = 30, options?: BackendRequestOptions) =>
      callBackend<MaterialVersionEntry[]>('load_material_versions', { targetType: 'material_item', targetId, limit }, options),
    restoreMaterialVersion: (versionId: number, targetId: number, groupId: number | null) =>
      callBackend<MutationResult>('restore_material_version', { versionId, targetId, groupId }),
    loadItemsForGroups: (groupIds: number[], includeDisabled = false) =>
      loadMaterialGroups(groupIds, includeDisabled, false),
    loadItemsForGroupsPage: (groupIds: number[], includeDisabled = false, cursor?: string | null) =>
      loadMaterialGroups(groupIds, includeDisabled, true, cursor),
    moveItems: (ids: number[], targetGroupId: number, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('move_items', { ids, targetGroupId, groupId }),
    mergeGroups: (sourceGroupIds: number[], targetGroupId: number, archiveSources = true) =>
      callBackend<MutationResult>('merge_groups', { sourceGroupIds, targetGroupId, archiveSources }),
    moveItemsToNewGroup: (ids: number[], groupId: number | null, name: string) =>
      callBackend<MutationResult>('move_items_to_new_group', { ids, groupId, name }),
    renameGroup: (id: number, name: string, description?: string) =>
      callBackend<InvalidationMutationResult>('rename_group', { id, name, ...(description === undefined ? {} : { description }) }),
    saveGroupDisplayConfig: (id: number, displayConfig: MaterialGroupDisplayConfig) =>
      callBackend<InvalidationMutationResult>('save_group_display_config', { id, displayConfig }),
    saveGroupFieldSchema: (id: number, fieldSchema: MaterialFieldSchema) =>
      callBackend<InvalidationMutationResult>('save_group_field_schema', { id, fieldSchema }),
    updateComplexItem: (payload: Record<string, unknown>) =>
      callBackend<InvalidationMutationResult>('update_complex_item', payload),
    updateItem: (
      id: number,
      value: string,
      enabled: boolean,
      weight: number,
      expectedRevision?: number,
      requestId?: string,
    ) => callBackend<InvalidationMutationResult>('update_item', {
      id,
      value,
      enabled,
      weight,
      ...(expectedRevision ? { expectedRevision } : {}),
      ...(requestId ? { requestId } : {}),
    }),
    updateItemMeta: (
      id: number,
      patch: MaterialItemMetaPatch,
      expectedRevision?: number,
      requestId?: string,
    ) => callBackend<InvalidationMutationResult>('update_item_meta', {
      id,
      ...patch,
      ...(expectedRevision ? { expectedRevision } : {}),
      ...(requestId ? { requestId } : {}),
    }),
    updateItemCustomFields: (
      id: number,
      customFields: Record<string, CustomFieldValue>,
      expectedRevision?: number,
      requestId?: string,
    ) => callBackend<InvalidationMutationResult>('update_item_custom_fields', {
      id,
      customFields,
      ...(expectedRevision ? { expectedRevision } : {}),
      ...(requestId ? { requestId } : {}),
    }),
  }), [])
}

// 中文注释：关系面板只依赖这组稳定接口；底层使用 SQL 还是 Neo4j 由服务端配置决定。
export function useMaterialRelationBackend() {
  return useMemo(() => ({
    listTypes: (includeDisabled = false) =>
      callBackend<MaterialRelationType[]>('list_material_relation_types', { includeDisabled }),
    saveType: (type: MaterialRelationType) =>
      callBackend<{ key: string; message: string }>('save_material_relation_type', {
        ...type,
        color: type.color ?? '',
      }),
    deleteType: (key: string) =>
      callBackend<{ deletedCount: number; message: string }>('delete_material_relation_type', { key }),
    loadSuggestions: (itemId: number, groupId: number | null = null, limit = 12) =>
      callBackend<MaterialRelationSuggestions>('load_material_relation_suggestions', { itemId, groupId, limit }),
    loadHealth: (payload: MaterialRelationHealthQuery) =>
      callBackend<MaterialRelationHealth>('load_material_relation_health', payload),
    loadRelations: (itemId: number, limit = 300) =>
      callBackend<MaterialRelation[]>('load_material_relations', { itemId, limit }),
    searchTargets: (itemId: number, searchTerm: string, groupId: number | null, limit = 30) =>
      callBackend<MaterialGraphNode[]>('search_material_relation_targets', {
        itemId,
        searchTerm,
        groupId,
        limit,
      }),
    saveRelation: (payload: SaveMaterialRelationPayload) =>
      callBackend<{ id: number; revision: number; message: string }>('save_material_relation', payload),
    deleteRelation: (id: number, expectedRevision?: number) =>
      callBackend<{ deletedCount: number; message: string }>('delete_material_relation', {
        id,
        ...(expectedRevision ? { expectedRevision } : {}),
      }),
    loadGraph: (
      itemId: number,
      depth = 2,
      limit = 160,
      options?: { groupId?: number | null; typeKeys?: string[] },
    ) =>
      callBackend<MaterialGraph>('load_material_graph', {
        itemId,
        depth,
        limit,
        groupId: options?.groupId ?? null,
        typeKeys: options?.typeKeys ?? [],
      }),
    loadGroupGraph: (payload: {
      rootItemId?: number | null
      groupId?: number | null
      depth?: number
      limit?: number
      typeKeys?: string[]
    }) => callBackend<MaterialGraph>('load_material_group_graph', payload),
    loadSummary: (itemId: number) =>
      callBackend<MaterialRelationSummary>('load_material_relation_summary', { itemId }),
    loadLearningPlan: (itemId: number, strategy: 'path' | 'contradiction') =>
      callBackend<MaterialRelationLearningPlan>('load_material_relation_learning_plan', {
        itemId,
        strategy,
      }),
    findPath: (sourceItemId: number, targetItemId: number, maxDepth = 6) =>
      callBackend<MaterialRelationPath>('find_material_relation_path', {
        sourceItemId,
        targetItemId,
        maxDepth,
      }),
    loadProjectionStatus: () =>
      callBackend<GraphProjectionStatus>('graph_projection_status'),
    rebuildProjection: () =>
      callBackend<{ queued: boolean; message: string }>('rebuild_graph_projection'),
  }), [])
}

export function useSmartViewBackend() {
  return useMemo(() => ({
    listSmartViews: () => callBackend<SmartView[]>('list_smart_views'),
    previewSmartView: (rule: SmartViewRule, limit = 8) =>
      callBackend<SmartViewPreview>('preview_smart_view', { rule, limit }),
    loadSmartViewItems: (id: number, limit = 50_000) =>
      callBackend<MaterialItem[]>('load_smart_view_items', { id, limit }),
    saveSmartView: (draft: SmartViewDraft) =>
      callBackend<SmartView>('save_smart_view', draft),
    deleteSmartView: (id: number) =>
      callBackend<{ deletedCount: number; message: string }>('delete_smart_view', { id }),
  }), [])
}

/** 阅读与朗读的进度写入共用后端入口，保留调用方的取消和离线作用域。 */
export function saveReadingProgressBackend(
  itemId: number,
  progress: Pick<ReadingState, 'progress' | 'positionOffset' | 'positionLabel'> & { status?: ReadingStatus },
  options?: BackendRequestOptions,
) {
  return callBackend<{ state: ReadingState }>('save_reading_progress', { itemId, ...progress }, options)
}

export function useReadingBackend() {
  return useMemo(() => ({
    getWorkspace: (itemId: number) =>
      callBackend<ReadingWorkspace>('get_reading_workspace', { itemId }),
    saveProgress: (
      itemId: number,
      progress: number,
      positionOffset: number,
      positionLabel: string,
      status?: ReadingStatus,
    ) => saveReadingProgressBackend(itemId, {
      progress,
      positionOffset,
      positionLabel,
      ...(status ? { status } : {}),
    }),
    saveAnnotation: (itemId: number, draft: ReadingAnnotationDraft) =>
      callBackend<{ annotation: ReadingAnnotation }>('save_reading_annotation', { itemId, ...draft }),
    deleteAnnotation: (itemId: number, id: number) =>
      callBackend<{ deletedCount: number; message: string }>('delete_reading_annotation', { itemId, id }),
    generateInsights: (itemId: number, force = false) =>
      callBackend<ReadingInsightsResult>('generate_reading_insights', { itemId, force }),
    createMaterial: (annotationId: number, targetGroupId: number | null) =>
      callBackend<{ itemId: number; created: boolean; message: string }>(
        'create_material_from_reading_annotation',
        { annotationId, targetGroupId },
      ),
    createMemoryCard: (annotationId: number) =>
      callBackend<{ historyId: number; created: boolean; message: string }>(
        'create_memory_card_from_reading_annotation',
        { annotationId },
      ),
  }), [])
}

export function useLearningBackend() {
  return useMemo(() => ({
    loadOverview: () =>
      callBackend<LearningOverview>('load_learning_overview'),
    loadSource: (sessionId: number) =>
      callBackend<LearningSourceReference>('load_learning_source', { sessionId }),
    startSession: (payload: StartLearningSessionPayload) =>
      callBackend<{ session: LearningSession; overview: LearningOverview }>('start_learning_session', payload),
    advanceSession: (payload: AdvanceLearningSessionPayload) =>
      callBackend<{ session: LearningSession; overview: LearningOverview }>('advance_learning_session', payload),
    abandonSession: (sessionId: number) =>
      callBackend<{ changed: boolean; overview: LearningOverview }>('abandon_learning_session', { sessionId }),
  }), [])
}

export function createCompetitionRun(input: CompetitionInput, requestId: string, options?: BackendRequestOptions) {
  return callBackend<CompetitionRun>('create_competition_run', { input, requestId }, options)
}

export function listCompetitionRuns(query: CompetitionRunQuery = {}, options?: BackendRequestOptions) {
  return callBackend<CompetitionRunPage>('list_competition_runs', { ...query }, options)
}

export function getCompetitionRun(id: number, options?: BackendRequestOptions) {
  return callBackend<CompetitionRun>('get_competition_run', { id }, options)
}

export function deleteCompetitionRun(id: number, options?: BackendRequestOptions) {
  return callBackend<{ deleted: boolean }>('delete_competition_run', { id }, options)
}

export function advanceCompetitionRound(payload: AdvanceCompetitionRoundPayload, options?: BackendRequestOptions) {
  return callBackend<CompetitionRun>('advance_competition_round', { ...payload }, options)
}

export function compareCompetitionRun(payload: CompareCompetitionRunPayload, options?: BackendRequestOptions) {
  return callBackend<CompetitionRun>('compare_competition_run', { ...payload }, options)
}

export function loadCompetitionCohort(runId: number, options?: BackendRequestOptions) {
  return callBackend<CompetitionCohortState>('load_competition_cohort', { runId }, options)
}

export function loadCompetitionTrend(query: CompetitionTrendQuery, options?: BackendRequestOptions) {
  return callBackend<CompetitionTrendPage>('load_competition_trend', { ...query }, options)
}

export type RemoteFeedbackState = FeedbackState & {
  clearedAt: string | null
  cursor: number
  hasMore: boolean
  reset: boolean
  settingsConfigured: boolean
}

export type FeedbackArchive = {
  exportedAt?: string
  events: FeedbackEvent[]
  settings?: FeedbackSettings
  version: 1 | 2
}

export type FeedbackArchivePage = {
  archive: FeedbackArchive
  cursor: number
  eventCount: number
  hasMore: boolean
  snapshotMaxId: number
  totalEventCount: number
}

function getWebPushConfig() {
  return callBackend<WebPushConfig>('get_web_push_config')
}

function registerWebPushSubscription(
  subscription: WebPushSubscriptionPayload,
  timeZone: string,
  purpose: 'feedback' | 'memory',
) {
  return callBackend<{ enabled: boolean }>('register_web_push_subscription', { purpose, subscription, timeZone })
}

export function useFeedbackBackend() {
  return useMemo(() => ({
    appendEvents: (events: FeedbackEvent[]) =>
      callBackend<{ savedCount: number }>('append_feedback_events', { events }),
    clearEvents: () =>
      callBackend<{ clearedAt: string; deletedCount: number }>('clear_feedback_events'),
    exportArchive: (afterId = 0, limit = 2_000, snapshotMaxId?: number, snapshotTotalEventCount?: number) =>
      callBackend<FeedbackArchivePage>(
        'export_feedback_archive',
        { afterId, limit, snapshotMaxId, snapshotTotalEventCount },
      ),
    importArchive: (
      archive: FeedbackArchive,
      mode: 'merge' | 'replace',
      transfer?: { chunkIndex: number; finalChunk: boolean; transferId: string },
    ) =>
      callBackend<{ importedCount: number; skippedCount: number; state?: RemoteFeedbackState }>(
        'import_feedback_archive',
        { archive, mode, ...transfer },
      ),
    loadState: (afterId = 0) =>
      callBackend<RemoteFeedbackState>('load_feedback_state', { afterId }),
    getWebPushConfig,
    registerWebPushSubscription: (subscription: WebPushSubscriptionPayload, timeZone: string) =>
      registerWebPushSubscription(subscription, timeZone, 'feedback'),
    saveSettings: (settings: FeedbackSettings) =>
      callBackend<{ settings: FeedbackSettings }>('save_feedback_settings', { settings }),
  }), [])
}

// 命名响应类型让命令契约扫描器也能识别包含嵌套泛型的统一入口。
type RandomStatsResponse = RandomStatsRow[] | Record<string, RandomItemStats>

function requestRandomStats(payload: { groupId?: number }, options?: BackendRequestOptions): Promise<RandomStatsRow[]>
function requestRandomStats(payload: { itemIds: number[] }, options?: BackendRequestOptions): Promise<Record<string, RandomItemStats>>
function requestRandomStats(payload: { groupId?: number; itemIds?: number[] }, options?: BackendRequestOptions) {
  // 中文注释：展示行与候选窄统计共用一个命令入口，由载荷类型约束各自的返回结构。
  return callBackend<RandomStatsResponse>('load_random_stats', payload, options)
}

export function useGenerationBackend() {
  return useMemo(() => ({
    clearRandomStats: (groupId?: number | null) =>
      callBackend<RandomStatsMutationResult>('clear_random_stats', { groupId: groupId ?? undefined }),
    deletePreset: (id: number, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('delete_preset', { id, groupId }),
    loadRandomStats: (groupId?: number | null) =>
      requestRandomStats({ groupId: groupId ?? undefined }),
    loadRandomItemStats: (itemIds: number[], options?: BackendRequestOptions) =>
      loadRandomItemStats(itemIds, (ids, batchOptions) => requestRandomStats({ itemIds: ids }, batchOptions), options),
    saveGenerationHistory: (payload: SaveHistoryPayload, options?: BackendRequestOptions) =>
      callBackend<SaveGenerationHistoryResult>('save_generation_history', payload, options),
    savePreset: (payload: {
      name: string
      countRequested: number
      allowRepeat: boolean
      outputFormat: ExtendedOutputFormat
      outputTemplate: string
      includeIndex: boolean
      groupId: number | null
      sourceScope?: GenerationSourceScope | null
      ruleSnapshot?: GenerationRuleSnapshot | null
    }) => callBackend<InvalidationMutationResult & { presetId?: number }>('save_preset', payload),
  }), [])
}

export function useHistoryBackend() {
  return useMemo(() => ({
    clearHistory: (query: HistoryQueryPayload) =>
      callBackend<InvalidationMutationResult>('clear_history', query),
    deleteHistory: (id: number, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('delete_history', { id, groupId }),
    loadHistoryDetail: (id: number, options?: BackendRequestOptions) =>
      callBackend<HistoryResultDetail>('load_history_detail', { id }, options),
    loadHistoryPage: (query: HistoryQueryPayload, options?: BackendRequestOptions) =>
      callBackend<PagedResult<GenerationHistory>>('load_history_page', query, options),
    loadHistoryResult: (id: number, options?: BackendRequestOptions) =>
      callBackend<string>('load_history_result', { id }, options),
    toggleHistoryFavorite: (
      id: number,
      favorite: boolean,
      groupId: number | null,
      expectedRevision?: number,
      requestId?: string,
    ) => callBackend<InvalidationMutationResult>('toggle_history_favorite', {
      id,
      favorite,
      groupId,
      ...(expectedRevision ? { expectedRevision } : {}),
      ...(requestId ? { requestId } : {}),
    }),
  }), [])
}

export function useMemoryBackend() {
  return useMemo(() => ({
    backfillMemoryPlans: (groupId: number | null) =>
      callBackend<InvalidationMutationResult>('backfill_memory_plans', { groupId }),
    loadMemoryCardCandidates: (historyId: number) =>
      callBackend<MemoryCardCandidate[]>('load_memory_card_candidates', { historyId }),
    loadMemoryCardDetail: (id: number) =>
      callBackend<MemoryCardDetail>('load_memory_card_detail', { id }),
    syncMemoryCards: (historyId: number, cards: MemoryCardDraft[], groupId: number | null) =>
      callBackend<InvalidationMutationResult>('sync_memory_cards', { historyId, cards, groupId }),
    resolveMemoryCardSnapshot: (
      id: number,
      strategy: 'keep' | 'update',
      groupId: number | null,
    ) => callBackend<InvalidationMutationResult & { detail: MemoryCardDetail }>(
      'resolve_memory_card_snapshot',
      { id, strategy, groupId },
    ),
    loadMemoryTimeline: (planId: number) =>
      callBackend<MemoryReview[]>('load_memory_timeline', { planId }),
    rateMemoryReview: (id: number, rating: MemoryRating, requestId: string, groupId: number | null) =>
      callBackend<InvalidationMutationResult & { nextReviewId?: number }>(
        'rate_memory_review',
        { id, rating, requestId, groupId },
      ),
    undoLastMemoryReview: (groupId: number | null) =>
      callBackend<InvalidationMutationResult>('undo_last_memory_review', { groupId }),
    updateMemoryPlanNote: (planId: number, note: string, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('update_memory_plan_note', { planId, note, groupId }),
    batchHandleMemoryLeeches: (action: 'postpone' | 'reset', postponedUntil: string | null, groupId: number | null) =>
      callBackend<InvalidationMutationResult>('batch_handle_memory_leeches', { action, postponedUntil, groupId }),
    adjustMemoryWeights: (groupId: number | null) =>
      callBackend<InvalidationMutationResult>('adjust_memory_weights', { groupId }),
    exportMemoryReviews: () =>
      callBackend<MemoryExportResult>('export_memory_reviews'),
    getWebPushConfig,
    registerWebPushSubscription: (subscription: WebPushSubscriptionPayload, timeZone: string) =>
      registerWebPushSubscription(subscription, timeZone, 'memory'),
    unregisterWebPushSubscription: (endpoint: string) =>
      callBackend<{ enabled: boolean; removed: boolean }>('unregister_web_push_subscription', { endpoint }),
    snoozeMemoryReminders: (minutes: number, groupId: number | null) =>
      callBackend<InvalidationMutationResult & { snoozedUntil: string }>('snooze_memory_reminders', { minutes, groupId }),
    updateMemoryReviewStatus: (
      id: number,
      status: MemoryReview['status'],
      postponedUntil: string | null,
      groupId: number | null,
    ) => callBackend<InvalidationMutationResult>('update_memory_review_status', { id, status, postponedUntil, groupId }),
  }), [])
}

function addQuotesRequest(
  groupId: number,
  content: { rawText: string } | { items: QuoteWriteItem[] },
  autoDeduplicate: boolean,
  materialGroupId: number | null,
  requestId?: string,
) {
  return callBackend<MutationResult>('add_quotes', {
    groupId,
    ...content,
    autoDeduplicate,
    materialGroupId,
    ...(requestId ? { requestId } : {}),
  })
}

export function useQuoteBackend() {
  return useMemo(() => ({
    addQuotes: (groupId: number, rawText: string, autoDeduplicate: boolean, materialGroupId: number | null, requestId?: string) =>
      addQuotesRequest(groupId, { rawText }, autoDeduplicate, materialGroupId, requestId),
    addQuoteItems: (groupId: number, items: QuoteWriteItem[], autoDeduplicate: boolean, materialGroupId: number | null, requestId?: string) =>
      addQuotesRequest(groupId, { items }, autoDeduplicate, materialGroupId, requestId),
    createQuoteGroup: (name: string, materialGroupId: number | null) =>
      callBackend<MutationResult>('create_quote_group', { name, materialGroupId }),
    deleteQuote: (id: number, materialGroupId: number | null, expectedRevision?: number) =>
      callBackend<InvalidationMutationResult>('delete_quote', {
        id,
        materialGroupId,
        ...(expectedRevision ? { expectedRevision } : {}),
        requestId: randomId(),
      }),
    deleteQuoteGroup: (id: number, materialGroupId: number | null) =>
      callBackend<InvalidationMutationResult>('delete_quote_group', { id, materialGroupId }),
    exportQuoteGroup: (groupId: number, format: QuoteExportFormat = 'text') =>
      callBackend<QuoteGroupExport>('export_quote_group', { groupId, format }),
    loadQuotePage: (query: QuotePageQuery, options?: BackendRequestOptions) =>
      callBackend<QuotePage>('load_quote_page', query, options),
    pickSpotlightQuote: (payload: {
      groupId: number
      mode: QuoteSpotlightMode
      dayKey: string
      recentIds: number[]
      fixedQuoteId: number | null
    }) => callBackend<QuoteItem | null>('pick_quote_spotlight', payload),
    recordQuoteClick: (id: number) =>
      callBackend<QuoteClickResult>('record_quote_click', { id }),
    renameQuoteGroup: (id: number, name: string, materialGroupId: number | null) =>
      callBackend<InvalidationMutationResult>('rename_quote_group', { id, name, materialGroupId }),
    saveSpotlightPreference: (preference: QuoteSpotlightPreference) =>
      callBackend<QuoteSpotlightPreference>('save_quote_spotlight_preference', { preference }),
    updateQuote: (
      id: number,
      value: string,
      enabled: boolean,
      weight: number,
      pinned: boolean,
      materialGroupId: number | null,
      expectedRevision?: number,
      requestId?: string,
      tags?: string[],
    ) => callBackend<InvalidationMutationResult>('update_quote', {
      id,
      value,
      enabled,
      weight,
      pinned,
      ...(tags ? { tags } : {}),
      materialGroupId,
      ...(expectedRevision ? { expectedRevision } : {}),
      ...(requestId ? { requestId } : {}),
    }),
  }), [])
}

function requestServerRandomSelection<T>(
  payload: object,
  options?: BackendRequestOptions,
) {
  return callBackend<T>('generate_random_selection', { ...payload }, options)
}

export function drawMaterialNodesBackend(payload: MaterialNodeDrawRequest, options?: BackendRequestOptions) {
  return callBackend<MaterialNodeDrawResult>('generate_material_node_selection', payload, options)
}

export function useRandomSelectionBackend() {
  return useMemo(() => ({
    drawMaterialNodes: (payload: MaterialNodeDrawRequest, options?: BackendRequestOptions) =>
      drawMaterialNodesBackend(payload, options),
    generateServerRandomSelection: (payload: {
      groupId: number | null
      groupIds?: number[]
      source?: GenerationSourceScope | null
      rule: RandomSelectionRule
      previous: RandomPreviousState
      recentHistoryLimit?: number
    }, options?: BackendRequestOptions) => requestServerRandomSelection<RandomSelectionResult<MaterialItem> & { assetsByItem?: Record<string, MaterialAsset[]> }>(
      { ...payload, includeResultAssets: true }, options,
    ),
    generateServerCandidateSelection: <T,>(payload: {
      candidates: RandomCandidate<T>[]
      rule: RandomSelectionRule
      previous?: RandomPreviousState
    }, options?: BackendRequestOptions) => requestServerRandomSelection<CompactRandomSelectionResult>(
      { ...payload, compact: true },
      options,
    ),
  }), [])
}

export function loadSyncConflictSnapshotsBackend(entries: unknown[], options?: BackendRequestOptions) {
  return callBackend<SyncConflictServerSnapshot[]>('load_sync_conflict_snapshots', { entries }, options)
}

export function dispatchOfflineMutationCommandBackend(
  command: 'add_items' | 'add_quotes' | 'toggle_history_favorite' | 'update_item' | 'update_item_meta' | 'update_quote',
  payload: Record<string, unknown>,
  options?: BackendRequestOptions,
): Promise<MutationResult> {
  const invoker = callBackend as (cmd: string, p: unknown, opts?: BackendRequestOptions) => Promise<MutationResult>
  return invoker(command, payload, options)
}

function boundedTimerTimeout(value: unknown, fallback: number, min: number, max: number) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback
  const source = typeof value === 'string' ? value.trim() : value
  if (source === '') return fallback
  const timeout = Math.trunc(Number(source))
  return Number.isFinite(timeout) ? Math.max(min, Math.min(max, timeout)) : fallback
}

// 中文注释：读取超时须盖过连接池等待（默认 15s）。过短会在冷启动时被浏览器先掐掉，界面误报不可用。
const TIMER_READ_TIMEOUT_MS = boundedTimerTimeout(
  import.meta.env.VITE_TIMER_READ_TIMEOUT_MS,
  18_000,
  2_000,
  25_000,
)
const TIMER_ACTION_TIMEOUT_MS = boundedTimerTimeout(
  import.meta.env.VITE_TIMER_ACTION_TIMEOUT_MS,
  15_000,
  5_000,
  60_000,
)

function timerReadOptions(options?: BackendRequestOptions): BackendRequestOptions {
  return {
    ...options,
    maxAttempts: 1,
    timeoutMs: boundedTimerTimeout(options?.timeoutMs, TIMER_READ_TIMEOUT_MS, 2_000, 25_000),
  }
}

export function useTimerBackend() {
  return useMemo(() => ({
    load: (options?: BackendRequestOptions) => callBackend<TimerState>('load_timer_state', {}, timerReadOptions(options)),
    list: (payload: { limit?: number; mode?: TimerModeFilter; offset?: number; search?: string; status?: 'all' | 'completed' | 'cancelled' }, options?: BackendRequestOptions) =>
      callBackend<TimerRecordPage>('list_timer_records', payload, timerReadOptions(options)),
    start: (payload: {
      clientSessionId: string
      completionPolicy: TimerCompletionPolicy
      contextLabel?: string
      contextModule?: string
      mode: TimerMode
      name: string
      requestId: string
      startedAtMs: number
      targetDurationMs?: number | null
    }) => callBackend<TimerState>('start_timer', payload, { timeoutMs: TIMER_ACTION_TIMEOUT_MS }),
    pause: (id: number, expectedRevision: number, requestId: string) =>
      callBackend<TimerState>('pause_timer', { id, expectedRevision, requestId }, { timeoutMs: TIMER_ACTION_TIMEOUT_MS }),
    resume: (id: number, expectedRevision: number, requestId: string) =>
      callBackend<TimerState>('resume_timer', { id, expectedRevision, requestId }, { timeoutMs: TIMER_ACTION_TIMEOUT_MS }),
    finish: (id: number, expectedRevision: number, name: string, note: string, requestId: string) =>
      callBackend<TimerState>('finish_timer', { id, expectedRevision, name, note, requestId }, { timeoutMs: TIMER_ACTION_TIMEOUT_MS }),
    discard: (id: number, expectedRevision: number, requestId: string) =>
      callBackend<TimerState>('discard_timer', { id, expectedRevision, requestId }, { timeoutMs: TIMER_ACTION_TIMEOUT_MS }),
    update: (id: number, expectedRevision: number, name: string, note: string, requestId: string) =>
      callBackend<TimerState>('update_timer_record', { id, expectedRevision, name, note, requestId }, { timeoutMs: TIMER_ACTION_TIMEOUT_MS }),
    remove: (id: number, expectedRevision: number, requestId: string) =>
      callBackend<TimerState>('delete_timer_record', { id, expectedRevision, requestId }, { timeoutMs: TIMER_ACTION_TIMEOUT_MS }),
    savePreferences: (preferences: Partial<TimerPreferences>, requestId: string) =>
      callBackend<TimerState>('save_timer_preferences', { ...preferences, requestId }, { timeoutMs: TIMER_ACTION_TIMEOUT_MS }),
  }), [])
}

export function useActionCounterBackend() {
  return useMemo(() => ({
    load: (scopeType: string, scopeKey: string, options?: BackendRequestOptions) =>
      callBackend<ActionCounterState>('load_action_counter', { scopeType, scopeKey }, options),
    saveConfig: (state: ActionCounterState, payload: {
      actionWords: string[]
      animationEnabled: boolean
      hapticEnabled: boolean
      name?: string
      note: string
      requestId: string
    }) => callBackend<ActionCounterState>('save_action_counter_config', {
      scopeType: state.scopeType,
      scopeKey: state.scopeKey,
      effectPreset: state.effectPreset,
      expectedConfigRevision: state.configRevision,
      ...payload,
    }),
    increment: (
      state: ActionCounterState,
      delta: number,
      requestId: string,
      expectedCounterEpoch = state.counterEpoch,
      options?: BackendRequestOptions,
    ) =>
      callBackend<ActionCounterState>('increment_action_counter', {
        scopeType: state.scopeType,
        scopeKey: state.scopeKey,
        delta,
        expectedCounterEpoch,
        requestId,
      }, options),
    reset: (state: ActionCounterState, requestId: string) =>
      callBackend<ActionCounterState>('reset_action_counter', {
        scopeType: state.scopeType,
        scopeKey: state.scopeKey,
        expectedCounterEpoch: state.counterEpoch,
        requestId,
      }),
  }), [])
}


// 全量与增量保存共享同一命令入口，分别校验对应响应。
function saveClipboardRequest<T>(expectedRevision: number, expectedScope: string, content: { state: ClipboardState } | { draftPatch: import('./clipboardDraftPatch').ClipboardDraftPatch }) {
  return callBackend<T>('save_clipboard_state', { clientProtocolVersion: CLIPBOARD_WRITE_PROTOCOL_VERSION, expectedRevision, expectedScope, ...content })
}

export function useClipboardBackend() {
  return useMemo(() => ({
    load: <SummaryOnly extends boolean = false>(summaryOnly?: SummaryOnly, options?: BackendRequestOptions) =>
      checkedClipboardResponse(callBackend<SummaryOnly extends true ? { revision: number; scope: string; pendingCount: number; captureEnabled: boolean } : ClipboardStateResponse>('load_clipboard_state', { summaryOnly: summaryOnly ?? false }, options), summaryOnly ?? false),
    save: (expectedRevision: number, expectedScope: string, state: ClipboardState) =>
      checkedClipboardResponse(saveClipboardRequest<ClipboardStateResponse>(expectedRevision, expectedScope, { state })),
    saveDraftPatch: async (expectedRevision: number, expectedScope: string, baseline: ClipboardState, draftPatch: import('./clipboardDraftPatch').ClipboardDraftPatch) => {
      const value = await saveClipboardRequest<unknown>(expectedRevision, expectedScope, { draftPatch })
      const { applyClipboardDraftPatchResponse } = await import('./clipboardDraftPatch')
      return applyClipboardDraftPatchResponse(value, baseline, draftPatch, expectedRevision, expectedScope)
    },
  }), [])
}

async function checkedClipboardResponse<T>(response: Promise<T>, summaryOnly = false): Promise<T> {
  const value = await response
  // 剪贴板校验按领域调用懒加载，不把完整历史/原始来源验证器放进首屏。
  const { validateClipboardStateResponse } = await import('./clipboardStateResponse')
  validateClipboardStateResponse(value, summaryOnly)
  return value
}


export function useClipboardCollectorBackend() {
  return useMemo(() => ({
    list: (options?: BackendRequestOptions) => callBackend<{ devices: ClipboardCollectorDevice[] }>('list_clipboard_collector_devices', {}, options),
    createPairing: (deviceLabel: string, options?: BackendRequestOptions) => callBackend<ClipboardCollectorPairing>('create_clipboard_collector_pairing', { deviceLabel, platform: 'macos', expiresInMinutes: 5 }, options),
    revoke: (deviceId: string, options?: BackendRequestOptions) => callBackend('revoke_clipboard_collector_device', { deviceId }, options),
  }), [])
}

export function useReliableRandomBackend() {
  return useMemo(() => ({
    create: (payload: { requestId: string; input: ReliableInput }) => callBackend<ReliableSession>('create_reliable_random_session', payload, { maxAttempts: 1 }),
    list: (query: ReliablePageQuery = {}) => callBackend<ReliablePage<ReliableSessionSummary>>('list_reliable_random_sessions', query),
    get: (id: number) => callBackend<ReliableSession>('get_reliable_random_session', { id }),
    draw: (sessionId: number, requestId: string) => callBackend<ReliableDraw>('draw_reliable_random', { sessionId, requestId }, { maxAttempts: 1 }),
    history: (sessionId: number, query: ReliablePageQuery = {}) => callBackend<ReliablePage<ReliableDrawSummary>>('list_reliable_random_draws', { sessionId, ...query }),
    replay: (id: number) => callBackend<{ verified: boolean; draw: ReliableDraw }>('replay_reliable_random_draw', { id }),
    close: (id: number) => callBackend<{ closed: boolean }>('close_reliable_random_session', { id }),
  }), [])
}
