import { type CSSProperties, type HTMLAttributes, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { nativeMenuItems } from './nativeMenuItems'
import { useOverlayPresence } from './useOverlayPresence'

export type NativePopoverProps = HTMLAttributes<HTMLDivElement> & {
  anchor?: ReactNode
  /** 只覆盖横向对齐边界，纵向始终跟随真实触发控件。 */
  alignmentRef?: RefObject<HTMLElement | null>
  /** 横向对齐微调（CSS px，正值向右）；偏移后仍受视口安全边界约束。 */
  alignmentOffset?: number
  /** 触发控件与浮层的垂直间距；默认 8px。 */
  offset?: number
  /** 视口边缘的安全留白；默认 8px。 */
  viewportPadding?: number
  children: ReactNode
  open?: boolean
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'
}

function setPopoverOpen(element: HTMLElement, open: boolean) {
  if (!element.isConnected || typeof element.showPopover !== 'function') return
  try {
    if (element.matches(':popover-open') === open) return
    if (open) element.showPopover()
    else element.hidePopover()
  } catch (error) {
    // 切换文档或卸载时原生浮层可能已经失效。
    if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error
  }
}

/**
 * 非模态浮层：不用 dialog 语义。模态弹层请走 NativeDialog。
 * 父级把 open 立刻设成 false 时，这里会先挂 .closing 播完退场再卸节点。
 */
export function NativePopover({
  anchor,
  alignmentRef,
  alignmentOffset = 0,
  offset = 8,
  viewportPadding = 8,
  children,
  className,
  open = true,
  placement = 'bottom-start',
  role = 'group',
  onKeyDown,
  style,
  ...props
}: NativePopoverProps) {
  const { closing, rendered } = useOverlayPresence(open)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<CSSProperties>()

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    const popover = popoverRef.current
    if (!rendered || !anchor || !popover) return
    // 顶层保留原 DOM 祖先，既避开列表 overflow 裁剪，也保留调用方的 blur / contains 判断。
    setPopoverOpen(popover, true)
    // React autoFocus 早于浮层进入顶层；打开时补上显式焦点，菜单则回退到首个可用操作。
    if (open && !popover.contains(document.activeElement) && !popover.closest('[inert]')) {
      const autofocus = '[autofocus], [data-dialog-autofocus]'
      const items = role === 'menu' ? nativeMenuItems(popover) : []
      const target = role === 'menu' ? items.find((item) => item.matches(autofocus)) ?? items[0]
        : popover.querySelector<HTMLElement>(autofocus)
      target?.focus({ preventScroll: true })
    }
    let frame = 0
    const sync = () => {
      frame = 0
      const viewport = window.visualViewport
      const padding = Math.max(0, viewportPadding)
      const leftEdge = (viewport?.offsetLeft ?? 0) + padding
      const topEdge = (viewport?.offsetTop ?? 0) + padding
      const rightEdge = leftEdge + (viewport?.width ?? window.innerWidth) - padding * 2
      const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight) - padding * 2
      const rect = anchor.getBoundingClientRect()
      const alignment = alignmentRef?.current?.getBoundingClientRect() ?? rect
      const width = popover.offsetWidth
      const height = popover.scrollHeight + 2
      const below = Math.max(0, bottomEdge - rect.bottom - offset)
      const above = Math.max(0, rect.top - topEdge - offset)
      const prefersTop = placement.startsWith('top')
      const placeTop = prefersTop ? above >= height || above >= below : below < height && above > below
      const viewportHeight = Math.max(1, bottomEdge - topEdge)
      const sideSpace = placeTop ? above : below
      const maxHeight = sideSpace < Math.min(height, 48) ? viewportHeight : Math.min(viewportHeight, sideSpace)
      const maxWidth = viewport && viewport.scale > 1 ? Math.max(1, rightEdge - leftEdge) : undefined
      const minWidth = rightEdge - leftEdge < 220 ? Math.max(1, rightEdge - leftEdge) : undefined
      const left = Math.max(leftEdge, Math.min((placement.endsWith('end') ? alignment.right - width : alignment.left) + alignmentOffset, rightEdge - width))
      const top = Math.max(topEdge, Math.min(placeTop ? rect.top - Math.min(height, maxHeight) - offset : rect.bottom + offset, bottomEdge - Math.min(height, maxHeight)))
      setPosition((current) => current?.left === left && current.top === top && current.maxHeight === maxHeight
        && current.maxWidth === maxWidth && current.minWidth === minWidth
        ? current : { left, top, maxHeight, maxWidth, minWidth })
    }
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(sync) }
    sync()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    observer?.observe(anchor)
    observer?.observe(popover)
    if (alignmentRef?.current && alignmentRef.current !== anchor) observer?.observe(alignmentRef.current)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    window.visualViewport?.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('scroll', schedule)
    return () => {
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      window.visualViewport?.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('scroll', schedule)
      setPopoverOpen(popover, false)
    }
  }, [alignmentOffset, alignmentRef, offset, open, placement, rendered, role, viewportPadding])

  return (
    <span
      className={nativeClassNames('native-popover-anchor', className)}
      data-placement={placement}
      ref={anchorRef}
      onMouseDownCapture={(event) => {
        if (event.button !== 0 || !(event.target instanceof Element)) return
        const button = event.target.closest('button')
        if (button && event.currentTarget.contains(button)) {
          // Safari 默认先把焦点交给外层弹窗；先落到按钮，避免 blur 关闭浮层吞掉 click。
          // 输入框、选择框保留原生行为，普通按钮和 NativeButton 共用相同的焦点规则。
          event.preventDefault()
          button.focus({ preventScroll: true })
          return
        }
        // 点击浮层内分组标题或空白说明区时不让当前触发器失焦，避免外层 onBlur 误收起浮层。
        if (popoverRef.current?.contains(event.target)
          && !event.target.closest('a[href], input, textarea, select, option, summary, [contenteditable="true"], [tabindex]')) {
          event.preventDefault()
        }
      }}
    >
      {anchor}
      {rendered ? (
        <div className={nativeClassNames('native-popover', closing && 'closing')} role={role} {...props} onKeyDown={(event) => {
          onKeyDown?.(event)
          // 只有菜单接管方向键，普通浮层中的输入和调用方已处理的快捷键保持原生行为。
          if (role !== 'menu' || event.defaultPrevented || event.nativeEvent.isComposing
            || event.altKey || event.ctrlKey || event.metaKey
            || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
          const target = event.target instanceof HTMLElement ? event.target : null
          if (target?.closest('[role="menu"]') !== event.currentTarget
            || target.closest('input, textarea, select, [contenteditable="true"]')) return
          const items = nativeMenuItems(event.currentTarget)
          if (!items.length) return
          const current = items.indexOf(document.activeElement as HTMLElement)
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
            : current < 0 ? (event.key === 'ArrowDown' ? 0 : items.length - 1)
              : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
          event.preventDefault()
          event.stopPropagation()
          items[next].focus()
        }} popover="manual" ref={popoverRef} style={{ ...style, ...position }} aria-hidden={closing || props['aria-hidden']} inert={closing || props.inert}>
          {children}
        </div>
      ) : null}
    </span>
  )
}