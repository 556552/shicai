import { readableMarkdownTitle } from '../markdownUtils'
import { sourceArtifactOriginalText, sourceArtifactPartBytes, type SourceArtifactPart } from '../sourceArtifact'
import { CLIPBOARD_NORMALIZATION_VERSION } from '../../shared/clipboardCommandSchemas.mjs'
import type { ClipboardDraft, ClipboardLimits, ClipboardRecord, ClipboardState } from './clipboardTypes'

const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength
const capacityWarning = '整理后的格式超过历史容量，已保留原文和编辑稿；清理部分历史后重新打开可重试'
const legacyConversionWarning = '旧版富文本转换副本缺少项目定位，原文和编辑稿已保留；请下载原文或使用新版助手重读'
const conversionWarning = '富文本整理暂未完成，原始内容与编辑稿已保留；可下载原文或重新打开后重试'

function nativeText(part: SourceArtifactPart) {
  const bytes = sourceArtifactPartBytes(part)
  if (part.encoding === 'utf-16le-code-units') {
    if (bytes.length % 2) throw new Error('原始文字字节不完整')
    let text = ''
    for (let index = 0; index < bytes.length; index += 2) text += String.fromCharCode(bytes[index] | bytes[index + 1] << 8)
    return text
  }
  const utf16 = /charset\s*=\s*utf-16/i.test(part.mimeType) || part.nativeType === 'public.utf16-plain-text'
    || bytes[0] === 255 && bytes[1] === 254 || bytes[0] === 254 && bytes[1] === 255
    || bytes.length > 3 && (bytes[0] === 0 && bytes[2] === 0 || bytes[1] === 0 && bytes[3] === 0)
  const bigEndian = bytes[0] === 254 && bytes[1] === 255 || bytes[0] === 0 && bytes[2] === 0
  if (utf16 && bytes.length % 2) throw new Error('原始 UTF-16 文字字节不完整')
  return new TextDecoder(utf16 ? bigEndian ? 'utf-16be' : 'utf-16le' : 'utf-8', { fatal: true }).decode(bytes).replace(/\0+$/, '')
}

function nativeTextItems(record: ClipboardRecord) {
  const parts = record.sourceArtifact?.parts ?? []
  const indexed = parts.filter((part) => part.itemIndex !== undefined && part.role !== 'canonical')
  if (!indexed.length) return [{ plain: record.plainText || sourceArtifactOriginalText(record.sourceArtifact), html: record.html || sourceArtifactOriginalText(record.sourceArtifact, 'text/html') }]
  const items = new Map<number, { plain: string; html: string; rich: boolean }>()
  for (const part of indexed) {
    const index = part.itemIndex!
    const item = items.get(index) ?? { plain: '', html: '', rich: false }
    items.set(index, item)
    const mime = part.mimeType.split(';', 1)[0].trim().toLowerCase()
    if (['text/rtf', 'application/rtfd', 'text/html'].includes(mime)) item.rich = true
    if (mime === 'text/plain' && (!item.plain || part.nativeType === 'public.utf8-plain-text')) item.plain = nativeText(part)
    if (mime === 'text/html' && (!item.html || part.role === 'original')) item.html = nativeText(part)
  }
  const ordered = [...items].sort(([left], [right]) => left - right).map(([, item]) => item)
  const rich = ordered.filter((item) => item.rich)
  if (rich.some((item) => !item.html)) {
    // 旧助手用固定边界合并派生 HTML；数量不吻合时不猜测拆分，保留原工件等待明确重读。
    const legacy = parts.filter((part) => part.role === 'derived' && part.itemIndex === undefined && part.mimeType === 'text/html').map(nativeText).join('\n<hr>\n') || record.html || ''
    const segments = rich.length === 1 ? [legacy] : legacy.split('\n<hr>\n')
    // 数量偶合并不证明边界正确：原始 HTML 也可能含同样的 HR，多个缺失 RTF 无法定位。
    if (!legacy || rich.filter((item) => !item.html).length > 1 || segments.length !== rich.length
      || rich.some((item, index) => item.html && item.html !== segments[index])) throw new Error(legacyConversionWarning)
    rich.forEach((item, index) => { item.html ||= segments[index] })
  }
  return ordered
}

