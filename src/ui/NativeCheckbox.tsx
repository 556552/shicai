import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeCheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label?: ReactNode
  rootClassName?: string
  /** 外层已经是可点击 label 时只渲染 input，避免套娃。 */
  bare?: boolean
}

export const NativeCheckbox = forwardRef<HTMLInputElement, NativeCheckboxProps>(function NativeCheckbox({
  checked,
  className,
  disabled,
  label,
  rootClassName,
  bare = false,
  title,
  'aria-label': ariaLabel,
  ...props
}, ref) {
  // 中文注释：只有 title、没有可见 label 时，把 title 提升为无障碍名称，避免读成默认的 "on"。
  const namedAriaLabel = ariaLabel ?? (label == null && title ? title : undefined)
  const input = (
    <input
      className={nativeClassNames('native-checkbox-input', className)}
      ref={ref}
      type="checkbox"
      title={title}
      checked={checked}
      disabled={disabled}
      // 原生 checked 同时支持受控与 defaultChecked，避免无控状态被固定的 ARIA 值覆盖。
      aria-checked={checked}
      aria-label={namedAriaLabel}
      {...props}
    />
  )
  if (bare) return input
  return (
    <label className={nativeClassNames('native-checkbox', rootClassName)}>
      {input}
      {label === undefined ? null : typeof label === 'string' || typeof label === 'number' ? <span>{label}</span> : label}
    </label>
  )
})