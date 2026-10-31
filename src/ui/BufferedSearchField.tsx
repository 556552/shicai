import {
  forwardRef,
  type FocusEvent,
  type KeyboardEvent,
} from 'react'
import { NativeSearchField, type NativeSearchFieldProps } from './NativeSearchField'
import { useBufferedInputValue } from './useBufferedInputValue'

export type BufferedSearchFieldProps = Omit<
  NativeSearchFieldProps,
  'onBlur' | 'onChange' | 'onCompositionEnd' | 'onCompositionStart' | 'onValueChange' | 'value'
> & {
  commitDelayMs?: number
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  onValueChange: (value: string) => void
  value: string
}

/**
 * 搜索草稿在输入组件内即时更新，停顿或失焦后才提交到上层。
 * 这样中文输入法组合过程和连续敲字不会逐键触发 App 级数据筛选与整树渲染。
 */
export const BufferedSearchField = forwardRef<HTMLInputElement, BufferedSearchFieldProps>(function BufferedSearchField({
  commitDelayMs = 180,
  onBlur,
  onKeyDown,
  onValueChange,
  value,
  ...props
}, ref) {
  const buffered = useBufferedInputValue({ commitDelayMs, onCommit: onValueChange, value })
  const update = (nextValue: string) => {
    buffered.update(nextValue)
    // 清空搜索应立即恢复完整列表；普通输入仍只在停顿、回车或失焦后提交。
    if (!nextValue) buffered.commit(nextValue)
  }

  return (
    <NativeSearchField
      {...props}
      ref={ref}
      value={buffered.draft}
      onValueChange={update}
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
