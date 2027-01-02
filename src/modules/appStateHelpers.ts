import { useCallback, useReducer } from 'react'
import { assertBackendRequestActive, BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES, type BackendRequestOptions } from '../backend'
import type { ResultDisplayMode } from '../displayEngine'
import { formatResult, type ExtendedOutputFormat } from '../random'
import { renderMaterialFieldTemplate } from '../customFields'
import type { RandomSelection } from '../randomEngine'
import type { MaterialAsset, MediaHistoryPayload, ResultDensity, ResultPayloadMeta } from '../resultTypes'
import type { SourceArtifactDraft } from '../sourceArtifact'
import {
  MEDIA_RESULT_PAGE_SIZE,
  dateStamp,
  formatFileSize,
  readSmartSeparatorSettings,
  type AppData,
  type ComplexMaterialDraft,
  type GenerationRuleSnapshot,
  type HistoryQueryPayload,
  type MaterialInputMode,
  type MaterialItem,
  type MaterialGroup,
  type MaterialDetail,
  type MaterialQueryPayload,
  type MaterialVersionEntry,
  type MaterialVersionSnapshot,
  type QuoteSortMode,
  type QuoteStatusFilter,
  type ResultSource,
  type SmartSeparatorPreviewState,
  type SmartSeparatorSettings,
  resultPayloadFromSelections,
} from './appSupport'
import { runBoundedTasks } from './runBoundedTasks'
import { RESULT_MEDIA_LOAD_CONCURRENCY } from './appRuntimeConstants'
import { DEFAULT_MATERIAL_SORT_MODE } from './materialSequence'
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
  | { type: 'reset'; preserveMode?: boolean }
  | { type: 'setMode'; mode: MaterialDetailMode }
  | { type: 'loadStart' }
  | { type: 'loadSuccess'; versions: MaterialVersionEntry[] }
  | { type: 'loadError'; message: string }
  | { type: 'select'; versionId: number }
  | { type: 'restoreStart'; versionId: number }
  | { type: 'restoreEnd' }

export type ResultDraftRow = {
  key: string
  selection: RandomSelection<MaterialItem> & { resultAssets?: MaterialAsset[] }
  value: string
  locked: boolean
}

/** 结果草稿共用格式化；可选预算在拼接前校验，不依赖生成状态或持久化。 */
export function formatResultDraftRows(rows: ResultDraftRow[], {
  format, includeIndex: includeRowIndex, template, maxLength, maxTemplateOperations,
}: { format: ExtendedOutputFormat; includeIndex: boolean; template: string; maxLength?: number; maxTemplateOperations?: number }, groups: ReadonlyArray<Pick<MaterialGroup, 'id' | 'fieldSchema'>> = []) {
  if (format !== 'template') {
    if (maxLength !== undefined) {
      // 分隔符、序号和表头也属于输出预算，合并前即可确认最终大小。
      let length = Math.max(0, rows.length - 1) * (format === 'comma' ? 2 : 1)
      if (format === 'table' && includeRowIndex) length += '序号\t内容'.length + Number(rows.length > 0)
      for (const [index, row] of rows.entries()) {
        length += row.value.length + (includeRowIndex ? String(index + 1).length + (format === 'table' ? 1 : 2) : 0)
        if (length > maxLength) throw new Error('生成结果过长，请减少生成数量或缩短输出模板')
      }
      if (length > maxLength) throw new Error('生成结果过长，请减少生成数量或缩短输出模板')
    }
    return formatResult(rows.map((row) => row.value), format, includeRowIndex, template)
  }
  if (maxTemplateOperations !== undefined && rows.length) {
    // 空字段和未知占位符仍消耗解析时间；先扫描一次，限制跨结果的总展开次数。
    const tokens = /\{[^{}]+\}/g
    const source = template || '{内容}'
    let operations = 0
    while (tokens.test(source)) {
      operations += rows.length
      if (operations > maxTemplateOperations) throw new Error('输出模板过于复杂，请减少生成数量或模板占位符')
    }
  }
  const fieldSchemas = new Map(groups.map((group) => [group.id, group.fieldSchema]))
  let remaining = maxLength ?? Infinity
  return rows.map((row, index) => {
    const item = row.selection.item
    const fieldSchema = fieldSchemas.get(item.groupId)
    if (index) remaining -= 1
    const text = renderMaterialFieldTemplate(template, item, fieldSchema, index, maxLength === undefined ? undefined : remaining)
    remaining -= text.length
    return text
  }).join('\n')
}

