import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react'
import { focusableElements } from './appSupport'
import {
  listenBackgroundRenderEnvironmentChange,
  readBackgroundRenderEnvironment,
  type BackgroundRenderEnvironment,
} from './backgroundColorPipeline'
import {
  listenToFullscreenBackgroundFallbackChange,
  shouldUseFullscreenBackgroundFallback,
} from './appRuntime'
import type { DesktopMenuHandlers } from './desktopMenuBridge'

// 中文注释：视口宽度桶的默认断点，覆盖 App 布局当前用到的 1440/1680 两档；调用方可按需传入其他断点。
const DEFAULT_VIEWPORT_WIDTH_BREAKPOINTS: readonly number[] = [1440, 1680]

// 中文注释：把像素宽度折算成"已达到的最大断点"（均未达到时为 0），供桶化比较使用。
function viewportWidthBucket(width: number, breakpoints: readonly number[]) {
  return breakpoints.reduce((bucket, breakpoint) => width >= breakpoint && breakpoint > bucket ? breakpoint : bucket, 0)
}

// 中文注释：按断点桶返回视口宽度档位而非原始像素值——resize 回调经 rAF 节流，
// 桶值未跨断点时复用旧 state 短路更新，避免逐像素 setState 触发 App 整树重渲染。
// 返回值与 `>= 断点` / `< 断点` 的比较语义兼容；第二参数 breakpoints 请传稳定引用（如模块级常量）。
// fallback 保留为首参数，兼容原有调用方式。
export function useViewportWidth(fallback = 1440, breakpoints: readonly number[] = DEFAULT_VIEWPORT_WIDTH_BREAKPOINTS) {
  const [bucket, setBucket] = useState(() =>
    viewportWidthBucket(typeof window === 'undefined' ? fallback : window.innerWidth, breakpoints),
  )

  useEffect(() => {
    let frame: number | null = null
    const syncBucket = () => {
      frame = null
      const next = viewportWidthBucket(window.innerWidth, breakpoints)
      setBucket((current) => current === next ? current : next)
    }
    const onResize = () => {
      if (frame === null) frame = window.requestAnimationFrame(syncBucket)
    }
    // 中文注释：断点数组变化时立即按新断点重算一次。
    syncBucket()
    window.addEventListener('resize', onResize)
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', onResize)
    }
  }, [breakpoints])

  return bucket
}

export function useFullscreenBackgroundRuntime() {
  const [viewportFallback, setViewportFallback] = useState(shouldUseFullscreenBackgroundFallback)
  const [environment, setEnvironment] = useState<BackgroundRenderEnvironment>(readBackgroundRenderEnvironment)

  useEffect(() => {
    const update = () => setEnvironment(readBackgroundRenderEnvironment())
    update()
    return listenBackgroundRenderEnvironmentChange(update)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return
    const update = () => setViewportFallback(shouldUseFullscreenBackgroundFallback())
    update()
    return listenToFullscreenBackgroundFallbackChange(update)
  }, [])

  return [environment, viewportFallback] as const
}

export function useButtonTitleAriaLabels() {
  useEffect(() => {
    const sync = (root: ParentNode = document) => {
      root.querySelectorAll<HTMLButtonElement>('button[title]:not([aria-label])').forEach((button) => {
        const title = button.getAttribute('title')?.trim()
        if (title) button.setAttribute('aria-label', title)
      })
    }
    sync()
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes') {
          const target = mutation.target
          if (target instanceof HTMLButtonElement) {
            const title = target.getAttribute('title')?.trim()
            if (title && !target.getAttribute('aria-label')) target.setAttribute('aria-label', title)
          }
          return
        }
        mutation.addedNodes.forEach((node) => {
          if (node instanceof HTMLElement) sync(node)
        })
      })
    })
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] })
    return () => observer.disconnect()
  }, [])
}

export function useDesktopMenuCommands({
  onOpenCommandPalette,
  onOpenDiagnostics,
  onOpenDocumentImport,
  onOpenSettings,
  onToggleInspector,
}: DesktopMenuHandlers) {
  const handlersRef = useRef({
    onOpenCommandPalette,
    onOpenDiagnostics,
    onOpenDocumentImport,
    onOpenSettings,
    onToggleInspector,
  })
  useEffect(() => {
    handlersRef.current = {
      onOpenCommandPalette,
      onOpenDiagnostics,
      onOpenDocumentImport,
      onOpenSettings,
      onToggleInspector,
    }
  }, [onOpenCommandPalette, onOpenDiagnostics, onOpenDocumentImport, onOpenSettings, onToggleInspector])

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return
    let disposed = false
    let unlisten: (() => void) | undefined
    void import('./desktopMenuBridge')
      .then(({ listenForDesktopMenu }) => listenForDesktopMenu(() => handlersRef.current))
      .then((release) => {
        if (disposed) release()
        else unlisten = release
      })
      .catch(() => undefined)
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])
}

export function useInspectorKeyboardControls({
  closeInspector,
  inspectorUsesSheet,
  inspectorVisible,
  toggleInspector,
}: {
  closeInspector: () => void
  inspectorUsesSheet: boolean
  inspectorVisible: boolean
  toggleInspector: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isInspectorKeyboardShortcut(event)) {
        event.preventDefault()
        if (inspectorVisible) closeInspector()
        else toggleInspector()
      } else if (event.key === 'Escape' && inspectorUsesSheet) {
        closeInspector()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeInspector, inspectorUsesSheet, inspectorVisible, toggleInspector])
}

export function isInspectorKeyboardShortcut(event: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'key' | 'metaKey' | 'shiftKey'>) {
  return (event.metaKey || event.ctrlKey) && event.altKey && !event.shiftKey && event.key.toLowerCase() === 'i'
}

export function useDelayedRefreshKey(activeKey: boolean | number | string, delay = 80) {
  const [key, setKey] = useState(0)

  useEffect(() => {
    if (!activeKey) return
    const timer = window.setTimeout(() => setKey((value) => value + 1), delay)
    return () => window.clearTimeout(timer)
  }, [activeKey, delay])

  return key
}

export function useDialogAutofocus(active: boolean, dialogRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!active) return
    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current
      const target = dialog ? focusableElements(dialog)[0] ?? dialog : null
      target?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [active, dialogRef])
}

export function useLatestValueRef<T>(value: T) {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  }, [value])
  return ref
}

export function useCloseWhenInactive(active: boolean, open: boolean, setOpen: Dispatch<SetStateAction<boolean>>) {
  useEffect(() => {
    if (active || !open) return
    const timer = window.setTimeout(() => setOpen(false), 0)
    return () => window.clearTimeout(timer)
  }, [active, open, setOpen])
}
