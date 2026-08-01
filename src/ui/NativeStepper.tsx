import { Minus, Plus } from 'lucide-react'
import { nativeClassNames } from './nativeClassNames'

export interface NativeStepperProps {
  value: number
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  className?: string
  onChange: (value: number) => void
  'aria-label'?: string
}

/** Apple-style stepper for numeric quantity adjustment. */
export function NativeStepper({
  className,
  value,
  min = 0,
  max = Infinity,
  step = 1,
  disabled,
  onChange,
  ...rest
}: NativeStepperProps) {
  const atMin = value <= min
  const atMax = value >= max
  return (
    <span className={nativeClassNames('native-stepper', className)} role="group" {...rest}>
      <button
        type="button"
        className="native-stepper-button"
        disabled={disabled || atMin}
        aria-label="Decrease"
        onClick={() => onChange(Math.max(min, value - step))}
      >
        <Minus size={14} />
      </button>
      <span className="native-stepper-value" aria-live="polite">{value}</span>
      <button
        type="button"
        className="native-stepper-button"
        disabled={disabled || atMax}
        aria-label="Increase"
        onClick={() => onChange(Math.min(max, value + step))}
      >
        <Plus size={14} />
      </button>
    </span>
  )
}
