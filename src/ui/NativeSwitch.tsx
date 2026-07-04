import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label?: ReactNode
  rootClassName?: string
}

export const NativeSwitch = forwardRef<HTMLInputElement, NativeSwitchProps>(/* 中文注释：是什么：forwardRef 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forwardRef 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ function NativeSwitch({
  className,
  label,
  rootClassName,
  ...props
}, ref) {
  return (
    <label className={nativeClassNames('native-switch-control', rootClassName)}>
      <input className={nativeClassNames('native-switch-input', className)} ref={ref} type="checkbox" {...props} />
      <span className="native-switch-track" aria-hidden="true" />
      {label ? <span className="native-switch-label">{label}</span> : null}
    </label>
  )
})
