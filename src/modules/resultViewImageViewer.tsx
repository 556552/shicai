import {
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import {
  type ImgHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { imageViewerStepIndex, isImageViewerMaterialBoundary } from '../imageViewerNavigation'
import { type ImageViewerState, type PreviewImage } from '../resultTypes'
import { DialogPortal, NativeButton } from '../ui/native'
import { NativeCloseIcon } from '../ui/NativeAssetIcon'
import { useDismissTransition } from '../ui/useDismissTransition'

const IMAGE_VIEWER_SWIPE_MIN_DISTANCE = 52
const IMAGE_VIEWER_SWIPE_AXIS_RATIO = 1.2

export type ImagePreviewViewerProps = {
  viewer: ImageViewerState
  onClose: () => void
  onMove: (index: number) => void
}

export function ImagePreviewViewer({
  viewer,
  onClose,
  onMove,
}: ImagePreviewViewerProps) {
  const { closing, requestClose } = useDismissTransition(onClose)
  const image = viewer.images[viewer.index]
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  // 详情工具栏按需展开，基础翻页和缩略图独立保留。
  const [toolbarVisible, setToolbarVisible] = useState(false)
  const dragStartRef = useRef<{
    x: number
    y: number
    offsetX: number
    offsetY: number
    pointerType: string
  } | null>(null)
  // 素材跳转只随图集或索引变化；拖动、缩放时不重复扫描整组图片。
  const [previousResultImageIndex, nextResultImageIndex] = useMemo(
    () => [imageResultJumpIndex(viewer.images, viewer.index, -1), imageResultJumpIndex(viewer.images, viewer.index, 1)],
    [viewer.images, viewer.index],
  )
  // 连续触发统一读取即时索引，避免同一渲染帧重复跳到同一张。
  const currentIndexRef = useRef(viewer.index)
  const moveTo = useCallback((nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= viewer.images.length) return
    currentIndexRef.current = nextIndex
    onMove(nextIndex)
  }, [onMove, viewer.images.length])
  const moveBy = useCallback((direction: -1 | 1) => {
    moveTo(imageViewerStepIndex(currentIndexRef.current, viewer.images.length, direction))
  }, [moveTo, viewer.images.length])

  useEffect(() => {
    currentIndexRef.current = viewer.index
  }, [viewer.index])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setScale(1)
      setOffset({ x: 0, y: 0 })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [image?.src, viewer.index])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        requestClose()
        return
      }
      // 放大且焦点在图片区时，四向键平移；焦点在导航按钮时仍可左右翻页。
      const stage = event.target instanceof HTMLElement && event.target.classList.contains('image-viewer-stage')
      if (stage && scale > 1 && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
        && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        const step = Number.parseFloat(getComputedStyle(event.target).fontSize) * 3
        setOffset((current) => ({
          x: current.x + (event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0),
          y: current.y + (event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0),
        }))
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const target = event.target instanceof HTMLElement ? event.target : null
        if (event.altKey || event.ctrlKey || event.metaKey || target?.closest('input, textarea, select, [contenteditable="true"]')) return
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        moveBy(event.key === 'ArrowLeft' ? -1 : 1)
        return
      }
      if (event.key === '[' && previousResultImageIndex >= 0) moveTo(previousResultImageIndex)
      if (event.key === ']' && nextResultImageIndex >= 0) moveTo(nextResultImageIndex)
      if (event.key === '0') {
        setScale(1)
        setOffset({ x: 0, y: 0 })
      }
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [
    nextResultImageIndex,
    moveBy,
    moveTo,
    requestClose,
    previousResultImageIndex,
    scale,
  ])

  if (!image) return null

  const updateScale = (nextScale: number) => {
    const clamped = Math.min(5, Math.max(1, nextScale))
    setScale(clamped)
    if (clamped === 1) setOffset({ x: 0, y: 0 })
  }

  const handleWheel = (event: ReactWheelEvent) => {
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      // 固定画布不再撑出滚动条；放大后仍可用鼠标滚轮或触控板平移。
      const { deltaX, deltaY } = event
      if (scale > 1) setOffset((current) => ({ x: current.x - deltaX, y: current.y - deltaY }))
      return
    }
    event.preventDefault()
    updateScale(scale + (event.deltaY > 0 ? -0.2 : 0.2))
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (scale <= 1 && event.pointerType !== 'touch') return
    dragStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
      pointerType: event.pointerType,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (scale <= 1) return
    setOffset({ x: start.offsetX + dx, y: start.offsetY + dy })
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current
    dragStartRef.current = null
    if (!start || scale > 1 || start.pointerType !== 'touch') return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    // 未放大时仅响应明确的横向滑动，避免手指轻微移动导致误翻页。
    if (Math.abs(dx) < IMAGE_VIEWER_SWIPE_MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * IMAGE_VIEWER_SWIPE_AXIS_RATIO) return
    moveBy(dx < 0 ? 1 : -1)
  }

  const handlePointerCancel = () => {
    dragStartRef.current = null
  }

  return (
    <DialogPortal>
      <section
        className={`image-viewer-overlay image-viewer-layout${toolbarVisible ? '' : ' toolbar-hidden'}${viewer.images.length === 1 ? ' single-image' : ''}${scale > 1 ? ' zoomed' : ''}${closing ? ' closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="图片预览"
        onClick={(event) => { if (event.target === event.currentTarget) requestClose() }}
      >
        {toolbarVisible ? (
          <div className="image-viewer-toolbar">
            <div className="image-viewer-primary-tools">
              <NativeButton className="native-action-button image-viewer-reset" title="重置" aria-label="重置" onClick={() => updateScale(1)}>{Math.round(scale * 100)}%</NativeButton>
              <NativeButton className="native-action-button image-viewer-close" aria-label="关闭图片预览" onClick={requestClose}>关闭</NativeButton>
            </div>
            <div className="image-viewer-context">
              <strong>{image.fileName.replace(/\.[^.]+$/, '')} · 第 {viewer.index + 1} 张 / 共 {viewer.images.length} 张</strong>
              <NativeButton className="native-action-button" aria-label={scale > 1 ? '还原' : '放大'} onClick={() => updateScale(scale > 1 ? 1 : scale + 0.25)}>{scale > 1 ? '还原' : '放大'}</NativeButton>
              <NativeButton className="native-action-button quiet" aria-label="隐藏工具栏" aria-expanded="true" onClick={() => setToolbarVisible(false)}>收起工具</NativeButton>
            </div>
            {/* 高级导航与文件信息按需展开，主工具始终保留在固定位置。 */}
            <details className="image-viewer-more">
              <summary>更多</summary>
              <div className="image-viewer-more-panel">
                <strong>{image.caption || image.fileName}</strong>
                <small>{image.fileName}{image.fileSize ? ` · ${formatFileSize(image.fileSize)}` : ''}</small>
                {image.resultIndex !== undefined && image.imageIndex !== undefined && image.imageCount ? <small>第 {image.resultIndex + 1} 条结果 · 第 {image.imageIndex + 1}/{image.imageCount} 张图</small> : null}
                <div className="image-viewer-secondary-tools">
                  <NativeButton className="native-action-button" title="上一条素材" onClick={() => moveTo(previousResultImageIndex)} disabled={previousResultImageIndex < 0}><ChevronLeft size={16} />上一条素材</NativeButton>
                  <NativeButton className="native-action-button" title="下一条素材" onClick={() => moveTo(nextResultImageIndex)} disabled={nextResultImageIndex < 0}>下一条素材<ChevronRight size={16} /></NativeButton>
                  <NativeButton className="native-action-button" aria-label="继续放大" onClick={() => updateScale(scale + 0.25)}>继续放大</NativeButton>
                  <NativeButton className="native-action-button" aria-label="缩小" onClick={() => updateScale(scale - 0.25)}>缩小</NativeButton>
                </div>
              </div>
            </details>
          </div>
        ) : (
          <div className="image-viewer-collapsed-actions">
            <NativeButton className="native-action-button" aria-label="显示工具栏" aria-expanded="false" onClick={() => setToolbarVisible(true)}>显示工具</NativeButton>
            <NativeButton className="native-icon-action image-viewer-close" aria-label="关闭图片预览" onClick={requestClose}><NativeCloseIcon /></NativeButton>
          </div>
        )}
        {viewer.images.length > 1 ? (
          <div className="image-viewer-navigation" role="group" aria-label="图片切换">
            <NativeButton className="native-icon-action" aria-label="上一张" title="上一张" aria-keyshortcuts="ArrowLeft" onClick={() => moveBy(-1)} disabled={viewer.index === 0}><ChevronLeft size={28} /></NativeButton>
            <NativeButton className="native-icon-action" aria-label="下一张" title="下一张" aria-keyshortcuts="ArrowRight" onClick={() => moveBy(1)} disabled={viewer.index >= viewer.images.length - 1}><ChevronRight size={28} /></NativeButton>
          </div>
        ) : null}
        <div className="image-viewer-stage" role="region" aria-label="图片预览内容" aria-description="左右方向键切换图片；放大后在图片区使用方向键平移，也可点击两侧按钮切换图片。" tabIndex={0} onClick={(event) => { if (event.target === event.currentTarget) requestClose() }} onWheel={handleWheel}>
          <ImageViewerMedia
            key={viewer.index}
            image={image}
            scale={scale}
            title={scale > 1 ? '拖动或滚轮查看细节；双击还原' : '双击放大；移动端可左右滑动换图'}
            decoding="async"
            draggable={false}
            style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`, cursor: scale > 1 ? 'grab' : 'zoom-in' }}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => { event.stopPropagation(); updateScale(scale > 1 ? 1 : 2) }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
          />
        </div>
        {/* 基础导航始终可见，平移和缩放不触发缩略图条重建。 */}
        {viewer.images.length > 1 ? <ImageViewerStrip viewer={viewer} onMove={moveTo} /> : null}
      </section>
    </DialogPortal>
  )
}

