import { memo, type HTMLAttributes, type ReactNode, useEffect, useRef, useState } from 'react'
import { virtualFixedListRange, virtualFixedListSpacers, type ExpandedVirtualRow, type VirtualRange } from './virtualFixedListRange'

export type VirtualFixedListProps<Item> = {
  /** 全量列表数据，组件内部按滚动窗口截取可见片段。 */
  items: readonly Item[]
  /** 超过该条数才启用虚拟化，未超过时整列表直出。 */
  threshold: number
  /** 编辑等需要保留行内状态的场景可临时关闭虚拟化。 */
  virtualizationEnabled?: boolean
  /** 固定行高（px），用于换算可见窗口与前后占位高度。 */
  rowHeight: number
  /** 可选单行增高；实际行高度由调用方样式提供。 */
  expandedRow?: ExpandedVirtualRow
  /** 可见窗口上下各多渲染的行数，缓解快速滚动时的白屏。 */
  overscan: number
  /** 容器基础类名；虚拟化启用时自动追加 " virtualized"。 */
  className: string
  /** 前后占位元素的类名，默认 "list-virtual-spacer"。 */
  spacerClassName?: string
  /** 行渲染回调；index 为条目在全量列表中的绝对下标，返回节点需自带 key。 */
  renderRow: (item: Item, index: number) => ReactNode
  /** items 为空时替代行渲染的内容（仍位于前后占位之间）。 */
  emptyState?: ReactNode
  /** 渲染在 after 占位之后、容器之内的尾部内容，如“继续加载”按钮。 */
  footer?: ReactNode
  /** 透传给容器 div 的附加属性（tabIndex / aria-label 等）。 */
  containerProps?: Omit<HTMLAttributes<HTMLDivElement>, 'className'>
}

function initialVirtualViewport() {
  return { viewportHeight: typeof window === 'undefined' ? 800 : Math.max(1, window.innerHeight), scrollTop: 0 }
}

// 中文注释：通用固定行高虚拟列表容器（性能审计 R3）。滚动窗口 state 由组件内部持有，
// 滚动只重渲染本组件，不再抬升到调用方触发整树重渲染。
function VirtualFixedListInner<Item>({
  items,
  threshold,
  virtualizationEnabled = true,
  rowHeight,
  expandedRow,
  overscan,
  className,
  spacerClassName = 'list-virtual-spacer',
  renderRow,
  emptyState,
  footer,
  containerProps,
}: VirtualFixedListProps<Item>) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  // 只存窗口索引；同一行内滚动不重渲染，占位高度则始终由当前扩展项推导。
  const [range, setRange] = useState<Pick<VirtualRange, 'start' | 'end'>>(() => {
    const { start, end } = virtualFixedListRange({ total: items.length, rowHeight, overscan, expandedRow, ...initialVirtualViewport() })
    return { start, end }
  })
  const expandedIndex = expandedRow?.index
  const extraHeight = expandedRow?.extraHeight
  const enabled = virtualizationEnabled && items.length > threshold

  useEffect(() => {
    const container = containerRef.current
    if (!container || !enabled) return
    let frame = 0
    const update = () => {
      frame = 0
      const { start, end } = virtualFixedListRange({ total: items.length, rowHeight, overscan, expandedRow: expandedIndex === undefined || extraHeight === undefined ? undefined : { index: expandedIndex, extraHeight }, viewportHeight: container.clientHeight, scrollTop: container.scrollTop })
      setRange((current) => current.start === start && current.end === end ? current : { start, end })
    }
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    scheduleUpdate()
    container.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [enabled, items.length, overscan, rowHeight, expandedIndex, extraHeight])

  const rangeOptions = { total: items.length, rowHeight, overscan, expandedRow }
  const fallbackRange = virtualFixedListRange({ ...rangeOptions, ...initialVirtualViewport() })
  const bounds = range.end > range.start && range.start < items.length ? { start: range.start, end: Math.min(items.length, range.end) } : fallbackRange
  const visibleRange = enabled
    ? { ...bounds, ...virtualFixedListSpacers(items.length, rowHeight, bounds, expandedRow) }
    : { start: 0, end: items.length, before: 0, after: 0 }
  return (
    <div
      {...containerProps}
      className={enabled ? `${className} virtualized` : className}
      ref={containerRef}
    >
      {visibleRange.before ? <div className={spacerClassName} aria-hidden="true" style={{ height: visibleRange.before, background: 'transparent' }} /> : null}
      {items.length
        ? items.slice(visibleRange.start, visibleRange.end).map((item, offset) => renderRow(item, visibleRange.start + offset))
        : emptyState ?? null}
      {visibleRange.after ? <div className={spacerClassName} aria-hidden="true" style={{ height: visibleRange.after, background: 'transparent' }} /> : null}
      {footer}
    </div>
  )
}

// 中文注释：memo 高阶组件会丢失泛型参数，这里断言回原函数签名以保留 Item 泛型；
// 滚动带来的高频更新已被组件内部 state 隔离，memo 进一步跳过父级无关重渲染。
export const VirtualFixedList = memo(VirtualFixedListInner) as typeof VirtualFixedListInner
