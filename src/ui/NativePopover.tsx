import { type HTMLAttributes, type ReactNode, useEffect, useState } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { overlayExitDurationMs } from './useDismissTransition'

export type NativePopoverProps = HTMLAttributes<HTMLDivElement> & {
  anchor?: ReactNode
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
  children,
  className,
  open = true,
  placement = 'bottom-start',
  ...props
}: NativePopoverProps) {
  const [rendered, setRendered] = useState(open)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (open) {
      setRendered(true)
      setClosing(false)
      return
    }
    if (!rendered) return
    const duration = overlayExitDurationMs()
    if (!duration) {
      setRendered(false)
      setClosing(false)
      return
    }
    setClosing(true)
    const timer = window.setTimeout(() => {
      setRendered(false)
      setClosing(false)
    }, duration)
    return () => window.clearTimeout(timer)
  }, [open, rendered])

  return (
    <span className={nativeClassNames('native-popover-anchor', className)} data-placement={placement}>
      {anchor}
      {rendered ? (
        <div className={nativeClassNames('native-popover', closing && 'closing')} role="group" {...props}>
          {children}
        </div>
      ) : null}
    </span>
  )
}