// 图集与当前索引不变时复用缩略图，避免每次平移重渲染整条按钮和图片。
const ImageViewerStrip = memo(function ImageViewerStrip({ viewer, onMove }: Pick<ImagePreviewViewerProps, 'viewer' | 'onMove'>) {
  const stripRef = useRef<HTMLDivElement>(null)
  const thumbIndexes = useMemo(() => previewThumbIndexes(viewer.images.length, viewer.index), [viewer.images.length, viewer.index])
  useEffect(() => {
    stripRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [viewer.index])
  return (
    <div className="image-viewer-strip" ref={stripRef} role="group" aria-label="图片缩略图">
      {thumbIndexes.map((thumbIndex, itemIndex) => thumbIndex < 0 ? <span className="image-viewer-thumb-gap" key={`gap-${itemIndex}`}>...</span> : (
        <NativeButton className={imageViewerThumbClass(viewer.images, thumbIndex, viewer.index, thumbIndexes[itemIndex - 1])} type="button" aria-label={`查看第 ${thumbIndex + 1} 张图片`} aria-current={thumbIndex === viewer.index ? 'true' : undefined} title={viewer.images[thumbIndex].caption || viewer.images[thumbIndex].fileName} onClick={() => onMove(thumbIndex)} key={thumbIndex}>
          <img src={viewer.images[thumbIndex].thumbnailSrc ?? viewer.images[thumbIndex].src} alt={viewer.images[thumbIndex].fileName} loading="lazy" decoding="async" />
          <span>{thumbIndex + 1}</span>
        </NativeButton>
      ))}
    </div>
  )
})

type ImageViewerMediaProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt' | 'onLoad' | 'onError'> & {
  image: PreviewImage
  scale: number
}

