import { useMemo } from 'react'
import { callBackend } from '../backend'
import type { ExtendedOutputFormat } from '../random'
import type { RandomPreviousState, RandomSelectionResult, RandomSelectionRule } from '../randomEngine'
import type { MaterialGroupDisplayConfig } from '../displayEngine'
import type { ResultPayloadMeta } from '../resultTypes'
import type { BackgroundAsset, BackgroundAssetPage, BackgroundAssetPatch, BackgroundQueryPayload } from './backgrounds'
import type {
  AccessStatus,
  AccessVerification,
  AppData,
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
  MaterialDetail,
  MaterialItemMetaPatch,
  MaterialItem,
  MaterialQueryPayload,
  MaterialVersionEntry,
  MediaConsistencyReport,
  MemoryRating,
  MemoryReview,
  MutationResult,
  OperationJournalEntry,
  PagedResult,
  QuoteClickResult,
  RandomStatsMutationResult,
  RandomStatsRow,
  RecycleEntry,
  SaveGenerationHistoryResult,
} from './appSupport'
import type { AutoTagRule, AutoTagRuleDraft, TagCenterEntry, TagCenterQuery, TagCenterResult } from './tagCenterTypes'
import type { GlobalSearchResponse } from './globalSearchTypes'
import type { ConfigTemplate, ConfigTemplateMutationResult, ConfigTemplateType } from './configTemplateTypes'
import type { AccessAuditState, AccessModeMutationResult, AccessSessionMutationResult, AccessSessionRevokeMode } from './accessAuditTypes'
import type {
  IssueApiTokenResult,
  OpenCapabilitiesState,
  OpenCapabilitySettings,
  OpenWebhookTestResult,
} from './openCapabilitiesTypes'
import type { AnalyticsReport } from './analyticsTypes'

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

type SaveHistoryPayload = {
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

type MemoryExportResult = {
  fileName: string
  mimeType: string
  content: string
}

// 中文注释：是什么：useAccessBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useAccessBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useAccessBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：loadAccessStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadAccessStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadAccessStatus: () => callBackend<AccessStatus>('access_status'),
    // 中文注释：是什么：verifyAccess 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verifyAccess 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    loadAnalyticsReport: (days = 90) =>
      callBackend<AnalyticsReport>('load_analytics_report', { days }),
  }), [])
}

// 中文注释：是什么：useAppBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useAppBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useAppBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：initializeDatabase 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 initializeDatabase 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    initializeDatabase: (config: DbConfig) =>
      callBackend<AppData>('initialize_database', { config }),
    // 中文注释：是什么：loadAppData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadAppData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadAppData: (groupId: number | null) =>
      callBackend<AppData>('load_app_data', { groupId }),
    globalSearch: (query: string, limit = 8) =>
      callBackend<GlobalSearchResponse>('global_search', { query, limit }),
    // 中文注释：是什么：saveAppSettings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveAppSettings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    saveAppSettings: (settings: AppSettings) =>
      callBackend<AppData>('save_app_settings', { settings }),
    // 中文注释：是什么：testConnection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 testConnection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
      callBackend<MutationResult>('apply_config_template', { id, targetGroupId, groupId }),
  }), [])
}

// 中文注释：是什么：useFileBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useFileBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useFileBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：exportTextFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 exportTextFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    exportTextFile: (fileName: string, content: string) =>
      callBackend<string | null>('export_text_file', { fileName, content }),
    // 中文注释：是什么：importTextFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importTextFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    importTextFile: () =>
      callBackend<ImportResult | null>('import_text_file'),
  }), [])
}

// 中文注释：是什么：useDisplayBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useDisplayBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useDisplayBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：recordDisplayObservation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recordDisplayObservation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    recordDisplayObservation: (payload: DisplayObservationPayload) =>
      callBackend('record_display_observation', payload),
  }), [])
}

