import { isValidElement, type ReactNode, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { NativePopover } from './NativePopover'

export type NativeTooltipProps = {
  children: ReactNode
  className?: string
  label: string
}

/**
 * 键盘、读屏、触屏都能拿到的提示。不用 title=：那是 mouse-only。
 * 展开层走 role=tooltip + aria-describedby；Escape 收起。
 */
export function NativeTooltip({ children, className, label }: NativeTooltipProps) {
  const tooltipId = useId()
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLSpanElement>(null)

  // 关联真实触发控件，兼容包装节点与 Fragment；收起时仅移除自己的描述，保留调用方帮助文本。
  useLayoutEffect(() => {
    const anchor = anchorRef.current
    if (!open || !anchor) return
    const controls = [...anchor.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex], [contenteditable]')]
    const targets = controls.length ? controls : [anchor]
    for (const target of targets) {
      const descriptions = new Set(target.getAttribute('aria-describedby')?.split(/\s+/).filter(Boolean))
      descriptions.add(tooltipId)
      target.setAttribute('aria-describedby', [...descriptions].join(' '))
    }
    return () => {
      for (const target of targets) {
        const descriptions = target.getAttribute('aria-describedby')?.split(/\s+/).filter((id) => id && id !== tooltipId).join(' ')
        if (descriptions) target.setAttribute('aria-describedby', descriptions)
        else target.removeAttribute('aria-describedby')
      }
    }
  }, [open, tooltipId])

  function handleKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <span
      className={nativeClassNames('native-tooltip', className)}
      data-dialog-escape={open ? 'local' : undefined}
      ref={anchorRef}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
      onFocus={() => setOpen(true)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={(event) => { if (!event.currentTarget.contains(event.currentTarget.ownerDocument.activeElement)) setOpen(false) }}
      onPointerDown={() => setOpen(true)}
    >
      {/* 复用顶层定位与视口避让，代码块、图表和滚动面板不会再裁掉提示。 */}
      <NativePopover anchor={isValidElement(children) ? children : <span tabIndex={0}>{children}</span>} className="native-tooltip-anchor" id={tooltipId} open={open} placement="top-end" role="tooltip">
        {label}
      </NativePopover>
    </span>
  )
}
