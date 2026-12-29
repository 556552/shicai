import { useRef, type PointerEvent } from 'react'

type Point = { x: number; y: number }

/** 两种预览共用拖动与双指缩放；仅图集在原始比例下响应单指翻页。 */
export function useImageGestures(scale: number, offset: Point, zoomTo: (scale: number) => void, setOffset: (point: Point) => void, moveBy?: (direction: -1 | 1) => void) {
  const pointers = useRef(new Map<number, Point>())
  const origin = useRef({ x: 0, y: 0, offset, scale, distance: 0 })

  function onPointerDown(event: PointerEvent<HTMLImageElement>) {
    if (event.button !== 0 || (scale <= 1 && event.pointerType !== 'touch')) return
    const points = pointers.current
    if (points.size >= 2) return
    const x = event.clientX
    const y = event.clientY
    const first = points.values().next().value
    points.set(event.pointerId, { x, y })
    event.currentTarget.setPointerCapture(event.pointerId)
    origin.current = { x, y, offset, scale, distance: first ? Math.max(1, Math.hypot(x - first.x, y - first.y)) : 0 }
  }

  function onPointerMove(event: PointerEvent<HTMLImageElement>) {
    const points = pointers.current
    if (!points.has(event.pointerId)) return
    const start = origin.current
    points.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (points.size === 2) {
      const [a, b] = points.values()
      zoomTo(start.scale * Math.hypot(a.x - b.x, a.y - b.y) / start.distance)
    } else if (scale > 1) {
      setOffset({ x: start.offset.x + event.clientX - start.x, y: start.offset.y + event.clientY - start.y })
    }
  }

  function endGesture(event: PointerEvent<HTMLImageElement>) {
    const points = pointers.current
    if (!points.delete(event.pointerId)) return
    const start = origin.current
    // 双指结束后等两指都离开，避免最后一指抬起时误翻页。
    if (start.distance) { points.clear(); return }
    if (!moveBy || event.type !== 'pointerup' || scale > 1 || event.pointerType !== 'touch') return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) >= 52 && Math.abs(dx) >= Math.abs(dy) * 1.2) moveBy(dx < 0 ? 1 : -1)
  }

  return { onPointerDown, onPointerMove, onPointerUp: endGesture, onPointerCancel: endGesture, onLostPointerCapture: endGesture }
}