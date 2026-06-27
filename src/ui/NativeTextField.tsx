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

export const NativeTextArea = forwardRef<HTMLTextAreaElement, NativeTextAreaProps>(function NativeTextArea({
  className,
  ...props
}, ref) {
  return <textarea className={nativeClassNames(!className ? 'native-text-area' : undefined, className)} ref={ref} {...props} />
})
