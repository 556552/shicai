import { forwardRef, type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeListProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode
  variant?: 'plain' | 'inset'
}

export const NativeList = forwardRef<HTMLDivElement, NativeListProps>(function NativeList({
  children,
  className,
  variant = 'plain',
  ...props
}, ref) {
  return (
    <div className={nativeClassNames('native-list', `native-list-${variant}`, className)} ref={ref} role={props.role ?? 'list'} {...props}>
      {children}
    </div>
  )
})

export type NativeListRowProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode
  selected?: boolean
}

export const NativeListRow = forwardRef<HTMLDivElement, NativeListRowProps>(function NativeListRow({
  children,
  className,
  selected,
  ...props
}, ref) {
  return (
    <div
      aria-selected={selected}
      className={nativeClassNames('native-list-row', selected ? 'selected' : undefined, className)}
      ref={ref}
      role={props.role ?? 'listitem'}
      {...props}
    >
      {children}
    </div>
  )
})
