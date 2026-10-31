import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label?: ReactNode
  rootClassName?: string
}

export const NativeSwitch = forwardRef<HTMLInputElement, NativeSwitchProps>(function NativeSwitch({
  checked,
  className,
  disabled,
  label,
  rootClassName,
  title,
  'aria-label': ariaLabel,
  ...props
}, ref) {
  const namedAriaLabel = ariaLabel ?? (label == null && title ? title : undefined)
  return (
    <label className={nativeClassNames('native-switch-control', rootClassName)}>
      <input
        className={nativeClassNames('native-switch-input', className)}
        ref={ref}
        role="switch"
        type="checkbox"
        title={title}
        checked={checked}
        disabled={disabled}
        // 原生 checked 同时支持受控与 defaultChecked，避免无控状态被固定的 ARIA 值覆盖。
        aria-checked={checked}
        aria-label={namedAriaLabel}
        {...props}
      />
      <span className="native-switch-track" aria-hidden="true" />
      {label ? <span className="native-switch-label">{label}</span> : null}
    </label>
  )
})
