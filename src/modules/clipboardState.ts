import { isClipboardImageWarning } from '../clipboardImageWarnings'
import type { ClipboardCapture } from './clipboardCapture'
import type { ClipboardDraft, ClipboardRecord, ClipboardState } from './clipboardTypes'
import type { MutationResult } from './appSupport'
import { protectMarkdownCode } from '../clipboardTextNormalize'
import { normalizeCustomFieldValues, type MaterialFieldSchema } from '../customFields'
import { canMergeClipboardRecords, mergeNativeClipboardDuplicates, sameWeakClipboardOriginal } from './clipboardRecordMerge'
import { CLIPBOARD_STATE_MAX_BYTES, CLIPBOARD_TAG_LIMITS, CLIPBOARD_WARNING_LIMITS, validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'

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

const weakClipboardHash = (hash: string) => /^clipboard-[0-9a-f]+-\d+$/.test(hash)
const captureRecord = (capture: ClipboardCapture): ClipboardRecord => ({ ...capture, plainText: capture.originalText, sourceLabel: capture.sourceLabel ?? '剪贴板', status: 'pending', materialId: null })
function capturedOriginalMatches(record: ClipboardRecord, capture: ClipboardCapture) {
  return record.contentHash === capture.contentHash && (!weakClipboardHash(capture.contentHash) || sameWeakClipboardOriginal(record, captureRecord(capture)))
}

export function addClipboardCapture(state: ClipboardState, capture: ClipboardCapture, maxRecordBytes?: number): ClipboardState {
  const existing = state.records.find((record) => capturedOriginalMatches(record, capture))
  let next: ClipboardState
  if (existing) {
    if (existing.status !== 'pending' || ['saving', 'queued', 'saved', 'duplicate'].includes(state.drafts[existing.id]?.saveStatus ?? '')) return state
    const images = [...existing.images]
    for (const image of capture.images) {
      if (!images.some((entry) => entry.mimeType === image.mimeType && entry.dataBase64 === image.dataBase64)) images.push(image)
    }
    // 只接受下载器已验证的图片节点替换；代码与正文其余字符必须完全一致。
    const draft = state.drafts[existing.id]
    let text = existing.text
    if ((!draft || draft.text === existing.text) && capture.imageReplacements?.length) {
      const protectedCode = protectMarkdownCode(existing.text)
      let restored = protectedCode.text
      for (const replacement of capture.imageReplacements) restored = restored.replace(replacement.from, () => replacement.to)
      const candidate = protectedCode.restore(restored)
      if (candidate === capture.text) text = candidate
    }
    if (images.length === existing.images.length && text === existing.text) return state
    const recovered = images.slice(existing.images.length)
    const warnings = [...new Set([...(existing.warnings ?? []).filter((warning) => !recovered.some((image) => warning === `图片「${image.fileName}」读取失败，未导入`)
      && !(text !== existing.text && isClipboardImageWarning(warning) && !capture.warnings.some(isClipboardImageWarning))), ...capture.warnings])].slice(-CLIPBOARD_WARNING_LIMITS.count)
    next = { ...state, records: state.records.map((record) => record === existing ? { ...record, images, text, warnings } : record),
      drafts: text !== existing.text && draft ? { ...state.drafts, [existing.id]: { ...draft, text } } : state.drafts }
  } else {
    const { originalText, ...captured } = capture
    // 落图替换证据只用于本次恢复，不能进入持久化历史或同步协议。
    delete captured.imageReplacements
    const collision = weakClipboardHash(capture.contentHash) && state.records.some((record) => record.contentHash === capture.contentHash)
    const record = {
      ...captured, id: state.records.some((entry) => entry.id === capture.id) ? `copy:${clipboardUniqueId()}` : capture.id, plainText: originalText, sourceLabel: capture.sourceLabel ?? '剪贴板',
      // 历史只存不可变原始工件，编辑稿的 canonical 在实际保存时组装，避免大图片重复传输。
      sourceArtifact: capture.sourceArtifact ? { ...capture.sourceArtifact, parts: capture.sourceArtifact.parts.filter((part) => part.role === 'original') } : undefined,
      status: 'pending' as const, materialId: null,
    }
    next = { ...state, records: [record, ...state.records], drafts: { ...state.drafts, [record.id]: { title: record.title, text: record.text, tags: [] } } }
    // 弱摘要碰撞或原件不完整时保留独立记录，不能又按等价预览吞回旧记录。
    if (!collision) next = mergeNativeClipboardDuplicates(next, new Set(state.records.map((entry) => entry.id)), maxRecordBytes)
  }
  // 相同跨格式原件已归并过时保持引用，避免恢复前台反复触发相同的同步写入。
  if (next.records.length === state.records.length && next.records.every((record, index) => record === state.records[index])) return state
  const previous = new Map(state.records.map((entry) => [entry.id, entry]))
  const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength
  // 原文、Base64 和编辑稿都占实际 JSON 容量；拒绝前不发布，已有历史与原剪贴板不变。
  if (next.records.some((entry) => previous.get(entry.id) !== entry && jsonBytes(entry) > (maxRecordBytes ?? CLIPBOARD_STATE_MAX_BYTES))) {
    throw new Error('单条剪贴板内容超过工作区容量，当前内容未收录；请缩小内容或图片后重新读取')
  }
  if (jsonBytes(next) > CLIPBOARD_STATE_MAX_BYTES) throw new Error('剪贴板历史已达浏览器缓存容量，当前内容未收录；请清理部分历史后重新读取')
  // 工作区的较小总容量仍可暂存为离线草稿；协议不兼容的数据不能写成无法恢复的缓存。
  validateClipboardState(next)
  return next
}

export function clipboardCaptureRecord(state: ClipboardState, capture: ClipboardCapture, before?: ClipboardState) {
  if (before && before !== state) {
    const previousIds = new Set(before.records.map((record) => record.id))
    const added = state.records.filter((record) => !previousIds.has(record.id) && record.contentHash === capture.contentHash)
    // 不完整原件也能准确定位本轮新增项；不依赖 capture.id，也不猜测第一个弱摘要候选。
    if (added.length === 1) return added[0]
  }
  return state.records.find((record) => capturedOriginalMatches(record, capture))
    ?? state.records.find((record) => record.contentHash !== capture.contentHash && canMergeClipboardRecords(record, captureRecord(capture))
      && (!weakClipboardHash(capture.contentHash) || !record.warnings?.length && !capture.warnings.length))
}

/** 助手只追加记录时以最近服务端快照为基线重放本机编辑；删除或同稿修改仍交由用户处理。 */
export function rebaseClipboardAppend(baseline: ClipboardState | null | undefined, local: ClipboardState, remote: ClipboardState): ClipboardState | null {
  if (!baseline || JSON.stringify(baseline.session) !== JSON.stringify(remote.session) || JSON.stringify(baseline.preferences) !== JSON.stringify(remote.preferences)) return null
  const remoteById = new Map(remote.records.map((record) => [record.id, record]))
  const baseIds = new Set(baseline.records.map((record) => record.id))
  for (const record of baseline.records) {
    if (JSON.stringify(record) !== JSON.stringify(remoteById.get(record.id))
      || JSON.stringify(baseline.drafts[record.id]) !== JSON.stringify(remote.drafts[record.id])) return null
  }
  const localById = new Map(local.records.map((record) => [record.id, record]))
  const additions = remote.records.filter((record) => !baseIds.has(record.id))
  for (const record of additions) {
    const existing = localById.get(record.id)
    // 同 ID 的新增项没有共享基线，任何记录或编辑差异都必须交由冲突恢复保留。
    if (existing && (JSON.stringify(existing) !== JSON.stringify(record)
      || JSON.stringify(clipboardDraft(local, record.id)) !== JSON.stringify(clipboardDraft(remote, record.id)))) return null
  }
  const records = [...additions.filter((record) => !localById.has(record.id)), ...local.records]
  const drafts = { ...remote.drafts, ...local.drafts }
  const retained = new Set(records.map((record) => record.id))
  return { ...local, records, drafts: Object.fromEntries(Object.entries(drafts).filter(([id]) => retained.has(id))) }
}

export function selectClipboardRecords(state: ClipboardState, ids: string[]): ClipboardState {
  const available = new Set(state.records.map((record) => record.id))
  return { ...state, session: { ...state.session, selectedIds: [...new Set(ids)].filter((id) => available.has(id)) } }
}

/** 冲突不覆盖另一设备：本机不同的稿件作为独立副本保留，之后仍可选中保存。 */
export function mergeClipboardConflict(remote: ClipboardState, local: ClipboardState, keepLocalSelection: boolean, baseline?: ClipboardState | null): ClipboardState {
  const records = [...remote.records]
  const drafts = { ...remote.drafts }
  const selectedIds: string[] = []
  for (const record of local.records) {
    const existing = remote.records.find((item) => item.id === record.id)
    const draft = clipboardDraft(local, record.id)!
    const remoteDraft = clipboardDraft(remote, record.id)
    const editable = (value: ClipboardDraft | undefined) => value ? JSON.stringify({ title: value.title, text: value.text, tags: value.tags, customFields: value.customFields ?? {} }) : ''
    if (!existing && !keepLocalSelection) {
      const original = baseline?.records.find((item) => item.id === record.id)
      // 使用同步版本尊重已删除的旧记录；只有本机改过的草稿才另存副本。
      if (original && JSON.stringify(original) === JSON.stringify(record)
        && JSON.stringify(clipboardDraft(baseline!, record.id)) === JSON.stringify(draft)) continue
    }
    if (existing && JSON.stringify(existing) === JSON.stringify(record) && editable(draft) === editable(remoteDraft)) {
      if (local.session.selectedIds.includes(record.id)) selectedIds.push(record.id)
      continue
    }
    const id = `copy:${clipboardUniqueId()}`
    records.unshift({ ...record, id, captureMeta: undefined, status: 'pending', materialId: null })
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
    const id = `copy:${clipboardUniqueId()}`
    ids.set(record.id, id)
    copies.records.push({ ...record, id, captureMeta: undefined, status: 'pending', materialId: null })
    copies.drafts[id] = { ...clipboardDraft(local, record.id)!, saveStatus: 'draft', error: undefined }
  }
  copies.session = { ...local.session, targetGroupId: null, saveRequest: undefined, selectedIds: local.session.selectedIds.flatMap((id) => ids.has(id) ? [ids.get(id)!] : []) }
  return mergeClipboardConflict(remote, copies, keepLocalSelection)
}

export function parseClipboardTags(value: string) {
  return [...new Set(value.split(/[,，、;；\n]/).map((tag) => tag.trim().replace(/^#/, '').slice(0, CLIPBOARD_TAG_LIMITS.length)).filter(Boolean))].slice(0, CLIPBOARD_TAG_LIMITS.count)
}

/** 在缩放前限制有限数，避免极大输入乘以 MB 后成为 Infinity，污染整份离线草稿。 */
export function clipboardPreferenceNumber(value: string, range: Readonly<{ min: number; max: number }>, scale = 1) {
  if (!value.trim() || !Number.isFinite(Number(value))) return undefined
  return Math.trunc(Math.min(range.max / scale, Math.max(range.min / scale, Number(value))) * scale)
}