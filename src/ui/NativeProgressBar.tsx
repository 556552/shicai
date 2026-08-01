import type { CSSProperties } from 'react'
import { nativeClassNames } from './nativeClassNames'

export interface NativeProgressBarProps {
  /** 0 to 1 for determinate; omit for indeterminate. */
  value?: number
  className?: string
  style?: CSSProperties
  'aria-label'?: string
}

/** Apple-style progress bar using the system accent color. */
export function NativeProgressBar({ value, className, style, ...rest }: NativeProgressBarProps) {
  const determinate = value !== undefined && value !== null
  const normalizedValue = determinate ? Math.min(1, Math.max(0, value)) : 0
  return (
    <div
      role="progressbar"
      aria-valuenow={determinate ? Math.round(normalizedValue * 100) : undefined}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? 100 : undefined}
      className={nativeClassNames('native-progress-bar', !determinate && 'indeterminate', className)}
      style={style}
      {...rest}
    >
      <div
        className="native-progress-bar-fill"
        style={determinate ? { transform: `scaleX(${normalizedValue})` } : undefined}
      />
    </div>
  )
}
