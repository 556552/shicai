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

  // 中文注释：滑块位置只在选中项或几何变化时更新。enabledIndexes 每轮渲染都是新数组，
  // 放进依赖会导致 layout effect 反复 setState，登录后整页落入错误兜底。
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const firstEnabled = options.findIndex((option) => !option.disabled)
    const selected = buttonsRef.current.find((button, index) => button && options[index]?.value === value && !options[index]?.disabled)
      ?? buttonsRef.current[firstEnabled]
    if (!selected) return
    const x = selected.offsetLeft
    const width = selected.offsetWidth
    setThumb((current) => (
      current.ready && current.x === x && current.width === width
        ? current
        : { x, width, ready: true }
    ))
  }, [options, value])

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
    // 中文注释：scaleX 只接受无单位数；宽度单独传数字，避免带 px 的值让整个 transform 失效。
    '--segment-thumb-scale': `${thumb.width}`,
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
