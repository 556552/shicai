import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeButtonVariant = 'plain' | 'primary' | 'secondary' | 'danger'

export type NativeButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  variant?: NativeButtonVariant
}

function shouldUseNativeButtonBase(className: string | undefined) {
  return !className || /\bnative-icon-button\b/.test(className)
}

export const NativeButton = forwardRef<HTMLButtonElement, NativeButtonProps>(function NativeButton({
  children,
  className,
  leadingIcon,
  trailingIcon,
  type = 'button',
  variant = 'plain',
  ...props
}, ref) {
  const rootClassName = shouldUseNativeButtonBase(className)
    ? nativeClassNames('native-button', `native-button-${variant}`, className)
    : className

  return (
    <button className={rootClassName} ref={ref} type={type} {...props}>
      {leadingIcon ? <span className="native-button-icon">{leadingIcon}</span> : null}
      {leadingIcon || trailingIcon ? (
        children ? <span className="native-button-label">{children}</span> : null
      ) : children}
      {trailingIcon ? <span className="native-button-icon">{trailingIcon}</span> : null}
    </button>
  )
})
