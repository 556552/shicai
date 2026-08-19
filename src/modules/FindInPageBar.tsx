import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import {
  clearTextHighlights,
  findTextRanges,
  paintTextHighlights,
  revealTextRange,
} from './findInPage'
import { supportsTextHighlight } from './textHighlightSupport'
import { NativeButton } from '../ui/NativeButton'
import { NativeTextField } from '../ui/NativeTextField'

export type FindInPageBarProps = {
  /** 检索范围。指向承载正文的元素，通常就是那个纵向滚动的容器。 */
  containerRef: RefObject<HTMLElement | null>
  /** 正文内容的标识；内容换了要重新检索，否则 Range 会指向已经卸载的节点。 */
  contentKey?: string
  onClose?: () => void
}

/**
 * 正文内搜索。
 *
 * 此前只有跨素材的全局搜索，以及需要预先在检查器里配好的「高亮词」——在一篇长文里临时找一个词做不到。
 * 这里补上：输入即高亮全部命中、回车与上下键逐条跳转、Esc 退出。
 *
 * 高亮走 CSS Custom Highlight API，不往正文里插标签，因此不会和 React 的渲染打架。浏览器不支持时
 * 组件整体不渲染，由调用方的入口按钮一并隐藏，而不是退化成一个会改坏 DOM 的实现。
 */
export function FindInPageBar({ containerRef, contentKey = '', onClose }: FindInPageBarProps) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [matches, setMatches] = useState<{ ranges: Range[]; truncated: boolean }>({ ranges: [], truncated: false })
  const inputRef = useRef<HTMLInputElement | null>(null)
  const reducedMotion = useMemo(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )

  useEffect(() => {
    inputRef.current?.focus()
    return clearTextHighlights
  }, [])

  // 内容或关键词变化就重新检索。Range 绑定在具体文本节点上，正文一换就必须整批重建。
  useEffect(() => {
    const container = containerRef.current
    if (!container || !query.trim()) {
      setMatches({ ranges: [], truncated: false })
      setActiveIndex(0)
      clearTextHighlights()
      return
    }
    const found = findTextRanges(container, query)
    setMatches(found)
    setActiveIndex((current) => (current < found.ranges.length ? current : 0))
  }, [containerRef, contentKey, query])

  useEffect(() => {
    paintTextHighlights(matches.ranges, activeIndex)
    const active = matches.ranges[activeIndex]
    if (active) revealTextRange(active, reducedMotion)
  }, [activeIndex, matches, reducedMotion])

  const step = useCallback((delta: number) => {
    setActiveIndex((current) => {
      const total = matches.ranges.length
      if (!total) return 0
      return (current + delta + total) % total
    })
  }, [matches.ranges.length])

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      step(event.shiftKey ? -1 : 1)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose?.()
    }
  }

  if (!supportsTextHighlight()) return null

  const total = matches.ranges.length
  const countLabel = query.trim()
    ? total
      ? `第 ${activeIndex + 1} / ${total}${matches.truncated ? '+' : ''} 处`
      : '没有匹配'
    : ''

  return (
    <div className="display-find-bar" role="search" aria-label="在正文中查找">
      <Search size={15} aria-hidden="true" />
      <NativeTextField
        ref={inputRef}
        className="display-find-input"
        type="search"
        value={query}
        placeholder="在正文中查找"
        aria-label="在正文中查找"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <span className="display-find-count" aria-live="polite">{countLabel}</span>
      <NativeButton className="native-icon-action compact" type="button" aria-label="上一处匹配" title="上一处（Shift+Enter）" disabled={total < 2} onClick={() => step(-1)}>
        <ChevronUp size={15} aria-hidden="true" />
      </NativeButton>
      <NativeButton className="native-icon-action compact" type="button" aria-label="下一处匹配" title="下一处（Enter）" disabled={total < 2} onClick={() => step(1)}>
        <ChevronDown size={15} aria-hidden="true" />
      </NativeButton>
      {onClose ? (
        <NativeButton className="native-icon-action compact" type="button" aria-label="关闭正文查找" title="关闭（Esc）" onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </NativeButton>
      ) : null}
    </div>
  )
}