// 中文注释：是什么：useOpsBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useOpsBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useOpsBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：createBackup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createBackup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    createBackup: () =>
      callBackend<BackupData>('create_backup'),
    // 中文注释：是什么：loadOperationJournal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadOperationJournal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadOperationJournal: (query: number | OperationJournalQuery = 100) =>
      callBackend<OperationJournalEntry[]>(
        'load_operation_journal',
        typeof query === 'number' ? { limit: query } : query,
      ),
    loadDataDiagnostics: (duplicateLimit = 40) =>
      callBackend<DataDiagnostics>('load_data_diagnostics', { duplicateLimit }),
    exportDiagnosticBundle: () =>
      callBackend<DiagnosticBundleExport>('export_diagnostic_bundle'),
    // 中文注释：是什么：loadRecycleBin 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadRecycleBin 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadRecycleBin: (limit = 160) =>
      callBackend<RecycleEntry[]>('load_recycle_bin', { limit }),
    // 中文注释：是什么：restoreBackup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreBackup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    restoreBackup: (backup: BackupData) =>
      callBackend<MutationResult>('restore_backup', { backup }),
    // 中文注释：是什么：restoreRecycleEntry 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreRecycleEntry 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    restoreRecycleEntry: (targetType: string, targetId: number, groupId: number | null) =>
      callBackend<MutationResult>('restore_recycle_entry', { targetType, targetId, groupId }),
    // 中文注释：是什么：runMediaConsistencyCheck 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runMediaConsistencyCheck 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    runMediaConsistencyCheck: () =>
      callBackend<MediaConsistencyReport>('run_media_consistency_check'),
    // 中文注释：是什么：undoOperation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undoOperation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    undoOperation: (operationId: number, groupId: number | null) =>
      callBackend<MutationResult>('undo_operation', { operationId, groupId }),
  }), [])
}

// 中文注释：是什么：useTagBackend 相关的 Hook 函数或回调；为什么：标签中心需要统一编排 Browser/Tauri 后端命令；用处：读取标签中心统计并执行重命名、合并、删除；目的：避免业务组件直接调用 callBackend。
export function useTagBackend() {
  return useMemo(() => ({
    loadTagCenter: (query: TagCenterQuery) =>
      callBackend<TagCenterResult>('load_tag_center', query),
    loadTagSuggestions: (searchTerm: string, limit = 40) =>
      callBackend<TagCenterEntry[]>('load_tag_suggestions', { searchTerm, limit }),
    renameTag: (name: string, newName: string, groupId: number | null) =>
      callBackend<MutationResult>('rename_tag', { name, newName, groupId }),
    mergeTags: (sourceName: string, targetName: string, groupId: number | null) =>
      callBackend<MutationResult>('merge_tags', { sourceName, targetName, groupId }),
    deleteTag: (name: string, groupId: number | null) =>
      callBackend<MutationResult>('delete_tag', { name, groupId }),
    updateTagMeta: (name: string, color: string | null, groupName: string | null, groupId: number | null) =>
      callBackend<MutationResult>('update_tag_meta', { name, color, groupName, groupId }),
    cleanupUnusedTags: (groupId: number | null) =>
      callBackend<MutationResult>('cleanup_unused_tags', { groupId }),
    listAutoTagRules: () =>
      callBackend<AutoTagRule[]>('list_auto_tag_rules'),
    saveAutoTagRule: (rule: AutoTagRuleDraft, groupId: number | null) =>
      callBackend<MutationResult>('save_auto_tag_rule', { ...rule, groupId }),
    deleteAutoTagRule: (id: number, groupId: number | null) =>
      callBackend<MutationResult>('delete_auto_tag_rule', { id, groupId }),
    applyAutoTagRules: (groupId: number | null) =>
      callBackend<MutationResult>('apply_auto_tag_rules', { groupId }),
  }), [])
}

