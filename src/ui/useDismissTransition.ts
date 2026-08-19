import { useEffect, useRef, useState } from 'react'

/**
 * 从动效 token 读取退场时长，避免在 TS 里另写一份时长常量与 apple-tokens.css 分叉。
 * 面板退出用 --apple-motion-standard，遮罩用更快的一档，因此等待较长的面板时长即可。
 */
function exitDurationMs() {
  if (typeof document === 'undefined') return 0
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--apple-motion-standard').trim()
  if (raw.endsWith('ms')) return Number.parseFloat(raw) || 0
  if (raw.endsWith('s')) return (Number.parseFloat(raw) || 0) * 1000
  return 0
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/**
 * 弹层退场过渡。apple-motion.css 早已为 dialog / sheet / backdrop 写好 apple-*-exit 关键帧，
 * 但这些关键帧要求卸载前先挂上 .closing 才会播放；缺少切换这个类的一侧，弹层就是瞬间消失。
 *
 * requestClose 先把弹层标记为 closing 让退出动画播完，再通知父级真正卸载。
 * 减少动态效果偏好下（此时 .closing 规则本身也不生效）直接关闭，不做等待。
 */
export function useDismissTransition(onClose: (() => void) | undefined) {
  const [closing, setClosing] = useState(false)
  const closeRef = useRef(onClose)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  function requestClose() {
    // 退场进行中重复触发（连按 Escape、再点遮罩）不应重启动画或提前卸载。
    if (!closeRef.current || timerRef.current) return
    const duration = prefersReducedMotion() ? 0 : exitDurationMs()
    if (!duration) {
      closeRef.current()
      return
    }
    setClosing(true)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      closeRef.current?.()
    }, duration)
  }

  return { closing, requestClose }
}