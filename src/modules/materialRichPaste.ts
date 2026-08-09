import type { ClipboardEvent } from 'react'
import { hasMathSignal } from '../markdownUtils'
import type { RichClipboardResult } from '../richClipboard'
import { captureClipboardSourceArtifact, withCanonicalSourceText, type SourceArtifactDraft } from '../sourceArtifact'
import { dateStamp, imageFileExtension } from './appSupport'

type TextAreaRef = { current: HTMLTextAreaElement | null }

type BulkMaterialPasteOptions = {
  currentValue: string
  onImages: (files: File[]) => void
  onRichText: (text: string) => void
  onSourceArtifact?: (artifact: SourceArtifactDraft) => void
  onSwitchToComplex: () => void
  onNotice: (message: string) => void
  onFocusComplex: () => void
}

type RichTextPasteOptions = {
  currentValue: string
  imagePrefix: string
  targetRef: TextAreaRef
  update: (value: string) => void
  onImages: (files: File[]) => void
  onNotice: (message: string) => void
  onSourceArtifact?: (artifact: SourceArtifactDraft) => void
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
  if (files.length && !hasText) {
    const sourceArtifact = captureClipboardSourceArtifact(event.clipboardData, files)
    event.preventDefault()
    event.stopPropagation()
    options.onImages(files)
    const artifact = withCanonicalSourceText(await sourceArtifact, '', files)
    if (artifact) options.onSourceArtifact?.(artifact)
    options.onSwitchToComplex()
    options.onNotice(`已粘贴 ${files.length} 张图片并切换为复杂素材`)
    return true
  }
  if (!files.length && !html && !preservePlainDocument) return false
  const sourceArtifact = captureClipboardSourceArtifact(event.clipboardData, files)
  event.preventDefault()
  event.stopPropagation()
  if (files.length) options.onImages(files)
  const rich = html
    ? await convertPastedRichText(html, plainText)
    : { text: plainText, usedHtml: false, structured: false, mathCount: 0 }
  const pastedText = rich.usedHtml ? rich.text : plainText
  const pasted = replaceTextareaSelection(options.currentValue, textarea, pastedText).value
  options.onRichText(pasted)
  const artifact = withCanonicalSourceText(await sourceArtifact, pasted, files)
  if (artifact) options.onSourceArtifact?.(artifact)
  options.onSwitchToComplex()
  options.onNotice(files.length
    ? `已同时粘贴 ${files.length} 张图片和文本，并切换为复杂素材`
    : rich.htmlTooLarge
      ? '富文本内容较大，已安全降级为纯文本粘贴，避免页面长时间无响应'
    : rich.mathCount
      ? `已保留 ${rich.mathCount} 处公式并切换为单条复杂素材`
      : preservePlainDocument
        ? '检测到多段公式/结构化内容，已作为单条复杂素材保留；若公式已被复制成零散文字，请从 ChatGPT 重新复制富文本'
        : '已识别多段富文本并切换为单条复杂素材')
  options.onFocusComplex()
  return true
}

export async function pasteRichTextAtSelection(
  event: ClipboardEvent<HTMLTextAreaElement>,
  options: RichTextPasteOptions,
) {
  // 事件对象可以继续存在，但 currentTarget 只保证在同步事件派发期间有效。
  const textarea = event.currentTarget
  const files = clipboardImageFiles(event, options.imagePrefix)
  const html = event.clipboardData.getData('text/html')
  const plainText = event.clipboardData.getData('text/plain')
  if (!files.length && !html) return false
  const sourceArtifact = captureClipboardSourceArtifact(event.clipboardData, files)
  event.preventDefault()
  event.stopPropagation()
  if (files.length) options.onImages(files)
  const rich = html
    ? await convertPastedRichText(html, plainText)
    : { text: plainText, usedHtml: false, structured: false, mathCount: 0 }
  const pastedText = rich.text || plainText
  const insertion = pastedText
    ? replaceTextareaSelection(options.currentValue, textarea, pastedText)
    : null
  if (insertion) options.update(insertion.value)
  const artifact = withCanonicalSourceText(await sourceArtifact, insertion?.value ?? options.currentValue, files)
  if (artifact) options.onSourceArtifact?.(artifact)
  window.requestAnimationFrame(() => {
    options.targetRef.current?.focus()
    if (insertion) options.targetRef.current?.setSelectionRange(insertion.cursor, insertion.cursor)
  })
  options.onNotice(files.length && pastedText
    ? `已同时粘贴 ${files.length} 张图片和文本内容`
    : files.length
      ? `已粘贴 ${files.length} 张图片`
      : rich.htmlTooLarge
        ? '富文本内容较大，已安全降级为纯文本粘贴，避免页面长时间无响应'
      : rich.mathCount
        ? `已从富文本保留 ${rich.mathCount} 处公式和原始结构`
        : '已按 Markdown 保留粘贴内容的标题、列表、表格、链接和代码结构')
  return true
}

export function pastedDocumentNeedsSingleMaterial(text: string) {
  const source = `${text ?? ''}`
  // 带边界空白、缩进或制表符的文本通常是代码/预格式内容，按行拆分会造成不可逆损失。
  if (source !== source.trim() || /\t/.test(source)) return true
  if (!source.includes('\n')) return false
  if (/\n[\t ]*\n/.test(source)) return true
  if (hasMathSignal(source)) return true
  if (/(^|\n)\s{0,3}(?:#{1,6}\s|```|>|\|.+\||[-*+]\s+\[[ xX]\])/.test(source)) return true
  const lines = source.split(/\r\n|\r|\n/)
  if (lines.filter((line) => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)).length >= 2) return true
  if (lines.filter((line) => /^(?:\s+\S|\s*(?:import|export|const|let|var|function|class|interface|type|def|from|package|public|private)\b|\s*[{}[\]();])/i.test(line)).length >= 2) return true
  const isolatedValues = source.match(/(^|\n)\s*(?:\d+(?:\.\d+)?|[a-zA-Z]\d*)\s*(?=\n|$)/g)?.length ?? 0
  return isolatedValues >= 2 && /(?:公式|基期量|增长率|分子|分母|所以|于是|先算)/.test(source)
}

function replaceTextareaSelection(value: string, textarea: HTMLTextAreaElement, insertion: string) {
  const start = Number.isFinite(textarea.selectionStart) ? textarea.selectionStart : value.length
  const end = Number.isFinite(textarea.selectionEnd) ? textarea.selectionEnd : start
  return { value: `${value.slice(0, start)}${insertion}${value.slice(end)}`, cursor: start + insertion.length }
}

async function convertPastedRichText(html: string, plainText: string): Promise<RichClipboardResult> {
  try {
    const { richClipboardResult } = await import('../richClipboard')
    return richClipboardResult({ getData: (type) => type === 'text/html' ? html : type === 'text/plain' ? plainText : '' })
  } catch {
    // 懒加载转换器失败也必须保留用户剪贴板中的纯文本。
    return { text: plainText, usedHtml: false, structured: false, mathCount: 0 }
  }
}
