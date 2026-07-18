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

export function useViewportWidth(fallback = 1440) {
  const [width, setWidth] = useState(() => typeof window === 'undefined' ? fallback : window.innerWidth)

  useEffect(() => {
    const update = () => setWidth(window.innerWidth)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  return width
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

export function useInspectorKeyboardControls({
  closeInspector,
  fullscreenControlsTimerRef,
  inspectorUsesSheet,
  inspectorVisible,
  toggleInspector,
}: {
  closeInspector: () => void
  fullscreenControlsTimerRef: RefObject<number | null>
  inspectorUsesSheet: boolean
  inspectorVisible: boolean
  toggleInspector: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'i') {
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

  useEffect(() => () => {
    if (fullscreenControlsTimerRef.current !== null) window.clearTimeout(fullscreenControlsTimerRef.current)
  }, [fullscreenControlsTimerRef])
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
