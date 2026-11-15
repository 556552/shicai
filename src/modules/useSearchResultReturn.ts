import { useEffect, useState } from 'react'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'

type SearchReturnPoint = {
  scope: string
  historyKey?: string
  workspace?: string
  trigger: HTMLElement
  scroll: Array<{ element: HTMLElement; top: number; left: number }>
}

/** 搜索详情不另开数据范围；仅保存当前可见结果的焦点与祖先滚动位置。 */
export function captureSearchReturnPoint(trigger: HTMLElement): SearchReturnPoint {
  const scroll: SearchReturnPoint['scroll'] = []
  for (let element = trigger.parentElement; element; element = element.parentElement) {
    if (element.scrollTop || element.scrollLeft) scroll.push({ element, top: element.scrollTop, left: element.scrollLeft })
  }
  return { scope: offlineQueueScope(), trigger, scroll }
}

export function restoreSearchReturnPoint(point: SearchReturnPoint) {
  if (point.scope !== offlineQueueScope() || !point.trigger.isConnected) return false
  point.trigger.focus({ preventScroll: true })
  point.scroll.forEach(({ element, top, left }) => {
    if (element.isConnected) { element.scrollTop = top; element.scrollLeft = left }
  })
  return true
}

export const SEARCH_DETAIL_HISTORY_KEY = 'rtsSearchDetail'

export function withoutSearchDetailHistory(state: unknown) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state
  const next = { ...state } as Record<string, unknown>
  delete next[SEARCH_DETAIL_HISTORY_KEY]
  return next
}

function currentDetailHistoryKey() {
  const state: unknown = window.history.state
  return state && typeof state === 'object' ? (state as Record<string, unknown>)[SEARCH_DETAIL_HISTORY_KEY] : undefined
}

export function useSearchResultReturn(detailOpen: boolean, workspace: string, closeDetail?: () => void) {
  const [point, setPoint] = useState<SearchReturnPoint | null>(null)
  useEffect(() => {
    const clear = () => setPoint(null)
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, clear)
    return () => window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, clear)
  }, [])
  useEffect(() => {
    if (!point?.historyKey) return
    const onBack = () => {
      if (currentDetailHistoryKey() === point.historyKey) return
      setPoint({ ...point, historyKey: undefined })
      if (point.scope === offlineQueueScope()) closeDetail?.()
    }
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [point, closeDetail])
  useEffect(() => {
    if (!point) return
    if (point.workspace !== workspace) {
      // 从详情开始学习等业务跳转不是返回搜索，不能消费新目的地或抢回焦点。
      if (point.historyKey === currentDetailHistoryKey()) window.history.replaceState(withoutSearchDetailHistory(window.history.state), '')
      const frame = window.requestAnimationFrame(() => setPoint(null))
      return () => window.cancelAnimationFrame(frame)
    }
    if (detailOpen) return
    if (point.historyKey && currentDetailHistoryKey() === point.historyKey) {
      // 显式关闭消费自己的临时记录；popstate 关闭不再 back，避免一次返回跳过两个页面。
      window.history.back()
    }
    // 详情与焦点锁退场完成后恢复；点击关闭、遮罩和 Escape 都走同一条路径。
    const frame = window.requestAnimationFrame(() => {
      restoreSearchReturnPoint(point)
      setPoint(null)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [detailOpen, point, workspace])
  return {
    available: Boolean(point),
    capture: (trigger?: HTMLElement) => {
      if (!trigger) { setPoint(null); return }
      const next = captureSearchReturnPoint(trigger)
      next.workspace = workspace
      try {
        next.historyKey = globalThis.crypto.randomUUID()
        window.history.pushState({ ...window.history.state, [SEARCH_DETAIL_HISTORY_KEY]: next.historyKey }, '', window.location.href)
      } catch {
        // History API 不可用时保留明确返回按钮，不能阻断详情。
        next.historyKey = undefined
      }
      setPoint(next)
    },
  }
}