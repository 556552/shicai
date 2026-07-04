import { type ReactNode, type SelectHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSelectOption<T extends string> = {
  label: ReactNode
  value: T
}

export type NativeSelectFieldProps<T extends string> = Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'children' | 'className' | 'onChange' | 'value'
> & {
  className?: string
  label: ReactNode
  onChange: (value: T) => void
  options: NativeSelectOption<T>[]
  selectClassName?: string
  value: T
}

// 中文注释：是什么：NativeSelectField 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function NativeSelectField<T extends string>({
  className,
  label,
  onChange,
  options,
  selectClassName,
  value,
  ...selectProps
}: NativeSelectFieldProps<T>) {
  return (
    <div className={nativeClassNames('native-select-field', className)}>
      <label>
        <span>{label}</span>
        <select
          className={nativeClassNames('native-select', selectClassName)}
          onChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (event) => onChange(event.target.value as T)}
          value={value}
          {...selectProps}
        >
          {options.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (option) => (
            <option value={option.value} key={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