// 中文注释：是什么：useImportBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useImportBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useImportBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：cancelImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cancelImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    cancelImportSession: (sessionId: number) =>
      callBackend<ImportTaskSession>('cancel_import_session', { sessionId }),
    // 中文注释：是什么：checkImportCapacity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 checkImportCapacity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    checkImportCapacity: (estimatedBytes: number) =>
      callBackend<ImportCapacityResult>('check_import_capacity', { estimatedBytes }),
    // 中文注释：是什么：cleanupImportSessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanupImportSessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    cleanupImportSessions: (statuses: ImportSessionStatus[], includeStaging = true) =>
      callBackend<{ deletedCount: number; message: string }>('cleanup_import_sessions', { statuses, includeStaging }),
    // 中文注释：是什么：createImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    createImportSession: (payload: CreateImportSessionPayload) =>
      callBackend<ImportTaskSession>('create_import_session', payload),
    // 中文注释：是什么：enqueueImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 enqueueImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    enqueueImportSession: (sessionId: number, priority?: number) =>
      callBackend<ImportTaskSession>('enqueue_import_session', { sessionId, priority }),
    // 中文注释：是什么：listImportSessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 listImportSessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    listImportSessions: (limit: number, searchTerm: string) =>
      callBackend<ImportTaskSession[]>('list_import_sessions', { limit, searchTerm }),
    loadImportSessionDetail: (id: number) =>
      callBackend<ImportTaskSession>('load_import_session_detail', { id }),
    // 中文注释：是什么：pauseImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pauseImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    pauseImportSession: (sessionId: number) =>
      callBackend<ImportTaskSession>('pause_import_session', { sessionId }),
    // 中文注释：是什么：retryFailedImportItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retryFailedImportItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    retryFailedImportItems: (sessionId: number) =>
      callBackend<ImportTaskSession>('retry_failed_import_items', { sessionId }),
    // 中文注释：是什么：retryImportItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retryImportItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    retryImportItem: (sessionId: number, itemId: number) =>
      callBackend<ImportTaskSession>('retry_import_item', { sessionId, itemId }),
    // 中文注释：是什么：rollbackImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rollbackImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    rollbackImportSession: (sessionId: number) =>
      callBackend<MutationResult>('rollback_import_session', { sessionId }),
    // 中文注释：是什么：stageImportItemAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stageImportItemAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    stageImportItemAsset: (payload: ImportAssetStagePayload) =>
      callBackend('stage_import_item_asset', payload),
    // 中文注释：是什么：updateImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    updateImportSession: (sessionId: number, payload: ImportSessionUpdatePayload) =>
      callBackend<ImportTaskSession>('update_import_session', { sessionId, ...payload }),
    // 中文注释：是什么：updateImportSessionPriority 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateImportSessionPriority 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    updateImportSessionPriority: (sessionId: number, priority: number) =>
      callBackend<ImportTaskSession>('update_import_session_priority', { sessionId, priority }),
    // 中文注释：是什么：upsertImportItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 upsertImportItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    upsertImportItems: (sessionId: number, items: ImportItemDraftPayload[]) =>
      callBackend('upsert_import_items', { sessionId, items }),
  }), [])
}

// 中文注释：是什么：useBackgroundBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useBackgroundBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useBackgroundBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：deleteBackgroundAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteBackgroundAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    deleteBackgroundAsset: (id: number) =>
      callBackend<{ deletedCount: number; message: string }>('delete_background_asset', { id }),
    // 中文注释：是什么：listBackgroundAssets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 listBackgroundAssets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    listBackgroundAssets: (query: BackgroundQueryPayload) =>
      callBackend<BackgroundAssetPage>('list_background_assets', query),
    // 中文注释：是什么：pickBackgroundAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickBackgroundAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    pickBackgroundAsset: (seed: string, previousId: number | null) =>
      callBackend<BackgroundAsset | null>('pick_background_asset', { seed, previousId }),
    // 中文注释：是什么：updateBackgroundAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateBackgroundAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    updateBackgroundAsset: (id: number, patch: BackgroundAssetPatch) =>
      callBackend<BackgroundAsset>('update_background_asset', { id, ...patch }),
    // 中文注释：是什么：uploadBackgroundAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 uploadBackgroundAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    uploadBackgroundAsset: (payload: Record<string, unknown>) =>
      callBackend<BackgroundAsset>('upload_background_asset', payload),
  }), [])
}

