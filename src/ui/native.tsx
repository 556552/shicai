import { type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'

type NativeButtonVariant = 'plain' | 'primary' | 'secondary' | 'danger'

type NativeButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  variant?: NativeButtonVariant
}

type NativeSegmentedOption<T extends string> = {
  disabled?: boolean
  label: ReactNode
  title?: string
  value: T
}

type NativeSegmentedControlProps<T extends string> = {
  className?: string
  label: string
  onChange: (value: T) => void
  options: NativeSegmentedOption<T>[]
  value: T
}

type NativeSelectOption<T extends string> = {
  label: ReactNode
  value: T
}

type NativeSelectFieldProps<T extends string> = Omit<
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

function classes(...parts: Array<false | null | string | undefined>) {
  return parts.filter(Boolean).join(' ')
}

export function NativeButton({
  children,
  className,
  leadingIcon,
  trailingIcon,
  type = 'button',
  variant = 'plain',
  ...props
}: NativeButtonProps) {
  return (
    <button className={classes('native-button', `native-button-${variant}`, className)} type={type} {...props}>
      {leadingIcon ? <span className="native-button-icon">{leadingIcon}</span> : null}
      {children ? <span className="native-button-label">{children}</span> : null}
      {trailingIcon ? <span className="native-button-icon">{trailingIcon}</span> : null}
    </button>
  )
}

export function NativeSegmentedControl<T extends string>({
  className,
  label,
  onChange,
  options,
  value,
}: NativeSegmentedControlProps<T>) {
  return (
    <div className={classes('native-segmented', className)} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          aria-pressed={option.value === value}
          className={classes('native-segmented-option', option.value === value && 'active')}
          disabled={option.disabled}
          key={option.value}
          onClick={() => onChange(option.value)}
          title={option.title}
          type="button"
        >
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  )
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
    <div className={classes('native-select-field', className)}>
      <label>
        <span>{label}</span>
        <select
          className={classes('native-select', selectClassName)}
          onChange={(event) => onChange(event.target.value as T)}
          value={value}
          {...selectProps}
        >
          {options.map((option) => (
            <option value={option.value} key={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
