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

/** 给 popover / 菜单这类「父级立刻把 open 设成 false」的浮层：先播完退场再卸载。 */
export function overlayExitDurationMs() {
  return prefersReducedMotion() ? 0 : exitDurationMs()
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/** 挂上 .closing 后，根节点或直接子节点只要有一个在播退场关键帧，才值得空等时长。 */
export function overlayHasExitAnimation(root: HTMLElement) {
  const nodes: Element[] = [root, ...Array.from(root.children)]
  return nodes.some((node) => {
    if (!(node instanceof HTMLElement)) return false
    const name = getComputedStyle(node).animationName
    return Boolean(name && name !== 'none')
  })
}

/**
 * 弹层退场过渡。apple-motion.css 早已为 dialog / sheet / backdrop 写好 apple-*-exit 关键帧，
 * 但这些关键帧要求卸载前先挂上 .closing 才会播放；缺少切换这个类的一侧，弹层就是瞬间消失。
 *
 * requestClose 先把弹层标记为 closing 让退出动画播完，再通知父级真正卸载。
 * 减少动态效果偏好下（此时 .closing 规则本身也不生效）直接关闭，不做等待。
 * afterClose 给确认按钮：退场完成后再执行副作用，避免确认瞬关、取消有退场。
 */
export function useDismissTransition(onClose: (() => void) | undefined, active = true) {
  const [closing, setClosing] = useState(false)
  const closeRef = useRef(onClose)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 常驻 Sheet 在关闭后复位退场态，否则再次激活会沿用上一次的 closing 样式。
  if (!active && closing) setClosing(false)

  useEffect(() => {
    if (!active && timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [active])

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  function requestClose(afterClose?: unknown) {
    // 退场进行中重复触发（连按 Escape、再点遮罩）不应重启动画或提前卸载。
    // onClick={requestClose} 会传入事件对象，不能当成 afterClose 去调。
    if (!active || timerRef.current) return
    const next = typeof afterClose === 'function' ? (afterClose as () => void) : undefined
    const finish = () => {
      timerRef.current = null
      if (next) next()
      else closeRef.current?.()
    }
    if (!next && !closeRef.current) return
    const duration = prefersReducedMotion() ? 0 : exitDurationMs()
    if (!duration) {
      finish()
      return
    }
    setClosing(true)
    timerRef.current = setTimeout(finish, duration)
  }

  return { closing, requestClose }
}

/**
 * 给拿不到组件状态的调用方用的命令式版本——Escape 统一收口只拿到弹层根节点，
 * 关闭动作分散在各自的 closer 里，没有一个组件能持有这次退场的状态。
 *
 * 遮罩与面板的退场关键帧挂在不同选择器上（backdrop 淡出 vs sheet/pop 落下），
 * 所以根节点和它的直接子节点都要标记，缺一个就只有半截动画。
 *
 * 没有对应 .closing 关键帧时立刻 close()：否则会空等 240ms，画面完全不动。
 */
export function dismissOverlayElement(root: HTMLElement, close: () => void) {
  if (root.classList.contains('closing')) return
  const duration = prefersReducedMotion() ? 0 : exitDurationMs()
  if (!duration) {
    close()
    return
  }
  const nodes = [root, ...root.children].filter((node) => !node.classList.contains('closing'))
  for (const node of nodes) node.classList.add('closing')
  const finish = () => {
    try { close() } finally {
      // 有些弹层只隐藏节点，下次打开前释放本次退场标记。
      for (const node of nodes) node.classList.remove('closing')
    }
  }
  if (overlayHasExitAnimation(root)) setTimeout(finish, duration)
  else finish()
}
