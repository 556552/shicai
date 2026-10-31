import { type CSSProperties, type HTMLAttributes, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { nativeClassNames } from './nativeClassNames'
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
    popover.showPopover?.()
    // React autoFocus 发生在隐藏浮层进入顶层之前，只在打开时补上显式焦点目标。
    if (!popover.contains(document.activeElement) && !popover.closest('[inert]')) {
      popover.querySelector<HTMLElement>('[autofocus], [data-dialog-autofocus]')?.focus({ preventScroll: true })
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
      const maxHeight = Math.max(1, Math.min(bottomEdge - topEdge, placeTop ? above : below))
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
      popover.hidePopover?.()
    }
  }, [alignmentOffset, alignmentRef, offset, placement, rendered, viewportPadding])

  return (
    <span
      className={nativeClassNames('native-popover-anchor', className)}
      data-placement={placement}
      ref={anchorRef}
      onMouseDownCapture={(event) => {
        const button = event.target instanceof Element ? event.target.closest('button') : null
        if (event.button !== 0 || !button || !event.currentTarget.contains(button)) return
        // Safari 默认先把焦点交给外层弹窗；先落到按钮，避免 blur 关闭浮层吞掉 click。
        // 输入框、选择框保留原生行为，普通按钮和 NativeButton 共用相同的焦点规则。
        event.preventDefault()
        button.focus({ preventScroll: true })
      }}
    >
      {anchor}
      {rendered ? (
        <div className={nativeClassNames('native-popover', closing && 'closing')} role="group" {...props} popover="manual" ref={popoverRef} style={{ ...style, ...position }} aria-hidden={closing || props['aria-hidden']} inert={closing || props.inert}>
          {children}
        </div>
      ) : null}
    </span>
  )
}