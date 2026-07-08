import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativePopoverProps = HTMLAttributes<HTMLDivElement> & {
  anchor?: ReactNode
  children: ReactNode
  open?: boolean
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'
}

export function NativePopover({
  anchor,
  children,
  className,
  open = true,
  placement = 'bottom-start',
  ...props
}: NativePopoverProps) {
  return (
    <span className={nativeClassNames('native-popover-anchor', className)} data-placement={placement}>
      {anchor}
      {open ? (
        <div className="native-popover" role="dialog" {...props}>
          {children}
        </div>
      ) : null}
    </span>
  )
}
