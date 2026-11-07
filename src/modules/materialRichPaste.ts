import type { ClipboardEvent } from 'react'
import { inlineClipboardMarkdownImages } from '../clipboardMarkdownImages'
import { looksLikeAuthoredMarkdown, looksLikeLectureDocument } from '../clipboardTextNormalize'
import { hasChineseOutlineSignal, hasMathSignal } from '../markdownUtils'
import type { RichClipboardResult } from '../richClipboard'
import { captureClipboardSourceArtifact, withCanonicalSourceText, type SourceArtifactDraft } from '../sourceArtifact'
import { dateStamp, imageFileExtension } from './appSupport'

type TextInputElement = HTMLTextAreaElement | HTMLInputElement
type TextAreaRef = { current: TextInputElement | null }
const pendingFieldPastes = new WeakMap<TextInputElement, { promise: Promise<boolean>; isCurrent?: () => boolean }>()

type BulkMaterialPasteOptions = {
  currentValue: string
  onImages: (files: File[]) => void
  onRichText: (text: string) => void
  onSourceArtifact?: (artifact: SourceArtifactDraft) => void
  onSwitchToComplex: () => void
  onNotice: (message: string) => void
  onFocusComplex: () => void
  isCurrent?: () => boolean
}

type RichTextPasteOptions = {
  currentValue: string
  imagePrefix: string
  targetRef: TextAreaRef
  update: (value: string) => void
  onImages: (files: File[]) => void
  onNotice: (message: string) => void
  onSourceArtifact?: (artifact: SourceArtifactDraft) => void
  isCurrent?: () => boolean
}

export function clipboardImageFiles(event: ClipboardEvent, prefix: string) {
  const files: File[] = []
  const seen = new Set<string>()
  const appendFile = (file: File | null, index: number) => {
    if (!file || !file.type.startsWith('image/')) return
    const key = `${file.name}:${file.type}:${file.size}:${file.lastModified}`
    if (seen.has(key)) return
    seen.add(key)
    const fileName = file.name || `${prefix}-${dateStamp()}-${index + 1}${imageFileExtension(file.type)}`
    files.push(new File([file], fileName, { type: file.type, lastModified: file.lastModified || Date.now() }))
  }
  const clipboardFiles = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'))
  if (clipboardFiles.length) clipboardFiles.forEach(appendFile)
  else Array.from(event.clipboardData?.items ?? []).forEach((item, index) => {
    if (item.kind === 'file' && item.type.startsWith('image/')) appendFile(item.getAsFile(), index)
  })
  return files
}

export async function pasteBulkMaterial(
  event: ClipboardEvent<HTMLTextAreaElement>,
  options: BulkMaterialPasteOptions,
) {
  // React 会在事件回调返回后清空 currentTarget；异步转换前必须保留真实文本框引用。
  const textarea = event.currentTarget
  const files = clipboardImageFiles(event, 'pasted-image')
  const html = event.clipboardData.getData('text/html')
  const plainText = event.clipboardData.getData('text/plain')
  const preservePlainDocument = !html && pastedDocumentNeedsSingleMaterial(plainText)
  const hasText = Boolean(html || plainText)
  if (!files.length && !html && !preservePlainDocument) return false
  const turn = queueFieldPaste(textarea, options.isCurrent)
  const insertText = captureTextareaInsertion(options.currentValue, textarea)
  const sourceArtifact = captureClipboardSourceArtifact(event.clipboardData, files)
  event.preventDefault()
  event.stopPropagation()
  let transferred = false
  try {
    const rich = hasText ? await convertPastedRichText(html, plainText) : null
    const original = await sourceArtifact
    const previousTransferred = await turn.previous
    if (options.isCurrent?.() === false) return false
    transferred = previousTransferred === true
    if (files.length) options.onImages(files)
    const pastedText = rich?.text || plainText
    // 同一批量框连续粘贴时，原输入只合并一次，其余正文按接受顺序加入复杂素材。
    const pasted = rich ? transferred ? pastedText : insertText(pastedText).value : ''
    if (rich) { options.onRichText(pasted); transferred = true }
    const artifact = withCanonicalSourceText(original, pasted, files)
    if (artifact) options.onSourceArtifact?.(artifact)
    options.onSwitchToComplex()
    const persistedImages = rich?.inlinedImages ?? 0
    options.onNotice(files.length
      ? hasText ? `已同时粘贴 ${files.length} 张图片和文本，并切换为复杂素材` : `已粘贴 ${files.length} 张图片并切换为复杂素材`
      : persistedImages
        ? `已把 ${persistedImages} 张图片落到本地并切换为单条复杂素材`
      : rich?.htmlTooLarge
        ? '富文本内容较大，已尽量转换可识别部分；原文过长处已降级，避免页面长时间无响应'
      : rich?.mathCount
        ? `已保留 ${rich.mathCount} 处公式并切换为单条复杂素材`
        : preservePlainDocument
          ? '检测到整篇讲义或结构化内容，已作为单条复杂素材保留'
          : '已识别多段富文本并切换为单条复杂素材')
    options.onFocusComplex()
    return true
  } finally { turn.release(transferred) }
}

