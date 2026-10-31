import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import { ResultMarkToggle } from './ResultMarkToggle'
import '../styles/apple-result-marking.css'

/** 每次进入全屏创建独立实例；只通知对应序号，不复制集合或重渲染结果列表。 */
export function createResultMarkStore() {
  const marked = new Set<number>()
  const listeners = new Map<number, Set<() => void>>()
  let next = 0
  const toggle = (index: number) => {
    if (marked.delete(index)) next = Math.min(next, index)
    else marked.add(index)
    listeners.get(index)?.forEach((notify) => notify())
  }
  return {
    isMarked: (index: number) => marked.has(index),
    toggle,
    markNext(count: number) {
      while (next < count && marked.has(next)) next += 1
      if (next < count) toggle(next++)
    },
    subscribe(index: number, notify: () => void) {
      const subscribers = listeners.get(index) ?? new Set<() => void>()
      listeners.set(index, subscribers)
      subscribers.add(notify)
      return () => {
        subscribers.delete(notify)
        if (!subscribers.size) listeners.delete(index)
      }
    },
  }
}

export type ResultMarkStore = ReturnType<typeof createResultMarkStore>
const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]'

export function useResultFullscreenMarking(count: number) {
  const [store] = useState(createResultMarkStore)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '1' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      if (event.target instanceof Element) {
        if (event.target.closest(EDITABLE_SELECTOR)) return
        const dialog = event.target.closest('[role="dialog"]')
        if (dialog && !dialog.classList.contains('result-fullscreen')) return
      }
      event.preventDefault()
      event.stopPropagation()
      store.markNext(count)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [count, store])

  const onClick = useCallback((event: MouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Element)) return
    // 正文选取、图片、链接及菜单继续各自的交互，不误触标记。
    if (event.target.closest(`button, a, [role="button"], ${EDITABLE_SELECTOR}`) || window.getSelection()?.type === 'Range') return
    const card = event.target.closest<HTMLElement>('[data-result-mark-index]')
    if (card) store.toggle(Number(card.dataset.resultMarkIndex))
  }, [store])
  const renderMarker = useCallback((index: number) => <ResultMarkToggle index={index} store={store} />, [store])
  return { onClick, renderMarker }
}