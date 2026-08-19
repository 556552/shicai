import { Minus, Plus, Scan, X } from 'lucide-react'
import { useCallback, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react'
import { useDialogA11y } from './dialogA11y'
import { DialogPortal } from '../ui/DialogPortal'
import { NativeButton } from '../ui/NativeButton'

const IMAGE_ZOOM_MIN = 1
const IMAGE_ZOOM_MAX = 6
const IMAGE_ZOOM_STEP = 0.35

export type MarkdownImageViewerProps = {
  src: string
  alt: string
  onClose: () => void
}

/**
 * 正文图片的放大预览。
 *
 * 结果卡片早就有完整的图片查看器，但 Markdown 正文里的图片一直点不开——同一个产品里两套图片体验。
 * 这里补齐正文侧：缩放、拖拽、双击复位、Esc 关闭，键盘与指针都能用。
 */
export function MarkdownImageViewer({ src, alt, onClose }: MarkdownImageViewerProps) {
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragOriginRef = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null)

  useDialogA11y({ active: true, activeKey: `markdown-image:${src}`, onEscape: onClose })

  const zoomTo = useCallback((next: number) => {
    const clamped = Math.min(IMAGE_ZOOM_MAX, Math.max(IMAGE_ZOOM_MIN, Number(next.toFixed(2))))
    setScale(clamped)
    // 回到 1 倍就没有可平移的余量，顺手把位移归零，避免图片停在偏离中心的位置。
    if (clamped === IMAGE_ZOOM_MIN) setOffset({ x: 0, y: 0 })
  }, [])

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey && Math.abs(event.deltaY) < 2) return
    zoomTo(scale + (event.deltaY > 0 ? -IMAGE_ZOOM_STEP : IMAGE_ZOOM_STEP))
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (scale <= IMAGE_ZOOM_MIN || event.button !== 0) return
    dragOriginRef.current = { pointerX: event.clientX, pointerY: event.clientY, x: offset.x, y: offset.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const origin = dragOriginRef.current
    if (!origin) return
    setOffset({
      x: origin.x + (event.clientX - origin.pointerX),
      y: origin.y + (event.clientY - origin.pointerY),
    })
  }

  const endDrag = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (!dragOriginRef.current) return
    dragOriginRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  const stageStyle = {
    transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
  } satisfies CSSProperties

  return (
    <DialogPortal>
      <div
        className="markdown-image-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={alt ? `图片预览：${alt}` : '图片预览'}
        onWheel={handleWheel}
        onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
      >
        <div className="markdown-image-viewer-toolbar" role="toolbar" aria-label="图片预览工具">
          <NativeButton className="native-icon-action compact" type="button" aria-label="缩小图片" title="缩小" disabled={scale <= IMAGE_ZOOM_MIN} onClick={() => zoomTo(scale - IMAGE_ZOOM_STEP)}>
            <Minus size={15} aria-hidden="true" />
          </NativeButton>
          <span className="markdown-image-viewer-scale" aria-live="polite">{Math.round(scale * 100)}%</span>
          <NativeButton className="native-icon-action compact" type="button" aria-label="放大图片" title="放大" disabled={scale >= IMAGE_ZOOM_MAX} onClick={() => zoomTo(scale + IMAGE_ZOOM_STEP)}>
            <Plus size={15} aria-hidden="true" />
          </NativeButton>
          <NativeButton className="native-icon-action compact" type="button" aria-label="还原图片尺寸" title="还原尺寸" disabled={scale === IMAGE_ZOOM_MIN} onClick={() => zoomTo(IMAGE_ZOOM_MIN)}>
            <Scan size={15} aria-hidden="true" />
          </NativeButton>
          <NativeButton className="native-icon-action compact" type="button" aria-label="关闭图片预览" title="关闭（Esc）" onClick={onClose}>
            <X size={15} aria-hidden="true" />
          </NativeButton>
        </div>
        <img
          className="markdown-image-viewer-image"
          src={src}
          alt={alt}
          style={stageStyle}
          draggable={false}
          referrerPolicy="no-referrer"
          data-grabbable={scale > IMAGE_ZOOM_MIN ? '' : undefined}
          onDoubleClick={() => zoomTo(scale > IMAGE_ZOOM_MIN ? IMAGE_ZOOM_MIN : 2)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
        {alt ? <p className="markdown-image-viewer-caption">{alt}</p> : null}
      </div>
    </DialogPortal>
  )
}
