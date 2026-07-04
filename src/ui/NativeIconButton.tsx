import { type ButtonHTMLAttributes, type ReactNode } from 'react'
import { NativeButton, type NativeButtonVariant } from './NativeButton'
import { nativeClassNames } from './nativeClassNames'

export type NativeIconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> & {
  icon: ReactNode
  label: string
  variant?: NativeButtonVariant
}

// 中文注释：是什么：NativeIconButton 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
