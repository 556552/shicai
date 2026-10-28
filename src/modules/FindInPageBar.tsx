import { ChevronDown, ChevronUp, Search } from 'lucide-react'
import { NativeCloseIcon } from '../ui/NativeAssetIcon'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import {
  clearTextHighlights,
  findTextRanges,
  paintTextHighlights,
  revealTextRange,
} from './findInPage'
import { supportsTextHighlight } from './textHighlightSupport'
import { FIND_IN_PAGE_DEBOUNCE_MS } from './appRuntimeConstants'
import { NativeButton } from '../ui/NativeButton'
import { NativeTextField } from '../ui/NativeTextField'

export type FindInPageBarProps = {
  /** 检索范围。指向承载正文的元素，通常就是那个纵向滚动的容器。 */
  containerRef: RefObject<HTMLElement | null>
  /** 正文内容的标识；内容换了要重新检索，否则 Range 会指向已经卸载的节点。 */
  contentKey?: string
  onClose?: () => void
  /** 详情内用文字导航与对应设计资产；其它查找入口保留紧凑图标。 */
  navigationLabels?: boolean
  searchIcon?: ReactNode
  closeIcon?: ReactNode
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
export function FindInPageBar({ containerRef, contentKey = '', onClose, navigationLabels = false, searchIcon, closeIcon }: FindInPageBarProps) {
  const [query, setQuery] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [matches, setMatches] = useState<{ ranges: Range[]; truncated: boolean }>({ ranges: [], truncated: false })
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [opener] = useState(() => typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
    ? document.activeElement : null)
  const reducedMotion = useMemo(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )

  useEffect(() => {
    inputRef.current?.focus()
    return () => {
      clearTextHighlights()
      // 正文查找只是宿主内的局部工具，退出后回到原入口，宿主卸载时不抢焦点。
      if (opener?.isConnected && !opener.closest('[inert]') && !opener.matches(':disabled') && opener.getClientRects().length) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [opener])

  // 中文注释：输入框绑 query 保持跟手，检索用防抖后的 searchTerm。findTextRanges 要遍历全部文本节点、
  // 拼出整篇正文再逐个 indexOf（上限 40 万字符 / 500 命中），逐键触发时长文下每秒要付数百毫秒主线程。
  // 防抖同时消掉了下游的连带开销：matches 只在检索完成时变一次，因此下面那个 effect 的
  // getBoundingClientRect 与平滑滚动也从「每键一次」变成「每次检索一次」。
  useEffect(() => {
    if (query === searchTerm) return
    const timer = window.setTimeout(() => setSearchTerm(query), FIND_IN_PAGE_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query, searchTerm])

  // 内容或关键词变化就重新检索。Range 绑定在具体文本节点上，正文一换就必须整批重建，
  // 因此 contentKey 不参与防抖——旧 Range 指向已卸载节点，必须立刻失效。
  useEffect(() => {
    const container = containerRef.current
    if (!container || !searchTerm.trim()) {
      setMatches({ ranges: [], truncated: false })
      setActiveIndex(0)
      clearTextHighlights()
      return
    }
    const found = findTextRanges(container, searchTerm)
    setMatches(found)
    setActiveIndex((current) => (current < found.ranges.length ? current : 0))
  }, [containerRef, contentKey, searchTerm])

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

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Enter' && event.target === inputRef.current) {
      event.preventDefault()
      event.stopPropagation()
      // 防抖窗口内按回车时检索还没跑，此时先把关键词落地，否则这一下会像「按了没反应」。
      if (query !== searchTerm) {
        setSearchTerm(query)
        return
      }
      step(event.shiftKey ? -1 : 1)
      return
    }
    if (event.key === 'Escape' && onClose) {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  if (!supportsTextHighlight()) return null

  const total = matches.ranges.length
  // 计数以 searchTerm 为准而非 query：否则防抖窗口内会先闪一下「没有匹配」，与实际高亮不一致。
  const countLabel = searchTerm.trim()
    ? total
      ? `第 ${activeIndex + 1} / ${total}${matches.truncated ? '+' : ''} 处`
      : '没有匹配'
    : ''

  return (
    <div className="display-find-bar" role="search" aria-label="在正文中查找" data-dialog-escape={onClose ? 'local' : undefined} onKeyDown={handleKeyDown}>
      {searchIcon === null ? null : searchIcon ?? <Search size={15} aria-hidden="true" />}
      <NativeTextField
        ref={inputRef}
        className="display-find-input"
        type="search"
        value={query}
        placeholder="在正文中查找"
        aria-label="在正文中查找"
        onChange={(event) => setQuery(event.target.value)}
      />
      <span className="display-find-count" aria-live="polite" aria-label={countLabel}>
        {searchTerm.trim() && total ? `${activeIndex + 1} / ${total}${matches.truncated ? '+' : ''}` : searchTerm.trim() ? '0 / 0' : countLabel}
      </span>
      <NativeButton className={navigationLabels ? 'native-action-button' : 'native-icon-action compact'} type="button" aria-label="上一处匹配" title="上一处（Shift+Enter）" disabled={total < 2} onClick={() => step(-1)}>
        {navigationLabels ? '上一处' : <ChevronUp size={18} aria-hidden="true" />}
      </NativeButton>
      <NativeButton className={navigationLabels ? 'native-action-button' : 'native-icon-action compact'} type="button" aria-label="下一处匹配" title="下一处（Enter）" disabled={total < 2} onClick={() => step(1)}>
        {navigationLabels ? '下一处' : <ChevronDown size={18} aria-hidden="true" />}
      </NativeButton>
      {onClose ? (
        <NativeButton className="native-icon-action compact" type="button" aria-label="关闭正文查找" title="关闭（Esc）" onClick={onClose}>
          {closeIcon ?? <NativeCloseIcon />}
        </NativeButton>
      ) : null}
    </div>
  )
}
