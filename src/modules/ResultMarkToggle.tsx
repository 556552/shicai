import { Check } from 'lucide-react'
import { useCallback, useSyncExternalStore } from 'react'
import { NativeButton } from '../ui/native'
import type { ResultMarkStore } from './resultFullscreenMarking'

// 单个对号只订阅自己的序号，列表滚动重挂载时从本次会话恢复状态。
export function ResultMarkToggle({ index, store }: { index: number; store: ResultMarkStore }) {
  const subscribe = useCallback((notify: () => void) => store.subscribe(index, notify), [index, store])
  const marked = useSyncExternalStore(subscribe, () => store.isMarked(index), () => false)
  return (
    <NativeButton className="result-mark-toggle" aria-label={`${marked ? '取消' : '标记'}第 ${index + 1} 条结果${marked ? '标记' : ''}`} aria-pressed={marked} onClick={() => store.toggle(index)}>
      <Check size={20} strokeWidth={3} aria-hidden="true" />
    </NativeButton>
  )
}