import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeCheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label?: ReactNode
  rootClassName?: string
}

export const NativeCheckbox = forwardRef<HTMLInputElement, NativeCheckboxProps>(function NativeCheckbox({
  className,
  label,
  rootClassName,
  ...props
}, ref) {
  return (
    <label className={nativeClassNames('native-checkbox', rootClassName)}>
      <input className={nativeClassNames('native-checkbox-input', className)} ref={ref} type="checkbox" {...props} />
      {label ? <span>{label}</span> : null}
    </label>
  )
})