// 中文注释：是什么：useMaterialBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMaterialBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useMaterialBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：addItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    addItems: (groupId: number, rawText: string, autoDeduplicate: boolean) =>
      callBackend<MutationResult>('add_items', { groupId, rawText, autoDeduplicate }),
    addComplexItems: (groupId: number, entries: ComplexMaterialPayload[], autoDeduplicate = true) =>
      callBackend<MutationResult>('add_complex_items', { groupId, entries, autoDeduplicate }),
    // 中文注释：是什么：batchDeleteItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batchDeleteItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    batchDeleteItems: (ids: number[], groupId: number | null) =>
      callBackend<MutationResult>('batch_delete_items', { ids, groupId }),
    // 中文注释：是什么：batchUpdateItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batchUpdateItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    batchUpdateItems: (ids: number[], enabled: boolean, groupId: number | null) =>
      callBackend<MutationResult>('batch_update_items', { ids, enabled, groupId }),
    batchReplaceItems: (ids: number[], groupId: number | null, findText: string, replaceText: string) =>
      callBackend<MutationResult>('batch_replace_items', { ids, groupId, findText, replaceText }),
    batchUpdateItemWeights: (ids: number[], groupId: number | null, weight: number) =>
      callBackend<MutationResult>('batch_update_item_weights', { ids, groupId, weight }),
    // 中文注释：是什么：clearGroupItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearGroupItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    clearGroupItems: (groupId: number) =>
      callBackend<MutationResult>('clear_group_items', { groupId }),
    // 中文注释：是什么：createGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    createGroup: (name: string) =>
      callBackend<MutationResult>('create_group', { name }),
    copyGroup: (id: number, name?: string) =>
      callBackend<MutationResult>('copy_group', { id, name }),
    // 中文注释：是什么：deleteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    deleteGroup: (id: number) =>
      callBackend<MutationResult>('delete_group', { id }),
    archiveGroup: (id: number, archived = true) =>
      callBackend<MutationResult>('archive_group', { id, archived }),
    // 中文注释：是什么：deleteItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    deleteItem: (id: number) =>
      callBackend<MutationResult>('delete_item', { id }),
    // 中文注释：是什么：getMaterialDetail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 getMaterialDetail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    getMaterialDetail: (id: number) =>
      callBackend<MaterialDetail>('get_material_detail', { id }),
    // 中文注释：是什么：loadMaterialPage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMaterialPage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadMaterialPage: (query: MaterialQueryPayload) =>
      callBackend<PagedResult<MaterialItem>>('load_material_page', query),
    // 中文注释：是什么：loadMaterialVersions 的函数实现；为什么：素材详情需要复用后端 data_versions 快照；用处：读取单条素材的版本时间线；目的：让版本入口通过统一后端 hook 调用。
    loadMaterialVersions: (targetId: number, limit = 30) =>
      callBackend<MaterialVersionEntry[]>('load_material_versions', { targetType: 'material_item', targetId, limit }),
    restoreMaterialVersion: (versionId: number, targetId: number, groupId: number | null) =>
      callBackend<MutationResult>('restore_material_version', { versionId, targetId, groupId }),
    // 中文注释：是什么：loadItemsForGroups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadItemsForGroups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadItemsForGroups: (groupIds: number[]) =>
      callBackend<MaterialItem[]>('load_items_for_groups', { groupIds }),
    // 中文注释：是什么：moveItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 moveItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    moveItems: (ids: number[], targetGroupId: number, groupId: number | null) =>
      callBackend<MutationResult>('move_items', { ids, targetGroupId, groupId }),
    mergeGroups: (sourceGroupIds: number[], targetGroupId: number, archiveSources = true) =>
      callBackend<MutationResult>('merge_groups', { sourceGroupIds, targetGroupId, archiveSources }),
    moveItemsToNewGroup: (ids: number[], groupId: number | null, name: string) =>
      callBackend<MutationResult>('move_items_to_new_group', { ids, groupId, name }),
    // 中文注释：是什么：renameGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 renameGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    renameGroup: (id: number, name: string) =>
      callBackend<MutationResult>('rename_group', { id, name }),
    // 中文注释：是什么：saveGroupDisplayConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveGroupDisplayConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    saveGroupDisplayConfig: (id: number, displayConfig: MaterialGroupDisplayConfig) =>
      callBackend<MutationResult>('save_group_display_config', { id, displayConfig }),
    // 中文注释：是什么：updateComplexItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateComplexItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    updateComplexItem: (payload: Record<string, unknown>) =>
      callBackend<MutationResult>('update_complex_item', payload),
    // 中文注释：是什么：updateItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    updateItem: (id: number, value: string, enabled: boolean, weight: number) =>
      callBackend<MutationResult>('update_item', { id, value, enabled, weight }),
    updateItemMeta: (id: number, patch: MaterialItemMetaPatch) =>
      callBackend<MutationResult>('update_item_meta', { id, ...patch }),
  }), [])
}

