import type { ClipboardCapture } from './clipboardCapture'
import type { ClipboardDraft, ClipboardState } from './clipboardTypes'
import type { MutationResult } from './appSupport'
import { normalizeCustomFieldValues, type MaterialFieldSchema } from '../customFields'

/** 必填字段使用目标库默认值；false 和 0 都是有效输入。 */
export function clipboardMissingFields(schema: MaterialFieldSchema, draft: ClipboardDraft) {
  const normalized = normalizeCustomFieldValues(schema, draft.customFields)
  return schema.fields.filter((field) => {
    if (!field.required || field.type === 'formula') return false
    const value = normalized[field.id]
    return value === undefined || value === null || typeof value === 'string' && !value.trim() || Array.isArray(value) && !value.length
  }).map((field) => field.name)
}

export function emptyClipboardState(): ClipboardState {
  return {
    schemaVersion: 1, records: [], drafts: {},
    session: { selectedIds: [], targetGroupId: null, commonTags: [], activeTab: 'preview', open: false },
    preferences: { captureEnabled: false, recentGroupId: null, lockedGroupId: null, maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024 },
  }
}

export function clipboardPendingCount(state: ClipboardState) {
  return state.records.filter((record) => record.status === 'pending').length
}

/** 请求和副本编号不用于鉴权，非 HTTPS 的主动粘贴入口也需要可用的唯一标识。 */
export function clipboardUniqueId() {
  return globalThis.crypto?.randomUUID?.() ?? `clipboard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

/** 已处理后重新编辑的草稿仍需保存；批量清理不能据原记录状态删除它。 */
export function clipboardProcessedRecordIds(state: ClipboardState) {
  const selected = new Set(state.session.selectedIds)
  return state.records.filter((record) => record.status !== 'pending' && !selected.has(record.id)
    && !['draft', 'saving', 'failed', 'queued'].includes(state.drafts[record.id]?.saveStatus ?? '')).map((record) => record.id)
}

/** 整批回执必须完整且一一对应，异常响应不能把部分内容显示成保存成功。 */
export function clipboardSaveOutcomes(ids: string[], value: unknown) {
  const expected = new Set(ids)
  if (!Array.isArray(value) || value.length !== expected.size) throw new Error('服务端保存回执不完整，草稿已保留，请重试')
  const outcomes = new Map<string, NonNullable<MutationResult['outcomes']>[number]>()
  for (const candidate of value as unknown[]) {
    const entry = candidate && typeof candidate === 'object' ? candidate as Record<string, unknown> : {}
    const { clientId, status, itemId } = entry
    if (typeof clientId !== 'string' || !expected.has(clientId) || outcomes.has(clientId)
      || status !== 'saved' && status !== 'duplicate' || typeof itemId !== 'number' || !Number.isSafeInteger(itemId) || itemId <= 0) {
      throw new Error('服务端保存回执无效，草稿已保留，请重试')
    }
    outcomes.set(clientId, { clientId, status, itemId })
  }
  return outcomes
}

export function clipboardDraft(state: ClipboardState, id: string): ClipboardDraft | undefined {
  const record = state.records.find((entry) => entry.id === id)
  return state.drafts[id] ?? (record ? { title: record.title, text: record.text, tags: [] } : undefined)
}

export function addClipboardCapture(state: ClipboardState, capture: ClipboardCapture): ClipboardState {
  if (state.records.some((record) => record.contentHash === capture.contentHash)) return state
  const { originalText, ...captured } = capture
  const record = {
    ...captured, plainText: originalText, sourceLabel: '剪贴板',
    // 历史只存不可变原始工件，编辑稿的 canonical 在实际保存时组装，避免大图片重复传输。
    sourceArtifact: capture.sourceArtifact ? { ...capture.sourceArtifact, parts: capture.sourceArtifact.parts.filter((part) => part.role === 'original') } : undefined,
    status: 'pending' as const, materialId: null,
  }
  return { ...state, records: [record, ...state.records], drafts: { ...state.drafts, [record.id]: { title: record.title, text: record.text, tags: [] } } }
}

export function selectClipboardRecords(state: ClipboardState, ids: string[]): ClipboardState {
  const available = new Set(state.records.map((record) => record.id))
  return { ...state, session: { ...state.session, selectedIds: [...new Set(ids)].filter((id) => available.has(id)) } }
}

/** 冲突不覆盖另一设备：本机不同的稿件作为独立副本保留，之后仍可选中保存。 */
export function mergeClipboardConflict(remote: ClipboardState, local: ClipboardState, keepLocalSelection: boolean): ClipboardState {
  const records = [...remote.records]
  const drafts = { ...remote.drafts }
  const selectedIds: string[] = []
  for (const record of local.records) {
    const existing = remote.records.find((item) => item.id === record.id)
    const draft = clipboardDraft(local, record.id)!
    const remoteDraft = clipboardDraft(remote, record.id)
    const editable = (value: ClipboardDraft | undefined) => value ? JSON.stringify({ title: value.title, text: value.text, tags: value.tags, customFields: value.customFields ?? {} }) : ''
    if (existing && editable(draft) === editable(remoteDraft)) {
      if (local.session.selectedIds.includes(record.id)) selectedIds.push(record.id)
      continue
    }
    const id = existing ? `${record.id.slice(0, 60)}-${clipboardUniqueId()}` : record.id
    records.unshift({ ...record, id, status: 'pending', materialId: null })
    drafts[id] = { ...draft, saveStatus: 'draft', error: undefined }
    if (local.session.selectedIds.includes(record.id)) selectedIds.push(id)
  }
  return {
    ...remote, records, drafts,
    session: keepLocalSelection ? { ...local.session, selectedIds, saveRequest: undefined } : remote.session,
    preferences: keepLocalSelection ? local.preferences : remote.preferences,
  }
}

/** 数据集更换后的恢复必须由用户选择；只复制内容，不沿用旧数据集的素材/素材库编号。 */
export function copyClipboardDraftsToDataset(remote: ClipboardState, local: ClipboardState, keepLocalSelection: boolean) {
  const copies = emptyClipboardState()
  copies.preferences = remote.preferences
  const ids = new Map<string, string>()
  for (const record of local.records) {
    const id = `${record.id.slice(0, 60)}-${clipboardUniqueId()}`
    ids.set(record.id, id)
    copies.records.push({ ...record, id, status: 'pending', materialId: null })
    copies.drafts[id] = { ...clipboardDraft(local, record.id)!, saveStatus: 'draft', error: undefined }
  }
  copies.session = { ...local.session, targetGroupId: null, saveRequest: undefined, selectedIds: local.session.selectedIds.flatMap((id) => ids.has(id) ? [ids.get(id)!] : []) }
  return mergeClipboardConflict(remote, copies, keepLocalSelection)
}

export function parseClipboardTags(value: string) {
  return [...new Set(value.split(/[,，、;；\n]/).map((tag) => tag.trim().replace(/^#/, '')).filter(Boolean))]
}