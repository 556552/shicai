import { useMemo } from 'react'
import { callBackend } from '../backend'
import type { ExtendedOutputFormat } from '../random'
import type { RandomSelectionResult, RandomSelectionRule } from '../randomEngine'
import type { MaterialGroupDisplayConfig } from '../displayEngine'
import type { ResultPayloadMeta } from '../resultTypes'
import type { BackgroundAsset, BackgroundAssetPage, BackgroundAssetPatch, BackgroundQueryPayload } from './backgrounds'
import type {
  AccessStatus,
  AccessVerification,
  AppData,
  AppSettings,
  BackupData,
  ConnectionStatus,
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
  MaterialItem,
  MaterialQueryPayload,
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
  countRequested: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  includeIndex: boolean
  result: string
  resultItemIds: number[]
  resultMeta: ResultPayloadMeta
  ruleSnapshot: GenerationRuleSnapshot
}

export function useAccessBackend() {
  return useMemo(() => ({
    loadAccessStatus: () => callBackend<AccessStatus>('access_status'),
    verifyAccess: (password: string) =>
      callBackend<AccessVerification>('verify_access', { password }),
  }), [])
}

export function useAppBackend() {
  return useMemo(() => ({
    initializeDatabase: (config: DbConfig) =>
      callBackend<AppData>('initialize_database', { config }),
    loadAppData: (groupId: number | null) =>
      callBackend<AppData>('load_app_data', { groupId }),
    saveAppSettings: (settings: AppSettings) =>
      callBackend<AppData>('save_app_settings', { settings }),
    testConnection: (config: DbConfig) =>
      callBackend<ConnectionStatus>('test_connection', { config }),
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

export function useOpsBackend() {
  return useMemo(() => ({
    createBackup: () =>
      callBackend<BackupData>('create_backup'),
    loadOperationJournal: (limit = 12) =>
      callBackend<OperationJournalEntry[]>('load_operation_journal', { limit }),
    loadRecycleBin: (limit = 12) =>
      callBackend<RecycleEntry[]>('load_recycle_bin', { limit }),
    restoreBackup: (backup: BackupData) =>
      callBackend<MutationResult>('restore_backup', { backup }),
    restoreRecycleEntry: (targetType: string, targetId: number, groupId: number | null) =>
      callBackend<MutationResult>('restore_recycle_entry', { targetType, targetId, groupId }),
    runMediaConsistencyCheck: () =>
      callBackend<MediaConsistencyReport>('run_media_consistency_check'),
    undoOperation: (operationId: number, groupId: number | null) =>
      callBackend<MutationResult>('undo_operation', { operationId, groupId }),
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
    listImportSessions: (limit: number, searchTerm: string) =>
      callBackend<ImportTaskSession[]>('list_import_sessions', { limit, searchTerm }),
    pauseImportSession: (sessionId: number) =>
      callBackend<ImportTaskSession>('pause_import_session', { sessionId }),
    retryFailedImportItems: (sessionId: number) =>
      callBackend<ImportTaskSession>('retry_failed_import_items', { sessionId }),
    retryImportItem: (sessionId: number, itemId: number) =>
      callBackend<ImportTaskSession>('retry_import_item', { sessionId, itemId }),
    rollbackImportSession: (sessionId: number) =>
      callBackend<MutationResult>('rollback_import_session', { sessionId }),
    stageImportItemAsset: (payload: ImportAssetStagePayload) =>
      callBackend('stage_import_item_asset', payload),
    updateImportSession: (sessionId: number, payload: ImportSessionUpdatePayload) =>
      callBackend<ImportTaskSession>('update_import_session', { sessionId, ...payload }),
    updateImportSessionPriority: (sessionId: number, priority: number) =>
      callBackend<ImportTaskSession>('update_import_session_priority', { sessionId, priority }),
    upsertImportItems: (sessionId: number, items: ImportItemDraftPayload[]) =>
      callBackend('upsert_import_items', { sessionId, items }),
  }), [])
}

export function useBackgroundBackend() {
  return useMemo(() => ({
    deleteBackgroundAsset: (id: number) =>
      callBackend<{ deletedCount: number; message: string }>('delete_background_asset', { id }),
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

export function useMaterialBackend() {
  return useMemo(() => ({
    addItems: (groupId: number, rawText: string, autoDeduplicate: boolean) =>
      callBackend<MutationResult>('add_items', { groupId, rawText, autoDeduplicate }),
    batchDeleteItems: (ids: number[], groupId: number | null) =>
      callBackend<MutationResult>('batch_delete_items', { ids, groupId }),
    batchUpdateItems: (ids: number[], enabled: boolean, groupId: number | null) =>
      callBackend<MutationResult>('batch_update_items', { ids, enabled, groupId }),
    clearGroupItems: (groupId: number) =>
      callBackend<MutationResult>('clear_group_items', { groupId }),
    createGroup: (name: string) =>
      callBackend<MutationResult>('create_group', { name }),
    deleteGroup: (id: number) =>
      callBackend<MutationResult>('delete_group', { id }),
    deleteItem: (id: number) =>
      callBackend<MutationResult>('delete_item', { id }),
    getMaterialDetail: (id: number) =>
      callBackend<MaterialDetail>('get_material_detail', { id }),
    loadMaterialPage: (query: MaterialQueryPayload) =>
      callBackend<PagedResult<MaterialItem>>('load_material_page', query),
    loadItemsForGroups: (groupIds: number[]) =>
      callBackend<MaterialItem[]>('load_items_for_groups', { groupIds }),
    moveItems: (ids: number[], targetGroupId: number, groupId: number | null) =>
      callBackend<MutationResult>('move_items', { ids, targetGroupId, groupId }),
    renameGroup: (id: number, name: string) =>
      callBackend<MutationResult>('rename_group', { id, name }),
    saveGroupDisplayConfig: (id: number, displayConfig: MaterialGroupDisplayConfig) =>
      callBackend<MutationResult>('save_group_display_config', { id, displayConfig }),
    updateComplexItem: (payload: Record<string, unknown>) =>
      callBackend<MutationResult>('update_complex_item', payload),
    updateItem: (id: number, value: string, enabled: boolean, weight: number) =>
      callBackend<MutationResult>('update_item', { id, value, enabled, weight }),
  }), [])
}

export function useGenerationBackend() {
  return useMemo(() => ({
    clearRandomStats: (groupId?: number | null) =>
      callBackend<RandomStatsMutationResult>('clear_random_stats', { groupId: groupId ?? undefined }),
    deletePreset: (id: number, groupId: number | null) =>
      callBackend<MutationResult>('delete_preset', { id, groupId }),
    loadRandomStats: (groupId?: number | null) =>
      callBackend<RandomStatsRow[]>('load_random_stats', { groupId: groupId ?? undefined }),
    saveGenerationHistory: (payload: SaveHistoryPayload) =>
      callBackend<SaveGenerationHistoryResult>('save_generation_history', payload),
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

export function useHistoryBackend() {
  return useMemo(() => ({
    clearHistory: (query: HistoryQueryPayload) =>
      callBackend<AppData>('clear_history', query),
    deleteHistory: (id: number, groupId: number | null) =>
      callBackend<AppData>('delete_history', { id, groupId }),
    loadHistoryDetail: (id: number) =>
      callBackend<HistoryResultDetail>('load_history_detail', { id }),
    loadHistoryPage: (query: HistoryQueryPayload) =>
      callBackend<PagedResult<GenerationHistory>>('load_history_page', query),
    loadHistoryResult: (id: number) =>
      callBackend<string>('load_history_result', { id }),
    toggleHistoryFavorite: (id: number, favorite: boolean, groupId: number | null) =>
      callBackend<MutationResult>('toggle_history_favorite', { id, favorite, groupId }),
  }), [])
}

export function useMemoryBackend() {
  return useMemo(() => ({
    backfillMemoryPlans: (groupId: number | null) =>
      callBackend<MutationResult>('backfill_memory_plans', { groupId }),
    loadMemoryTimeline: (historyId: number) =>
      callBackend<MemoryReview[]>('load_memory_timeline', { historyId }),
    rateMemoryReview: (id: number, rating: MemoryRating, requestId: string, groupId: number | null) =>
      callBackend<MutationResult>('rate_memory_review', { id, rating, requestId, groupId }),
    undoLastMemoryReview: (groupId: number | null) =>
      callBackend<MutationResult>('undo_last_memory_review', { groupId }),
    updateMemoryReviewStatus: (
      id: number,
      status: MemoryReview['status'],
      postponedUntil: string | null,
      groupId: number | null,
    ) => callBackend<MutationResult>('update_memory_review_status', { id, status, postponedUntil, groupId }),
  }), [])
}

export function useQuoteBackend() {
  return useMemo(() => ({
    addQuotes: (groupId: number, rawText: string, autoDeduplicate: boolean, materialGroupId: number | null) =>
      callBackend<MutationResult>('add_quotes', { groupId, rawText, autoDeduplicate, materialGroupId }),
    createQuoteGroup: (name: string, materialGroupId: number | null) =>
      callBackend<MutationResult>('create_quote_group', { name, materialGroupId }),
    deleteQuote: (id: number, materialGroupId: number | null) =>
      callBackend<MutationResult>('delete_quote', { id, materialGroupId }),
    deleteQuoteGroup: (id: number, materialGroupId: number | null) =>
      callBackend<MutationResult>('delete_quote_group', { id, materialGroupId }),
    recordQuoteClick: (id: number) =>
      callBackend<QuoteClickResult>('record_quote_click', { id }),
    renameQuoteGroup: (id: number, name: string, materialGroupId: number | null) =>
      callBackend<MutationResult>('rename_quote_group', { id, name, materialGroupId }),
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

export function useRandomSelectionBackend() {
  return useMemo(() => ({
    generateServerRandomSelection: (payload: {
      groupId: number | null
      groupIds?: number[]
      rule: RandomSelectionRule
      previous: { selectedItemIds: number[]; selectedUniqueKeys: string[] }
    }) => callBackend<RandomSelectionResult<MaterialItem>>('generate_random_selection', payload),
  }), [])
}
