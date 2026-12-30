import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import restoreNoteAsset from '../assets/settings/restore-note.svg'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import {
  type DataDiagnostics,
  formatFileSize,
  type ManagedBackupPreview,
  type ManagedBackupSummary,
  type MediaConsistencyReport,
  type MutationResult,
  type ObjectVersionEntry,
  type OperationJournalEntry,
  type RecycleEntry,
  type ServerOpsStatus,
} from './appSupport'
import { useRecycleBinPage } from './useRecycleBinPage'
import type { RecycleTargetFilter } from './recycleBinTypes'
import type { AccessAuditState, AccessSessionRevokeMode } from './accessAuditTypes'
import { ObjectVersionDetails } from './objectVersionDetails'
import { DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS, MANAGED_BACKUP_POLL_MS } from './appRuntimeConstants'
import { opsStatusSummaryLabel } from './opsStatusLabel'
import { useOpsBackend, type OperationJournalQuery } from './backendHooks'
import { createVisibleFallbackCoordinator } from './useAppResourceRefresh'
import type { AutomationTaskConfig, AutomationTaskPatch } from './automationTypes'
import {
  DialogPortal,
  NativeButton,
  NativeDialog,
  NativeCheckbox,
  NativeEmptyState,
  NativeSearchField,
  NativeSegmentedControl,
  NativeSelectField,
  NativeTextField,
} from '../ui/native'

type GovernanceView = 'quality' | 'recycle' | 'versions' | 'journal' | 'media' | 'access'
type ObjectVersionTargetFilter = 'all' | 'material_item' | 'material_group' | 'quote_item' | 'auto_tag_rule' | 'display_config' | 'config_template' | 'automation_task'
type OperationStatusFilter = 'all' | 'reversible' | 'active' | 'undone' | 'blocked'
type OperationTimeFilter = 'all' | 'today' | '24h' | '7d' | '30d'
type MediaIssueFilter = 'all' | 'hash' | 'missing' | 'orphan' | 'size'

type MediaIssue = {
  detail: string
  id: string
  label: string
  referenceCount?: number
  sizeBytes?: number
  type: Exclude<MediaIssueFilter, 'all'>
}

export type OpsGovernancePanelProps = {
  statusOk: boolean
  busy: boolean
  browserMode: boolean
  opsStatus: ServerOpsStatus | null
  recycleBin: RecycleEntry[]
  operationJournal: OperationJournalEntry[]
  mediaConsistencyReport: MediaConsistencyReport | null
  dataDiagnostics: DataDiagnostics | null
  backupTask: AutomationTaskConfig
  onExportBackup: () => void | Promise<void>
  onImportBackup: () => void | Promise<void>
  onExportDiagnosticBundle: () => void | Promise<void>
  onRefreshOpsStatus: () => void | Promise<void>
  onRefreshGovernance: () => void | Promise<void>
  onRunDataDiagnostics: () => void | Promise<void>
  onRunMediaConsistencyCheck: () => void | Promise<void>
  onRestoreRecycleEntry: (entry: RecycleEntry | RecycleEntry[]) => Promise<RecycleEntry[]>
  onUndoOperationEntry: (entry: OperationJournalEntry | OperationJournalEntry[]) => Promise<OperationJournalEntry[]>
  onFilterOperationJournal?: (query: OperationJournalQuery) => void | Promise<void>
  onLoadAccessAudit: () => Promise<AccessAuditState>
  onRevokeAccessSessions: (mode: AccessSessionRevokeMode, sessionId?: string) => Promise<boolean>
  onSaveAccessMode: (readOnly: boolean) => Promise<boolean>
  onUpdateBackupTask: (patch: AutomationTaskPatch) => void
  onRunBackupTask: () => void | Promise<boolean>
  onManagedBackupsChange?: (count: number | null) => void
  onManagedBackupRestored: (result: MutationResult) => void | Promise<void>
}

function recycleTypeLabel(targetType: string) {
  if (targetType === 'material_group') return '素材库'
  if (targetType === 'material_item') return '素材'
  if (targetType === 'quote_group') return '语录库'
  if (targetType === 'quote_item') return '语录'
  if (targetType === 'history') return '历史'
  if (targetType === 'background_asset') return '背景图片'
  return targetType
}

function displayFlagLabel(flag: string) {
  if (flag === 'overflow' || flag === 'horizontal_overflow') return '横向溢出'
  if (flag === 'clip' || flag === 'clipped') return '内容裁切'
  if (flag === 'low_contrast' || flag === 'contrast') return '对比度偏低'
  if (flag === 'tiny_text') return '字号过小'
  if (flag === 'empty_render') return '渲染空白'
  return flag
}

function displayEventLabel(eventType: string) {
  if (eventType === 'quality_rating' || eventType === 'rating') return '质量评分'
  if (eventType === 'expand_source' || eventType === 'expand') return '展开原文'
  if (eventType === 'low_quality') return '低分反馈'
  return eventType
}

function displayModeLabel(mode?: string | null) {
  if (!mode || mode === 'auto') return '自动'
  if (mode === 'card') return '卡片'
  if (mode === 'plain' || mode === 'text') return '纯文本'
  if (mode === 'table') return '表格'
  if (mode === 'markdown') return 'Markdown'
  return mode
}

function displayKindLabel(kind?: string | null) {
  if (!kind || kind === 'unknown') return '未知类型'
  if (kind === 'text') return '文本'
  if (kind === 'image' || kind === 'media') return '图文'
  if (kind === 'markdown') return 'Markdown'
  return kind
}

function operationStatusLabel(entry: OperationJournalEntry) {
  if (entry.status === 'undone') return '已撤销'
  if (canUndoOperation(entry)) return '可撤销'
  if (entry.status === 'active') return '不可撤销'
  return entry.status || '未知'
}

function canUndoOperation(entry: OperationJournalEntry) {
  return entry.reversible && entry.status === 'active'
}

function performanceMetricLabel(name: string, metric?: NonNullable<ServerOpsStatus['performance']>['metrics'][string]) {
  const label = name === 'FRAME_DROP' ? '掉帧' : name
  if (!metric || metric.p75 === null) return `${label} —`
  const value = name === 'FRAME_DROP'
    ? `${Math.round(metric.p75 * 100)}%`
    : metric.unit === 'score' ? metric.p75.toFixed(3) : `${Math.round(metric.p75)} ms`
  return `${label} ${value}`
}

function recycleKey(entry: RecycleEntry) {
  return `${entry.targetType}:${entry.targetId}`
}

function operationKey(entry: OperationJournalEntry) {
  return String(entry.id)
}

function includesQuery(value: string, query: string) {
  if (!query) return true
  return value.toLowerCase().includes(query)
}

function operationSearchText(entry: OperationJournalEntry) {
  return [
    entry.id,
    entry.operationKey,
    entry.action,
    entry.targetType,
    entry.actorLabel,
    entry.summary,
    entry.status,
    entry.createdAt,
    entry.undoneAt,
  ].filter(Boolean).join(' ')
}

function operationTargetLabel(targetType: string) {
  const recycleLabel = recycleTypeLabel(targetType)
  if (recycleLabel !== targetType) return recycleLabel
  if (targetType === 'backup') return '备份'
  if (targetType === 'tag') return '标签'
  if (targetType === 'random') return '随机'
  if (targetType === 'settings') return '设置'
  return targetType
}

function objectVersionTargetLabel(targetType: string) {
  if (targetType === 'material_item') return '素材'
  if (targetType === 'material_group') return '素材库配置'
  if (targetType === 'quote_item') return '语录'
  if (targetType === 'auto_tag_rule') return '标签规则'
  if (targetType === 'display_config') return '展示配置'
  if (targetType === 'config_template') return '模板'
  if (targetType === 'automation_task') return '自动化任务'
  return targetType
}

function objectVersionActionLabel(action: string) {
  if (action === 'restore_object_version' || action === 'restore_material_version') return '恢复版本'
  if (action.startsWith('delete_')) return '删除'
  if (action.startsWith('create_') || action === 'add_quotes') return '创建'
  if (action === 'copy_group' || action === 'copy_config_template') return '复制'
  if (action === 'archive_group') return '归档'
  if (action === 'unarchive_group') return '取消归档'
  if (action === 'rename_group') return '重命名'
  if (action === 'assign_groups_to_category') return '调整分类'
  if (action === 'save_group_display_config' || action === 'apply_config_template') return '更新展示配置'
  if (action === 'save_auto_tag_rule') return '保存标签规则'
  if (action === 'save_config_template') return '保存模板'
  if (action === 'update_automation_task' || action === 'save_automation_state') return '更新自动化任务'
  if (action === 'update_quote') return '编辑语录'
  if (action.startsWith('update_')) return '更新'
  return action || '对象变更'
}

function objectVersionSearchText(entry: ObjectVersionEntry) {
  return [
    objectVersionTargetLabel(entry.targetType),
    objectVersionActionLabel(entry.action),
    entry.targetLabel,
    entry.targetKey,
    entry.actorLabel,
    entry.sourceDevice,
    entry.createdAt,
    ...entry.changes.map((change) => change.label),
  ].filter(Boolean).join(' ')
}

function entryTimeMs(value: string | null) {
  if (!value) return 0
  const parsed = Date.parse(value.includes('T') ? value : value.replace(' ', 'T'))
  return Number.isFinite(parsed) ? parsed : 0
}

