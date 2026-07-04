import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativePopoverProps = HTMLAttributes<HTMLDivElement> & {
  anchor?: ReactNode
  children: ReactNode
  open?: boolean
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'
}

// 中文注释：是什么：NativePopover 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