// 中文注释：是什么：useGenerationBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useGenerationBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useGenerationBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：clearRandomStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearRandomStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    clearRandomStats: (groupId?: number | null) =>
      callBackend<RandomStatsMutationResult>('clear_random_stats', { groupId: groupId ?? undefined }),
    // 中文注释：是什么：deletePreset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deletePreset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    deletePreset: (id: number, groupId: number | null) =>
      callBackend<MutationResult>('delete_preset', { id, groupId }),
    // 中文注释：是什么：loadRandomStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadRandomStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadRandomStats: (groupId?: number | null) =>
      callBackend<RandomStatsRow[]>('load_random_stats', { groupId: groupId ?? undefined }),
    // 中文注释：是什么：saveGenerationHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveGenerationHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    saveGenerationHistory: (payload: SaveHistoryPayload) =>
      callBackend<SaveGenerationHistoryResult>('save_generation_history', payload),
    // 中文注释：是什么：savePreset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 savePreset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    savePreset: (payload: {
      name: string
      countRequested: number
      allowRepeat: boolean
      outputFormat: ExtendedOutputFormat
      outputTemplate: string
      includeIndex: boolean
      groupId: number | null
    }) => callBackend<MutationResult>('save_preset', payload),
  }), [])
}

// 中文注释：是什么：useHistoryBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useHistoryBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useHistoryBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：clearHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    clearHistory: (query: HistoryQueryPayload) =>
      callBackend<AppData>('clear_history', query),
    // 中文注释：是什么：deleteHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    deleteHistory: (id: number, groupId: number | null) =>
      callBackend<AppData>('delete_history', { id, groupId }),
    // 中文注释：是什么：loadHistoryDetail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistoryDetail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadHistoryDetail: (id: number) =>
      callBackend<HistoryResultDetail>('load_history_detail', { id }),
    // 中文注释：是什么：loadHistoryPage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistoryPage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadHistoryPage: (query: HistoryQueryPayload) =>
      callBackend<PagedResult<GenerationHistory>>('load_history_page', query),
    // 中文注释：是什么：loadHistoryResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistoryResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadHistoryResult: (id: number) =>
      callBackend<string>('load_history_result', { id }),
    // 中文注释：是什么：toggleHistoryFavorite 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggleHistoryFavorite 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    toggleHistoryFavorite: (id: number, favorite: boolean, groupId: number | null) =>
      callBackend<MutationResult>('toggle_history_favorite', { id, favorite, groupId }),
  }), [])
}

