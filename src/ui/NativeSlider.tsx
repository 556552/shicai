import { useId, type InputHTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSliderProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: ReactNode
  valueText?: string
}

/**
 * range 必须自带可见 label，并用 aria-valuetext 播语义（例如「65%」）而不是裸数字。
 */
export function NativeSlider({
  className,
  id,
  label,
  max,
  min,
  value,
  valueText,
  ...props
}: NativeSliderProps) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  return (
    <label className={nativeClassNames('native-slider', className)} htmlFor={fieldId}>
      <span className="native-slider-label">{label}</span>
      <input
        aria-valuemax={max === undefined ? undefined : Number(max)}
        aria-valuemin={min === undefined ? undefined : Number(min)}
        aria-valuenow={value === undefined ? undefined : Number(value)}
        aria-valuetext={valueText}
        id={fieldId}
        max={max}
        min={min}
        type="range"
        value={value}
        {...props}
      />
    </label>
  )
}
