import { type ButtonHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeButtonVariant = 'plain' | 'primary' | 'secondary' | 'danger'

export type NativeButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  variant?: NativeButtonVariant
}

export function NativeButton({
  children,
  className,
  leadingIcon,
  trailingIcon,
  type = 'button',
  variant = 'plain',
  ...props
}: NativeButtonProps) {
  return (
    <button className={nativeClassNames('native-button', `native-button-${variant}`, className)} type={type} {...props}>
      {leadingIcon ? <span className="native-button-icon">{leadingIcon}</span> : null}
      {children ? <span className="native-button-label">{children}</span> : null}
      {trailingIcon ? <span className="native-button-icon">{trailingIcon}</span> : null}
    </button>
  )
}
