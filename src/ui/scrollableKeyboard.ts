import type { KeyboardEvent } from 'react'

/** 焦点在滚动区本身时提供一致的方向键滚动；嵌套控件保留原生行为。 */
export function scrollableKeyDown(event: KeyboardEvent<HTMLElement>) {
  if (event.target !== event.currentTarget || event.defaultPrevented || event.nativeEvent.isComposing
    || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
  const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
  if (!horizontal && !vertical) return
  // 软换行和折叠时把纵向键交给外层正文，避免创建第二个内部滚动区。
  let element: HTMLElement | null = event.currentTarget
  while (element) {
    const hasRange = horizontal ? element.scrollWidth > element.clientWidth : element.scrollHeight > element.clientHeight
    if (hasRange) {
      const style = getComputedStyle(element)
      if (/auto|scroll/.test(horizontal ? style.overflowX : style.overflowY)) {
        event.preventDefault()
        const step = Number.parseFloat(style.fontSize) * 3
        const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -step : step
        if (horizontal) element.scrollLeft += delta
        else element.scrollTop += delta
        return
      }
    }
    element = element.parentElement
  }
}