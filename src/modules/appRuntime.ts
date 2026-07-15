import { useCallback, useEffect, useRef, useState } from 'react'
import type { MobileView } from './appSupport'
import type { WorkspaceModule } from './workspaceShell'

const FULLSCREEN_BACKGROUND_MOTION_KEY = 'random-token-studio-fullscreen-background-motion'
const FULLSCREEN_BACKGROUND_FALLBACK_QUERIES = [
  '(prefers-reduced-motion: reduce)',
  '(forced-colors: active)',
  '(max-width: 780px)',
  '(pointer: coarse)',
] as const
const WORKSPACE_MODULE_KEY = 'random-token-studio-workspace-module'
const WORKSPACE_MODULES = new Set<WorkspaceModule>([
  'generator',
  'history',
  'memory',
  'materials',
  'backgrounds',
  'imports',
])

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
  const stored = readLocalStorageItem(WORKSPACE_MODULE_KEY)
  // 背景库已归入素材资源，旧版本停留页升级后回到素材库。
  if (stored === 'backgrounds') return 'materials'
  return WORKSPACE_MODULES.has(stored as WorkspaceModule) ? (stored as WorkspaceModule) : 'materials'
}

export function writeStoredWorkspaceModule(module: WorkspaceModule) {
  if (typeof window === 'undefined') return
  writeLocalStorageItem(WORKSPACE_MODULE_KEY, module)
}

export function yieldToMainThread() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0))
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

export function useVirtualFixedWindow(total: number, threshold: number, rowHeight: number, overscan: number) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [range, setRange] = useState({ start: 0, end: total, before: 0, after: 0 })
  const enabled = total > threshold

  useEffect(() => {
    const container = containerRef.current
    if (!container || !enabled) {
      setRange({ start: 0, end: total, before: 0, after: 0 })
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      const start = Math.max(0, Math.floor(container.scrollTop / rowHeight) - overscan)
      const visible = Math.ceil(container.clientHeight / rowHeight) + overscan * 2
      const end = Math.min(total, start + visible)
      const nextRange = {
        start,
        end,
        before: start * rowHeight,
        after: Math.max(0, (total - end) * rowHeight),
      }
      setRange((current) => {
        if (
          current.start === nextRange.start &&
          current.end === nextRange.end &&
          current.before === nextRange.before &&
          current.after === nextRange.after
        ) {
          return current
        }
        return nextRange
      })
    }
    const scheduleUpdate = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }
    scheduleUpdate()
    container.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [enabled, overscan, rowHeight, total])

  return { enabled, containerRef, ...range }
}
