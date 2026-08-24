import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeCheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label?: ReactNode
  rootClassName?: string
  /** 外层已经是可点击 label 时只渲染 input，避免套娃。 */
  bare?: boolean
}

export const NativeCheckbox = forwardRef<HTMLInputElement, NativeCheckboxProps>(function NativeCheckbox({
  className,
  label,
  rootClassName,
  bare = false,
  ...props
}, ref) {
  const input = (
    <input className={nativeClassNames('native-checkbox-input', className)} ref={ref} type="checkbox" {...props} />
  )
  if (bare) return input
  return (
    <label className={nativeClassNames('native-checkbox', rootClassName)}>
      {input}
      {label === undefined ? null : typeof label === 'string' || typeof label === 'number' ? <span>{label}</span> : label}
    </label>
  )
})