function ImageViewerMedia({ image, scale, ...props }: ImageViewerMediaProps) {
  const [request, setRequest] = useState({ originalSrc: image.src, source: 'full' as 'full' | 'thumbnail', status: 'loading' as 'loading' | 'ready' | 'error', attempt: 0 })
  // 同一条目的源地址更新时同步复位，不显示上一地址的成功或失败状态。
  if (request.originalSrc !== image.src) {
    setRequest({ originalSrc: image.src, source: 'full', status: 'loading', attempt: request.attempt + 1 })
    return null
  }
  const retry = () => setRequest((current) => ({ ...current, source: 'full', status: 'loading', attempt: current.attempt + 1 }))
  return (
    <figure className="image-viewer-media">
      <div className="image-viewer-image-wrap" aria-busy={request.status === 'loading'}>
        {request.status !== 'error' ? <img
          {...props}
          key={request.attempt}
          src={request.source === 'thumbnail' ? image.thumbnailSrc : image.src}
          alt={image.fileName}
          style={{ ...props.style, visibility: request.status === 'loading' ? 'hidden' : undefined }}
          onLoad={() => setRequest((current) => ({ ...current, status: 'ready' }))}
          onError={() => setRequest((current) => {
            // 原图不可用时只回退一次，缩略图也失败则保留明确的重试入口。
            const fallback = current.source === 'full' && image.thumbnailSrc && image.thumbnailSrc !== image.src
            return { ...current, source: fallback ? 'thumbnail' : current.source, status: fallback ? 'loading' : 'error', attempt: current.attempt + 1 }
          })}
        /> : null}
        {request.status !== 'ready' ? <div className="image-viewer-feedback" role={request.status === 'error' ? 'alert' : 'status'}>
          <span>{request.status === 'error' ? '图片加载失败' : '正在加载图片…'}</span>
          {request.status === 'error' ? <NativeButton className="native-action-button" aria-label="重试加载图片" onClick={retry}>重试加载</NativeButton> : null}
        </div> : null}
      </div>
      <figcaption title={image.caption || image.fileName}>{request.source === 'thumbnail' && request.status === 'ready' ? '原图不可用，已显示预览图 · ' : ''}{image.caption || image.fileName} · {Math.round(scale * 100)}%</figcaption>
    </figure>
  )
}

