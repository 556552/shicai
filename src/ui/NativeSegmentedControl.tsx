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

  // 选中外观只跟随真实 value；禁用项保留选中位置，空选择不冒用键盘 Tab 的候选项。
  const selectedIndex = options.findIndex((option) => option.value === value)
  const thumbIndex = selectedIndex >= 0 ? selectedIndex : undefined
  const optionCount = options.length
  const optionKey = JSON.stringify(options.map((option) => option.value))

  // 中文注释：宽度独立绘制，圆角和阴影不随横向缩放变形；容器、标签及字体变化后重新对齐。
  // observer 只依赖选中位置与按钮键，避免调用方新建 options 数组时反复拆装监听。
  useLayoutEffect(() => {
    const root = rootRef.current
    const selected = thumbIndex === undefined ? null : buttonsRef.current[thumbIndex]
    if (!root || !selected) {
      setThumb((current) => current.ready ? { x: 0, width: 0, ready: false } : current)
      return
    }
    function measure() {
      if (!selected) return
      const x = selected.offsetLeft
      const width = selected.offsetWidth
      setThumb((current) => (
        current.ready && current.x === x && current.width === width
          ? current
          : { x, width, ready: width > 0 }
      ))
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(root)
    for (const button of buttonsRef.current.slice(0, optionCount)) {
      if (button) observer?.observe(button)
    }
    if (!observer) window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', measure)
    }
  }, [thumbIndex, optionCount, optionKey])

  function selectIndex(index: number | undefined) {
    if (index === undefined) return
    const option = options[index]
    if (!option || option.disabled) return
    runUiAction(() => onChange(option.value))
    buttonsRef.current[index]?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    // 输入法候选与系统组合键不能切换业务视图；保留普通方向键的原生分段导航。
    if (!enabledIndexes.length || event.defaultPrevented || event.nativeEvent.isComposing
      || event.nativeEvent.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return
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
            // 点击后显式交接焦点，让方向键从当前选项继续。
            onClick={() => selectIndex(index)}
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