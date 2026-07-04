import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

const NON_TEXT_INPUT_TYPES = new Set(['checkbox', 'radio', 'file', 'color', 'range', 'hidden'])

export type NativeTextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  fieldClassName?: string
  leadingIcon?: ReactNode
  trailing?: ReactNode
}

export const NativeTextField = forwardRef<HTMLInputElement, NativeTextFieldProps>(/* 中文注释：是什么：forwardRef 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forwardRef 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ function NativeTextField({
  className,
  fieldClassName,
  leadingIcon,
  trailing,
  type = 'text',
  ...props
}, ref) {
  const isTextLike = !NON_TEXT_INPUT_TYPES.has(type)
  const inputClassName = nativeClassNames(isTextLike && !className ? 'native-text-field' : 'native-input', className)

  if (!leadingIcon && !trailing) {
    return <input className={inputClassName} ref={ref} type={type} {...props} />
  }

  return (
    <span className={nativeClassNames('native-field-shell', fieldClassName)}>
      {leadingIcon ? <span className="native-field-icon">{leadingIcon}</span> : null}
      <input className={inputClassName} ref={ref} type={type} {...props} />
      {trailing ? <span className="native-field-trailing">{trailing}</span> : null}
    </span>
  )
})

export type NativeTextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement>

export const NativeTextArea = forwardRef<HTMLTextAreaElement, NativeTextAreaProps>(/* 中文注释：是什么：forwardRef 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forwardRef 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ function NativeTextArea({
  className,
  ...props
}, ref) {
  return <textarea className={nativeClassNames(!className ? 'native-text-area' : undefined, className)} ref={ref} {...props} />
})
