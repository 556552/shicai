import { type CSSProperties, useEffect, useRef, useState } from 'react'

type AnchoredOverlayOptions = {
  active?: boolean
  maxWidth?: number
  viewportMargin?: number
}

type AnchoredOverlayStyle = Pick<CSSProperties, 'left' | 'maxWidth' | 'minWidth' | 'top'>

// 中文注释：将 body 浮层与页面内锚点对齐，同时跟随窗口和锚点尺寸变化。
export function useAnchoredOverlay({
  active = true,
  maxWidth = 560,
  viewportMargin = 18,
}: AnchoredOverlayOptions = {}) {
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const [overlayStyle, setOverlayStyle] = useState<AnchoredOverlayStyle | null>(null)

  useEffect(() => {
    if (!active || !anchorRef.current) return
    const anchor = anchorRef.current
    const syncAnchor = () => {
      const rect = anchor.getBoundingClientRect()
      const next = {
        left: rect.left,
        maxWidth: Math.min(maxWidth, Math.max(rect.width, window.innerWidth - rect.left - viewportMargin)),
        minWidth: rect.width,
        top: rect.top,
      }
      setOverlayStyle((current) =>
        current
        && current.left === next.left
        && current.maxWidth === next.maxWidth
        && current.minWidth === next.minWidth
        && current.top === next.top
          ? current
          : next,
      )
    }
    syncAnchor()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncAnchor)
    observer?.observe(anchor)
    window.addEventListener('resize', syncAnchor)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', syncAnchor)
    }
  }, [active, maxWidth, viewportMargin])

  return { anchorRef, overlayStyle }
}
