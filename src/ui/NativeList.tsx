import { forwardRef, type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeListProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode
  variant?: 'plain' | 'inset'
}

export const NativeList = forwardRef<HTMLDivElement, NativeListProps>(/* 中文注释：是什么：forwardRef 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forwardRef 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ function NativeList({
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

export const NativeListRow = forwardRef<HTMLDivElement, NativeListRowProps>(/* 中文注释：是什么：forwardRef 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forwardRef 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ function NativeListRow({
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