function matchesOperationTime(entry: OperationJournalEntry, filter: OperationTimeFilter) {
  if (filter === 'all') return true
  const createdAt = entryTimeMs(entry.createdAt)
  if (!createdAt) return false
  const now = Date.now()
  if (filter === 'today') return new Date(createdAt).toDateString() === new Date(now).toDateString()
  const hours = filter === '24h' ? 24 : filter === '7d' ? 24 * 7 : 24 * 30
  return createdAt >= now - hours * 60 * 60 * 1000
}

function operationTimeRange(filter: OperationTimeFilter): Pick<OperationJournalQuery, 'from' | 'to'> {
  if (filter === 'all') return {}
  const now = new Date()
  const from = new Date(now)
  if (filter === 'today') {
    from.setHours(0, 0, 0, 0)
  } else {
    const hours = filter === '24h' ? 24 : filter === '7d' ? 24 * 7 : 24 * 30
    from.setTime(now.getTime() - hours * 60 * 60 * 1000)
  }
  return { from: mysqlDateTime(from), to: mysqlDateTime(now) }
}

function mysqlDateTime(value: Date) {
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
}

function operationStatusQuery(filter: OperationStatusFilter): Pick<OperationJournalQuery, 'status' | 'reversible'> {
  if (filter === 'active') return { status: 'active' }
  if (filter === 'undone') return { status: 'undone' }
  if (filter === 'reversible') return { status: 'active', reversible: true }
  if (filter === 'blocked') return { status: 'active', reversible: false }
  return {}
}

function compactAuditText(value: string, maxLength = 96) {
  const normalized = value.trim()
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized
}

function accessFailureReasonLabel(reason: string) {
  if (reason === 'password') return '密码错误'
  return reason || '访问失败'
}

function mediaIssues(report: MediaConsistencyReport | null): MediaIssue[] {
  if (!report) return []
  const missing = (report.missingFiles ?? []).map((file) => ({
    detail: `引用 ${file.referenceCount ?? 0} 次`,
    id: `missing:${file.filePath}`,
    label: file.filePath,
    referenceCount: file.referenceCount,
    sizeBytes: file.fileSize,
    type: 'missing' as const,
  }))
  const orphan = (report.orphanFiles ?? []).map((file) => ({
    detail: file.modifiedAt ? `修改 ${file.modifiedAt.slice(0, 16)}` : '磁盘未被引用',
    id: `orphan:${file.filePath}`,
    label: file.filePath,
    sizeBytes: file.fileSize,
    type: 'orphan' as const,
  }))
  const size = (report.sizeMismatches ?? []).map((file) => ({
    detail: `记录 ${formatFileSize(file.fileSize)} · 磁盘 ${file.diskSize === undefined ? '未知' : formatFileSize(file.diskSize)}`,
    id: `size:${file.filePath}`,
    label: file.filePath,
    referenceCount: file.referenceCount,
    sizeBytes: file.diskSize ?? file.fileSize,
    type: 'size' as const,
  }))
  const hash = (report.hashMismatches ?? []).map((file) => ({
    detail: '文件内容与保存时的 SHA-256 校验不一致',
    id: `hash:${file.filePath}`,
    label: file.filePath,
    referenceCount: file.referenceCount,
    sizeBytes: file.fileSize,
    type: 'hash' as const,
  }))
  return [...missing, ...orphan, ...size, ...hash]
}

function mediaIssueTypeLabel(type: MediaIssue['type']) {
  if (type === 'missing') return '缺失'
  if (type === 'orphan') return '孤儿'
  if (type === 'size') return '大小异常'
  return '内容异常'
}

function clampPolicyNumber(value: number, fallback: number, min: number, max: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

function managedBackupTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN')
}

function verificationLabel(backup: ManagedBackupSummary) {
  if (backup.verification.status === 'valid') return '校验通过'
  if (backup.verification.status === 'invalid') return '校验失败'
  return '未校验'
}

function managedRestoreDescription(backup: ManagedBackupSummary, preview?: ManagedBackupPreview) {
  const differenceText = preview
    ? preview.differences.map((difference) =>
        `${difference.label} ${difference.current} → ${difference.incoming}`).join('，')
    : '当前策略未强制差异预览'
  return `${backup.fileName} 将覆盖当前数据。${differenceText}。${backup.includesMedia ? '此恢复点包含媒体文件。' : '此恢复点不包含媒体文件，恢复后现有媒体不会保留。'}`
}

function qualitySeverityLabel(severity: string) {
  if (severity === 'critical') return '高'
  if (severity === 'warning') return '中'
  return '低'
}

function duplicateSourceLabel(source: string) {
  if (source === 'quote') return '语录'
  return '素材'
}

