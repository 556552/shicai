import { useEffect, useRef } from 'react'

/** 给调用方复用的自动消失，间隔由调用方传入，不在组件里写死毫秒数。 */
export function useToastAutoDismiss(active: boolean, onClose: () => void, delayMs: number) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  useEffect(() => {
    if (!active || !Number.isFinite(delayMs) || delayMs <= 0) return
    const timer = window.setTimeout(() => onCloseRef.current(), delayMs)
    return () => window.clearTimeout(timer)
  }, [active, delayMs])
}
