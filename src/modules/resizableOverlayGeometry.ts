export const RESIZABLE_OVERLAY_EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const

export type ResizableOverlayEdge = (typeof RESIZABLE_OVERLAY_EDGES)[number]

export type ResizableOverlaySize = {
  width: number
  height: number
}

export type ResizableOverlayBounds = ResizableOverlaySize & {
  minWidth: number
  minHeight: number
  maxWidth: number
  maxHeight: number
}

export const RESIZABLE_OVERLAY_ENABLE_QUERY = '(pointer: fine) and (min-width: 1025px) and (min-height: 521px)'
export const RESIZABLE_OVERLAY_KEYBOARD_STEP = 12

export function resizableOverlayViewportMax(
  inset: number,
  viewport?: { width: number; height: number },
): { maxWidth: number; maxHeight: number } {
  const width = viewport?.width
    ?? (typeof window === 'undefined' ? 0 : Math.round(window.visualViewport?.width ?? window.innerWidth))
  const height = viewport?.height
    ?? (typeof window === 'undefined' ? 0 : Math.round(window.visualViewport?.height ?? window.innerHeight))
  return {
    maxWidth: Math.max(0, width - inset * 2),
    maxHeight: Math.max(0, height - inset * 2),
  }
}

export function clampResizableOverlaySize(
  size: ResizableOverlaySize,
  bounds: Omit<ResizableOverlayBounds, 'width' | 'height'>,
): ResizableOverlaySize {
  const minWidth = Math.min(bounds.minWidth, bounds.maxWidth)
  const minHeight = Math.min(bounds.minHeight, bounds.maxHeight)
  const width = Number.isFinite(size.width) ? size.width : minWidth
  const height = Number.isFinite(size.height) ? size.height : minHeight
  return {
    width: Math.round(Math.min(bounds.maxWidth, Math.max(minWidth, width))),
    height: Math.round(Math.min(bounds.maxHeight, Math.max(minHeight, height))),
  }
}

export function applyResizableOverlayDelta(
  edge: ResizableOverlayEdge,
  start: ResizableOverlaySize,
  delta: { dx: number; dy: number },
  bounds: Omit<ResizableOverlayBounds, 'width' | 'height'>,
): ResizableOverlaySize {
  let width = start.width
  let height = start.height
  if (edge.includes('e')) width = start.width + delta.dx
  if (edge.includes('w')) width = start.width - delta.dx
  if (edge.includes('s')) height = start.height + delta.dy
  if (edge.includes('n')) height = start.height - delta.dy
  return clampResizableOverlaySize({ width, height }, bounds)
}

export function applyResizableOverlayKeyboard(
  edge: ResizableOverlayEdge,
  start: ResizableOverlaySize,
  key: string,
  bounds: Omit<ResizableOverlayBounds, 'width' | 'height'>,
  step = RESIZABLE_OVERLAY_KEYBOARD_STEP,
): ResizableOverlaySize | null {
  if (key === 'Home') return clampResizableOverlaySize({ width: bounds.minWidth, height: bounds.minHeight }, bounds)
  if (key === 'End') return clampResizableOverlaySize({ width: bounds.maxWidth, height: bounds.maxHeight }, bounds)
  // 方向键移动当前边：东/南边的正方向就是变大，西/北边由 applyResizableOverlayDelta 取反。
  let dx = 0
  let dy = 0
  if (key === 'ArrowRight') dx = step
  else if (key === 'ArrowLeft') dx = -step
  else if (key === 'ArrowDown') dy = step
  else if (key === 'ArrowUp') dy = -step
  else return null
  return applyResizableOverlayDelta(edge, start, { dx, dy }, bounds)
}

export function applyResizableOverlayVars(
  node: HTMLElement | null,
  size: ResizableOverlaySize,
  minWidth: number,
  minHeight: number,
) {
  if (!node) return
  node.style.setProperty('--resizable-overlay-width', `${size.width}px`)
  node.style.setProperty('--resizable-overlay-height', `${size.height}px`)
  node.style.setProperty('--resizable-overlay-min-width', `${minWidth}px`)
  node.style.setProperty('--resizable-overlay-min-height', `${minHeight}px`)
}