export function OpsGovernancePanel({
  statusOk,
  busy,
  browserMode,
  opsStatus,
  recycleBin,
  operationJournal,
  mediaConsistencyReport,
  dataDiagnostics,
  backupTask,
  onExportBackup,
  onImportBackup,
  onExportDiagnosticBundle,
  onRefreshOpsStatus,
  onRefreshGovernance,
  onRunDataDiagnostics,
  onRunMediaConsistencyCheck,
  onRestoreRecycleEntry,
  onUndoOperationEntry,
  onFilterOperationJournal,
  onLoadAccessAudit,
  onRevokeAccessSessions,
  onSaveAccessMode,
  onUpdateBackupTask,
  onRunBackupTask,
  onManagedBackupRestored,
  onManagedBackupsChange,
}: OpsGovernancePanelProps) {
  const opsBackend = useOpsBackend()
  const [activeView, setActiveView] = useState<GovernanceView>('quality')
  const [query, setQuery] = useState('')
  const [recycleFilter, setRecycleFilter] = useState<RecycleTargetFilter>('all')
  const [operationFilter, setOperationFilter] = useState<OperationStatusFilter>('all')
  const [operationActionFilter, setOperationActionFilter] = useState('all')
  const [operationTargetFilter, setOperationTargetFilter] = useState('all')
  const [operationTimeFilter, setOperationTimeFilter] = useState<OperationTimeFilter>('all')
  const [operationActorQuery, setOperationActorQuery] = useState('')
  const [mediaFilter, setMediaFilter] = useState<MediaIssueFilter>('all')
  const [managedBackups, setManagedBackups] = useState<ManagedBackupSummary[]>([])
  const [managedBackupPreview, setManagedBackupPreview] = useState<ManagedBackupPreview | null>(null)
  // 同一批点击可能发生在 React 更新按钮禁用状态之前。
  const managedBackupLock = useRef(false)
  const [restoreError, setRestoreError] = useState('')
  const [managedBackupBusyId, setManagedBackupBusyId] = useState('')
  const [managedBackupError, setManagedBackupError] = useState('')
  const [objectVersions, setObjectVersions] = useState<ObjectVersionEntry[]>([])
  const [objectVersionsLoading, setObjectVersionsLoading] = useState(false)
  const [objectVersionsError, setObjectVersionsError] = useState('')
  const objectVersionsRequestRef = useRef(0)
  const [objectVersionTargetFilter, setObjectVersionTargetFilter] = useState<ObjectVersionTargetFilter>('all')
  const [restoringObjectVersionId, setRestoringObjectVersionId] = useState<number | null>(null)
  const [pendingObjectVersionRestore, setPendingObjectVersionRestore] = useState<ObjectVersionEntry | null>(null)
  const [pendingManagedRestore, setPendingManagedRestore] = useState<{
    backup: ManagedBackupSummary
    preview?: ManagedBackupPreview
  } | null>(null)
  const [selectedRecycleKeys, setSelectedRecycleKeys] = useState<Set<string>>(() => new Set())
  const [selectedOperationKeys, setSelectedOperationKeys] = useState<Set<string>>(() => new Set())
  const [accessAudit, setAccessAudit] = useState<AccessAuditState | null>(null)
  const [accessAuditLoading, setAccessAuditLoading] = useState(false)
  const [accessAuditError, setAccessAuditError] = useState('')
  const databaseStatus = opsStatus?.database
  const diskStatus = opsStatus?.disk
  const memoryStatus = opsStatus?.memory
  const backupStatus = opsStatus?.backup ?? null
  const remoteBackupStatus = opsStatus?.remoteBackup
  const versionStatus = opsStatus?.version
  const migrationStatus = opsStatus?.migration
  const importQueue = opsStatus?.importQueue
  const displayObservations = opsStatus?.displayObservations
  const performance = opsStatus?.performance
  const displayRiskFlags = displayObservations?.topRiskFlags ?? []
  const recentDisplayObservations = displayObservations?.recent ?? []
  const normalizedQuery = query.trim().toLowerCase()
  const normalizedOperationActorQuery = operationActorQuery.trim().toLowerCase()
  const operationJournalQuery = useMemo<OperationJournalQuery>(() => ({
    limit: 200,
    action: operationActionFilter === 'all' ? undefined : operationActionFilter,
    targetType: operationTargetFilter === 'all' ? undefined : operationTargetFilter,
    actorQuery: operationActorQuery.trim() || undefined,
    ...operationStatusQuery(operationFilter),
    ...operationTimeRange(operationTimeFilter),
  }), [operationActionFilter, operationActorQuery, operationFilter, operationTargetFilter, operationTimeFilter])
  const issues = useMemo(() => mediaIssues(mediaConsistencyReport), [mediaConsistencyReport])
  const operationActions = useMemo(
    () => [...new Set(operationJournal.map((entry) => entry.action).filter(Boolean))].sort(),
    [operationJournal],
  )
  const operationTargets = useMemo(
    () => [...new Set(operationJournal.map((entry) => entry.targetType).filter(Boolean))].sort(),
    [operationJournal],
  )
  const recyclePage = useRecycleBinPage(opsBackend.loadRecycleBinPage, activeView === 'recycle' && statusOk, query, recycleFilter, recycleBin)
  const filteredRecycleEntries = recyclePage.items
  const filteredOperationEntries = useMemo(() => operationJournal.filter((entry) => {
    if (operationFilter === 'reversible' && !canUndoOperation(entry)) return false
    if (operationFilter === 'active' && entry.status !== 'active') return false
    if (operationFilter === 'undone' && entry.status !== 'undone') return false
    if (operationFilter === 'blocked' && (canUndoOperation(entry) || entry.status === 'undone')) return false
    if (operationActionFilter !== 'all' && entry.action !== operationActionFilter) return false
    if (operationTargetFilter !== 'all' && entry.targetType !== operationTargetFilter) return false
    if (!matchesOperationTime(entry, operationTimeFilter)) return false
    if (normalizedOperationActorQuery && !includesQuery(entry.actorLabel ?? '', normalizedOperationActorQuery)) return false
    return includesQuery(operationSearchText(entry), normalizedQuery)
  }), [normalizedOperationActorQuery, normalizedQuery, operationActionFilter, operationFilter, operationJournal, operationTargetFilter, operationTimeFilter])
  const filteredObjectVersions = useMemo(() => objectVersions.filter((entry) =>
    includesQuery(objectVersionSearchText(entry), normalizedQuery)),
  [normalizedQuery, objectVersions])
  const filteredMediaIssues = useMemo(() => issues.filter((issue) => {
    if (mediaFilter !== 'all' && issue.type !== mediaFilter) return false
    return includesQuery([mediaIssueTypeLabel(issue.type), issue.label, issue.detail].join(' '), normalizedQuery)
  }), [issues, mediaFilter, normalizedQuery])
  const filteredAccessSessions = useMemo(() => (accessAudit?.sessions ?? []).filter((session) =>
    includesQuery([
      session.id,
      session.createdIp,
      session.createdUserAgent,
      session.lastIp,
      session.lastUserAgent,
      session.ip,
      session.userAgent,
      session.createdAt,
      session.lastSeenAt,
      session.expiresAt,
    ].join(' '), normalizedQuery),
  ), [accessAudit, normalizedQuery])
  const filteredAccessFailures = useMemo(() => (accessAudit?.failures ?? []).filter((entry) =>
    includesQuery([entry.ip, entry.userAgent, entry.reason, entry.createdAt, entry.expiresAt, entry.count].join(' '), normalizedQuery),
  ), [accessAudit, normalizedQuery])
  const filteredQualityIssues = useMemo(() => (dataDiagnostics?.quality.issues ?? []).filter((issue) =>
    includesQuery([qualitySeverityLabel(issue.severity), issue.label, issue.code, issue.suggestion].join(' '), normalizedQuery),
  ), [dataDiagnostics, normalizedQuery])
  const filteredDuplicateGroups = useMemo(() => (dataDiagnostics?.duplicates.groups ?? []).filter((group) =>
    includesQuery([duplicateSourceLabel(group.source), group.preview, ...group.samples].join(' '), normalizedQuery),
  ), [dataDiagnostics, normalizedQuery])
  useEffect(() => {
    if (activeView !== 'journal') return
    void onFilterOperationJournal?.(operationJournalQuery)
  }, [activeView, onFilterOperationJournal, operationJournalQuery])
  const selectedRecycleEntries = filteredRecycleEntries.filter((entry) => selectedRecycleKeys.has(recycleKey(entry)))
  const selectedOperationEntries = operationJournal.filter((entry) =>
    selectedOperationKeys.has(operationKey(entry)) && canUndoOperation(entry),
  )
  const visibleRecycleKeys = filteredRecycleEntries.map(recycleKey)
  const visibleOperationKeys = filteredOperationEntries.filter(canUndoOperation).map(operationKey)
  const allVisibleRecycleSelected = Boolean(visibleRecycleKeys.length && visibleRecycleKeys.every((key) => selectedRecycleKeys.has(key)))
  const allVisibleOperationSelected = Boolean(visibleOperationKeys.length && visibleOperationKeys.every((key) => selectedOperationKeys.has(key)))
  const otherAccessSessionCount = accessAudit?.sessions.filter((session) => !session.current).length ?? 0

  function toggleRecycleSelection(entry: RecycleEntry) {
    const key = recycleKey(entry)
    setSelectedRecycleKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleOperationSelection(entry: OperationJournalEntry) {
    if (!canUndoOperation(entry)) return
    const key = operationKey(entry)
    setSelectedOperationKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleVisibleRecycleSelection() {
    setSelectedRecycleKeys((current) => {
      const next = new Set(current)
      for (const key of visibleRecycleKeys) {
        if (allVisibleRecycleSelected) next.delete(key)
        else next.add(key)
      }
      return next
    })
  }

  function toggleVisibleOperationSelection() {
    setSelectedOperationKeys((current) => {
      const next = new Set(current)
      for (const key of visibleOperationKeys) {
        if (allVisibleOperationSelected) next.delete(key)
        else next.add(key)
      }
      return next
    })
  }

  async function restoreSelectedRecycleEntries() {
    const restored = await onRestoreRecycleEntry(selectedRecycleEntries)
    const keys = new Set(restored.map(recycleKey))
    setSelectedRecycleKeys((current) => new Set([...current].filter((key) => !keys.has(key))))
  }

  async function undoSelectedOperations() {
    const undone = await onUndoOperationEntry(selectedOperationEntries)
    const keys = new Set(undone.map(operationKey))
    setSelectedOperationKeys((current) => new Set([...current].filter((key) => !keys.has(key))))
  }

  const refreshObjectVersions = useCallback(async () => {
    if (!statusOk) return
    const request = ++objectVersionsRequestRef.current
    setObjectVersionsLoading(true)
    setObjectVersionsError('')
    try {
      // 普通浏览只加载摘要；字段名称搜索按需读取当前这一页差异，保留既有检索语义。
      const entries = await opsBackend.loadObjectVersions({ targetType: objectVersionTargetFilter, includeChanges: Boolean(normalizedQuery) })
      if (request === objectVersionsRequestRef.current) setObjectVersions(entries)
    } catch (error) {
      if (request === objectVersionsRequestRef.current) setObjectVersionsError(error instanceof Error ? error.message : '对象版本读取失败')
    } finally {
      if (request === objectVersionsRequestRef.current) setObjectVersionsLoading(false)
    }
  }, [normalizedQuery, objectVersionTargetFilter, opsBackend, statusOk])

  async function confirmObjectVersionRestore() {
    if (!pendingObjectVersionRestore) return
    setRestoringObjectVersionId(pendingObjectVersionRestore.id)
    try {
      const result = await opsBackend.restoreObjectVersion(pendingObjectVersionRestore.id, null)
      await onManagedBackupRestored(result)
      setPendingObjectVersionRestore(null)
      await refreshObjectVersions()
    } catch (error) {
      setObjectVersionsError(error instanceof Error ? error.message : '对象版本恢复失败')
      setPendingObjectVersionRestore(null)
    } finally {
      setRestoringObjectVersionId(null)
    }
  }

  const refreshAccessAudit = useCallback(async () => {
    setAccessAuditLoading(true)
    setAccessAuditError('')
    try {
      setAccessAudit(await onLoadAccessAudit())
    } catch (error) {
      setAccessAuditError(error instanceof Error ? error.message : '权限审计读取失败')
    } finally {
      setAccessAuditLoading(false)
    }
  }, [onLoadAccessAudit])

  async function revokeAccessSession(mode: AccessSessionRevokeMode, sessionId?: string) {
    const ok = await onRevokeAccessSessions(mode, sessionId)
    if (ok) await refreshAccessAudit()
  }

  async function toggleAccessReadOnly() {
    const ok = await onSaveAccessMode(!accessAudit?.access?.readOnly)
    if (ok) await refreshAccessAudit()
  }

  const refreshManagedBackups = useCallback(async () => {
    if (!statusOk) return
    onManagedBackupsChange?.(null)
    try {
      const backups = await opsBackend.listManagedBackups()
      setManagedBackups(backups)
      // 中文注释：主栏共享真实恢复点数量，尚未读取或失败不能被当成空列表。
      onManagedBackupsChange?.(backups.length)
      setManagedBackupError('')
    } catch (error) {
      setManagedBackupError(error instanceof Error ? error.message : '备份列表读取失败')
      onManagedBackupsChange?.(null)
    }
  }, [onManagedBackupsChange, opsBackend, statusOk])

  useEffect(() => {
    if (!statusOk) return
    const refreshTimer = window.setTimeout(() => void refreshManagedBackups())
    // 中文注释：备份列表轮询较密，页面不可见时跳过并在切回前台时补一次，避免运维面板长期挂着时空转拉列表。
    const coordinator = createVisibleFallbackCoordinator(
      () => document.visibilityState === 'visible',
      () => void refreshManagedBackups(),
    )
    const timer = window.setInterval(coordinator.onTick, MANAGED_BACKUP_POLL_MS)
    document.addEventListener('visibilitychange', coordinator.onVisibilityChange)
    return () => {
      window.clearTimeout(refreshTimer)
      document.removeEventListener('visibilitychange', coordinator.onVisibilityChange)
      window.clearInterval(timer)
    }
  }, [refreshManagedBackups, statusOk])

  async function verifyBackupPoint(backupId: string) {
    if (managedBackupLock.current) return
    managedBackupLock.current = true
    setManagedBackupBusyId(backupId)
    try {
      const verified = await opsBackend.verifyManagedBackup(backupId)
      setManagedBackups((current) => current.map((backup) => backup.id === backupId ? verified : backup))
      setManagedBackupError(verified.verification.status === 'invalid' ? verified.verification.message : '')
    } catch (error) {
      setManagedBackupError(error instanceof Error ? error.message : '备份校验失败')
    } finally {
      managedBackupLock.current = false
      setManagedBackupBusyId('')
    }
  }

  async function previewBackupPoint(backupId: string) {
    if (managedBackupLock.current) return
    managedBackupLock.current = true
    setManagedBackupBusyId(backupId)
    try {
      const preview = await opsBackend.previewManagedBackup(backupId)
      setManagedBackupPreview(preview)
      setManagedBackups((current) => current.map((backup) => backup.id === backupId ? preview.backup : backup))
      setManagedBackupError('')
      return preview
    } catch (error) {
      setManagedBackupError(error instanceof Error ? error.message : '备份差异预览失败')
      return null
    } finally {
      managedBackupLock.current = false
      setManagedBackupBusyId('')
    }
  }

  async function requestRestoreBackupPoint(backup: ManagedBackupSummary) {
    if (managedBackupLock.current) return
    setRestoreError('')
    const preview = backupTask.backupPreviewBeforeRestore === false
      ? undefined
      : await previewBackupPoint(backup.id) ?? undefined
    if (backupTask.backupPreviewBeforeRestore !== false && !preview) return
    setPendingManagedRestore({ backup, preview })
  }

  async function confirmManagedRestore() {
    if (!pendingManagedRestore || managedBackupLock.current) return
    managedBackupLock.current = true
    setRestoreError('')
    setManagedBackupBusyId(pendingManagedRestore.backup.id)
    try {
      const result = await opsBackend.restoreManagedBackup(
        pendingManagedRestore.backup.id,
        pendingManagedRestore.preview?.checksum,
      )
      // 恢复已提交，后续刷新失败也不能让用户重复执行恢复。
      setPendingManagedRestore(null)
      setManagedBackupError('')
      try {
        await onManagedBackupRestored(result)
        await refreshManagedBackups()
      } catch {
        setManagedBackupError('已恢复备份，刷新数据失败，请重新加载页面')
      }
    } catch (error) {
      setRestoreError(error instanceof Error ? error.message : '备份恢复失败')
    } finally {
      managedBackupLock.current = false
      setManagedBackupBusyId('')
    }
  }

  useEffect(() => {
    if (activeView !== 'access' || !statusOk || !browserMode) return
    const refreshTimer = window.setTimeout(() => {
      void refreshAccessAudit()
    })
    return () => window.clearTimeout(refreshTimer)
  }, [activeView, browserMode, refreshAccessAudit, statusOk])

  useEffect(() => {
    if (activeView !== 'versions' || !statusOk) return
    const refreshTimer = window.setTimeout(() => void refreshObjectVersions(), DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS)
    return () => { window.clearTimeout(refreshTimer); objectVersionsRequestRef.current += 1 }
  }, [activeView, refreshObjectVersions, statusOk])

  useEffect(() => {
    if (browserMode || activeView !== 'access') return
    const resetTimer = window.setTimeout(() => setActiveView('quality'), 0)
    return () => window.clearTimeout(resetTimer)
  }, [activeView, browserMode])

  return (
    <>
      <div className="backup-panel">
        <div>
          <strong>备份 / 恢复</strong>
          <span>{browserMode ? '浏览器服务器模式' : '桌面模式'} · 全量导出素材、图片、历史、规则和设置。</span>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button" onClick={onExportBackup} disabled={!statusOk || busy}>
            <span>导出备份</span>
          </NativeButton>
          <NativeButton className="native-action-button" onClick={onImportBackup} disabled={!statusOk || busy}>
            <span>导入恢复</span>
          </NativeButton>
          <NativeButton className="native-action-button" onClick={() => void onRunBackupTask()} disabled={!statusOk || busy}>
            <span>立即创建恢复点</span>
          </NativeButton>
        </div>
        <div className="backup-policy-grid" aria-label="备份策略">
          <NativeCheckbox
            checked={backupTask.enabled}
            label={<span>启用服务端自动备份</span>}
            onChange={(event) => onUpdateBackupTask({ enabled: event.target.checked })}
          />
          <NativeCheckbox
            checked={backupTask.backupIncludeMedia !== false}
            label={<span>包含媒体文件</span>}
            onChange={(event) => onUpdateBackupTask({ backupIncludeMedia: event.target.checked })}
          />
          <label>
            <span>间隔小时</span>
            <NativeTextField
              min={1}
              max={720}
              type="number"
              value={Math.max(1, Math.round(backupTask.intervalMinutes / 60))}
              onChange={(event) => onUpdateBackupTask({
                intervalMinutes: clampPolicyNumber(Number(event.target.value), 24, 1, 720) * 60,
              })}
            />
          </label>
          <label>
            <span>保留份数</span>
            <NativeTextField
              min={1}
              max={100}
              type="number"
              value={backupTask.backupRetentionCount ?? 10}
              onChange={(event) => onUpdateBackupTask({
                backupRetentionCount: clampPolicyNumber(Number(event.target.value), 10, 1, 100),
              })}
            />
          </label>
          <NativeCheckbox
            checked={backupTask.backupPreviewBeforeRestore !== false}
            label={<span>恢复前强制差异预览</span>}
            onChange={(event) => onUpdateBackupTask({ backupPreviewBeforeRestore: event.target.checked })}
          />
          <span className="backup-policy-summary backup-policy-note">
            <NativeAssetIcon asset={restoreNoteAsset} size={14} />
            {backupTask.enabled
              ? `服务端每 ${Math.max(1, Math.round(backupTask.intervalMinutes / 60))} 小时执行 · 保留 ${backupTask.backupRetentionCount ?? 10} 份 · ${backupTask.backupIncludeMedia === false ? '不含媒体' : '包含媒体'}`
              : '服务端自动备份已关闭，仍可手动创建恢复点'}
          </span>
        </div>
        <div className="backup-point-section">
          <div className="backup-point-head">
            <strong>服务端恢复点</strong>
            <NativeButton className="native-action-button compact" title="刷新恢复点" onClick={() => void refreshManagedBackups()} disabled={busy}>刷新</NativeButton>
          </div>
          {managedBackupError ? <span className="backup-policy-summary">{managedBackupError}</span> : null}
          {managedBackups.length ? (
            <div className="governance-list compact">
              {managedBackups.map((backup) => (
                <div className="governance-row backup-point-row" key={backup.id}>
                  <div className="governance-row-main">
                    <strong>{managedBackupTime(backup.createdAt)} · {verificationLabel(backup)}</strong>
                    <small>
                      {formatFileSize(backup.sizeBytes)} · {backup.includesMedia ? `媒体 ${formatFileSize(backup.assetBytes)}` : '不含媒体'}
                      {backup.warningCount ? ` · 警告 ${backup.warningCount} 条` : ''}
                    </small>
                    <small>{backup.verification.message}</small>
                  </div>
                  <div className="button-row backup-point-actions">
                    <NativeButton
                      className="native-action-button compact"
                      disabled={busy || Boolean(managedBackupBusyId)}
                      onClick={() => void verifyBackupPoint(backup.id)}
                    >
                      <span>校验</span>
                    </NativeButton>
                    <NativeButton
                      className="native-action-button compact"
                      disabled={busy || Boolean(managedBackupBusyId)}
                      onClick={() => void previewBackupPoint(backup.id)}
                    >
                      <span>差异</span>
                    </NativeButton>
                    <NativeButton
                      className="native-action-button compact"
                      disabled={busy || Boolean(managedBackupBusyId) || backup.verification.status === 'invalid'}
                      onClick={() => void requestRestoreBackupPoint(backup)}
                    >
                      <span>恢复</span>
                    </NativeButton>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <NativeEmptyState title="还没有服务端恢复点" description="启用自动备份或点击“立即创建恢复点”。" />
          )}
          {managedBackupPreview ? (
            <div className="backup-diff-preview">
              <strong>差异预览 · {managedBackupTime(managedBackupPreview.backup.createdAt)}</strong>
              <div>
                {managedBackupPreview.differences.map((difference) => (
                  <span key={difference.key}>
                    {difference.label} {difference.current} → {difference.incoming}
                    {difference.delta ? `（${difference.delta > 0 ? '+' : ''}${difference.delta}）` : ''}
                  </span>
                ))}
              </div>
              <small>
                SHA-256 {managedBackupPreview.checksum.slice(0, 16)}…
                {managedBackupPreview.warnings.length ? ` · 备份警告 ${managedBackupPreview.warnings.length} 条` : ''}
              </small>
            </div>
          ) : null}
        </div>
      </div>

      <div className="ops-panel">
        <div className="memory-section-head">
          <div>
            <span className="eyebrow">服务器运维</span>
            <strong>{opsStatusSummaryLabel(opsStatus)}</strong>
          </div>
          <div className="button-row">
            <NativeButton className="native-action-button compact" title="刷新服务器状态" onClick={onRefreshOpsStatus} disabled={busy}>刷新</NativeButton>
            <NativeButton className="native-action-button" onClick={onRefreshGovernance} disabled={busy || !statusOk}>
              <span>刷新治理</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={onRunDataDiagnostics} disabled={busy || !statusOk}>
              <span>数据体检</span>
            </NativeButton>
            <NativeButton className="native-action-button compact" title="导出诊断包" onClick={onExportDiagnosticBundle} disabled={busy || !statusOk}>导出诊断包</NativeButton>
            <NativeButton className="native-action-button" onClick={onRunMediaConsistencyCheck} disabled={busy || !statusOk}>
              <span>媒体巡检</span>
            </NativeButton>
          </div>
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
                <strong>{databaseStatus?.ok ? '正常' : databaseStatus ? '异常' : '未读取'}</strong>
                <span>{databaseStatus?.ok ? `${databaseStatus.latencyMs ?? 0} ms` : databaseStatus?.message ?? '等待服务器状态'}</span>
              </div>
              <div>
                <span>磁盘</span>
                <strong>{diskStatus?.ok ? '正常' : diskStatus ? '空间不足' : '未读取'}</strong>
                <span>剩余 {formatFileSize(diskStatus?.freeBytes ?? 0)} · 已用 {diskStatus?.usedPercent ?? 0}%</span>
              </div>
              <div>
                <span>内存</span>
                <strong>{memoryStatus?.ok ? '正常' : memoryStatus ? '余量不足' : '未读取'}</strong>
                <span>剩余 {formatFileSize(memoryStatus?.freeBytes ?? 0)} · 已用 {memoryStatus?.usedPercent ?? 0}%</span>
              </div>
              <div>
                <span>最近备份</span>
                <strong>{backupStatus?.successfulAt ?? '暂无记录'}</strong>
                <span>{backupStatus ? `${backupStatus.kind} · 图片 ${formatFileSize(backupStatus.assetBytes ?? 0)}` : '请先执行一次备份'}</span>
              </div>
              <div>
                <span>异地备份</span>
                <strong>{remoteBackupStatus?.enabled ? (remoteBackupStatus.ok ? '正常' : '待检查') : '未配置'}</strong>
                <span>{remoteBackupStatus?.enabled ? `${remoteBackupStatus.destination || '远端'} · ${remoteBackupStatus.successfulAt?.slice(0, 16) ?? '未成功'}` : remoteBackupStatus?.message ?? '可由管理员配置远程备份地址'}</span>
              </div>
              <div>
                <span>版本升级</span>
                <strong>{versionStatus?.upgradeAvailable ? `可升级 ${versionStatus.latestKnown}` : versionStatus?.current ?? '未知'}</strong>
                <span>{versionStatus?.upgradeAvailable ? '请按维护窗口升级' : versionStatus?.message ?? '未配置升级源'}</span>
              </div>
              <div>
                <span>数据库迁移</span>
                <strong>{migrationStatus?.ok ? `v${migrationStatus.currentVersion}` : '待处理'}</strong>
                <span>{migrationStatus ? `已应用 ${migrationStatus.appliedCount} · 待处理 ${migrationStatus.pendingCount}` : '未读取迁移状态'}</span>
              </div>
              <div>
                <span>导入队列</span>
                <strong>{importQueue?.ok ? '正常' : importQueue ? '待处理' : '未读取'}</strong>
                <span>排队 {importQueue?.queued ?? 0} · 运行 {importQueue?.running ?? 0} · 失败 {importQueue?.failed ?? 0} · 超时 {importQueue?.stale ?? 0}</span>
              </div>
              <div>
                <span>图片存储</span>
                <strong>{formatFileSize(opsStatus.imageStorage?.totalBytes ?? 0)}</strong>
                <span>{opsStatus.imageStorage?.ok ? `${opsStatus.imageStorage.fileCount} 个去重文件` : opsStatus.imageStorage?.message ?? '未读取'}</span>
              </div>
              <div>
                <span>媒体巡检</span>
                <strong>{opsStatus.mediaConsistency?.status === 'pending' ? '未执行' : opsStatus.mediaConsistency?.ok ? '一致' : '异常'}</strong>
                <span>缺失 {opsStatus.mediaConsistency?.missingCount ?? 0} · 孤儿 {opsStatus.mediaConsistency?.orphanCount ?? 0}</span>
              </div>
              <div>
                <span>展示质量</span>
                <strong>{displayObservations?.averageScore ?? 0} 分</strong>
                <span>{displayObservations?.ok ? `7 天 ${displayObservations.totalCount} 次 · 反馈 ${displayObservations.feedbackCount} 次` : displayObservations?.message ?? '暂无数据'}</span>
              </div>
              <div>
                <span>真实性能</span>
                <strong>{performance?.sampleCount ? `${performance.sessionCount} 个匿名会话` : performance?.enabled ? '等待数据' : '未启用'}</strong>
                <span>{[performance?.message, performance?.sampleCount ? ['LCP', 'INP', 'CLS', 'FRAME_DROP'].map((name) => performanceMetricLabel(name, performance.metrics[name])).join(' · ') : null].filter(Boolean).join(' · ') || '未读取'}</span>
              </div>
            </div>

            <section className="governance-center" aria-label="数据治理中心">
              <div className="governance-head">
                <div>
                  <span className="eyebrow">治理中心</span>
                  <strong>数据治理</strong>
                  <small>体检 {dataDiagnostics ? `${dataDiagnostics.quality.score} 分` : '未执行'} · 回收站按页查看 · 对象版本 {objectVersions.length} 条 · 操作日志 {operationJournal.length} 条 · 媒体异常 {issues.length} 条</small>
                </div>
                <NativeSegmentedControl<GovernanceView>
                  className="governance-tabs"
                  label="治理视图"
                  onChange={setActiveView}
                  value={activeView}
                  options={[
                    { value: 'quality', label: '体检' },
                    { value: 'recycle', label: '回收站' },
                    { value: 'versions', label: '对象版本' },
                    { value: 'journal', label: '操作日志' },
                    { value: 'media', label: '媒体巡检' },
                    { value: 'access', label: '权限审计', disabled: !browserMode, title: browserMode ? undefined : '权限审计仅支持浏览器服务器模式' },
                  ]}
                />
              </div>
              <div className="governance-toolbar">
                <NativeSearchField
                  aria-label="搜索治理记录"
                  onChange={(event) => { setQuery(event.target.value); recyclePage.reset(); setSelectedRecycleKeys(new Set()) }}
                  placeholder="搜索名称、类型、操作者、时间"
                  value={query}
                />
                {activeView === 'recycle' ? (
                  <NativeSelectField<RecycleTargetFilter>
                    label="类型"
                    onChange={(value) => { setRecycleFilter(value); recyclePage.reset(); setSelectedRecycleKeys(new Set()) }}
                    options={[
                      { label: '全部', value: 'all' },
                      { label: '素材库', value: 'material_group' },
                      { label: '素材', value: 'material_item' },
                      { label: '语录库', value: 'quote_group' },
                      { label: '语录', value: 'quote_item' },
                      { label: '历史', value: 'history' },
                      { label: '背景图片', value: 'background_asset' },
                    ]}
                    value={recycleFilter}
                  />
                ) : null}
                {activeView === 'journal' ? (
                  <>
                    <NativeSelectField<OperationStatusFilter>
                      label="状态"
                      onChange={setOperationFilter}
                      options={[
                        { label: '全部', value: 'all' },
                        { label: '可撤销', value: 'reversible' },
                        { label: '活跃', value: 'active' },
                        { label: '已撤销', value: 'undone' },
                        { label: '不可撤销', value: 'blocked' },
                      ]}
                      value={operationFilter}
                    />
                    <NativeSelectField<string>
                      label="动作"
                      onChange={setOperationActionFilter}
                      options={[
                        { label: '全部', value: 'all' },
                        ...operationActions.map((action) => ({ label: action, value: action })),
                      ]}
                      value={operationActionFilter}
                    />
                    <NativeSelectField<string>
                      label="目标"
                      onChange={setOperationTargetFilter}
                      options={[
                        { label: '全部', value: 'all' },
                        ...operationTargets.map((target) => ({ label: operationTargetLabel(target), value: target })),
                      ]}
                      value={operationTargetFilter}
                    />
                    <NativeSelectField<OperationTimeFilter>
                      label="时间"
                      onChange={setOperationTimeFilter}
                      options={[
                        { label: '全部', value: 'all' },
                        { label: '今天', value: 'today' },
                        { label: '24 小时', value: '24h' },
                        { label: '7 天', value: '7d' },
                        { label: '30 天', value: '30d' },
                      ]}
                      value={operationTimeFilter}
                    />
                    <NativeSearchField
                      aria-label="操作人或 IP"
                      onChange={(event) => setOperationActorQuery(event.target.value)}
                      placeholder="操作人/IP"
                      value={operationActorQuery}
                    />
                  </>
                ) : null}
                {activeView === 'versions' ? (
                  <NativeSelectField<ObjectVersionTargetFilter>
                    label="对象"
                    onChange={setObjectVersionTargetFilter}
                    options={[
                      { label: '全部对象', value: 'all' },
                      { label: '素材', value: 'material_item' },
                      { label: '素材库配置', value: 'material_group' },
                      { label: '语录', value: 'quote_item' },
                      { label: '标签规则', value: 'auto_tag_rule' },
                      { label: '展示配置', value: 'display_config' },
                      { label: '模板', value: 'config_template' },
                      { label: '自动化任务', value: 'automation_task' },
                    ]}
                    value={objectVersionTargetFilter}
                  />
                ) : null}
                {activeView === 'media' ? (
                  <NativeSelectField<MediaIssueFilter>
                    label="异常"
                    onChange={setMediaFilter}
                    options={[
                      { label: '全部', value: 'all' },
                      { label: '缺失', value: 'missing' },
                      { label: '孤儿', value: 'orphan' },
                      { label: '大小异常', value: 'size' },
                      { label: '内容异常', value: 'hash' },
                    ]}
                    value={mediaFilter}
                  />
                ) : null}
              </div>

              {activeView === 'quality' ? (
                <div className="governance-pane">
                  {dataDiagnostics ? (
                    <>
                      <div className="governance-media-summary quality">
                        <span>体检 {dataDiagnostics.quality.score} 分</span>
                        <span>问题 {dataDiagnostics.quality.issues.length}</span>
                        <span>重复组 {dataDiagnostics.duplicates.totalGroups}</span>
                        <span>重复项 {dataDiagnostics.duplicates.duplicateItemCount}</span>
                        <span>访问失败 {dataDiagnostics.accessFailures.length}</span>
                      </div>

                      <div className="governance-actions">
                        <NativeButton className="native-action-button" type="button" onClick={onRunDataDiagnostics} disabled={busy || !statusOk || !browserMode}>
                          <span>重新体检</span>
                        </NativeButton>
                        <NativeButton className="native-action-button" type="button" onClick={onExportDiagnosticBundle} disabled={busy || !statusOk || !browserMode}>
                          <span>导出诊断包</span>
                        </NativeButton>
                      </div>

                      {filteredQualityIssues.length ? (
                        <div className="governance-list compact">
                          {filteredQualityIssues.map((issue) => (
                            <article className="governance-row media" key={issue.code}>
                              <span className={`governance-issue-type ${issue.severity}`}>{qualitySeverityLabel(issue.severity)}</span>
                              <div className="governance-row-main">
                                <strong>{issue.label} ×{issue.count}</strong>
                                <small>{issue.suggestion}</small>
                              </div>
                            </article>
                          ))}
                        </div>
                      ) : (
                        <NativeEmptyState title="没有匹配的体检问题" description={`最近体检 ${dataDiagnostics.checkedAt.slice(0, 16)}`} />
                      )}

                      <div className="ops-list">
                        <strong>媒体缺失修复向导</strong>
                        <span>先执行媒体巡检，确认引用、磁盘文件和大小是否一致。</span>
                        <span>缺失 {dataDiagnostics.media.missingCount} 个：优先从最近备份恢复 uploads 文件；确认素材已废弃时再删除引用。</span>
                        <span>孤儿 {dataDiagnostics.media.orphanCount} 个：确认没有业务引用后，可在维护窗口清理磁盘文件。</span>
                        <span>大小异常 {dataDiagnostics.media.sizeMismatchCount} 个：重新上传原图或重新生成缩略图后再巡检。</span>
                        <span>内容异常 {dataDiagnostics.media.hashMismatchCount} 个：从可信备份恢复或重新上传原文件后再巡检。</span>
                      </div>

                      {filteredDuplicateGroups.length ? (
                        <div className="ops-list">
                          <strong>重复素材检测报告</strong>
                          {filteredDuplicateGroups.slice(0, 8).map((group) => (
                            <span key={`${group.source}:${group.duplicateKey}`}>
                              {duplicateSourceLabel(group.source)} · {group.itemCount} 条 · 跨 {group.groupCount} 库 · {group.preview || group.samples[0] || '无预览'}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <NativeEmptyState title="没有匹配的重复记录" description="重复报告会按正文或内容哈希聚合素材和语录。" />
                      )}

                      {dataDiagnostics.accessFailures.length ? (
                        <div className="ops-list">
                          <strong>访问失败记录</strong>
                          {dataDiagnostics.accessFailures.map((entry) => (
                            <span key={entry.key}>{entry.key} · 失败 {entry.count} 次 · {entry.locked ? '已临时锁定' : `${entry.retryAfterSeconds} 秒后过期`}</span>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <NativeEmptyState
                      title="尚未执行数据体检"
                      description="体检会检查空内容、重复素材、媒体异常、回收站积压和访问失败。"
                      action={
                        <NativeButton className="native-action-button" type="button" onClick={onRunDataDiagnostics} disabled={busy || !statusOk || !browserMode}>
                          <span>开始体检</span>
                        </NativeButton>
                      }
                    />
                  )}
                </div>
              ) : null}

              {activeView === 'recycle' ? (
                <div className="governance-pane">
                  <div className="governance-actions">
                    <NativeButton className="native-action-button" type="button" onClick={toggleVisibleRecycleSelection} disabled={!filteredRecycleEntries.length || busy}>
                      <span>{allVisibleRecycleSelected ? '取消本页选择' : '选择本页'}</span>
                    </NativeButton>
                    <NativeButton className="native-action-button" type="button" onClick={() => setSelectedRecycleKeys(new Set())} disabled={!selectedRecycleEntries.length || busy}>
                      <span>清空选择</span>
                    </NativeButton>
                    <NativeButton className="native-action-button primary" type="button" onClick={() => void restoreSelectedRecycleEntries()} disabled={!selectedRecycleEntries.length || busy || !browserMode}>
                      <span>批量恢复 {selectedRecycleEntries.length || ''}</span>
                    </NativeButton>
                  </div>
                  {recyclePage.error ? (
                    <NativeEmptyState title="回收站读取失败" description={recyclePage.error} action={<NativeButton type="button" onClick={recyclePage.retry}>重试</NativeButton>} />
                  ) : recyclePage.loading ? (
                    <div role="status">正在读取回收站…</div>
                  ) : filteredRecycleEntries.length ? (
                    <div className="governance-list">
                      {filteredRecycleEntries.map((entry) => {
                        const key = recycleKey(entry)
                        return (
                          <article className="governance-row" key={key}>
                            <NativeCheckbox checked={selectedRecycleKeys.has(key)} label={<span>{entry.label || `#${entry.targetId}`}</span>} onChange={() => toggleRecycleSelection(entry)} />
                            <div className="governance-row-main">
                              <strong>{recycleTypeLabel(entry.targetType)}</strong>
                              <small>{entry.summary || '无摘要'} · 删除于 {entry.deletedAt.slice(0, 16)}{entry.deletedBy ? ` · ${entry.deletedBy}` : ''}</small>
                            </div>
                            <NativeButton className="native-action-button compact" type="button" onClick={() => void onRestoreRecycleEntry(entry)} disabled={busy || !browserMode}>
                              <span>恢复</span>
                            </NativeButton>
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <NativeEmptyState title={recyclePage.pageNumber > 1 ? '本页已无记录' : '没有匹配的回收站记录'} description={recyclePage.pageNumber > 1 ? '返回上一页继续查看。' : '调整搜索或类型筛选后再查看。'} />
                  )}
                  <div className="governance-actions" aria-label="回收站分页">
                    <NativeButton type="button" disabled={recyclePage.pageNumber === 1 || recyclePage.loading || busy} onClick={() => { setSelectedRecycleKeys(new Set()); recyclePage.previous() }}>上一页</NativeButton>
                    <span>第 {recyclePage.pageNumber} 页 · 本页 {filteredRecycleEntries.length} 条</span>
                    <NativeButton type="button" disabled={!recyclePage.hasMore || recyclePage.loading || busy} onClick={() => { setSelectedRecycleKeys(new Set()); recyclePage.next() }}>下一页</NativeButton>
                  </div>
                </div>
              ) : null}

              {activeView === 'journal' ? (
                <div className="governance-pane">
                  <div className="governance-actions">
                    <NativeButton className="native-action-button" type="button" onClick={toggleVisibleOperationSelection} disabled={!visibleOperationKeys.length || busy}>
                      <span>{allVisibleOperationSelected ? '取消当前选择' : '选择可撤销项'}</span>
                    </NativeButton>
                    <NativeButton className="native-action-button" type="button" onClick={() => setSelectedOperationKeys(new Set())} disabled={!selectedOperationKeys.size || busy}>
                      <span>清空选择</span>
                    </NativeButton>
                    <NativeButton className="native-action-button primary" type="button" onClick={() => void undoSelectedOperations()} disabled={!selectedOperationEntries.length || busy || !browserMode}>
                      <span>批量撤销 {selectedOperationEntries.length || ''}</span>
                    </NativeButton>
                  </div>
                  {filteredOperationEntries.length ? (
                    <div className="governance-list">
                      {filteredOperationEntries.map((entry) => {
                        const undoable = canUndoOperation(entry)
                        const key = operationKey(entry)
                        return (
                          <article className={undoable ? 'governance-row' : 'governance-row disabled'} key={entry.id}>
                            <NativeCheckbox checked={selectedOperationKeys.has(key)} disabled={!undoable} label={<span>{entry.summary || entry.action}</span>} onChange={() => toggleOperationSelection(entry)} />
                            <div className="governance-row-main">
                              <strong>{entry.summary || entry.action}</strong>
                              <small>{operationStatusLabel(entry)} · {recycleTypeLabel(entry.targetType)} · {entry.createdAt.slice(0, 16)}{entry.actorLabel ? ` · ${entry.actorLabel}` : ''}</small>
                            </div>
                            {undoable ? (
                              <NativeButton className="native-action-button compact" type="button" onClick={() => void onUndoOperationEntry(entry)} disabled={busy || !browserMode}>
                                <span>撤销</span>
                              </NativeButton>
                            ) : (
                              <span className="governance-row-state">{operationStatusLabel(entry)}</span>
                            )}
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <NativeEmptyState title="没有匹配的操作记录" description="调整搜索或状态筛选后再查看。" />
                  )}
                </div>
              ) : null}

              {activeView === 'versions' ? (
                <div className="governance-pane">
                  <div className="governance-actions">
                    <NativeButton className="native-action-button" type="button" onClick={() => void refreshObjectVersions()} disabled={objectVersionsLoading || busy}>
                      <span>{objectVersionsLoading ? '读取中' : '刷新版本'}</span>
                    </NativeButton>
                    <span className="governance-row-state">
                      字段级差异 · 操作者 · 来源设备 · 一键恢复
                    </span>
                  </div>
                  {objectVersionsError ? (
                    <NativeEmptyState
                      title="对象版本读取失败"
                      description={objectVersionsError}
                      action={
                        <NativeButton className="native-action-button" type="button" onClick={() => void refreshObjectVersions()}>
                          <span>重试</span>
                        </NativeButton>
                      }
                    />
                  ) : objectVersionsLoading && !objectVersions.length ? (
                    <NativeEmptyState title="正在读取对象版本" description="正在装载字段级变更记录。" />
                  ) : filteredObjectVersions.length ? (
                    <div className="governance-list object-version-list">
                      {filteredObjectVersions.map((entry) => (
                        <article className="governance-row object-version-row" key={entry.id}>
                          <div className="governance-row-main">
                            <strong>{objectVersionTargetLabel(entry.targetType)} · {entry.targetLabel || entry.targetKey}</strong>
                            <small>{objectVersionActionLabel(entry.action)} · {entry.createdAt.slice(0, 16)} · 操作者 {entry.actorLabel || '本机操作'}</small>
                            <small title={entry.sourceDevice || undefined}>来源设备 {compactAuditText(entry.sourceDevice || '旧版本未记录', 120)}</small>
                            <ObjectVersionDetails entry={entry} />
                          </div>
                          <NativeButton
                            className="native-action-button compact"
                            type="button"
                            onClick={() => setPendingObjectVersionRestore(entry)}
                            disabled={!entry.canRestore || busy || restoringObjectVersionId === entry.id}
                            title={entry.canRestore ? '恢复到本次变更前' : '创建版本没有可恢复的变更前快照'}
                          >
                            <span>{restoringObjectVersionId === entry.id ? '恢复中' : '恢复到变更前'}</span>
                          </NativeButton>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <NativeEmptyState title="暂无匹配的对象版本" description="修改对象后会记录字段差异、操作者和来源设备。" />
                  )}
                </div>
              ) : null}

              {activeView === 'access' ? (
                <div className="governance-pane">
                  <div className="governance-media-summary">
                    <span>{accessAudit?.access?.readOnly ? '只读模式' : '可写模式'}</span>
                    <span>会话 {accessAudit?.sessions.length ?? 0}</span>
                    <span>其他设备 {otherAccessSessionCount}</span>
                    <span>失败记录 {accessAudit?.failures.length ?? 0}</span>
                    <span>锁定来源 {accessAudit?.lockedSources.filter((entry) => entry.locked).length ?? 0}</span>
                  </div>
                  <div className="governance-actions">
                    <NativeButton className="native-action-button" type="button" onClick={() => void refreshAccessAudit()} disabled={busy || accessAuditLoading || !statusOk}>
                      <span>{accessAuditLoading ? '读取中' : '刷新审计'}</span>
                    </NativeButton>
                    <NativeButton className="native-action-button primary" type="button" onClick={() => void revokeAccessSession('others')} disabled={busy || accessAuditLoading || !otherAccessSessionCount}>
                      <span>登出其他设备</span>
                    </NativeButton>
                    <NativeButton
                      className="native-action-button"
                      type="button"
                      onClick={() => void toggleAccessReadOnly()}
                      disabled={busy || accessAuditLoading || !accessAudit || (accessAudit.access?.readOnly && accessAudit.access.writable === false)}
                      title={accessAudit?.access?.readOnly && accessAudit.access.writable === false ? '当前会话只有只读权限' : undefined}
                    >
                      <span>{accessAudit?.access?.readOnly ? '关闭只读' : '开启只读'}</span>
                    </NativeButton>
                  </div>

                  {accessAuditError ? (
                    <NativeEmptyState title="权限审计读取失败" description={accessAuditError} />
                  ) : accessAudit ? (
                    <>
                      {filteredAccessSessions.length ? (
                        <div className="governance-list">
                          {filteredAccessSessions.map((session) => (
                            <article className="governance-row" key={session.id}>
                              <div className="governance-row-main">
                                <strong>{session.current ? '当前会话' : session.scope === 'feedback-watch' ? 'Apple Watch 反馈连接' : session.lastIp || session.ip || '未知来源'}</strong>
                                <small>权限范围 {session.scope === 'feedback-watch' ? '仅反馈同步，可随时撤销' : session.scope || '普通会话'}</small>
                                <small>创建 {session.createdIp || session.ip || '未知 IP'} · {session.createdAt.slice(0, 16)}</small>
                                <small>最近 {session.lastIp || session.ip || '未知 IP'} · {session.lastSeenAt.slice(0, 16)} · 过期 {session.expiresAt.slice(0, 16)}</small>
                                <small>{compactAuditText(session.lastUserAgent || session.userAgent || session.createdUserAgent || '未知浏览器')}</small>
                                {session.scope === 'feedback-watch' ? <small>设备 {session.deviceName || session.deviceId || 'Apple Watch'} · 通道 {session.lastTransport || '尚未同步'} · 成功请求 {session.syncCount ?? 0} · 待同步 {session.pendingCount ?? 0} · 重试 {session.retryCount ?? 0}</small> : null}
                              </div>
                              {session.current ? (
                                <span className="governance-row-state">当前</span>
                              ) : (
                                <NativeButton className="native-action-button compact" type="button" onClick={() => void revokeAccessSession('session', session.id)} disabled={busy || accessAuditLoading}>
                                  <span>登出</span>
                                </NativeButton>
                              )}
                            </article>
                          ))}
                        </div>
                      ) : (
                        <NativeEmptyState title="没有匹配的会话" description="调整搜索条件后再查看。" />
                      )}

                      {filteredAccessFailures.length ? (
                        <div className="ops-list">
                          <strong>访问失败记录</strong>
                          {filteredAccessFailures.slice(0, 20).map((entry) => (
                            <span key={entry.id}>
                              {entry.createdAt.slice(0, 16)} · {entry.ip || '未知 IP'} · {accessFailureReasonLabel(entry.reason)} {entry.count} 次 · {entry.locked ? '已临时锁定' : `${entry.retryAfterSeconds} 秒后过期`} · {compactAuditText(entry.userAgent || '未知浏览器', 72)}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <NativeEmptyState title="暂无访问失败记录" description="密码错误或被锁定的来源会显示在这里。" />
                      )}

                      {accessAudit.lockedSources.length ? (
                        <div className="ops-list">
                          <strong>锁定来源</strong>
                          {accessAudit.lockedSources.map((entry) => (
                            <span key={entry.key}>{entry.key} · 失败 {entry.count} 次 · {entry.locked ? '已临时锁定' : `${entry.retryAfterSeconds} 秒后过期`}</span>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <NativeEmptyState title="尚未读取权限审计" description="刷新后会显示会话、失败记录和临时锁定来源。" />
                  )}
                </div>
              ) : null}

              {activeView === 'media' ? (
                <div className="governance-pane">
                  <div className="governance-media-summary">
                    <span>引用 {mediaConsistencyReport?.referencedFileCount ?? 0}</span>
                    <span>检查 {mediaConsistencyReport?.checkedFileCount ?? 0}</span>
                    <span>缺失 {mediaConsistencyReport?.missingCount ?? 0}</span>
                    <span>孤儿 {mediaConsistencyReport?.orphanCount ?? 0}</span>
                    <span>大小异常 {mediaConsistencyReport?.sizeMismatchCount ?? 0}</span>
                    <span>内容异常 {mediaConsistencyReport?.hashMismatchCount ?? 0}</span>
                  </div>
                  {filteredMediaIssues.length ? (
                    <div className="governance-list">
                      {filteredMediaIssues.map((issue) => (
                        <article className="governance-row media" key={issue.id}>
                          <span className={`governance-issue-type ${issue.type}`}>{mediaIssueTypeLabel(issue.type)}</span>
                          <div className="governance-row-main">
                            <strong>{issue.label}</strong>
                            <small>{issue.detail}{issue.sizeBytes ? ` · ${formatFileSize(issue.sizeBytes)}` : ''}</small>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : mediaConsistencyReport ? (
                    <NativeEmptyState title="没有匹配的媒体异常" description={mediaConsistencyReport.checkedAt ? `最近巡检 ${mediaConsistencyReport.checkedAt.slice(0, 16)}` : '当前筛选下没有异常。'} />
                  ) : (
                    <NativeEmptyState
                      title="尚未执行媒体巡检"
                      description="运行巡检后会显示缺失、孤儿和大小异常文件。"
                      action={
                        <NativeButton className="native-action-button" type="button" onClick={onRunMediaConsistencyCheck} disabled={busy || !statusOk || !browserMode}>
                          <span>媒体巡检</span>
                        </NativeButton>
                      }
                    />
                  )}
                </div>
              ) : null}

            </section>

            {displayObservations?.ok && displayObservations.totalCount ? (
              <div className="ops-list display-observation-list">
                <strong>展示问题反馈</strong>
                <span>低分 {displayObservations.lowQualityCount} 次 · 展开原文 {displayObservations.expandCount ?? 0} 次</span>
                {displayRiskFlags.length ? (
                  <span>风险原因：{displayRiskFlags.map((item) => `${displayFlagLabel(item.flag)} ×${item.count}`).join('，')}</span>
                ) : null}
                {recentDisplayObservations.slice(0, 3).map((entry) => (
                  <span key={`${entry.createdAt}:${entry.itemKey}:${entry.eventType}`}>
                    {entry.createdAt.slice(0, 16)} · {displayEventLabel(entry.eventType)} · {displayKindLabel(entry.kind)} · {displayModeLabel(entry.preferredMode)} · {entry.qualityScore} 分
                  </span>
                ))}
              </div>
            ) : null}

            {performance?.releases?.length ? (
              <div className="ops-list">
                <strong>真实用户性能趋势</strong>
                <span>最近 {performance.retentionDays} 天 · {performance.historicalSampleCount ?? performance.sampleCount} 次历史上报{performance.release ? ` · 当前版本 ${performance.release.slice(0, 12)}` : ''}</span>
                {performance.releases.slice(0, 3).map((release) => (
                  <span key={release.release}>
                    {release.release} · {release.sessionCount} 个会话 / {release.sampleCount} 次上报 · {['LCP', 'INP', 'CLS', 'FRAME_DROP'].map((name) => performanceMetricLabel(name, release.metrics[name])).join(' · ')}
                  </span>
                ))}
                {performance.days.slice(-5).map((day) => (
                  <span key={day.day}>
                    {day.day} · {day.sampleCount} 次 · {['LCP', 'INP', 'CLS', 'FRAME_DROP'].map((name) => performanceMetricLabel(name, day.metrics[name])).join(' · ')}
                  </span>
                ))}
              </div>
            ) : null}

            {remoteBackupStatus ? (
              <div className="ops-list">
                <strong>异地备份状态</strong>
                <span>{remoteBackupStatus.enabled ? `${remoteBackupStatus.provider} · ${remoteBackupStatus.destination || '远端已配置'}` : '未启用异地备份'}</span>
                <span>{remoteBackupStatus.message}{remoteBackupStatus.lagHours !== null ? ` · 滞后 ${remoteBackupStatus.lagHours} 小时` : ''}</span>
              </div>
            ) : null}

            {versionStatus ? (
              <div className="ops-list">
                <strong>版本升级提示</strong>
                <span>当前 {versionStatus.current}{versionStatus.latestKnown ? ` · 最新 ${versionStatus.latestKnown}` : ' · 未配置最新版本'}</span>
                <span>{versionStatus.upgradeAvailable ? '建议先备份，再在维护窗口执行升级和迁移。' : versionStatus.message}</span>
              </div>
            ) : null}

            {migrationStatus ? (
              <div className="ops-list">
                <strong>迁移报告</strong>
                <span>当前 v{migrationStatus.currentVersion} / 最新 v{migrationStatus.latestVersion} · 已应用 {migrationStatus.appliedCount} · 待处理 {migrationStatus.pendingCount}</span>
                {migrationStatus.message ? <span>{migrationStatus.message}</span> : null}
                {migrationStatus.migrations.slice(-5).map((migration) => (
                  <span key={migration.version}>v{migration.version} · {migration.name} · {migration.status === 'applied' ? `已应用 ${migration.appliedAt?.slice(0, 16) ?? ''}` : '待处理'}</span>
                ))}
              </div>
            ) : null}

            {opsStatus.backupFiles?.length ? (
              <div className="ops-list">
                <strong>最近备份文件</strong>
                {opsStatus.backupFiles.slice(0, 5).map((file) => (
                  <span key={file.path}>{file.name} · {formatFileSize(file.sizeBytes)} · {file.hasChecksum ? '已校验' : '缺少校验'} · {file.modifiedAt.slice(0, 16)}</span>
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
                  <span key={`${entry.time}:${entry.alerts.join(',')}`}>{entry.time.slice(0, 16)} · {entry.ok ? '发送成功' : '发送失败'} · {entry.alerts.join(', ') || '无告警'}</span>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <NativeEmptyState title="未读取服务器状态" description="刷新后会显示数据库、磁盘、备份和治理状态。" />
        )}
      </div>
      {pendingManagedRestore ? (
        <DialogPortal>
          <NativeDialog
            className="workspace-form-dialog governance-confirm-dialog governance-backup-confirm"
            overlayClassName="workspace-form-dialog-overlay"
            label="确认恢复服务端备份"
            title="确认恢复服务端备份"
            aria-label="确认恢复服务端备份"
            aria-labelledby={undefined}
            aria-busy={Boolean(managedBackupBusyId)}
            data-dialog-busy={managedBackupBusyId ? 'true' : undefined}
            onClose={managedBackupBusyId ? undefined : () => setPendingManagedRestore(null)}
            footer={<>
              <NativeButton disabled={Boolean(managedBackupBusyId)} onClick={() => setPendingManagedRestore(null)}>取消</NativeButton>
              <NativeButton variant="primary" disabled={Boolean(managedBackupBusyId)} onClick={() => void confirmManagedRestore()}>{managedBackupBusyId ? '恢复中' : '确认恢复到此点'}</NativeButton>
            </>}
          >
            <p className="governance-confirm-feedback danger-text">确认恢复服务端备份。恢复前核对选中恢复点、差异和校验信息。</p>
            <div className="governance-confirm-details">
              <strong>选中恢复点</strong>
              <p>{managedBackupTime(pendingManagedRestore.backup.createdAt)} · {verificationLabel(pendingManagedRestore.backup)}</p>
            </div>
            {restoreError ? <p className="governance-confirm-feedback danger-text" role="alert">{restoreError}</p> : null}
            <p className="governance-confirm-feedback">{managedRestoreDescription(pendingManagedRestore.backup, pendingManagedRestore.preview)}</p>
          </NativeDialog>
        </DialogPortal>
      ) : null}
      {pendingObjectVersionRestore ? (
        <DialogPortal>
          <NativeDialog
            className="workspace-form-dialog governance-confirm-dialog governance-version-confirm"
            overlayClassName="workspace-form-dialog-overlay"
            label={`恢复“${pendingObjectVersionRestore.targetLabel || pendingObjectVersionRestore.targetKey}”`}
            title={`恢复“${pendingObjectVersionRestore.targetLabel || pendingObjectVersionRestore.targetKey}”`}
            aria-label={`恢复“${pendingObjectVersionRestore.targetLabel || pendingObjectVersionRestore.targetKey}”`}
            aria-labelledby={undefined}
            aria-busy={restoringObjectVersionId === pendingObjectVersionRestore.id}
            data-dialog-busy={restoringObjectVersionId === pendingObjectVersionRestore.id ? 'true' : undefined}
            onClose={restoringObjectVersionId === pendingObjectVersionRestore.id ? undefined : () => setPendingObjectVersionRestore(null)}
            footer={<>
              <NativeButton disabled={restoringObjectVersionId === pendingObjectVersionRestore.id} onClick={() => setPendingObjectVersionRestore(null)}>取消</NativeButton>
              <NativeButton variant="primary" disabled={restoringObjectVersionId === pendingObjectVersionRestore.id} onClick={() => void confirmObjectVersionRestore()}>{restoringObjectVersionId === pendingObjectVersionRestore.id ? '恢复中' : '确认一键恢复'}</NativeButton>
            </>}
          >
            <div className="governance-confirm-details">
              <strong>{`恢复“${pendingObjectVersionRestore.targetLabel || pendingObjectVersionRestore.targetKey}”`}</strong>
              <p>将当前对象恢复到 {pendingObjectVersionRestore.createdAt.slice(0, 16)} 这次变更前的状态。</p>
            </div>
            <p className="governance-confirm-feedback">恢复操作本身也会生成新版本，可继续追溯。</p>
          </NativeDialog>
        </DialogPortal>
      ) : null}
    </>
  )
}