// 中文注释：是什么：useMemoryBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemoryBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useMemoryBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：backfillMemoryPlans 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfillMemoryPlans 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    backfillMemoryPlans: (groupId: number | null) =>
      callBackend<MutationResult>('backfill_memory_plans', { groupId }),
    // 中文注释：是什么：loadMemoryTimeline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMemoryTimeline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    loadMemoryTimeline: (historyId: number) =>
      callBackend<MemoryReview[]>('load_memory_timeline', { historyId }),
    // 中文注释：是什么：rateMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rateMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    rateMemoryReview: (id: number, rating: MemoryRating, requestId: string, groupId: number | null) =>
      callBackend<MutationResult>('rate_memory_review', { id, rating, requestId, groupId }),
    // 中文注释：是什么：undoLastMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undoLastMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    undoLastMemoryReview: (groupId: number | null) =>
      callBackend<MutationResult>('undo_last_memory_review', { groupId }),
    updateMemoryPlanNote: (planId: number, note: string, groupId: number | null) =>
      callBackend<MutationResult>('update_memory_plan_note', { planId, note, groupId }),
    batchHandleMemoryLeeches: (action: 'postpone' | 'reset', postponedUntil: string | null, groupId: number | null) =>
      callBackend<MutationResult>('batch_handle_memory_leeches', { action, postponedUntil, groupId }),
    adjustMemoryWeights: (groupId: number | null) =>
      callBackend<MutationResult>('adjust_memory_weights', { groupId }),
    exportMemoryReviews: () =>
      callBackend<MemoryExportResult>('export_memory_reviews'),
    // 中文注释：是什么：updateMemoryReviewStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateMemoryReviewStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    updateMemoryReviewStatus: (
      id: number,
      status: MemoryReview['status'],
      postponedUntil: string | null,
      groupId: number | null,
    ) => callBackend<MutationResult>('update_memory_review_status', { id, status, postponedUntil, groupId }),
  }), [])
}

// 中文注释：是什么：useQuoteBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useQuoteBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useQuoteBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：addQuotes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addQuotes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    addQuotes: (groupId: number, rawText: string, autoDeduplicate: boolean, materialGroupId: number | null) =>
      callBackend<MutationResult>('add_quotes', { groupId, rawText, autoDeduplicate, materialGroupId }),
    // 中文注释：是什么：createQuoteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createQuoteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    createQuoteGroup: (name: string, materialGroupId: number | null) =>
      callBackend<MutationResult>('create_quote_group', { name, materialGroupId }),
    // 中文注释：是什么：deleteQuote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteQuote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    deleteQuote: (id: number, materialGroupId: number | null) =>
      callBackend<MutationResult>('delete_quote', { id, materialGroupId }),
    // 中文注释：是什么：deleteQuoteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleteQuoteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    deleteQuoteGroup: (id: number, materialGroupId: number | null) =>
      callBackend<MutationResult>('delete_quote_group', { id, materialGroupId }),
    // 中文注释：是什么：recordQuoteClick 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recordQuoteClick 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    recordQuoteClick: (id: number) =>
      callBackend<QuoteClickResult>('record_quote_click', { id }),
    // 中文注释：是什么：renameQuoteGroup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 renameQuoteGroup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    renameQuoteGroup: (id: number, name: string, materialGroupId: number | null) =>
      callBackend<MutationResult>('rename_quote_group', { id, name, materialGroupId }),
    // 中文注释：是什么：updateQuote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateQuote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    updateQuote: (
      id: number,
      value: string,
      enabled: boolean,
      weight: number,
      pinned: boolean,
      materialGroupId: number | null,
    ) => callBackend<MutationResult>('update_quote', { id, value, enabled, weight, pinned, materialGroupId }),
  }), [])
}

// 中文注释：是什么：useRandomSelectionBackend 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useRandomSelectionBackend 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
export function useRandomSelectionBackend() {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => ({
    // 中文注释：是什么：generateServerRandomSelection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generateServerRandomSelection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    generateServerRandomSelection: (payload: {
      groupId: number | null
      groupIds?: number[]
      rule: RandomSelectionRule
      previous: RandomPreviousState
      recentHistoryLimit?: number
    }) => callBackend<RandomSelectionResult<MaterialItem>>('generate_random_selection', payload),
  }), [])
}
