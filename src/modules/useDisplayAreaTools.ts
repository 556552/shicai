import { useCallback, useEffect, useRef, useState } from 'react'
import {
  displayExportFileName,
  downloadDisplayFile,
  ensurePrintStyles,
  printDisplayDocument,
  standaloneHtmlDocument,
} from '../displayExport'
import { visibleMarkdownCopyText } from '../markdownUtils'
import { richHtmlFromElement, richPlainFromElement, writeRichClipboard } from '../richCopy'
import { supportsTextHighlight } from './textHighlightSupport'

const RICH_COPY_FEEDBACK_MS = 1600

export type DisplayAreaToolsOptions = {
  /** 正文内容的标识。内容一换，查找结果里的 Range 就指向已卸载的节点，必须重新检索。 */
  contentKey: string
  /** Markdown 导出与复制失败时的兜底源文。复制排版的纯文本改从渲染 DOM 取可见字。 */
  plainText: string
  /** 导出文件名与 HTML 文档标题的基名。 */
  exportName?: string
}

export type RichCopyState = 'idle' | 'rich' | 'plain'

/**
 * 一个展示区域的「查找」与「复制排版」。
 *
 * 结果列表、连续阅读、全屏预览、素材详情都需要这两样能力，行为必须一致：⌘F 打开查找、Esc 关闭、复制按
 * 实际写出的格式回显。抽成 hook 而不是在每个场景各写一遍，是为了不让四处的快捷键与反馈各自漂移。
 *
 * 查找范围与复制源分成两个 ref：多数场景是同一个元素，但素材详情的检索范围是整个滚动体、复制源只取
 * 渲染后的正文，两者并不重合。
 */
export function useDisplayAreaTools({ contentKey, exportName = '导出内容', plainText }: DisplayAreaToolsOptions) {
  const findScopeRef = useRef<HTMLDivElement | null>(null)
  const copySourceRef = useRef<HTMLDivElement | null>(null)
  const [findState, setFindState] = useState({ contentKey, open: false })
  const [richCopyState, setRichCopyState] = useState<RichCopyState>('idle')
  const findOpen = findState.contentKey === contentKey && findState.open
  // 浏览器不支持 CSS Custom Highlight API 时整条查找能力不出现，而不是留一个点了没反应的按钮。
  const findAvailable = supportsTextHighlight()

  useEffect(() => {
    if (richCopyState === 'idle') return
    const timer = window.setTimeout(() => setRichCopyState('idle'), RICH_COPY_FEEDBACK_MS)
    return () => window.clearTimeout(timer)
  }, [richCopyState])

  // 打印样式不进首屏，在展示区域出现后空闲预热，浏览器原生 ⌘P 也能拿到正确排版。
  useEffect(() => {
    const warmUp = () => void ensurePrintStyles().catch(() => undefined)
    if (typeof window.requestIdleCallback !== 'function') {
      const timer = window.setTimeout(warmUp, 1200)
      return () => window.clearTimeout(timer)
    }
    const idle = window.requestIdleCallback(warmUp, { timeout: 4000 })
    return () => window.cancelIdleCallback(idle)
  }, [])

  const closeFind = useCallback(() => setFindState({ contentKey, open: false }), [contentKey])
  const toggleFind = useCallback(() => setFindState((current) => ({
    contentKey,
    open: !(current.contentKey === contentKey && current.open),
  })), [contentKey])
  const setFindScope = useCallback((node: HTMLDivElement | null) => {
    findScopeRef.current = node
  }, [])
  const setCopySource = useCallback((node: HTMLDivElement | null) => {
    copySourceRef.current = node
  }, [])
  const setDisplaySource = useCallback((node: HTMLDivElement | null) => {
    findScopeRef.current = node
    copySourceRef.current = node
  }, [])

  /** 挂在容器上的键盘处理：在文档区域里 ⌘F 该找当前正文，而不是让浏览器去找整个应用界面。 */
  const handleFindShortcut = useCallback((event: KeyboardEvent | React.KeyboardEvent) => {
    if (!findAvailable) return false
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'f') return false
    event.preventDefault()
    setFindState({ contentKey, open: true })
    return true
  }, [contentKey, findAvailable])

  const copyRich = useCallback(async () => {
    const source = copySourceRef.current
    const visibleText = source ? richPlainFromElement(source) : ''
    const text = visibleText || visibleMarkdownCopyText(plainText)
    if (!text.trim()) return
    const wroteRich = source
      ? await writeRichClipboard(richHtmlFromElement(source), text)
      : await writeRichClipboard('', text)
    setRichCopyState(wroteRich ? 'rich' : 'plain')
  }, [plainText])

  // 正文本身就是 Markdown，导出就是换个扩展名与 MIME，不做任何转换。
  const exportMarkdown = useCallback(() => {
    if (!plainText.trim()) return
    downloadDisplayFile(displayExportFileName(exportName, 'markdown'), plainText, 'markdown')
  }, [exportName, plainText])

  // HTML 导出以渲染后的 DOM 为源，因此代码高亮、公式、图表都保留在产物里。
  const exportHtml = useCallback(() => {
    const source = copySourceRef.current
    if (!source) return
    const document = standaloneHtmlDocument({ bodyHtml: richHtmlFromElement(source), title: exportName })
    downloadDisplayFile(displayExportFileName(exportName, 'html'), document, 'html')
  }, [exportName])

  return {
    copyRich,
    copySourceRef,
    exportHtml,
    exportMarkdown,
    exportPdf: printDisplayDocument,
    findAvailable,
    findOpen,
    findScopeRef,
    handleFindShortcut,
    closeFind,
    richCopyLabel: richCopyState === 'rich' ? '已复制排版' : richCopyState === 'plain' ? '已复制文本' : '复制排版',
    setCopySource,
    setDisplaySource,
    setFindScope,
    toggleFind,
  }
}