function previewThumbIndexes(total: number, current: number) {
  if (total <= 18) return Array.from({ length: total }, (_, index) => index)

  const indexes = new Set([0, total - 1])
  for (let index = current - 6; index <= current + 6; index += 1) {
    if (index >= 0 && index < total) indexes.add(index)
  }

  const sorted = [...indexes].sort((left, right) => left - right)
  const result: number[] = []
  for (const index of sorted) {
    const previous = result[result.length - 1]
    if (previous !== undefined && index - previous === 2) {
      result.push(previous + 1)
    } else if (previous !== undefined && index - previous > 2) {
      result.push(-1)
    }
    result.push(index)
  }
  return result
}

function imageResultJumpIndex(images: PreviewImage[], current: number, direction: -1 | 1) {
  const currentResultIndex = images[current]?.resultIndex
  if (currentResultIndex === undefined) return -1

  let targetResultIndex: number | undefined
  for (
    let index = current + direction;
    index >= 0 && index < images.length;
    index += direction
  ) {
    const resultIndex = images[index].resultIndex
    if (resultIndex !== undefined && resultIndex !== currentResultIndex) {
      targetResultIndex = resultIndex
      break
    }
  }
  if (targetResultIndex === undefined) return -1
  return images.findIndex((image) => image.resultIndex === targetResultIndex)
}

function imageViewerThumbClass(
  images: PreviewImage[],
  thumbIndex: number,
  currentIndex: number,
  previousThumbIndex: number | undefined,
) {
  return [
    'image-viewer-thumb',
    thumbIndex === currentIndex ? 'active' : '',
    previousThumbIndex !== undefined
      && previousThumbIndex >= 0
      && isImageViewerMaterialBoundary(images, previousThumbIndex, thumbIndex)
      ? 'material-start'
      : '',
  ].filter(Boolean).join(' ')
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}