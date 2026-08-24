import { type ReactNode, useId, useState, type KeyboardEvent } from 'react'
import { nativeClassNames } from './nativeClassNames'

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

  function handleKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    if (event.key === 'Escape' && open) {
      event.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <span
      className={nativeClassNames('native-tooltip', className)}
      onBlur={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onPointerDown={() => setOpen(true)}
    >
      <span aria-describedby={open ? tooltipId : undefined} className="native-tooltip-anchor">
        {children}
      </span>
      {open ? (
        <span className="native-tooltip-bubble" id={tooltipId} role="tooltip">
          {label}
        </span>
      ) : null}
    </span>
  )
}
