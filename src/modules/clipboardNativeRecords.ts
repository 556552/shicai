import { readableMarkdownTitle } from '../markdownUtils'
import { richClipboardResultAsync } from '../richClipboard'
import { sourceArtifactOriginalText } from '../sourceArtifact'
import type { ClipboardState } from './clipboardTypes'

/** 原生助手只提供快照；在浏览器按既有 DOM 转换器整理，原始二进制工件始终保留。 */
export async function normalizeNativeClipboardRecords(state: ClipboardState): Promise<ClipboardState> {
  let changed = false
  const drafts = { ...state.drafts }
  const records = []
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
    if (!draft) drafts[record.id] = { title, text, tags: [] }
    else drafts[record.id] = { ...draft, title: draft.title === record.title ? title : draft.title, text: draft.text === record.text ? text : draft.text }
    changed = true
    records.push({ ...record, text, title, normalizationVersion: 1 as const, warnings: result.htmlTooLarge
      ? [...new Set([...(record.warnings ?? []), '原始富文本过大，正文转换有限；可下载原始内容核对'])] : record.warnings })
    } catch {
      const warning = '富文本整理暂未完成，原始内容与编辑稿已保留；可下载原文或重新打开后重试'
      if (record.warnings?.includes(warning)) records.push(record)
      else { changed = true; records.push({ ...record, warnings: [...(record.warnings ?? []), warning].slice(-30) }) }
    }
  }
  return changed ? { ...state, records, drafts } : state
}