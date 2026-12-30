import { forwardRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { NativeTextField, type NativeTextFieldProps } from './NativeTextField'

export type DraftNumberFieldProps = Omit<
  NativeTextFieldProps,
  'onBlur' | 'onChange' | 'onFocus' | 'type' | 'value'
> & {
  autoChWidth?: boolean
  fallbackValue?: number
  integer?: boolean
  max?: number
  min?: number
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void
  onValueChange: (value: number) => void
  value: number
}

function clampFinite(next: number, min?: number, max?: number) {
  let clamped = next
  if (min !== undefined && Number.isFinite(min)) clamped = Math.max(min, clamped)
  if (max !== undefined && Number.isFinite(max)) clamped = Math.min(max, clamped)
  return clamped
}

/** Keeps partial numeric keystrokes (clearing, leading digits, "-", "1.") intact until blur or Enter. */
export const DraftNumberField = forwardRef<HTMLInputElement, DraftNumberFieldProps>(function DraftNumberField({
  autoChWidth = false,
  fallbackValue,
  integer = false,
  max,
  min,
  onBlur,
  onFocus,
  onKeyDown,
  onValueChange,
  style,
  value,
  ...props
}, ref) {
  const [draft, setDraft] = useState<{ committed: number; focused: boolean; text: string }>(() => ({
    committed: value,
    focused: false,
    text: String(value),
  }))
  const active = Object.is(draft.committed, value)
    ? draft
    : { committed: value, focused: false, text: String(value) }

  const normalize = (raw: string, badInput: boolean) => {
    const trimmed = raw.trim()
    const parsed = badInput || trimmed === '' ? NaN : Number(trimmed)
    const fallback = fallbackValue ?? (min !== undefined && Number.isFinite(min) ? min : value)
    const base = Number.isFinite(parsed) ? (integer ? Math.trunc(parsed) : parsed) : fallback
    const clamped = clampFinite(base, min, max)
    return Object.is(clamped, -0) ? 0 : clamped
  }

  const commit = (raw: string, badInput: boolean, keepFocused: boolean) => {
    const next = normalize(raw, badInput)
    setDraft({ committed: next, focused: keepFocused, text: String(next) })
    if (!Object.is(next, value)) onValueChange(next)
  }

  return (
    <NativeTextField
      {...props}
      ref={ref}
      type="number"
      min={min}
      max={max}
      value={active.focused ? active.text : String(value)}
      style={autoChWidth ? { width: `calc(${Math.max(1, (active.focused ? active.text : String(value)).length)}ch + 8px)`, ...style } : style}
      onFocus={(event) => {
        setDraft({ committed: value, focused: true, text: String(value) })
        onFocus?.(event)
      }}
      onChange={(event) => {
        const raw = event.currentTarget.value
        const badInput = Boolean(event.currentTarget.validity?.badInput)
        if (badInput) {
          setDraft({ committed: value, focused: true, text: '' })
          return
        }
        const trimmed = raw.trim()
        const isPartial = trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.' || trimmed.endsWith('.')
        if (isPartial) {
          setDraft({ committed: value, focused: true, text: raw })
          return
        }
        const rawParsed = Number(trimmed)
        const parsed = integer ? Math.trunc(rawParsed) : rawParsed
        const normalized = Object.is(parsed, -0) ? 0 : parsed
        const inMin = min === undefined || !Number.isFinite(min) || normalized >= min
        const inMax = max === undefined || !Number.isFinite(max) || normalized <= max
        if (Number.isFinite(normalized) && inMin && inMax) {
          setDraft({ committed: normalized, focused: true, text: raw })
          if (!Object.is(normalized, value)) onValueChange(normalized)
          return
        }
        setDraft({ committed: value, focused: true, text: raw })
      }}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
          commit(event.currentTarget.value, Boolean(event.currentTarget.validity?.badInput), true)
        }
        onKeyDown?.(event)
      }}
      onBlur={(event) => {
        commit(event.currentTarget.value, Boolean(event.currentTarget.validity?.badInput), false)
        onBlur?.(event)
      }}
    />
  )
})