import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  applyResizableOverlayDelta,
  applyResizableOverlayKeyboard,
  applyResizableOverlayVars,
  clampResizableOverlaySize,
  RESIZABLE_OVERLAY_ENABLE_QUERY,
  resizableOverlayViewportMax,
  type ResizableOverlayEdge,
} from './resizableOverlayGeometry'
import {
  readResizableOverlayPreference,
  writeResizableOverlayPreference,
  type ResizableOverlayPreference,
} from './resizableOverlayPreference'

export type UseResizableOverlayOptions = {
  defaultHeight: number
  defaultWidth: number
  inset: number
  minHeight: number
  minWidth: number
  storageKey: string
}

type ResizeSession = {
  edge: ResizableOverlayEdge
  pointerId: number
  startHeight: number
  startWidth: number
  startX: number
  startY: number
}

function readCanResize() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia(RESIZABLE_OVERLAY_ENABLE_QUERY).matches
}

export function useResizableOverlay({
  defaultHeight,
  defaultWidth,
  inset,
  minHeight,
  minWidth,
  storageKey,
}: UseResizableOverlayOptions) {
  const overlayRef = useRef<HTMLElement | null>(null)
  const draggingRef = useRef(false)
  const resizeRef = useRef<ResizeSession | null>(null)
  const liveRef = useRef<ResizableOverlayPreference | null>(null)
  const [canResize, setCanResize] = useState(readCanResize)
  const [geometry, setGeometry] = useState(() => readPreference({
    defaultHeight,
    defaultWidth,
    inset,
    minHeight,
    minWidth,
    storageKey,
  }))

  const persist = useCallback((next: ResizableOverlayPreference) => {
    writeResizableOverlayPreference(storageKey, next, currentDefaults({
      defaultHeight,
      defaultWidth,
      inset,
      minHeight,
      minWidth,
    }))
  }, [defaultHeight, defaultWidth, inset, minHeight, minWidth, storageKey])

  const syncVars = useCallback((next: ResizableOverlayPreference) => {
    applyResizableOverlayVars(overlayRef.current, next, minWidth, minHeight)
  }, [minHeight, minWidth])
  const setOverlayElement = useCallback((node: HTMLElement | null) => {
    overlayRef.current = node
  }, [])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(RESIZABLE_OVERLAY_ENABLE_QUERY)
    const sync = () => setCanResize(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    function handleViewport() {
      if (draggingRef.current) return
      setGeometry((current) => {
        const next = alignGeometry(current, {
          defaultHeight,
          defaultWidth,
          inset,
          minHeight,
          minWidth,
        })
        if (
          next.width === current.width
          && next.height === current.height
          && next.customized === current.customized
          && next.maximized === current.maximized
        ) return current
        return next
      })
    }
    handleViewport()
    window.addEventListener('resize', handleViewport)
    window.visualViewport?.addEventListener('resize', handleViewport)
    return () => {
      window.removeEventListener('resize', handleViewport)
      window.visualViewport?.removeEventListener('resize', handleViewport)
    }
  }, [defaultHeight, defaultWidth, inset, minHeight, minWidth])

  useLayoutEffect(() => {
    if (!canResize || draggingRef.current) return
    syncVars(geometry)
  }, [canResize, geometry, syncVars])

  function commit(next: ResizableOverlayPreference) {
    liveRef.current = next
    setGeometry(next)
    persist(next)
    syncVars(next)
  }

  function bounds() {
    return currentBounds({ inset, minHeight, minWidth })
  }

  function beginResize(edge: ResizableOverlayEdge, event: ReactPointerEvent<HTMLDivElement>) {
    if (!canResize || geometry.maximized || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    draggingRef.current = true
    liveRef.current = geometry
    resizeRef.current = {
      edge,
      pointerId: event.pointerId,
      startHeight: geometry.height,
      startWidth: geometry.width,
      startX: event.clientX,
      startY: event.clientY,
    }
  }

  function moveResize(event: ReactPointerEvent<HTMLDivElement>) {
    const session = resizeRef.current
    if (!session || session.pointerId !== event.pointerId) return
    const next = {
      ...geometry,
      ...applyResizableOverlayDelta(
        session.edge,
        { width: session.startWidth, height: session.startHeight },
        { dx: event.clientX - session.startX, dy: event.clientY - session.startY },
        bounds(),
      ),
      customized: true,
      maximized: false,
    }
    liveRef.current = next
    syncVars(next)
  }

  function finishResize(event: ReactPointerEvent<HTMLDivElement>) {
    const session = resizeRef.current
    if (!session || session.pointerId !== event.pointerId) return
    resizeRef.current = null
    draggingRef.current = false
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    commit(liveRef.current ?? geometry)
  }

  function resizeWithKeyboard(edge: ResizableOverlayEdge, key: string) {
    if (!canResize || geometry.maximized) return false
    const nextSize = applyResizableOverlayKeyboard(edge, geometry, key, bounds())
    if (!nextSize) return false
    commit({
      ...geometry,
      ...nextSize,
      customized: true,
      maximized: false,
    })
    return true
  }

  function toggleMaximized() {
    if (!canResize) return
    commit({
      ...geometry,
      customized: true,
      maximized: !geometry.maximized,
    })
  }

  function resetToDefault() {
    if (!canResize) return
    commit(alignGeometry({
      width: defaultWidth,
      height: defaultHeight,
      customized: false,
      maximized: false,
    }, {
      defaultHeight,
      defaultWidth,
      inset,
      minHeight,
      minWidth,
    }))
  }

  return {
    canResize,
    geometry,
    maximized: canResize && geometry.maximized,
    overlayClassName: canResize
      ? `resizable-overlay${geometry.maximized ? ' resizable-overlay-maximized' : ''}`
      : '',
    setOverlayElement,
    viewportBounds: bounds,
    beginResize,
    finishResize,
    moveResize,
    resetToDefault,
    resizeWithKeyboard,
    toggleMaximized,
  }
}

function currentBounds(options: { inset: number; minHeight: number; minWidth: number }) {
  const viewport = resizableOverlayViewportMax(options.inset)
  return {
    minWidth: options.minWidth,
    minHeight: options.minHeight,
    maxWidth: viewport.maxWidth,
    maxHeight: viewport.maxHeight,
  }
}

function currentDefaults(options: {
  defaultHeight: number
  defaultWidth: number
  inset: number
  minHeight: number
  minWidth: number
}) {
  const viewport = resizableOverlayViewportMax(options.inset)
  return {
    defaultWidth: options.defaultWidth,
    defaultHeight: options.defaultHeight,
    minWidth: options.minWidth,
    minHeight: options.minHeight,
    maxWidth: viewport.maxWidth,
    maxHeight: viewport.maxHeight,
  }
}

function readPreference(options: UseResizableOverlayOptions) {
  return alignGeometry(
    readResizableOverlayPreference(options.storageKey, currentDefaults(options)),
    options,
  )
}

function alignGeometry(
  preference: ResizableOverlayPreference,
  options: Omit<UseResizableOverlayOptions, 'storageKey'>,
) {
  const viewport = resizableOverlayViewportMax(options.inset)
  const width = preference.customized ? preference.width : options.defaultWidth
  const height = preference.customized ? preference.height : options.defaultHeight
  return {
    ...preference,
    ...clampResizableOverlaySize({ width, height }, {
      minWidth: options.minWidth,
      minHeight: options.minHeight,
      maxWidth: viewport.maxWidth,
      maxHeight: viewport.maxHeight,
    }),
  }
}
