import { readableMarkdownTitle } from '../markdownUtils'
import { richClipboardResultAsync } from '../richClipboard'
import { sourceArtifactOriginalText } from '../sourceArtifact'
import type { ClipboardDraft, ClipboardLimits, ClipboardRecord, ClipboardState } from './clipboardTypes'

const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength
const capacityWarning = '整理后的格式超过历史容量，已保留原文和编辑稿；清理部分历史后重新打开可重试'
const conversionWarning = '富文本整理暂未完成，原始内容与编辑稿已保留；可下载原文或重新打开后重试'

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
  if (!state.records.some((record) => record.captureMode === 'native-clipboard' && record.normalizationVersion !== 1)) return compacted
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
    if (record.captureMode !== 'native-clipboard' || record.normalizationVersion === 1) { records.push(record); continue }
    try {
    const plain = record.plainText || sourceArtifactOriginalText(record.sourceArtifact)
    const html = record.html || sourceArtifactOriginalText(record.sourceArtifact, 'text/html')
    const result = await richClipboardResultAsync({ getData: (type) => type === 'text/html' ? html : type === 'text/plain' ? plain : '' })
    const text = result.text || record.text
    const firstLine = text.split('\n').find((line) => line.trim() && !/^[ \t]{0,3}(?:`{3,}|~{3,})/.test(line)) ?? ''
    const title = readableMarkdownTitle(firstLine.slice(0, 400)).slice(0, 200) || record.title
    const draft = drafts[record.id]
    // 改过正文的稿件保持原值；只替换助手初始化的未编辑字段。
    const nextDraft = draft ? { ...draft, title: draft.title === record.title ? title : draft.title, text: draft.text === record.text ? text : draft.text } : undefined
    const warnings = record.warnings?.filter((warning) => warning !== capacityWarning && warning !== conversionWarning)
    const normalized = { ...record, text, title, normalizationVersion: 1 as const, warnings: result.htmlTooLarge
      ? [...new Set([...(warnings ?? []), '原始富文本过大，正文转换有限；可下载原始内容核对'])].slice(-30) : warnings }
    // 未编辑内容直接使用 record fallback，仅真正存在的稿件需要更新。
    if (!accept(record, normalized, nextDraft)) {
      const bounded = { ...record, warnings: [...new Set([...(record.warnings ?? []), capacityWarning])].slice(-30) }
      if (!accept(record, bounded, draft)) records.push(record)
    }
    } catch {
      if (record.warnings?.includes(conversionWarning)) records.push(record)
      else if (!accept(record, { ...record, warnings: [...(record.warnings ?? []), conversionWarning].slice(-30) }, drafts[record.id])) records.push(record)
    }
  }
  return changed ? { ...state, records, drafts } : state
}