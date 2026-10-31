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
  role = 'listitem',
  ...props
}, ref) {
  return (
    <div
      // 普通列表项使用 current；可选择角色继续暴露 selected，避免无效的 ARIA 属性。
      aria-current={role === 'listitem' && selected ? true : undefined}
      aria-selected={['option', 'row', 'gridcell', 'tab', 'treeitem'].includes(role) ? selected : undefined}
      className={nativeClassNames('native-list-row', selected ? 'selected' : undefined, className)}
      ref={ref}
      role={role}
      {...props}
    >
      {children}
    </div>
  )
})