export async function pasteRichTextAtSelection(
  event: ClipboardEvent<HTMLTextAreaElement>,
  options: RichTextPasteOptions,
) {
  return pasteMarkdownIntoField(event, {
    currentValue: options.currentValue,
    imagePrefix: options.imagePrefix,
    update: options.update,
    onImages: options.onImages,
    onNotice: options.onNotice,
    onSourceArtifact: options.onSourceArtifact,
    targetRef: options.targetRef,
    isCurrent: options.isCurrent,
  })
}

export async function pasteMarkdownIntoField(
  event: ClipboardEvent<TextInputElement>,
  options: {
    currentValue: string
    imagePrefix?: string
    update: (value: string) => void
    onImages?: (files: File[]) => void
    onNotice?: (message: string) => void
    onSourceArtifact?: (artifact: SourceArtifactDraft) => void
    targetRef?: TextAreaRef
    isCurrent?: () => boolean
  },
) {
  const field = event.currentTarget
  const previousPaste = pendingFieldPastes.get(field)
  const insertText = captureTextareaInsertion(options.currentValue, field, Boolean(previousPaste && previousPaste.isCurrent?.() !== false))
  const isCurrent = () => options.isCurrent?.() !== false && (!options.targetRef || options.targetRef.current === field)
  const files = clipboardImageFiles(event, options.imagePrefix ?? 'field-image')
  const html = event.clipboardData.getData('text/html')
  const plainText = event.clipboardData.getData('text/plain')
  const preservePlainDocument = !html && (looksLikeAuthoredMarkdown(plainText) || looksLikeLectureDocument(plainText) || pastedDocumentNeedsSingleMaterial(plainText))
  if (!files.length && !html && !preservePlainDocument) return false
  const sourceArtifact = captureClipboardSourceArtifact(event.clipboardData, files)
  event.preventDefault()
  event.stopPropagation()
  // 同一文本框的转换可并行，但提交严格按粘贴顺序，避免慢图片让段落倒序。
  const turn = queueFieldPaste(field, isCurrent)
  let transferred = false
  try {
    const rich = html || preservePlainDocument
      ? await convertPastedRichText(html, plainText)
      : { text: plainText, usedHtml: false, structured: false, mathCount: 0 }
    const original = await sourceArtifact
    const previousTransferred = await turn.previous
    if (!isCurrent()) return false
    transferred = previousTransferred === true
    if (files.length) options.onImages?.(files)
    const pastedText = rich.text || plainText
    const insertion = pastedText
      ? insertText(pastedText)
      : null
    if (insertion) {
      // React 状态提交前也同步字段，连续完成的粘贴不会读取同一份旧正文。
      field.value = insertion.value
      options.update(insertion.value)
      transferred = true
    }
    const artifact = withCanonicalSourceText(original, insertion?.value ?? field.value, files)
    if (artifact) options.onSourceArtifact?.(artifact)
    const target = options.targetRef?.current ?? field
    window.requestAnimationFrame(() => {
      if (!isCurrent()) return
      target.focus()
      if (insertion && 'setSelectionRange' in target) target.setSelectionRange(insertion.cursor, insertion.cursor)
    })
    options.onNotice?.(files.length && pastedText
      ? `已同时粘贴 ${files.length} 张图片和文本内容`
      : files.length
        ? `已粘贴 ${files.length} 张图片`
        : rich.htmlTooLarge
          ? '富文本内容较大，已尽量转换可识别部分，避免页面长时间无响应'
        : rich.mathCount
          ? `已从富文本保留 ${rich.mathCount} 处公式和原始结构`
          : '已按 Markdown 保留粘贴内容的标题、列表、表格、链接和代码结构')
    return true
  } finally {
    turn.release(transferred)
  }
}

