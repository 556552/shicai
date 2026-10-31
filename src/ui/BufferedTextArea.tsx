import { forwardRef, type FocusEvent, type KeyboardEvent } from 'react'
import { NativeTextArea, type NativeTextAreaProps } from './NativeTextField'
import { useBufferedInputValue } from './useBufferedInputValue'

export type BufferedTextAreaProps = Omit<
  NativeTextAreaProps,
  'onBlur' | 'onChange' | 'onCompositionEnd' | 'onCompositionStart' | 'value'
> & {
  commitDelayMs?: number
  onBlur?: (event: FocusEvent<HTMLTextAreaElement>) => void
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  onValueChange: (value: string) => void
  value: string
}

/** Multiline draft boundary for large text that should not update App state on every keystroke. */
export const BufferedTextArea = forwardRef<HTMLTextAreaElement, BufferedTextAreaProps>(function BufferedTextArea({
  commitDelayMs = 180,
  onBlur,
  onKeyDown,
  onValueChange,
  value,
  ...props
}, ref) {
  const buffered = useBufferedInputValue({ commitDelayMs, onCommit: onValueChange, value })
  return (
    <NativeTextArea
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
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)
          && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) buffered.commit()
        onKeyDown?.(event)
      }}
    />
  )
})
