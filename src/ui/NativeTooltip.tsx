import { cloneElement, isValidElement, type AriaAttributes, type ReactNode, useId, useState, type KeyboardEvent } from 'react'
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
  // 描述必须落到实际触发控件；外层 span 的 aria-describedby 不会传给键盘焦点。
  const trigger = isValidElement<AriaAttributes>(children)
    ? cloneElement(children, { 'aria-describedby': [children.props['aria-describedby'], open ? tooltipId : null].filter(Boolean).join(' ') || undefined })
    : <span aria-describedby={open ? tooltipId : undefined} tabIndex={0}>{children}</span>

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
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
      onFocus={() => setOpen(true)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onPointerDown={() => setOpen(true)}
    >
      {/* 复用顶层定位与视口避让，代码块、图表和滚动面板不会再裁掉提示。 */}
      <NativePopover anchor={trigger} className="native-tooltip-anchor" id={tooltipId} open={open} placement="top-end" role="tooltip">
        {label}
      </NativePopover>
    </span>
  )
}
