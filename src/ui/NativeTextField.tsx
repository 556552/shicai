import { NativePasswordField } from './NativeBoundaryControls'
import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

const NON_TEXT_INPUT_TYPES = new Set(['checkbox', 'radio', 'file', 'color', 'range', 'hidden'])

export type NativeTextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  fieldClassName?: string
  leadingIcon?: ReactNode
  trailing?: ReactNode
}

export const NativeTextField = forwardRef<HTMLInputElement, NativeTextFieldProps>(function NativeTextField({
  className,
  fieldClassName,
  leadingIcon,
  trailing,
  type = 'text',
  ...props
}, ref) {
  const isTextLike = !NON_TEXT_INPUT_TYPES.has(type)
  const inputClassName = nativeClassNames(isTextLike && !className ? 'native-text-field' : 'native-input', className)

  // 负数输入保留系统键盘，部分手机的数字键盘没有负号。
  const inputMode = type === 'number' && Number(props.min) >= 0
    ? props.step === 'any' || !Number.isInteger(Number(props.step ?? 1)) ? 'decimal' : 'numeric'
    : undefined
  if (type === 'password' && !leadingIcon && !trailing) return <NativePasswordField className={inputClassName} ref={ref} {...props} />
  if (!leadingIcon && !trailing) {
    const input = <input className={inputClassName} ref={ref} type={type} inputMode={inputMode} {...props} />
    // 原生日期按浏览器地区显示。中文受控字段仅在非编辑态展示统一格式，聚焦后仍用系统选择器。
    if (type === 'date' && props.lang === 'zh-CN' && typeof props.value === 'string') {
      return <span className="native-date-display" data-empty={props.value ? undefined : 'true'}>{input}<span aria-hidden="true">{props.value || '年 / 月 / 日'}</span></span>
    }
    return input
  }

  return (
    <span className={nativeClassNames('native-field-shell', fieldClassName)}>
      {leadingIcon ? <span className="native-field-icon">{leadingIcon}</span> : null}
      <input className={inputClassName} ref={ref} type={type} inputMode={inputMode} {...props} />
      {trailing ? <span className="native-field-trailing">{trailing}</span> : null}
    </span>
  )
})

export type NativeTextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement>

export const NativeTextArea = forwardRef<HTMLTextAreaElement, NativeTextAreaProps>(function NativeTextArea({
  className,
  ...props
}, ref) {
  return <textarea className={nativeClassNames(!className ? 'native-text-area' : undefined, className)} ref={ref} {...props} />
})
