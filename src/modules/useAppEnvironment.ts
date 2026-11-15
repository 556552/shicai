import { type Dispatch, type RefObject, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react'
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

// 中文注释：桶边界必须覆盖所有参与 JS 布局判断的断点，避免 CSS 已进入桌面布局而状态仍停在移动端。
const DEFAULT_VIEWPORT_WIDTH_BREAKPOINTS: readonly number[] = [781, 1024, 1440, 1680]
// 横屏手机沿用 1024px 桌面边界，避免大屏手机旋转后误入平板双栏。
const LANDSCAPE_MOBILE_MAX_WIDTH = 1023
const LANDSCAPE_MOBILE_MAX_HEIGHT = 520

/** 顶栏窄屏 Sheet 与 781–1023 两行 Grid 共用。对应 viewportWidthBucket < 1024，不要写成 1024。底栏由下方手机竖屏/横屏查询决定。 */
export const MOBILE_CHROME_QUERY = '(max-width: 1023px)'
/** 与底栏同一档。结果预览在这一档让出 Tab，避免盖住导航。 */
export const MOBILE_TAB_BAR_QUERY = '(max-width: 780px), (max-width: 1023px) and (max-height: 520px)'

export type ViewportWidthBucketOptions = {
  compactLandscape?: boolean
}

// 中文注释：把像素宽度折算成"已达到的最大断点"（均未达到时为 0）；横屏手机必须与 CSS 的复合媒体查询保持一致。
export function viewportWidthBucket(width: number, breakpoints?: readonly number[]): number
export function viewportWidthBucket(width: number, height: number, breakpoints?: readonly number[], options?: ViewportWidthBucketOptions): number
export function viewportWidthBucket(
  width: number,
  heightOrBreakpoints: number | readonly number[] = Number.POSITIVE_INFINITY,
  providedBreakpoints: readonly number[] = DEFAULT_VIEWPORT_WIDTH_BREAKPOINTS,
  options: ViewportWidthBucketOptions = {},
) {
  const height = typeof heightOrBreakpoints === 'number' ? heightOrBreakpoints : Number.POSITIVE_INFINITY
  const breakpoints = typeof heightOrBreakpoints === 'number' ? providedBreakpoints : heightOrBreakpoints
  if (options.compactLandscape !== false
    && width <= LANDSCAPE_MOBILE_MAX_WIDTH
    && height <= LANDSCAPE_MOBILE_MAX_HEIGHT) return 0
  return breakpoints.reduce((bucket, breakpoint) => width >= breakpoint && breakpoint > bucket ? breakpoint : bucket, 0)
}

// 中文注释：按断点桶返回视口宽度档位而非原始像素值——resize 回调经 rAF 节流，
// 桶值未跨断点时复用旧 state 短路更新，避免逐像素 setState 触发 App 整树重渲染。
// 返回值与 `>= 断点` / `< 断点` 的比较语义兼容；breakpoints 请传稳定引用（如模块级常量）。
// fallback 保留为首参数，兼容原有调用方式。
export function useViewportWidth(
  fallback = 1440,
  breakpoints: readonly number[] = DEFAULT_VIEWPORT_WIDTH_BREAKPOINTS,
  options: ViewportWidthBucketOptions = {},
) {
  const compactLandscape = options.compactLandscape !== false
  const [bucket, setBucket] = useState(() =>
    viewportWidthBucket(
      typeof window === 'undefined' ? fallback : window.innerWidth,
      typeof window === 'undefined' ? Number.POSITIVE_INFINITY : window.innerHeight,
      breakpoints,
      { compactLandscape },
    ),
  )

  useEffect(() => {
    let frame: number | null = null
    const syncBucket = () => {
      frame = null
      const next = viewportWidthBucket(window.innerWidth, window.innerHeight, breakpoints, { compactLandscape })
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
  }, [breakpoints, compactLandscape])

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
      // 中文注释：组合输入、局部弹层及已处理的按键保留给当前交互，避免误操作底层检查器。
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat) return
      if (event.target instanceof Element
        && event.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [data-dialog-escape="local"]')) return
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

/** 保持回调引用稳定，同时在事件触发时调用最新实现。 */
export function useStableEvent<Arguments extends unknown[], Result>(
  handler: (...arguments_: Arguments) => Result,
) {
  const handlerRef = useLatestValueRef(handler)
  return useCallback(
    (...arguments_: Arguments) => handlerRef.current(...arguments_),
    [handlerRef],
  )
}

/** 与底栏同一档，给需要让出 Tab 的全屏层复用。 */
export function useMobileTabBarLayout() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_TAB_BAR_QUERY).matches)
  useEffect(() => {
    const query = window.matchMedia(MOBILE_TAB_BAR_QUERY)
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return mobile
}

export function useCloseWhenInactive(active: boolean, open: boolean, setOpen: Dispatch<SetStateAction<boolean>>) {
  useEffect(() => {
    if (active || !open) return
    const timer = window.setTimeout(() => setOpen(false), 0)
    return () => window.clearTimeout(timer)
  }, [active, open, setOpen])
}
