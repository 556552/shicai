import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label?: ReactNode
  rootClassName?: string
}

export const NativeSwitch = forwardRef<HTMLInputElement, NativeSwitchProps>(function NativeSwitch({
  className,
  label,
  rootClassName,
  ...props
}, ref) {
  return (
    <label className={nativeClassNames('native-switch-control', rootClassName)}>
      <input className={nativeClassNames('native-switch-input', className)} ref={ref} role="switch" type="checkbox" {...props} />
      <span className="native-switch-track" aria-hidden="true" />
      {label ? <span className="native-switch-label">{label}</span> : null}
    </label>
  )
})
