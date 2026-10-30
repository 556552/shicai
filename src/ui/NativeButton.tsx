import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { runUiAction } from './asyncAction'

export type NativeButtonVariant = 'plain' | 'primary' | 'secondary' | 'danger' | 'danger-filled'

export type NativeButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  busy?: boolean
  busyLabel?: string
  leadingIcon?: ReactNode
  onClick?: (event: MouseEvent<HTMLButtonElement>) => unknown
  trailingIcon?: ReactNode
  variant?: NativeButtonVariant
}

/* 中文注释：业务按钮已有完整类名时避免重复叠加基础外观；图标按钮仍复用原生底座。 */
function shouldUseNativeButtonBase(className: string | undefined) {
  return !className || /\bnative-icon-button\b/.test(className)
}

export const NativeButton = forwardRef<HTMLButtonElement, NativeButtonProps>(function NativeButton({
  children,
  busy = false,
  busyLabel = '正在处理',
  className,
  disabled,
  leadingIcon,
  onClick,
  trailingIcon,
  type = 'button',
  variant = 'plain',
  'aria-label': ariaLabel,
  title,
  ...props
}, ref) {
  const rootClassName = shouldUseNativeButtonBase(className)
    ? nativeClassNames('native-button', `native-button-${variant}`, className)
    : className

  const handleClick = onClick
      ? (event: MouseEvent<HTMLButtonElement>) => {
        // Safari 点击按钮默认不落焦点；打开弹窗前统一记录可返回的操作入口。
        event.currentTarget.focus({ preventScroll: true })
        runUiAction(() => onClick(event))
      }
    : undefined

  return (
    <button aria-busy={busy || undefined} aria-label={ariaLabel ?? title} className={rootClassName} data-loading={busy || undefined} disabled={disabled || busy} onClick={handleClick} ref={ref} title={title} type={type} {...props}>
      {busy ? <span className="native-button-spinner" aria-hidden="true" /> : leadingIcon ? <span className="native-button-icon">{leadingIcon}</span> : null}
      {busy || leadingIcon || trailingIcon ? (
        children ? <span className="native-button-label">{children}</span> : null
      ) : children}
      {trailingIcon ? <span className="native-button-icon">{trailingIcon}</span> : null}
      {busy ? <span className="visually-hidden">{busyLabel}</span> : null}
    </button>
  )
})
