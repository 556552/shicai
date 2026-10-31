import { Search, XCircle } from 'lucide-react'
import {
  forwardRef,
  useCallback,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from 'react'
import { NativeTextField } from './NativeTextField'
import { nativeClassNames } from './nativeClassNames'

export type NativeSearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  fieldClassName?: string
  /** Optional value callback for callers that do not want to synthesize input events. */
  onValueChange?: (value: string) => void
}

function dispatchNativeInputValue(input: HTMLInputElement, value: string) {
  // Use the native setter so React's value tracker observes the synthetic input event.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  valueSetter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

export const NativeSearchField = forwardRef<HTMLInputElement, NativeSearchFieldProps>(function NativeSearchField({
  className,
  disabled,
  fieldClassName,
  readOnly,
  onChange,
  onValueChange,
  value,
  onKeyDown,
  ...props
}, ref) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [uncontrolledValue, setUncontrolledValue] = useState(() => props.defaultValue ?? '')
  const currentValue = value ?? uncontrolledValue
  const hasValue = String(currentValue ?? '').length > 0

  const setInputRef = useCallback((node: HTMLInputElement | null) => {
    inputRef.current = node
    if (typeof ref === 'function') ref(node)
    else if (ref) ref.current = node
  }, [ref])

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    if (value === undefined) setUncontrolledValue(event.currentTarget.value)
    onValueChange?.(event.currentTarget.value)
    onChange?.(event)
  }

  function handleClear() {
    const input = inputRef.current
    // 清空和键入共用输入事件，保留两种回调；禁用、只读及外层 fieldset 都不能绕过。
    if (!input || input.matches(':disabled') || input.readOnly) return
    dispatchNativeInputValue(input, '')
    input.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // macOS HIG: Escape clears the search field when it has content; let the IME handle composition first.
    if (event.key === 'Escape' && hasValue && !disabled && !readOnly && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
      event.preventDefault()
      event.stopPropagation()
      handleClear()
      return
    }
    onKeyDown?.(event)
  }

  return (
    <NativeTextField
      className={nativeClassNames('native-search-input', className)}
      fieldClassName={nativeClassNames('native-search-field', fieldClassName)}
      leadingIcon={<Search size={16} />}
      trailing={
        hasValue ? (
          <button
            type="button"
            className="native-search-clear"
            aria-label="清除搜索"
            disabled={disabled || readOnly}
            // 保留输入焦点，避免失焦先提交缓冲旧值、随后覆盖本次清空。
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleClear}
            tabIndex={-1}
          >
            <XCircle size={14} />
          </button>
        ) : undefined
      }
      ref={setInputRef}
      type="search"
      disabled={disabled}
      readOnly={readOnly}
      value={value}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      {...props}
    />
  )
})
