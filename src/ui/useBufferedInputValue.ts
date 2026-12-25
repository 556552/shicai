import { useEffect, useRef, useState } from 'react'

export function useBufferedInputValue({
  commitDelayMs,
  onCommit,
  value,
}: {
  commitDelayMs: number
  onCommit: (value: string) => void
  value: string
}) {
  const [draft, setDraft] = useState(value)
  const draftRef = useRef(value)
  const committedRef = useRef(value)
  const composingRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const onCommitRef = useRef(onCommit)

  useEffect(() => {
    onCommitRef.current = onCommit
  }, [onCommit])

  const clearTimer = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = null
  }
  const commit = (nextValue = draftRef.current) => {
    clearTimer()
    if (nextValue === committedRef.current) return
    committedRef.current = nextValue
    onCommitRef.current(nextValue)
  }
  const update = (nextValue: string) => {
    draftRef.current = nextValue
    setDraft(nextValue)
    if (composingRef.current) return
    clearTimer()
    timerRef.current = window.setTimeout(() => commit(nextValue), Math.max(0, commitDelayMs))
  }
  const finishComposition = (nextValue: string) => {
    composingRef.current = false
    update(nextValue)
  }
  const startComposition = () => {
    composingRef.current = true
    clearTimer()
  }

  useEffect(() => {
    if (value === committedRef.current) return
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = null
    const syncTimer = window.setTimeout(() => {
      // Activity 恢复时 effect 可先清理再重启；草稿真正同步后才标记已提交。
      committedRef.current = value
      draftRef.current = value
      setDraft(value)
    }, 0)
    return () => window.clearTimeout(syncTimer)
  }, [value])

  useEffect(() => () => {
    if (timerRef.current === null) return
    window.clearTimeout(timerRef.current)
    timerRef.current = null
    // 只提交确实在等待防抖的输入，避免覆盖外部重置或提交未完成的拼音。
    if (!composingRef.current && draftRef.current !== committedRef.current) {
      committedRef.current = draftRef.current
      onCommitRef.current(draftRef.current)
    }
  }, [])

  return {
    commit,
    draft,
    finishComposition,
    startComposition,
    update,
  }
}