/** 原生助手只提供快照；在浏览器按既有 DOM 转换器整理，原始二进制工件始终保留。 */
export async function normalizeNativeClipboardRecords(state: ClipboardState, limits: Partial<ClipboardLimits> = {}): Promise<ClipboardState> {
  let changed = false
  const drafts = { ...state.drafts }
  // 验证旧缓存会补 draft 状态；仅清理待保存原生记录的完整镜像，已处理后的改稿仍保留。
  for (const record of state.records) {
    const draft = drafts[record.id]
    if (record.captureMode === 'native-clipboard' && record.status === 'pending' && draft && draft.title === record.title && draft.text === record.text
      && !draft.tags.length && !Object.keys(draft.customFields ?? {}).length && (!draft.saveStatus || draft.saveStatus === 'draft') && !draft.error) {
      delete drafts[record.id]; changed = true
    }
  }
  const compacted = changed ? { ...state, drafts } : state
  if (!state.records.some((record) => record.captureMode === 'native-clipboard' && record.status === 'pending' && record.normalizationVersion !== CLIPBOARD_NORMALIZATION_VERSION)) return compacted
  const records: ClipboardRecord[] = []
  let totalBytes = jsonBytes(compacted)
  const maxBytes = Math.min(state.preferences.maxBytes, limits.maxBytes ?? Infinity)
  // 服务端已接收的原文不能因阅读转换或重复草稿而变成无法同步的工作区。
  function accept(previous: ClipboardRecord, record: ClipboardRecord, draft: ClipboardDraft | undefined) {
    const oldDraft = drafts[record.id]
    const growth = jsonBytes(record) - jsonBytes(previous) + (draft ? jsonBytes(draft) : 0) - (oldDraft ? jsonBytes(oldDraft) : 0)
    if (jsonBytes(record) > (limits.maxRecordBytes ?? Infinity) || totalBytes + growth > maxBytes) return false
    totalBytes += growth; changed = true; records.push(record)
    if (draft) drafts[record.id] = draft
    return true
  }
  // 转换逐条进行，避免同时解析全部历史的富文本，占满主线程和图片内存。
  for (const record of state.records) {
    if (record.captureMode !== 'native-clipboard' || record.status !== 'pending' || record.normalizationVersion === CLIPBOARD_NORMALIZATION_VERSION) { records.push(record); continue }
    try {
    const { richClipboardResultAsync } = await import('../richClipboard')
    const results = []
    for (const item of nativeTextItems(record)) results.push(await richClipboardResultAsync({ getData: (type) => type === 'text/html' ? item.html : type === 'text/plain' ? item.plain : '' }))
    const text = results.map((result) => result.text).filter((text) => text.trim()).join('\n\n') || record.text
    const firstLine = text.split('\n').find((line) => line.trim() && !/^[ \t]{0,3}(?:`{3,}|~{3,})/.test(line)) ?? ''
    const title = readableMarkdownTitle(firstLine.slice(0, 400)).slice(0, 200) || record.title
    const draft = drafts[record.id]
    // 改过正文的稿件保持原值；只替换助手初始化的未编辑字段。
    const nextDraft = draft ? { ...draft, title: draft.title === record.title ? title : draft.title, text: draft.text === record.text ? text : draft.text } : undefined
    const warnings = record.warnings?.filter((warning) => warning !== capacityWarning && warning !== conversionWarning && warning !== legacyConversionWarning)
    const normalized = { ...record, text, title, normalizationVersion: CLIPBOARD_NORMALIZATION_VERSION, warnings: results.some((result) => result.htmlTooLarge)
      ? [...new Set([...(warnings ?? []), '原始富文本过大，正文转换有限；可下载原始内容核对'])].slice(-30) : warnings }
    // 未编辑内容直接使用 record fallback，仅真正存在的稿件需要更新。
    if (!accept(record, normalized, nextDraft)) {
      const bounded = { ...record, warnings: [...new Set([...(record.warnings ?? []), capacityWarning])].slice(-30) }
      if (!accept(record, bounded, draft)) records.push(record)
    }
    } catch (error) {
      const warning = error instanceof Error && error.message === legacyConversionWarning ? legacyConversionWarning : conversionWarning
      if (record.warnings?.includes(warning)) records.push(record)
      else if (!accept(record, { ...record, warnings: [...(record.warnings ?? []), warning].slice(-30) }, drafts[record.id])) records.push(record)
    }
  }
  return changed ? { ...state, records, drafts } : state
}