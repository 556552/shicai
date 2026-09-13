import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { useOverlayPresence } from './useOverlayPresence'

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
  const { closing, rendered } = useOverlayPresence(open)

  return (
    <span
      className={nativeClassNames('native-popover-anchor', className)}
      data-placement={placement}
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
        <div className={nativeClassNames('native-popover', closing && 'closing')} role="group" {...props}>
          {children}
        </div>
      ) : null}
    </span>
  )
}
