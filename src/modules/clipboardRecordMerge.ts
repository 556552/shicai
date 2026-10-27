import { isClipboardImageWarning } from '../clipboardImageWarnings'
import { DEFAULT_SOURCE_ARTIFACT_LIMITS, type SourceArtifactDraft } from '../sourceArtifact'
import type { ClipboardDraft, ClipboardRecord, ClipboardState } from './clipboardTypes'

/** 只对规范化后的完整正文及实际图片字节去重，不能仅按纯文本吞掉富文本/图片。 */
export function sameClipboardContent(left: ClipboardRecord, right: ClipboardRecord) {
  return Boolean(left.text.trim() || left.images.length) && left.text === right.text
    && left.images.length === right.images.length && left.images.every((image, index) => image.mimeType === right.images[index].mimeType && image.dataBase64 === right.images[index].dataBase64)
}

function completeWebRecord(record: ClipboardRecord, allowRemoteImageWarnings = false) {
  const artifact = record.sourceArtifact
  return !record.captureMode && !record.warnings?.some((warning) => !allowRemoteImageWarnings || !isClipboardImageWarning(warning)) && artifact?.sourceKind === 'clipboard'
    && ['browser-read', 'paste-event'].includes(artifact.captureMode)
    && (artifact.parts.some((part) => part.role === 'original') || artifact.files.length > 0)
}

/** 网页跨 MIME 只归并完整规范正文；局部失败或没有原始工件的输入继续独立保留。 */
export function canMergeClipboardRecords(left: ClipboardRecord, right: ClipboardRecord) {
  return (left.captureMode === 'native-clipboard' || right.captureMode === 'native-clipboard'
    || completeWebRecord(left) && completeWebRecord(right)) && sameClipboardContent(left, right)
}

/** 非加密摘要只缩小候选；须核对完整原件和实际媒体字节，不能凭文件名或空摘要判同。 */
export function sameWeakClipboardOriginal(left: ClipboardRecord, right: ClipboardRecord) {
  if (!completeWebRecord(left, true) || !completeWebRecord(right, true) || left.plainText !== right.plainText) return false
  const originals = left.sourceArtifact!.parts.filter((part) => part.role === 'original')
  const incoming = right.sourceArtifact!.parts.filter((part) => part.role === 'original')
  const limits = DEFAULT_SOURCE_ARTIFACT_LIMITS
  if (incoming.length >= limits.maxParts - 1 || incoming.reduce((bytes, part) => bytes + part.byteLength, 0) >= limits.maxOriginalBytes) return false
  const samePart = (part: typeof incoming[number], kept: typeof incoming[number]) => part.mimeType === kept.mimeType
    && part.encoding === kept.encoding && part.dataBase64 === kept.dataBase64 && part.byteLength === kept.byteLength
    && part.itemIndex === kept.itemIndex && part.nativeType === kept.nativeType
  // 等价来源可能已追加其他 MIME；本次全部原件仍须按原顺序完整存在。
  if (incoming.length && !originals.some((_, start) => incoming.every((part, index) => originals[start + index] && samePart(part, originals[start + index])))) return false
  return left.sourceArtifact!.files.length === left.images.length && right.sourceArtifact!.files.length === right.images.length
    && JSON.stringify(left.sourceArtifact!.files) === JSON.stringify(right.sourceArtifact!.files)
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
  const originalCount = parts.length
  for (const part of incoming.parts.filter((part) => part.role !== 'canonical')) {
    if (!parts.some((kept) => kept.role === part.role && kept.mimeType === part.mimeType && kept.encoding === part.encoding
      && kept.sha256 === part.sha256 && kept.dataBase64 === part.dataBase64 && kept.itemIndex === part.itemIndex && kept.nativeType === part.nativeType)) parts.push(part)
  }
  const files = [...current.files]
  for (const file of incoming.files) if (!files.some((kept) => kept.sha256 === file.sha256 && kept.mimeType === file.mimeType && kept.byteLength === file.byteLength && kept.fileName === file.fileName && kept.lastModified === file.lastModified)) files.push({ ...file, sortOrder: files.length })
  if (parts.length === originalCount && parts.length === current.parts.length && files.length === current.files.length
    && current.schemaVersion >= incoming.schemaVersion) return current
  const limits = DEFAULT_SOURCE_ARTIFACT_LIMITS
  // 留出 canonical 槽位；超限时保留两个记录，避免为去重裁掉原始内容。
  if (parts.length >= limits.maxParts || files.length > limits.maxFiles || parts.reduce((total, part) => total + part.byteLength, 0) > limits.maxOriginalBytes) return null
  return { ...current, schemaVersion: current.schemaVersion === 2 || incoming.schemaVersion === 2 ? 2 as const : 1 as const,
    parts, files }
}

/** 完整等价内容仅吸收未编辑的新增项；已有块身份、编辑稿和处理状态始终优先。 */
export function mergeNativeClipboardDuplicates(state: ClipboardState, stableIds = new Set(state.session.selectedIds), maxRecordBytes = 10 * 1024 * 1024): ClipboardState {
  const records: ClipboardRecord[] = []
  const removed = new Map<string, string>()
  // 索引只筛选候选；实际正文、图片和来源仍由原有逻辑完整核对。
  const candidates = new Map<string, Map<string, number[]>>()
  const ordered = [...state.records.filter((record) => stableIds.has(record.id)), ...state.records.filter((record) => !stableIds.has(record.id))]
  for (const record of ordered) {
    const imageKey = JSON.stringify(record.images.map((image) => [image.mimeType, image.dataBase64.length]))
    let byImage = candidates.get(record.text)
    if (!byImage) { byImage = new Map(); candidates.set(record.text, byImage) }
    let bucket = byImage.get(imageKey)
    if (!bucket) { bucket = []; byImage.set(imageKey, bucket) }
    const retain = () => { bucket.push(records.length); records.push(record) }
    const index = bucket.find((candidate) => canMergeClipboardRecords(records[candidate], record))
    const kept = index === undefined ? undefined : records[index]
    if (!kept || record.status !== 'pending' || !unedited(record, state.drafts[record.id])) { retain(); continue }
    const artifact = enrichArtifact(kept.sourceArtifact, record.sourceArtifact)
    if (artifact === null) { retain(); continue }
    const warnings = [...new Set([...(kept.warnings ?? []), ...(record.warnings ?? [])])].slice(-30)
    const merged = artifact === kept.sourceArtifact && warnings.length === (kept.warnings?.length ?? 0) && warnings.every((warning, index) => warning === kept.warnings?.[index])
      ? kept : { ...kept, sourceArtifact: artifact, warnings }
    // 来源字节有界还不够，Base64、HTML 和正文都占服务端单条 JSON 配额。
    if (new TextEncoder().encode(JSON.stringify(merged)).byteLength > maxRecordBytes) { retain(); continue }
    records[index!] = merged
    removed.set(record.id, kept.id)
  }
  if (!removed.size) return state
  const byId = new Map(records.map((record) => [record.id, record]))
  const drafts = Object.fromEntries(Object.entries(state.drafts).filter(([id]) => !removed.has(id)))
  return { ...state, records: state.records.flatMap((record) => byId.has(record.id) ? [byId.get(record.id)!] : []), drafts,
    session: { ...state.session, selectedIds: [...new Set(state.session.selectedIds.map((id) => removed.get(id) ?? id))] } }
}