import { useEffect, useRef } from 'react'

export type SampleAutoGenerateInput = {
  busy: boolean
  /** 当前生成来源是否已具备可生成的候选。 */
  canGenerate: boolean
  onGenerate: () => void | Promise<unknown>
  statusOk: boolean
}

/**
 * 中文注释：示例素材落库后自动生成一次，让首次点击 10 秒内见到结果。
 * generate 依赖大量实时状态，在载入回调里同步调用会读到旧值；
 * 这里用一次性 ref 标志，等 React 提交新数据（busy 归位、候选就绪）后再触发，
 * 且无论成败只消费一次，不会在之后的常规操作里再次自动生成。
 */
export function useSampleAutoGenerate({ busy, canGenerate, onGenerate, statusOk }: SampleAutoGenerateInput) {
  const pendingRef = useRef(false)
  useEffect(() => {
    if (!pendingRef.current || busy) return
    pendingRef.current = false
    if (!statusOk || !canGenerate) return
    void onGenerate()
  }, [busy, canGenerate, onGenerate, statusOk])
  return {
    arm: () => {
      pendingRef.current = true
    },
  }
}