export async function hydrateResultDraftMedia({
  loadMaterialDetail,
  concurrency = RESULT_MEDIA_LOAD_CONCURRENCY,
  meta,
  rows,
  signal,
  statusOk,
}: {
  loadMaterialDetail: (id: number, options?: BackendRequestOptions) => Promise<MaterialDetail>
  concurrency?: number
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

  assertBackendRequestActive(signal)
  const uniqueRows = new Map<number, ResultDraftRow>()
  for (const row of rows) {
    const item = row.selection.item
    if (item.assetCount && !uniqueRows.has(item.id)) uniqueRows.set(item.id, row)
  }
  const mediaRows = [...uniqueRows.values()]
  // 大型图集或旧服务仍需详情回退，复用有界队列并按输入顺序合并，避免串行叠加网络等待。
  const assetGroups = await runBoundedTasks(mediaRows, Math.min(6, Math.max(1, Math.trunc(concurrency) || 1)), async (row) => {
    assertBackendRequestActive(signal)
    return row.selection.resultAssets ?? await loadMaterialDetail(row.selection.item.id, { signal })
      .then((detail) => detail.assets).catch(() => {
        assertBackendRequestActive(signal)
        return []
      })
  })
  assertBackendRequestActive(signal)
  mediaRows.forEach((row, index) => {
    const itemAssets = assetGroups[index]
    const payloadItem = payload.items[String(row.selection.item.id)]
    if (payloadItem) payloadItem.assetIds = itemAssets.map((asset) => asset.id)
    assets.push(...itemAssets)
  })
  return { payload, assets }
}

type RandomQuotaRuleBase = {
  count: number
  label: string
}

export type RandomQuotaRule = RandomQuotaRuleBase & (
  | { scope: 'group'; value: number }
  | { scope: 'tag' | 'type'; value: string }
  | { scope: 'custom'; value: import('../customFields').CustomFieldFilter }
)

export type AdvancedRandomState = {
  groupQuotas: Record<number, number>
  randomTagFilter: string
  randomTypeFilter: '' | MaterialItem['itemType']
  randomTagQuotaText: string
  randomTypeQuotaText: string
  randomCustomFieldFilterText: string
  randomCustomFieldQuotaText: string
  recentHistoryExcludeCount: number
}

export type QuoteWorkspaceState = {
  quoteManagerOpen: boolean
  selectedQuoteGroupId: number | null
  newQuoteGroupName: string
  renamingQuoteGroupId: number | null
  renameQuoteGroupValue: string
  quoteInput: string
  quoteSearchTerm: string
  quoteStatusFilter: QuoteStatusFilter
  quoteTagFilter: string
  quoteSortMode: QuoteSortMode
  currentQuoteId: number | null
  editingQuoteId: number | null
  editingQuoteValue: string
  editingQuoteWeight: number
}

export type ComplexEditorState = {
  complexEditorItem: MaterialItem | null
  complexEditorAssets: MaterialAsset[]
  complexEditorNewImages: File[]
  complexEditorTitle: string
  complexEditorText: string
  complexEditorEnabled: boolean
  complexEditorWeight: number
  complexEditorLoading: boolean
  isDraggingEditorImages: boolean
}

export type MaterialComposerState = {
  materialInputMode: MaterialInputMode
  bulkInput: string
  complexTitle: string
  complexText: string
  complexSourceArtifact: SourceArtifactDraft | null
  smartSeparatorSettings: SmartSeparatorSettings
  complexSeparator: string
  smartSeparatorPreview: SmartSeparatorPreviewState | null
  complexImages: File[]
  complexDrafts: ComplexMaterialDraft[]
  documentImportOpen: boolean
  expandedComplexDraftIds: Set<string>
  isDraggingImages: boolean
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
export const DEFAULT_HISTORY_GROUP_FILTER = 'all'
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
  randomCustomFieldFilterText: '',
  randomCustomFieldQuotaText: '',
  recentHistoryExcludeCount: 0,
}

export const DEFAULT_QUOTE_WORKSPACE_STATE: QuoteWorkspaceState = {
  quoteManagerOpen: false,
  selectedQuoteGroupId: null,
  newQuoteGroupName: '',
  renamingQuoteGroupId: null,
  renameQuoteGroupValue: '',
  quoteInput: '',
  quoteSearchTerm: '',
  quoteStatusFilter: 'all',
  quoteTagFilter: '',
  quoteSortMode: 'created_desc',
  currentQuoteId: null,
  editingQuoteId: null,
  editingQuoteValue: '',
  editingQuoteWeight: 1,
}

export const DEFAULT_COMPLEX_EDITOR_STATE: ComplexEditorState = {
  complexEditorItem: null,
  complexEditorAssets: [],
  complexEditorNewImages: [],
  complexEditorTitle: '',
  complexEditorText: '',
  complexEditorEnabled: true,
  complexEditorWeight: 1,
  complexEditorLoading: false,
  isDraggingEditorImages: false,
}

export function createDefaultMaterialComposerState(): MaterialComposerState {
  const smartSeparatorSettings = readSmartSeparatorSettings()
  return {
    materialInputMode: 'lines',
    bulkInput: '',
    complexTitle: '',
    complexText: '',
    complexSourceArtifact: null,
    smartSeparatorSettings,
    complexSeparator: smartSeparatorSettings.separator,
    smartSeparatorPreview: null,
    complexImages: [],
    complexDrafts: [],
    documentImportOpen: false,
    expandedComplexDraftIds: new Set<string>(),
    isDraggingImages: false,
  }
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
  if (action.type === 'reset') {
    return action.preserveMode
      ? { ...DEFAULT_MATERIAL_DETAIL_VERSION_STATE, mode: state.mode }
      : DEFAULT_MATERIAL_DETAIL_VERSION_STATE
  }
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
  const nextValue = applyStateUpdate(currentValue, action.value)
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
  const setRandomCustomFieldFilterText = useCallback((value: StateUpdate<AdvancedRandomState['randomCustomFieldFilterText']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'randomCustomFieldFilterText', value), [])
  const setRandomCustomFieldQuotaText = useCallback((value: StateUpdate<AdvancedRandomState['randomCustomFieldQuotaText']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'randomCustomFieldQuotaText', value), [])
  const setRecentHistoryExcludeCount = useCallback((value: StateUpdate<AdvancedRandomState['recentHistoryExcludeCount']>) =>
    updateObjectState(dispatchAdvancedRandomState, 'recentHistoryExcludeCount', value), [])
  return {
    advancedRandomState,
    groupQuotas: advancedRandomState.groupQuotas,
    randomTagFilter: advancedRandomState.randomTagFilter,
    randomTypeFilter: advancedRandomState.randomTypeFilter,
    randomTagQuotaText: advancedRandomState.randomTagQuotaText,
    randomTypeQuotaText: advancedRandomState.randomTypeQuotaText,
    randomCustomFieldFilterText: advancedRandomState.randomCustomFieldFilterText,
    randomCustomFieldQuotaText: advancedRandomState.randomCustomFieldQuotaText,
    recentHistoryExcludeCount: advancedRandomState.recentHistoryExcludeCount,
    setGroupQuotas,
    setRandomTagFilter,
    setRandomTypeFilter,
    setRandomTagQuotaText,
    setRandomTypeQuotaText,
    setRandomCustomFieldFilterText,
    setRandomCustomFieldQuotaText,
    setRecentHistoryExcludeCount,
  }
}

export function useQuoteWorkspaceState(initialSelectedGroupId: number | null = null) {
  const [quoteWorkspaceState, dispatchQuoteWorkspaceState] = useReducer(
    objectStateReducer<QuoteWorkspaceState>,
    { ...DEFAULT_QUOTE_WORKSPACE_STATE, selectedQuoteGroupId: initialSelectedGroupId },
  )
  const setQuoteManagerOpen = useCallback((value: StateUpdate<QuoteWorkspaceState['quoteManagerOpen']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'quoteManagerOpen', value), [])
  const setSelectedQuoteGroupId = useCallback((value: StateUpdate<QuoteWorkspaceState['selectedQuoteGroupId']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'selectedQuoteGroupId', value), [])
  const setNewQuoteGroupName = useCallback((value: StateUpdate<QuoteWorkspaceState['newQuoteGroupName']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'newQuoteGroupName', value), [])
  const setRenamingQuoteGroupId = useCallback((value: StateUpdate<QuoteWorkspaceState['renamingQuoteGroupId']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'renamingQuoteGroupId', value), [])
  const setRenameQuoteGroupValue = useCallback((value: StateUpdate<QuoteWorkspaceState['renameQuoteGroupValue']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'renameQuoteGroupValue', value), [])
  const setQuoteInput = useCallback((value: StateUpdate<QuoteWorkspaceState['quoteInput']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'quoteInput', value), [])
  const setQuoteSearchTerm = useCallback((value: StateUpdate<QuoteWorkspaceState['quoteSearchTerm']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'quoteSearchTerm', value), [])
  const setQuoteStatusFilter = useCallback((value: StateUpdate<QuoteWorkspaceState['quoteStatusFilter']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'quoteStatusFilter', value), [])
  const setQuoteTagFilter = useCallback((value: StateUpdate<QuoteWorkspaceState['quoteTagFilter']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'quoteTagFilter', value), [])
  const setQuoteSortMode = useCallback((value: StateUpdate<QuoteWorkspaceState['quoteSortMode']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'quoteSortMode', value), [])
  const setCurrentQuoteId = useCallback((value: StateUpdate<QuoteWorkspaceState['currentQuoteId']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'currentQuoteId', value), [])
  const setEditingQuoteId = useCallback((value: StateUpdate<QuoteWorkspaceState['editingQuoteId']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'editingQuoteId', value), [])
  const setEditingQuoteValue = useCallback((value: StateUpdate<QuoteWorkspaceState['editingQuoteValue']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'editingQuoteValue', value), [])
  const setEditingQuoteWeight = useCallback((value: StateUpdate<QuoteWorkspaceState['editingQuoteWeight']>) =>
    updateObjectState(dispatchQuoteWorkspaceState, 'editingQuoteWeight', value), [])
  return {
    quoteWorkspaceState,
    ...quoteWorkspaceState,
    setQuoteManagerOpen,
    setSelectedQuoteGroupId,
    setNewQuoteGroupName,
    setRenamingQuoteGroupId,
    setRenameQuoteGroupValue,
    setQuoteInput,
    setQuoteSearchTerm,
    setQuoteStatusFilter,
    setQuoteTagFilter,
    setQuoteSortMode,
    setCurrentQuoteId,
    setEditingQuoteId,
    setEditingQuoteValue,
    setEditingQuoteWeight,
  }
}

export function useComplexEditorState() {
  const [complexEditorState, dispatchComplexEditorState] = useReducer(
    objectStateReducer<ComplexEditorState>,
    DEFAULT_COMPLEX_EDITOR_STATE,
  )
  const setComplexEditorItem = useCallback((value: StateUpdate<ComplexEditorState['complexEditorItem']>) =>
    updateObjectState(dispatchComplexEditorState, 'complexEditorItem', value), [])
  const setComplexEditorAssets = useCallback((value: StateUpdate<ComplexEditorState['complexEditorAssets']>) =>
    updateObjectState(dispatchComplexEditorState, 'complexEditorAssets', value), [])
  const setComplexEditorNewImages = useCallback((value: StateUpdate<ComplexEditorState['complexEditorNewImages']>) =>
    updateObjectState(dispatchComplexEditorState, 'complexEditorNewImages', value), [])
  const setComplexEditorTitle = useCallback((value: StateUpdate<ComplexEditorState['complexEditorTitle']>) =>
    updateObjectState(dispatchComplexEditorState, 'complexEditorTitle', value), [])
  const setComplexEditorText = useCallback((value: StateUpdate<ComplexEditorState['complexEditorText']>) =>
    updateObjectState(dispatchComplexEditorState, 'complexEditorText', value), [])
  const setComplexEditorEnabled = useCallback((value: StateUpdate<ComplexEditorState['complexEditorEnabled']>) =>
    updateObjectState(dispatchComplexEditorState, 'complexEditorEnabled', value), [])
  const setComplexEditorWeight = useCallback((value: StateUpdate<ComplexEditorState['complexEditorWeight']>) =>
    updateObjectState(dispatchComplexEditorState, 'complexEditorWeight', value), [])
  const setComplexEditorLoading = useCallback((value: StateUpdate<ComplexEditorState['complexEditorLoading']>) =>
    updateObjectState(dispatchComplexEditorState, 'complexEditorLoading', value), [])
  const setIsDraggingEditorImages = useCallback((value: StateUpdate<ComplexEditorState['isDraggingEditorImages']>) =>
    updateObjectState(dispatchComplexEditorState, 'isDraggingEditorImages', value), [])
  return {
    complexEditorState,
    ...complexEditorState,
    setComplexEditorItem,
    setComplexEditorAssets,
    setComplexEditorNewImages,
    setComplexEditorTitle,
    setComplexEditorText,
    setComplexEditorEnabled,
    setComplexEditorWeight,
    setComplexEditorLoading,
    setIsDraggingEditorImages,
  }
}

export function useMaterialComposerState() {
  const [materialComposerState, dispatchMaterialComposerState] = useReducer(
    objectStateReducer<MaterialComposerState>,
    null,
    createDefaultMaterialComposerState,
  )
  const setMaterialInputMode = useCallback((value: StateUpdate<MaterialComposerState['materialInputMode']>) =>
    updateObjectState(dispatchMaterialComposerState, 'materialInputMode', value), [])
  const setBulkInput = useCallback((value: StateUpdate<MaterialComposerState['bulkInput']>) =>
    updateObjectState(dispatchMaterialComposerState, 'bulkInput', value), [])
  const setComplexTitle = useCallback((value: StateUpdate<MaterialComposerState['complexTitle']>) =>
    updateObjectState(dispatchMaterialComposerState, 'complexTitle', value), [])
  const setComplexText = useCallback((value: StateUpdate<MaterialComposerState['complexText']>) =>
    updateObjectState(dispatchMaterialComposerState, 'complexText', value), [])
  const setComplexSourceArtifact = useCallback((value: StateUpdate<MaterialComposerState['complexSourceArtifact']>) =>
    updateObjectState(dispatchMaterialComposerState, 'complexSourceArtifact', value), [])
  const setSmartSeparatorSettings = useCallback((value: StateUpdate<MaterialComposerState['smartSeparatorSettings']>) =>
    updateObjectState(dispatchMaterialComposerState, 'smartSeparatorSettings', value), [])
  const setComplexSeparator = useCallback((value: StateUpdate<MaterialComposerState['complexSeparator']>) =>
    updateObjectState(dispatchMaterialComposerState, 'complexSeparator', value), [])
  const setSmartSeparatorPreview = useCallback((value: StateUpdate<MaterialComposerState['smartSeparatorPreview']>) =>
    updateObjectState(dispatchMaterialComposerState, 'smartSeparatorPreview', value), [])
  const setComplexImages = useCallback((value: StateUpdate<MaterialComposerState['complexImages']>) =>
    updateObjectState(dispatchMaterialComposerState, 'complexImages', value), [])
  const setComplexDrafts = useCallback((value: StateUpdate<MaterialComposerState['complexDrafts']>) =>
    updateObjectState(dispatchMaterialComposerState, 'complexDrafts', value), [])
  const setDocumentImportOpen = useCallback((value: StateUpdate<MaterialComposerState['documentImportOpen']>) =>
    updateObjectState(dispatchMaterialComposerState, 'documentImportOpen', value), [])
  const setExpandedComplexDraftIds = useCallback((value: StateUpdate<MaterialComposerState['expandedComplexDraftIds']>) =>
    updateObjectState(dispatchMaterialComposerState, 'expandedComplexDraftIds', value), [])
  const setIsDraggingImages = useCallback((value: StateUpdate<MaterialComposerState['isDraggingImages']>) =>
    updateObjectState(dispatchMaterialComposerState, 'isDraggingImages', value), [])
  return {
    materialComposerState,
    ...materialComposerState,
    setMaterialInputMode,
    setBulkInput,
    setComplexTitle,
    setComplexText,
    setComplexSourceArtifact,
    setSmartSeparatorSettings,
    setComplexSeparator,
    setSmartSeparatorPreview,
    setComplexImages,
    setComplexDrafts,
    setDocumentImportOpen,
    setExpandedComplexDraftIds,
    setIsDraggingImages,
  }
}

type ResultMediaState = Pick<ResultDraftState, 'resultMediaPayload' | 'resultMediaAssets'>
type ResultMediaSnapshot = ResultMediaState & Pick<ResultDraftState, 'resultRows'>
type ResultDraftAction = ObjectStateAction<ResultDraftState> | {
  type: 'savedMedia'
  expected: ResultMediaSnapshot
  media: ResultMediaState
}

export function resultDraftStateReducer(state: ResultDraftState, action: ResultDraftAction): ResultDraftState {
  if (!('type' in action)) return objectStateReducer(state, action)
  const { expected, media } = action
  // 图片和引用必须一起替换；用户编辑、重抽或打开其他结果后，丢弃迟到的历史快照。
  if (state.resultEditMode || state.resultRows !== expected.resultRows
    || state.resultMediaPayload !== expected.resultMediaPayload || state.resultMediaAssets !== expected.resultMediaAssets) return state
  return { ...state, ...media }
}

export function useResultDraftState() {
  const [resultDraftState, dispatchResultDraftState] = useReducer(
    resultDraftStateReducer,
    DEFAULT_RESULT_DRAFT_STATE,
  )
  const applySavedResultMedia = useCallback((expected: ResultMediaSnapshot, media: ResultMediaState) =>
    dispatchResultDraftState({ type: 'savedMedia', expected, media }), [])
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
    applySavedResultMedia,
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

export type MaterialBatchState = {
  selectedItemIds: Set<number>
  moveTargetGroupId: number | null
  mergeTargetGroupId: number | null
  batchTagValue: string
  batchReplaceFind: string
  batchReplaceValue: string
  batchWeightValue: string
  moveNewGroupName: string
}

function createDefaultMaterialBatchState(): MaterialBatchState {
  return {
    selectedItemIds: new Set(),
    moveTargetGroupId: null,
    mergeTargetGroupId: null,
    batchTagValue: '',
    batchReplaceFind: '',
    batchReplaceValue: '',
    batchWeightValue: '1',
    moveNewGroupName: '',
  }
}

export function useMaterialBatchState() {
  const [materialBatchState, dispatchMaterialBatchState] = useReducer(
    objectStateReducer<MaterialBatchState>,
    undefined,
    createDefaultMaterialBatchState,
  )
  const setSelectedItemIds = useCallback((value: StateUpdate<MaterialBatchState['selectedItemIds']>) =>
    updateObjectState(dispatchMaterialBatchState, 'selectedItemIds', value), [])
  const setMoveTargetGroupId = useCallback((value: StateUpdate<MaterialBatchState['moveTargetGroupId']>) =>
    updateObjectState(dispatchMaterialBatchState, 'moveTargetGroupId', value), [])
  const setMergeTargetGroupId = useCallback((value: StateUpdate<MaterialBatchState['mergeTargetGroupId']>) =>
    updateObjectState(dispatchMaterialBatchState, 'mergeTargetGroupId', value), [])
  const setBatchTagValue = useCallback((value: StateUpdate<MaterialBatchState['batchTagValue']>) =>
    updateObjectState(dispatchMaterialBatchState, 'batchTagValue', value), [])
  const setBatchReplaceFind = useCallback((value: StateUpdate<MaterialBatchState['batchReplaceFind']>) =>
    updateObjectState(dispatchMaterialBatchState, 'batchReplaceFind', value), [])
  const setBatchReplaceValue = useCallback((value: StateUpdate<MaterialBatchState['batchReplaceValue']>) =>
    updateObjectState(dispatchMaterialBatchState, 'batchReplaceValue', value), [])
  const setBatchWeightValue = useCallback((value: StateUpdate<MaterialBatchState['batchWeightValue']>) =>
    updateObjectState(dispatchMaterialBatchState, 'batchWeightValue', value), [])
  const setMoveNewGroupName = useCallback((value: StateUpdate<MaterialBatchState['moveNewGroupName']>) =>
    updateObjectState(dispatchMaterialBatchState, 'moveNewGroupName', value), [])
  return {
    ...materialBatchState,
    setSelectedItemIds,
    setMoveTargetGroupId,
    setMergeTargetGroupId,
    setBatchTagValue,
    setBatchReplaceFind,
    setBatchReplaceValue,
    setBatchWeightValue,
    setMoveNewGroupName,
  }
}

function isJsonBackupFile(file: File) {
  const name = file.name.toLowerCase()
  if (name.endsWith('.zip')) return false
  return name.endsWith('.json') || file.type.includes('json') || file.type === 'text/plain'
}

export function validateBrowserBackupRestoreFiles(files: File[], maxJsonBytes = BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES) {
  const oversizedJson = files.find((file) =>
    isJsonBackupFile(file) && file.size > maxJsonBytes,
  )
  if (oversizedJson) {
    throw new Error(
      `JSON 备份文件过大：${oversizedJson.name} ${formatFileSize(oversizedJson.size)}，浏览器 JSON 恢复上限 ${formatFileSize(maxJsonBytes)}。请使用 ZIP 完整备份恢复。`,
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
    query.createdWithinDays ?? '',
    query.sortMode,
    JSON.stringify(query.customFieldFilters ?? []),
    query.customFieldSort?.fieldId ?? '',
    query.customFieldSort?.direction ?? '',
    query.customFieldGroupBy ?? '',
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
    sortMode: DEFAULT_MATERIAL_SORT_MODE,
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

// 历史筛选与素材分页独立。保留原默认页引用，避免把搜索结果当作完整离线历史。
export function defaultHistoryForSnapshot(data: AppData, query: HistoryQueryPayload) {
  if (historyQueryKey(query) === defaultHistoryQueryKey(query.selectedGroupId ?? null)) return undefined
  if (data.defaultHistory !== undefined) return data.defaultHistory
  return data.deferredResources?.includes('history') ? null : { history: data.history, historyPage: data.historyPage }
}

export function defaultHistoryQueryKey(groupId: number | null) {
  return historyQueryKey({
    groupId,
    selectedGroupId: groupId,
    groupFilter: DEFAULT_HISTORY_GROUP_FILTER,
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
  const text = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : ''
  return text.trim().replace(/^#+/, '').toLowerCase()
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
