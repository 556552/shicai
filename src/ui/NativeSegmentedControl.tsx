import { type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSegmentedOption<T extends string> = {
  disabled?: boolean
  label: ReactNode
  title?: string
  value: T
}

export type NativeSegmentedControlProps<T extends string> = {
  className?: string
  label: string
  onChange: (value: T) => void
  options: NativeSegmentedOption<T>[]
  value: T
}

// 中文注释：是什么：NativeSegmentedControl 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function NativeSegmentedControl<T extends string>({
  className,
  label,
  onChange,
  options,
  value,
}: NativeSegmentedControlProps<T>) {
  return (
    <div className={nativeClassNames('native-segmented', className)} role="group" aria-label={label}>
      {options.map(
        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (option) => (
        <button
          aria-pressed={option.value === value}
          className={nativeClassNames('native-segmented-option', option.value === value && 'active')}
          disabled={option.disabled}
          key={option.value}
          onClick={
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => onChange(option.value)}
          title={option.title}
          type="button"
        >
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  )
}
