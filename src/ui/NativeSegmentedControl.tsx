import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { runUiAction } from './asyncAction'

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
  onChange: (value: T) => unknown
  options: NativeSegmentedOption<T>[]
  value: T
}

// Follows the WAI-ARIA radiogroup pattern — a single tab stop with arrow-key roving
// focus — matching AppKit/UIKit segmented controls rather than a row of toggle buttons.
export function NativeSegmentedControl<T extends string>({
  className,
  label,
  onChange,
  options,
  value,
}: NativeSegmentedControlProps<T>) {
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([])

  const enabledIndexes = options.reduce<number[]>((indexes, option, index) => {
    if (!option.disabled) indexes.push(index)
    return indexes
  }, [])

  function selectIndex(index: number | undefined) {
    if (index === undefined) return
    const option = options[index]
    if (!option || option.disabled) return
    runUiAction(() => onChange(option.value))
    buttonsRef.current[index]?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!enabledIndexes.length) return
    const position = enabledIndexes.indexOf(index)
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault()
        selectIndex(enabledIndexes[(position + 1) % enabledIndexes.length])
        break
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault()
        selectIndex(enabledIndexes[(position - 1 + enabledIndexes.length) % enabledIndexes.length])
        break
      case 'Home':
        event.preventDefault()
        selectIndex(enabledIndexes[0])
        break
      case 'End':
        event.preventDefault()
        selectIndex(enabledIndexes[enabledIndexes.length - 1])
        break
      default:
        break
    }
  }

  const selectionInRange = options.some((option) => option.value === value && !option.disabled)
  const fallbackTabIndex = enabledIndexes[0]

  return (
    <div className={nativeClassNames('native-segmented', className)} role="radiogroup" aria-orientation="horizontal" aria-label={label}>
      {options.map((option, index) => {
        const selected = option.value === value
        // One tab stop: the checked option, or the first enabled option when selection is out of range.
        const tabbable = !option.disabled && (selectionInRange ? selected : index === fallbackTabIndex)
        return (
          <button
            aria-checked={selected}
            className={nativeClassNames('native-segmented-option', selected && 'active')}
            data-testid={option.testId}
            disabled={option.disabled}
            key={option.value}
            onClick={() => runUiAction(() => onChange(option.value))}
            onKeyDown={(event) => handleKeyDown(event, index)}
            ref={(node) => { buttonsRef.current[index] = node }}
            role="radio"
            tabIndex={tabbable ? 0 : -1}
            title={option.title}
            type="button"
          >
            <span>{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}
