import { type ReactNode, type SelectHTMLAttributes } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSelectOption<T extends string> = {
  label: ReactNode
  value: T
}

export type NativeSelectFieldProps<T extends string> = Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'children' | 'className' | 'onChange' | 'value'
> & {
  className?: string
  label: ReactNode
  onChange: (value: T) => void
  options: NativeSelectOption<T>[]
  selectClassName?: string
  value: T
}

export function NativeSelectField<T extends string>({
  className,
  label,
  onChange,
  options,
  selectClassName,
  value,
  ...selectProps
}: NativeSelectFieldProps<T>) {
  return (
    <div className={nativeClassNames('native-select-field', className)}>
      <label>
        {label == null ? null : <span className="native-select-label">{label}</span>}
        {/* 箭头跟随实际选择器，标签换行或纵排时仍保持居中。 */}
        <span className="native-select-control">
          <select
            className={nativeClassNames('native-select', selectClassName)}
            onChange={
              (event) => onChange(event.target.value as T)}
            value={value}
            {...selectProps}
          >
            {options.map(
              (option) => (
              <option value={option.value} key={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </span>
      </label>
    </div>
  )
}
