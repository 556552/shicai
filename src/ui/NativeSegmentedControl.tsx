import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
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
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([])
  const [thumb, setThumb] = useState({ x: 0, width: 0, ready: false })

  const enabledIndexes = options.reduce<number[]>((indexes, option, index) => {
    if (!option.disabled) indexes.push(index)
    return indexes
  }, [])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const selected = buttonsRef.current.find((button, index) => button && options[index]?.value === value && !options[index]?.disabled)
      ?? buttonsRef.current[enabledIndexes[0] ?? -1]
    if (!selected) return
    setThumb({ x: selected.offsetLeft, width: selected.offsetWidth, ready: true })
  }, [enabledIndexes, options, value])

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
  const thumbStyle = {
    '--segment-thumb-x': `${thumb.x}px`,
    '--segment-thumb-width': `${thumb.width}px`,
  } as CSSProperties

  return (
    <div
      className={nativeClassNames('native-segmented', thumb.ready && 'has-thumb', className)}
      ref={rootRef}
      role="radiogroup"
      aria-orientation="horizontal"
      aria-label={label}
      style={thumbStyle}
    >
      <span className="native-segmented-thumb" aria-hidden="true" />
      {options.map((option, index) => {
        const selected = option.value === value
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
