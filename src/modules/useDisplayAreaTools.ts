import { useCallback, useEffect, useRef, useState } from 'react'
import { richHtmlFromElement, writeRichClipboard } from '../richCopy'
import { supportsTextHighlight } from './textHighlightSupport'

const RICH_COPY_FEEDBACK_MS = 1600

export type DisplayAreaToolsOptions = {
  /** 正文内容的标识。内容一换，查找结果里的 Range 就指向已卸载的节点，必须重新检索。 */
  contentKey: string
  /** 富文本复制的纯文本兜底，用于不支持富文本的粘贴目标。 */
  plainText: string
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
export function useDisplayAreaTools({ contentKey, plainText }: DisplayAreaToolsOptions) {
  const findScopeRef = useRef<HTMLDivElement | null>(null)
  const copySourceRef = useRef<HTMLDivElement | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [richCopyState, setRichCopyState] = useState<RichCopyState>('idle')
  // 浏览器不支持 CSS Custom Highlight API 时整条查找能力不出现，而不是留一个点了没反应的按钮。
  const findAvailable = supportsTextHighlight()

  useEffect(() => {
    if (richCopyState === 'idle') return
    const timer = window.setTimeout(() => setRichCopyState('idle'), RICH_COPY_FEEDBACK_MS)
    return () => window.clearTimeout(timer)
  }, [richCopyState])

  // 内容换了就收起查找条：留着一条指向旧正文的检索结果只会误导。
  useEffect(() => {
    setFindOpen(false)
  }, [contentKey])

  const closeFind = useCallback(() => setFindOpen(false), [])
  const toggleFind = useCallback(() => setFindOpen((open) => !open), [])

  /** 挂在容器上的键盘处理：在文档区域里 ⌘F 该找当前正文，而不是让浏览器去找整个应用界面。 */
  const handleFindShortcut = useCallback((event: KeyboardEvent | React.KeyboardEvent) => {
    if (!findAvailable) return false
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'f') return false
    event.preventDefault()
    setFindOpen(true)
    return true
  }, [findAvailable])

  const copyRich = useCallback(async () => {
    const source = copySourceRef.current
    if (!source) return
    const wroteRich = await writeRichClipboard(richHtmlFromElement(source), plainText)
    setRichCopyState(wroteRich ? 'rich' : 'plain')
  }, [plainText])

  return {
    copyRich,
    copySourceRef,
    findAvailable,
    findOpen,
    findScopeRef,
    handleFindShortcut,
    closeFind,
    richCopyLabel: richCopyState === 'rich' ? '已复制排版' : richCopyState === 'plain' ? '已复制文本' : '复制排版',
    toggleFind,
  }
}
