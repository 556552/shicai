import { DEFAULT_SOURCE_ARTIFACT_LIMITS, type SourceArtifactDraft } from '../sourceArtifact'
import type { ClipboardDraft, ClipboardRecord, ClipboardState } from './clipboardTypes'

/** 只对规范化后的完整正文及实际图片字节去重，不能仅按纯文本吞掉富文本/图片。 */
export function sameClipboardContent(left: ClipboardRecord, right: ClipboardRecord) {
  return Boolean(left.text.trim() || left.images.length) && left.text === right.text
    && left.images.length === right.images.length && left.images.every((image, index) => image.mimeType === right.images[index].mimeType && image.dataBase64 === right.images[index].dataBase64)
}

function unedited(record: ClipboardRecord, draft: ClipboardDraft | undefined) {
  return !draft || draft.title === record.title && draft.text === record.text && !draft.tags.length
    && !Object.keys(draft.customFields ?? {}).length && !['saving', 'failed', 'queued'].includes(draft.saveStatus ?? '')
}

function enrichArtifact(current: SourceArtifactDraft | undefined, incoming: SourceArtifactDraft | undefined) {
  if (!incoming) return current
  if (!current) return incoming
  const parts = [...current.parts.filter((part) => part.role !== 'canonical')]
  for (const part of incoming.parts.filter((part) => part.role !== 'canonical')) {
    if (!parts.some((kept) => kept.role === part.role && kept.mimeType === part.mimeType && kept.encoding === part.encoding
      && kept.sha256 === part.sha256 && kept.dataBase64 === part.dataBase64 && kept.itemIndex === part.itemIndex && kept.nativeType === part.nativeType)) parts.push(part)
  }
  const files = [...current.files]
  for (const file of incoming.files) if (!files.some((kept) => kept.sha256 === file.sha256 && kept.mimeType === file.mimeType && kept.byteLength === file.byteLength)) files.push({ ...file, sortOrder: files.length })
  const limits = DEFAULT_SOURCE_ARTIFACT_LIMITS
  // 留出 canonical 槽位；超限时保留两个记录，避免为去重裁掉原始内容。
  if (parts.length >= limits.maxParts || files.length > limits.maxFiles || parts.reduce((total, part) => total + part.byteLength, 0) > limits.maxOriginalBytes) return null
  return { ...current, schemaVersion: current.schemaVersion === 2 || incoming.schemaVersion === 2 ? 2 as const : 1 as const,
    parts, files }
}

/** 双来源仅合并未编辑的原生新增项；已有块身份、编辑稿和处理状态始终优先。 */
export function mergeNativeClipboardDuplicates(state: ClipboardState, stableIds = new Set(state.session.selectedIds), maxRecordBytes = 10 * 1024 * 1024): ClipboardState {
  const records: ClipboardRecord[] = []
  const removed = new Map<string, string>()
  const ordered = [...state.records.filter((record) => stableIds.has(record.id)), ...state.records.filter((record) => !stableIds.has(record.id))]
  for (const record of ordered) {
    const index = records.findIndex((kept) => (kept.captureMode === 'native-clipboard' || record.captureMode === 'native-clipboard') && sameClipboardContent(kept, record))
    const kept = records[index]
    if (!kept || record.status !== 'pending' || !unedited(record, state.drafts[record.id])) { records.push(record); continue }
    const artifact = enrichArtifact(kept.sourceArtifact, record.sourceArtifact)
    if (artifact === null) { records.push(record); continue }
    const merged = { ...kept, sourceArtifact: artifact, warnings: [...new Set([...(kept.warnings ?? []), ...(record.warnings ?? [])])].slice(-30) }
    // 来源字节有界还不够，Base64、HTML 和正文都占服务端单条 JSON 配额。
    if (new TextEncoder().encode(JSON.stringify(merged)).byteLength > maxRecordBytes) { records.push(record); continue }
    records[index] = merged
    removed.set(record.id, kept.id)
  }
  if (!removed.size) return state
  const byId = new Map(records.map((record) => [record.id, record]))
  const drafts = Object.fromEntries(Object.entries(state.drafts).filter(([id]) => !removed.has(id)))
  return { ...state, records: state.records.flatMap((record) => byId.has(record.id) ? [byId.get(record.id)!] : []), drafts,
    session: { ...state.session, selectedIds: [...new Set(state.session.selectedIds.map((id) => removed.get(id) ?? id))] } }
}