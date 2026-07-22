import type { ClipboardEvent } from 'react'
import { hasMathSignal } from '../markdownUtils'
import type { RichClipboardResult } from '../richClipboard'
import { dateStamp, imageFileExtension } from './appSupport'

type TextAreaRef = { current: HTMLTextAreaElement | null }

type BulkMaterialPasteOptions = {
  currentValue: string
  onImages: (files: File[]) => void
  onRichText: (text: string) => void
  onSwitchToComplex: () => void
  onNotice: (message: string) => void
  onFocusComplex: () => void
}

type RichTextPasteOptions = {
  currentValue: string
  imagePrefix: string
  targetRef: TextAreaRef
  update: (value: string) => void
  onNotice: (message: string) => void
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
    files.push(new File([file], fileName, { type: file.type, lastModified: Date.now() }))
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
  const files = clipboardImageFiles(event, 'pasted-image')
  if (files.length) {
    event.preventDefault()
    options.onImages(files)
    options.onSwitchToComplex()
    options.onNotice(`已粘贴 ${files.length} 张图片并切换为复杂素材`)
    return true
  }
  const html = event.clipboardData.getData('text/html')
  const plainText = event.clipboardData.getData('text/plain')
  const preservePlainDocument = !html && pastedDocumentNeedsSingleMaterial(plainText)
  if (!html && !preservePlainDocument) return false
  event.preventDefault()
  event.stopPropagation()
  const rich = await convertPastedRichText(html, plainText)
  const pastedText = rich.usedHtml ? rich.text : plainText
  const pasted = replaceTextareaSelection(options.currentValue, event.currentTarget, pastedText).value.trim()
  options.onRichText(pasted)
  options.onSwitchToComplex()
  options.onNotice(rich.mathCount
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
  if (clipboardImageFiles(event, options.imagePrefix).length) return false
  const html = event.clipboardData.getData('text/html')
  if (!html) return false
  const plainText = event.clipboardData.getData('text/plain')
  event.preventDefault()
  event.stopPropagation()
  const rich = await convertPastedRichText(html, plainText)
  const insertion = replaceTextareaSelection(options.currentValue, event.currentTarget, rich.text || plainText)
  options.update(insertion.value)
  window.requestAnimationFrame(() => {
    options.targetRef.current?.focus()
    options.targetRef.current?.setSelectionRange(insertion.cursor, insertion.cursor)
  })
  options.onNotice(rich.mathCount
    ? `已从富文本保留 ${rich.mathCount} 处公式和原始结构`
    : '已按 Markdown 保留粘贴内容的标题、列表、表格、链接和代码结构')
  return true
}

export function pastedDocumentNeedsSingleMaterial(text: string) {
  const source = `${text ?? ''}`
  if (!source.includes('\n')) return false
  if (hasMathSignal(source)) return true
  if (/(^|\n)\s{0,3}(?:#{1,6}\s|```|>|\|.+\||[-*+]\s+\[[ xX]\])/.test(source)) return true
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
