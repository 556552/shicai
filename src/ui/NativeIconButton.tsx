import { type ButtonHTMLAttributes, type ReactNode } from 'react'
import { NativeButton, type NativeButtonVariant } from './NativeButton'
import { nativeClassNames } from './nativeClassNames'

export type NativeIconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> & {
  icon: ReactNode
  label: string
  variant?: NativeButtonVariant
}

export function NativeIconButton({
  className,
  icon,
  label,
  title = label,
  variant = 'plain',
  ...props
}: NativeIconButtonProps) {
  return (
    <NativeButton
      aria-label={label}
      className={nativeClassNames('native-icon-button', className)}
      leadingIcon={icon}
      title={title}
      variant={variant}
      {...props}
    />
  )
}
