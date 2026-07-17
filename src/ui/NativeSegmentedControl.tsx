import { type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSegmentedOption<T extends string> = {
  disabled?: boolean
  label: ReactNode
  testId?: string
  title?: string
  value: T
}

export type NativeSegmentedControlProps<T extends string> = {
  className?: string
  label: string
  onChange: (value: T) => void
  options: NativeSegmentedOption<T>[]
  value: T
}

export function NativeSegmentedControl<T extends string>({
  className,
  label,
  onChange,
  options,
  value,
}: NativeSegmentedControlProps<T>) {
  return (
    <div className={nativeClassNames('native-segmented', className)} role="group" aria-label={label}>
      {options.map(
        (option) => (
        <button
          aria-pressed={option.value === value}
          className={nativeClassNames('native-segmented-option', option.value === value && 'active')}
          data-testid={option.testId}
          disabled={option.disabled}
          key={option.value}
          onClick={
            () => onChange(option.value)}
          title={option.title}
          type="button"
        >
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  )
}
