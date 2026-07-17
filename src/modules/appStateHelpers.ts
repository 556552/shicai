import { useCallback, useReducer } from 'react'
import { assertBackendRequestActive, BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES, type BackendRequestOptions } from '../backend'
import type { ResultDisplayMode } from '../displayEngine'
import type { ExtendedOutputFormat } from '../random'
import type { RandomSelection } from '../randomEngine'
import type { MaterialAsset, MediaHistoryPayload, ResultDensity, ResultPayloadMeta } from '../resultTypes'
import {
  MEDIA_RESULT_PAGE_SIZE,
  dateStamp,
  formatFileSize,
  type GenerationRuleSnapshot,
  type HistoryQueryPayload,
  type MaterialItem,
  type MaterialDetail,
  type MaterialQueryPayload,
  type MaterialVersionEntry,
  type MaterialVersionSnapshot,
  type ResultSource,
  resultPayloadFromSelections,
} from './appSupport'
import type { BackgroundQueryPayload } from './backgrounds'
import type { MaterialDetailMode } from './materialDetailDialog'

export type StateUpdate<T> = T | ((current: T) => T)

export type MaterialDetailVersionState = {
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

export type ResultDraftRow = {
  key: string
  selection: RandomSelection<MaterialItem>
  value: string
  locked: boolean
}

export async function hydrateResultDraftMedia({
  loadMaterialDetail,
  meta,
  rows,
  signal,
  statusOk,
}: {
  loadMaterialDetail: (id: number, options?: BackendRequestOptions) => Promise<MaterialDetail>
  meta: ResultPayloadMeta
  rows: ResultDraftRow[]
  signal?: AbortSignal
  statusOk: boolean
}) {
  const payload = resultPayloadFromSelections(rows.map((row) => row.selection), meta)
  const assets: MaterialAsset[] = []
  rows.forEach((row) => {
    const item = row.selection.item
    const payloadItem = payload.items[String(item.id)]
    if (payloadItem && item.itemType !== 'image' && item.itemType !== 'gallery') payloadItem.text = row.value
  })
  if (!statusOk) return { payload, assets }

  const loadedItemIds = new Set<number>()
  for (const row of rows) {
    assertBackendRequestActive(signal)
    const item = row.selection.item
    const payloadItem = payload.items[String(item.id)]
    if (!item.assetCount || loadedItemIds.has(item.id)) continue
    loadedItemIds.add(item.id)
    const detail = await loadMaterialDetail(item.id, { signal }).catch(() => {
      assertBackendRequestActive(signal)
      return null
    })
    if (!detail) continue
    if (payloadItem) payloadItem.assetIds = detail.assets.map((asset) => asset.id)
    assets.push(...detail.assets)
  }
  return { payload, assets }
}

export type RandomQuotaRule = {
  scope: 'group' | 'tag' | 'type'
  value: string | number
  count: number
  label: string
}

export type AdvancedRandomState = {
  groupQuotas: Record<number, number>
  randomTagFilter: string
  randomTypeFilter: '' | MaterialItem['itemType']
  randomTagQuotaText: string
  randomTypeQuotaText: string
  recentHistoryExcludeCount: number
}

export type ResultDraftState = {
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

export const MATERIAL_PAGE_SIZE = 120
export const MATERIAL_LIBRARY_PAGE_SIZE = 80
export const HISTORY_PAGE_SIZE = 80
export const BACKGROUND_ASSET_PAGE_SIZE = 80

const MATERIAL_TYPE_OPTIONS: Array<{ value: MaterialItem['itemType']; label: string }> = [
  { value: 'text', label: '文本' },
  { value: 'image', label: '单图' },
  { value: 'gallery', label: '多图' },
  { value: 'mixed', label: '图文' },
]

export const DEFAULT_MATERIAL_DETAIL_VERSION_STATE: MaterialDetailVersionState = {
  mode: 'preview',
  versions: [],
  selectedVersionId: null,
  loading: false,
  errorMessage: '',
  restoringVersionId: null,
}

export const DEFAULT_ADVANCED_RANDOM_STATE: AdvancedRandomState = {
  groupQuotas: {},
  randomTagFilter: '',
  randomTypeFilter: '',
  randomTagQuotaText: '',
  randomTypeQuotaText: '',
  recentHistoryExcludeCount: 0,
}

export const DEFAULT_RESULT_DRAFT_STATE: ResultDraftState = {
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

function applyStateUpdate<T>(current: T, update: StateUpdate<T>) {
  return typeof update === 'function' ? (update as (current: T) => T)(current) : update
}

export function materialDetailVersionStateReducer(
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

export function objectStateReducer<State extends object>(state: State, action: ObjectStateAction<State>): State {
  const currentValue = state[action.key]
  const nextValue = applyStateUpdate(currentValue, action.value as StateUpdate<typeof currentValue>)
  if (Object.is(currentValue, nextValue)) return state
  return { ...state, [action.key]: nextValue }
}

export function updateObjectState<State extends object, Key extends keyof State>(
  dispatch: (action: ObjectStateAction<State>) => void,
  key: Key,
  value: StateUpdate<State[Key]>,
) {
  dispatch({ key, value: value as StateUpdate<State[keyof State]> })
}

export function useAdvancedRandomState() {
  const [advancedRandomState, dispatchAdvancedRandomState] = useReducer(
    objectStateReducer<AdvancedRandomState>,
    DEFAULT_ADVANCED_RANDOM_STATE,
  )
  const setGroupQuotas = useCallback((value: StateUpdate<AdvancedRandomState['groupQuotas']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'groupQuotas', value), [])
  const setRandomTagFilter = useCallback((value: StateUpdate<AdvancedRandomState['randomTagFilter']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'randomTagFilter', value), [])
  const setRandomTypeFilter = useCallback((value: StateUpdate<AdvancedRandomState['randomTypeFilter']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'randomTypeFilter', value), [])
  const setRandomTagQuotaText = useCallback((value: StateUpdate<AdvancedRandomState['randomTagQuotaText']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'randomTagQuotaText', value), [])
  const setRandomTypeQuotaText = useCallback((value: StateUpdate<AdvancedRandomState['randomTypeQuotaText']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'randomTypeQuotaText', value), [])
  const setRecentHistoryExcludeCount = useCallback((value: StateUpdate<AdvancedRandomState['recentHistoryExcludeCount']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'recentHistoryExcludeCount', value), [])
  return {
    advancedRandomState,
    groupQuotas: advancedRandomState.groupQuotas,
    randomTagFilter: advancedRandomState.randomTagFilter,
    randomTypeFilter: advancedRandomState.randomTypeFilter,
    randomTagQuotaText: advancedRandomState.randomTagQuotaText,
    randomTypeQuotaText: advancedRandomState.randomTypeQuotaText,
    recentHistoryExcludeCount: advancedRandomState.recentHistoryExcludeCount,
    setGroupQuotas,
    setRandomTagFilter,
    setRandomTypeFilter,
    setRandomTagQuotaText,
    setRandomTypeQuotaText,
    setRecentHistoryExcludeCount,
  }
}

export function useResultDraftState() {
  const [resultDraftState, dispatchResultDraftState] = useReducer(
    objectStateReducer<ResultDraftState>,
    DEFAULT_RESULT_DRAFT_STATE,
  )
  const setResultRows = useCallback((value: StateUpdate<ResultDraftState['resultRows']>) =>
    updateObjectState(dispatchResultDraftState, 'resultRows', value), [])
  const setResultEditMode = useCallback((value: StateUpdate<ResultDraftState['resultEditMode']>) =>
    updateObjectState(dispatchResultDraftState, 'resultEditMode', value), [])
  const setResultSetName = useCallback((value: StateUpdate<ResultDraftState['resultSetName']>) =>
    updateObjectState(dispatchResultDraftState, 'resultSetName', value), [])
  const setResultText = useCallback((value: StateUpdate<ResultDraftState['resultText']>) =>
    updateObjectState(dispatchResultDraftState, 'resultText', value), [])
  const setResultCount = useCallback((value: StateUpdate<ResultDraftState['resultCount']>) =>
    updateObjectState(dispatchResultDraftState, 'resultCount', value), [])
  const setResultDisplayFormat = useCallback((value: StateUpdate<ResultDraftState['resultDisplayFormat']>) =>
    updateObjectState(dispatchResultDraftState, 'resultDisplayFormat', value), [])
  const setResultDisplayIncludeIndex = useCallback((value: StateUpdate<ResultDraftState['resultDisplayIncludeIndex']>) =>
    updateObjectState(dispatchResultDraftState, 'resultDisplayIncludeIndex', value), [])
  const setResultMediaPayload = useCallback((value: StateUpdate<ResultDraftState['resultMediaPayload']>) =>
    updateObjectState(dispatchResultDraftState, 'resultMediaPayload', value), [])
  const setResultMediaAssets = useCallback((value: StateUpdate<ResultDraftState['resultMediaAssets']>) =>
    updateObjectState(dispatchResultDraftState, 'resultMediaAssets', value), [])
  const setResultRuleSnapshot = useCallback((value: StateUpdate<ResultDraftState['resultRuleSnapshot']>) =>
    updateObjectState(dispatchResultDraftState, 'resultRuleSnapshot', value), [])
  const setResultMediaVisibleLimit = useCallback((value: StateUpdate<ResultDraftState['resultMediaVisibleLimit']>) =>
    updateObjectState(dispatchResultDraftState, 'resultMediaVisibleLimit', value), [])
  const setResultSource = useCallback((value: StateUpdate<ResultDraftState['resultSource']>) =>
    updateObjectState(dispatchResultDraftState, 'resultSource', value), [])
  const setResultDensity = useCallback((value: StateUpdate<ResultDraftState['resultDensity']>) =>
    updateObjectState(dispatchResultDraftState, 'resultDensity', value), [])
  const setResultDisplayMode = useCallback((value: StateUpdate<ResultDraftState['resultDisplayMode']>) =>
    updateObjectState(dispatchResultDraftState, 'resultDisplayMode', value), [])
  return {
    resultDraftState,
    ...resultDraftState,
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
  }
}

function isJsonBackupFile(file: File) {
  const name = file.name.toLowerCase()
  if (name.endsWith('.zip')) return false
  return name.endsWith('.json') || file.type.includes('json') || file.type === 'text/plain'
}

export function validateBrowserBackupRestoreFiles(files: File[]) {
  const oversizedJson = files.find((file) =>
    isJsonBackupFile(file) && file.size > BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES,
  )
  if (oversizedJson) {
    throw new Error(
      `JSON 备份文件过大：${oversizedJson.name} ${formatFileSize(oversizedJson.size)}，浏览器 JSON 恢复上限 ${formatFileSize(BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES)}。请使用 ZIP 完整备份恢复。`,
    )
  }
}

export function materialVersionRestoreText(snapshot: MaterialVersionSnapshot) {
  if (snapshot.itemType === 'image' || snapshot.itemType === 'gallery') return ''
  return `${snapshot.value ?? ''}`
}

export function materialQueryKey(query: MaterialQueryPayload) {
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

export function defaultMaterialQueryKey(groupId: number | null) {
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

export function historyQueryKey(query: HistoryQueryPayload) {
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

export function defaultHistoryQueryKey(groupId: number | null) {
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

export function defaultBackgroundQuery(): BackgroundQueryPayload {
  return {
    searchTerm: '',
    statusFilter: 'all',
    motionFilter: 'all',
    sortMode: 'updated_desc',
    limit: BACKGROUND_ASSET_PAGE_SIZE,
    offset: 0,
  }
}

export function normalizedFilterText(value: unknown) {
  return `${value ?? ''}`.trim().replace(/^#+/, '').toLowerCase()
}

export function parseQuotaText(text: string, scope: 'tag' | 'type'): RandomQuotaRule[] {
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

export function positiveQuotaEntries(quotas: Record<number, number>) {
  return Object.entries(quotas)
    .map(([groupId, count]) => [Number(groupId), Math.max(0, Math.floor(Number(count) || 0))] as const)
    .filter(([groupId, count]) => Number.isFinite(groupId) && groupId > 0 && count > 0)
}

export function resultDraftRowsFromSelections(selections: RandomSelection<MaterialItem>[], locked = false): ResultDraftRow[] {
  return selections.map((selection, index) => ({
    key: `${selection.id}:${selection.uniqueKey}:${index}:${Date.now()}`,
    selection,
    value: selection.value,
    locked,
  }))
}

export function generatedResultName(sourceName: string, count: number) {
  const stamp = dateStamp().replaceAll('-', '').replaceAll(':', '').replace(/\s+/g, '-')
  return `${sourceName || '生成结果'}-${count}条-${stamp}`
}
