import { forwardRef, type FocusEvent, type KeyboardEvent } from 'react'
import { NativeTextField, type NativeTextFieldProps } from './NativeTextField'
import { useBufferedInputValue } from './useBufferedInputValue'

export type BufferedTextFieldProps = Omit<
  NativeTextFieldProps,
  'onBlur' | 'onChange' | 'onCompositionEnd' | 'onCompositionStart' | 'value'
> & {
  commitDelayMs?: number
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  onValueChange: (value: string) => void
  value: number | string
}

/** Text-like field variant that keeps draft keystrokes below the App state boundary. */
export const BufferedTextField = forwardRef<HTMLInputElement, BufferedTextFieldProps>(function BufferedTextField({
  commitDelayMs = 180,
  onBlur,
  onKeyDown,
  onValueChange,
  value,
  ...props
}, ref) {
  const buffered = useBufferedInputValue({ commitDelayMs, onCommit: onValueChange, value: String(value) })
  return (
    <NativeTextField
      {...props}
      ref={ref}
      value={buffered.draft}
      onChange={(event) => buffered.update(event.currentTarget.value)}
      onBlur={(event) => {
        buffered.commit()
        onBlur?.(event)
      }}
      onCompositionStart={buffered.startComposition}
      onCompositionEnd={(event) => buffered.finishComposition(event.currentTarget.value)}
      onKeyDown={(event) => {
        // 候选词确认不提交草稿；Safari 组合输入可能只提供 229 键码。
        if (event.key === 'Enter'
          && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) buffered.commit()
        onKeyDown?.(event)
      }}
    />
  )
})
