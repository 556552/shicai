import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeButtonVariant = 'plain' | 'primary' | 'secondary' | 'danger'

export type NativeButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  variant?: NativeButtonVariant
}

// 中文注释：是什么：shouldUseNativeButtonBase 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 shouldUseNativeButtonBase 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function shouldUseNativeButtonBase(className: string | undefined) {
  return !className || /\bnative-icon-button\b/.test(className)
}

export const NativeButton = forwardRef<HTMLButtonElement, NativeButtonProps>(/* 中文注释：是什么：forwardRef 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forwardRef 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ function NativeButton({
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
