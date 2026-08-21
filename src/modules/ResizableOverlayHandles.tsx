import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { ResizableOverlayEdge } from './resizableOverlayGeometry'

const VISIBLE_EDGES = ['n', 's', 'w', 'ne', 'nw', 'se', 'sw'] as const satisfies ResizableOverlayEdge[]
const HANDLE_EDGE = 14
const HANDLE_THICKNESS = 8
const HANDLE_STYLE: Record<(typeof VISIBLE_EDGES)[number], CSSProperties> = {
  n: { top: 0, right: HANDLE_EDGE, left: HANDLE_EDGE, height: HANDLE_THICKNESS, cursor: 'ns-resize' },
  s: { bottom: 0, right: HANDLE_EDGE, left: HANDLE_EDGE, height: HANDLE_THICKNESS, cursor: 'ns-resize' },
  w: { top: HANDLE_EDGE, bottom: HANDLE_EDGE, left: 0, width: HANDLE_THICKNESS, cursor: 'ew-resize' },
  ne: { top: 0, right: 0, width: HANDLE_EDGE, height: HANDLE_EDGE, cursor: 'nesw-resize' },
  nw: { top: 0, left: 0, width: HANDLE_EDGE, height: HANDLE_EDGE, cursor: 'nwse-resize' },
  se: { right: 0, bottom: 0, width: HANDLE_EDGE, height: HANDLE_EDGE, cursor: 'nwse-resize' },
  sw: { bottom: 0, left: 0, width: HANDLE_EDGE, height: HANDLE_EDGE, cursor: 'nesw-resize' },
}

const EDGE_LABELS: Record<(typeof VISIBLE_EDGES)[number], string> = {
  n: '拖动上边调整弹层高度',
  s: '拖动下边调整弹层高度',
  w: '拖动左边调整弹层宽度',
  ne: '拖动右上角调整弹层大小',
  nw: '拖动左上角调整弹层大小',
  se: '拖动右下角调整弹层大小',
  sw: '拖动左下角调整弹层大小',
}

export function ResizableOverlayHandles({
  enabled,
  height,
  maxHeight,
  maxWidth,
  minHeight,
  minWidth,
  width,
  onBegin,
  onFinish,
  onKeyResize,
  onMove,
  onReset,
}: {
  enabled: boolean
  height: number
  maxHeight: number
  maxWidth: number
  minHeight: number
  minWidth: number
  width: number
  onBegin: (edge: ResizableOverlayEdge, event: ReactPointerEvent<HTMLDivElement>) => void
  onFinish: (event: ReactPointerEvent<HTMLDivElement>) => void
  onKeyResize: (edge: ResizableOverlayEdge, key: string) => boolean
  onMove: (event: ReactPointerEvent<HTMLDivElement>) => void
  onReset: () => void
}) {
  if (!enabled) return null

  function handleKeyDown(edge: ResizableOverlayEdge, event: ReactKeyboardEvent<HTMLDivElement>) {
    if (onKeyResize(edge, event.key)) event.preventDefault()
  }

  return (
    <>
      {VISIBLE_EDGES.map((edge) => {
        const keyboard = edge === 'se'
        return (
          <div
            key={edge}
            className="resizable-overlay-handle"
            data-edge={edge}
            style={HANDLE_STYLE[edge]}
            role="separator"
            aria-label={EDGE_LABELS[edge]}
            aria-orientation={edge === 'w' ? 'vertical' : edge === 'n' || edge === 's' ? 'horizontal' : undefined}
            aria-valuemin={edge.includes('e') || edge.includes('w') || edge === 'se' ? minWidth : minHeight}
            aria-valuemax={edge.includes('e') || edge.includes('w') || edge === 'se' ? maxWidth : maxHeight}
            aria-valuenow={edge.includes('e') || edge.includes('w') || edge === 'se' ? width : height}
            tabIndex={keyboard ? 0 : -1}
            title={`${EDGE_LABELS[edge]}，双击恢复默认大小`}
            onDoubleClick={onReset}
            onKeyDown={keyboard ? (event) => handleKeyDown(edge, event) : undefined}
            onPointerCancel={onFinish}
            onPointerDown={(event) => onBegin(edge, event)}
            onPointerMove={onMove}
            onPointerUp={onFinish}
          />
        )
      })}
    </>
  )
}