export function pastedDocumentNeedsSingleMaterial(text: string) {
  const source = `${text ?? ''}`
  // 带边界空白、缩进或制表符的文本通常是代码/预格式内容，按行拆分会造成不可逆损失。
  if (source !== source.trim() || /\t/.test(source)) return true
  if (!source.includes('\n')) return false
  if (/\n[\t ]*\n/.test(source)) return true
  if (hasMathSignal(source) || hasChineseOutlineSignal(source) || looksLikeLectureDocument(source)) return true
  if (/(^|\n)\s{0,3}(?:#{1,6}\s|```|>|\|.+\||[-*+]\s+\[[ xX]\])/.test(source)) return true
  const lines = source.split(/\r\n|\r|\n/)
  if (lines.filter((line) => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)).length >= 2) return true
  if (lines.filter((line) => /^(?:\s+\S|\s*(?:import|export|const|let|var|function|class|interface|type|def|from|package|public|private)\b|\s*[{}[\]();])/i.test(line)).length >= 2) return true
  const isolatedValues = source.match(/(^|\n)\s*(?:\d+(?:\.\d+)?|[a-zA-Z]\d*)\s*(?=\n|$)/g)?.length ?? 0
  return isolatedValues >= 2 && /(?:公式|基期量|增长率|分子|分母|所以|于是|先算)/.test(source)
}

function queueFieldPaste(field: TextInputElement, isCurrent?: () => boolean) {
  const previous = pendingFieldPastes.get(field)
  let complete!: (transferred: boolean) => void
  const pending = { promise: new Promise<boolean>((resolve) => { complete = resolve }), isCurrent }
  pendingFieldPastes.set(field, pending)
  // 已失效会话不阻塞新库输入；完成标记区分排队与真正迁移过正文。
  return { previous: previous?.isCurrent?.() === false ? undefined : previous?.promise, release: (transferred: boolean) => {
    complete(transferred)
    if (pendingFieldPastes.get(field) === pending) pendingFieldPastes.delete(field)
  } }
}

/** 转换/下载前固定选区；异步期间的输入通过共同前后缀定位，不能被旧快照覆盖。 */
function captureTextareaInsertion(value: string, textarea: TextInputElement, afterPendingPaste = false) {
  const start = Number.isFinite(textarea.selectionStart) ? Number(textarea.selectionStart) : value.length
  const end = Number.isFinite(textarea.selectionEnd) ? Number(textarea.selectionEnd) : start
  return (insertion: string) => {
    const current = textarea.value
    let from = start
    let to = end
    if (current !== value) {
      let prefix = 0
      while (prefix < value.length && prefix < current.length && value[prefix] === current[prefix]) prefix += 1
      let suffix = 0
      while (suffix < value.length - prefix && suffix < current.length - prefix && value[value.length - suffix - 1] === current[current.length - suffix - 1]) suffix += 1
      if (end > prefix || (afterPendingPaste && start === end && start === prefix && value.length - suffix === prefix)) {
        if (start >= value.length - suffix) {
          from += current.length - value.length
          to += current.length - value.length
        } else {
          // 用户已改写选区时保留新输入，只在原位置插入，避免猜测后删除正文。
          from = Math.min(start, prefix)
          to = from
        }
      }
    }
    return { value: `${current.slice(0, from)}${insertion}${current.slice(to)}`, cursor: from + insertion.length }
  }
}

async function convertPastedRichText(html: string, plainText: string): Promise<RichClipboardResult & { inlinedImages?: number }> {
  try {
    const { richClipboardResultAsync } = await import('../richClipboard')
    const rich = await richClipboardResultAsync({ getData: (type) => type === 'text/html' ? html : type === 'text/plain' ? plainText : '' })
    const inlined = await inlineClipboardMarkdownImages(rich.text)
    return { ...rich, text: inlined.text, inlinedImages: inlined.inlined }
  } catch {
    // 懒加载转换器失败也必须保留用户剪贴板中的纯文本。
    return { text: plainText, usedHtml: false, structured: false, mathCount: 0 }
  }
}
