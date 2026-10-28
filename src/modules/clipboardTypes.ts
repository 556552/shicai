import type { CustomFieldValue } from '../customFields'
import type { SourceArtifactDraft } from '../sourceArtifact'
import type { ComplexMaterialPayload, MaterialGroup } from './appSupport'

export type ClipboardTab = 'preview' | 'original' | 'edit'
export type ClipboardSaveStatus = 'draft' | 'saving' | 'saved' | 'duplicate' | 'failed' | 'queued'

/** 原始复制记录与可修改草稿分开；改正文、切素材库不会覆盖原始 MIME 内容。 */
export type ClipboardRecord = {
  id: string
  contentHash: string
  capturedAt: string
  title: string
  plainText: string
  html?: string
  text: string
  sourceLabel: string
  status: 'pending' | 'saved' | 'duplicate' | 'ignored'
  materialId: number | null
  images: ComplexMaterialPayload['images']
  sourceArtifact?: SourceArtifactDraft
  warnings?: string[]
  captureMode?: 'native-clipboard'
  normalizationVersion?: 0 | 1 | 2
  sourceApp?: string
  captureMeta?: { deviceId: string; eventId: string; captureHash: string }
}

export type ClipboardDraft = {
  title: string
  text: string
  tags: string[]
  customFields?: Record<string, CustomFieldValue>
  saveStatus?: ClipboardSaveStatus
  error?: string
}

export type ClipboardPreferences = {
  captureEnabled: boolean
  recentGroupId: number | null
  lockedGroupId: number | null
  maxRecords: number
  retentionDays: number
  maxBytes: number
}

export type ClipboardSession = {
  selectedIds: string[]
  targetGroupId: number | null
  commonTags: string[]
  activeTab: ClipboardTab
  open: boolean
  saveRequest?: { id: string; signature: string }
}

export type ClipboardState = {
  schemaVersion: 1
  records: ClipboardRecord[]
  drafts: Record<string, ClipboardDraft>
  session: ClipboardSession
  preferences: ClipboardPreferences
}

export type ClipboardLimits = {
  maxRecords: number
  retentionDays: number
  maxBytes: number
  maxRecordBytes: number
}

export type ClipboardStateResponse = {
  revision: number
  scope: string
  state: ClipboardState
  conflict: boolean
  limits: ClipboardLimits
  minWriteProtocolVersion?: number
  draftPatchVersion?: number
}

export type ClipboardSaveSummary = {
  saved: number
  duplicate: number
  failed: number
  queued?: number
  libraryName?: string
  message?: string
}

export type ClipboardSaveDialogProps = {
  state: ClipboardState
  groups: MaterialGroup[]
  busy: boolean
  reading: boolean
  loading?: boolean
  notice: string
  /** 常规成功提示可只作实时播报；未指定时保持可见。 */
  noticeAttention?: boolean
  syncStatus?: string
  syncStatusAttention?: boolean
  /** 本浏览器的读取状态不随远端历史/偏好同步。 */
  autoCaptureStatus?: string
  currentRecordId?: string | null
  saveSummary?: ClipboardSaveSummary | null
  conflict: boolean
  datasetChanged?: boolean
  latestRecordId: string | null
  cacheError?: string
  onRetrySync?: () => void | Promise<unknown>
  onExportDrafts?: () => void
  onApplySelection: (ids: string[]) => void
  onDraftChange: (id: string, patch: Partial<ClipboardDraft>) => void
  onRemove: (id: string) => void
  onTargetGroupChange: (id: number | null) => void
  onToggleLock: () => void
  onCreateGroup: (name: string) => void | Promise<unknown>
  onCommonTagsChange: (value: string) => void
  onTabChange: (tab: ClipboardTab) => void
  onReadCurrent: () => void | Promise<unknown>
  onPaste: (data: DataTransfer) => void | Promise<unknown>
  onAddLatest: () => void
  onSave: () => void | Promise<unknown>
  onClose: () => void
  onIgnoreSelected: () => void
  onDeleteRecord: (id: string) => void
  onClearProcessed: () => void
  onPreferencesChange: (patch: Partial<ClipboardPreferences>) => void
  onRestoreConflict: () => void
  onKeepCurrentDraft: () => void
}