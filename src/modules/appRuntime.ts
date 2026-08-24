import { useCallback } from 'react'
import type { MobileView } from './appSupport'
import { isWorkspaceModule, type WorkspaceModule } from './workspaceRegistry'

const FULLSCREEN_BACKGROUND_MOTION_KEY = 'random-token-studio-fullscreen-background-motion'
const FULLSCREEN_BACKGROUND_FALLBACK_QUERIES = [
  '(prefers-reduced-motion: reduce)',
  '(forced-colors: active)',
  '(max-width: 780px)',
  '(pointer: coarse)',
] as const
const WORKSPACE_MODULE_KEY = 'random-token-studio-workspace-module'

export function readLocalStorageItem(key: string) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeLocalStorageItem(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 存储失败不应阻断当前页面操作。
  }
}

export function readStoredWorkspaceModule(): WorkspaceModule {
  if (typeof window === 'undefined') return 'materials'
  // Web Push 与系统通知可用查询参数直接打开目标工作区，不依赖页面之前的本地状态。
  const requested = new URLSearchParams(window.location.search).get('workspace')
  if (isWorkspaceModule(requested)) return requested
  const stored = readLocalStorageItem(WORKSPACE_MODULE_KEY)
  // 背景库已归入素材资源，旧版本停留页升级后回到素材库。
  if (stored === 'backgrounds') return 'materials'
  return isWorkspaceModule(stored) ? stored : 'materials'
}

export function writeStoredWorkspaceModule(module: WorkspaceModule) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(WORKSPACE_MODULE_KEY, module)
}

export function yieldToMainThread() {
  return new Promise<void>((resolve) => {
    const timer = typeof window !== 'undefined' && typeof window.setTimeout === 'function'
      ? window.setTimeout
      : setTimeout
    timer(resolve, 0)
  })
}

export function mobileViewForWorkspace(module: WorkspaceModule): MobileView {
  return module
}

export function shouldUseFullscreenBackgroundFallback() {
  if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return false
  return FULLSCREEN_BACKGROUND_FALLBACK_QUERIES.some((query) => window.matchMedia(query).matches)
}

export function readFullscreenBackgroundMotionPreference() {
  if (typeof window === 'undefined') return true
  const stored = readLocalStorageItem(FULLSCREEN_BACKGROUND_MOTION_KEY)
  if (stored === 'true') return true
  if (stored === 'false') return false
  return true
}

export function writeFullscreenBackgroundMotionPreference(enabled: boolean) {
  writeLocalStorageItem(FULLSCREEN_BACKGROUND_MOTION_KEY, enabled ? 'true' : 'false')
}

export function listenToFullscreenBackgroundFallbackChange(listener: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return () => undefined
  const queries = FULLSCREEN_BACKGROUND_FALLBACK_QUERIES.map((query) => window.matchMedia(query))
  const cleanup = queries.map((query) => {
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', listener)
      return () => query.removeEventListener('change', listener)
    }
    query.addListener(listener)
    return () => query.removeListener(listener)
  })
  return () => cleanup.forEach((dispose) => dispose())
}

export function useFocusAfterStateUpdate() {
  return useCallback((element: HTMLElement | null) => {
    if (!element) return
    const windowScroll = { x: window.scrollX, y: window.scrollY }
    const scrollParents: Array<{ element: HTMLElement; left: number; top: number }> = []
    let parent = element.parentElement
    while (parent) {
      if (parent.scrollHeight > parent.clientHeight || parent.scrollWidth > parent.clientWidth) {
        scrollParents.push({
          element: parent,
          left: parent.scrollLeft,
          top: parent.scrollTop,
        })
      }
      parent = parent.parentElement
    }
    window.requestAnimationFrame(() => {
      try {
        element.focus({ preventScroll: true })
      } catch {
        element.focus()
      }
      scrollParents.forEach((snapshot) => {
        snapshot.element.scrollLeft = snapshot.left
        snapshot.element.scrollTop = snapshot.top
      })
      window.scrollTo(windowScroll.x, windowScroll.y)
    })
  }, [])
}
