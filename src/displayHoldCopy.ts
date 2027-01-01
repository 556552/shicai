import type { MouseEvent, PointerEvent } from 'react'
import { writeCodeBlockClipboardText } from './codeBlockUtils'

// 只接管鼠标长按，保留触屏菜单、键盘激活和拖选。
export const displayHoldCopy = {
  onPointerDown(event: PointerEvent<HTMLElement>) {
    const target = event.currentTarget
    delete target.dataset.held
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    const { clientX, clientY } = event
    const controller = new AbortController()
    const options = { signal: controller.signal, capture: true }
    const timer = window.setTimeout(async () => {
      controller.abort()
      if (!target.isConnected) return
      target.dataset.held = 'true'
      try {
        await writeCodeBlockClipboardText(target.textContent ?? '')
        target.dataset.copyNotice = '已复制'
      } catch {
        target.dataset.copyNotice = '复制失败'
      }
      window.setTimeout(() => { delete target.dataset.copyNotice }, 1200)
    }, 500)
    const cancel = () => { clearTimeout(timer); controller.abort() }
    window.addEventListener('pointermove', (move) => {
      if (Math.hypot(move.clientX - clientX, move.clientY - clientY) > 5) cancel()
    }, options)
    window.addEventListener('blur', cancel, { signal: controller.signal })
    for (const name of ['pointerup', 'pointercancel', 'dragstart']) window.addEventListener(name, cancel, options)
  },
  onClickCapture(event: MouseEvent<HTMLElement>) {
    if (!event.detail || !event.currentTarget.dataset.held) return
    event.preventDefault()
    event.stopPropagation()
    delete event.currentTarget.dataset.held
  },
}