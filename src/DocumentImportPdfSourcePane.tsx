import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { currentPdfPage, type PdfPageEntry } from './modules/documentPdfPageCache'
import type { PdfPageImage } from './modules/documentImportCropGeometry'
import { ImagePlus } from 'lucide-react'
import { NativeButton, NativeTooltip } from './ui/native'
import { scrollableKeyDown } from './ui/scrollableKeyboard'
import { PDF_RENDER_MAX_DIMENSION } from './pdfRenderProtocol'
import { PDF_DISPLAY_PREVIEW_DEBOUNCE_MS } from './modules/appRuntimeConstants'

const MAX_VISIBLE_PAGE_THUMBNAILS = 80

export type PdfSourcePanePage = PdfPageImage

export type PdfSourcePaneCropRect = {
  x: number
  y: number
  width: number
  height: number
}

export type PdfSourcePaneSource = {
  id: string
  fileName: string
  pageCount: number
  pages: PdfPageEntry[]
  activePageId: string
  cropRect: PdfSourcePaneCropRect | null
}

type DocumentImportPdfSourcePaneProps = {
  active: boolean
  cropOverlayStyleFor: (page: PdfSourcePanePage, rect: PdfSourcePaneCropRect | null) => CSSProperties | null
  loading: boolean
  displayRevision: number
  onLoadDisplayPreview: (page: PdfPageEntry, pixelWidth: number, signal: AbortSignal) => Promise<PdfSourcePanePage | null>
  onReleaseDisplayPreview: (page: PdfSourcePanePage) => void
  onCropPointerDown: (event: ReactPointerEvent<HTMLDivElement>, page: PdfSourcePanePage) => void
  onCropPointerMove: (event: ReactPointerEvent<HTMLDivElement>, page: PdfSourcePanePage) => void
  onCropPointerUp: () => void
  onPageThumbClick: (event: ReactMouseEvent<HTMLButtonElement>) => void
  onAddCurrentPage: (sourceId: string) => void
  source: PdfSourcePaneSource
  sourceLabel?: string
  viewScale: number
}

// 高清副本只覆盖屏幕上的图片，不替换用于保存/裁剪的页数据；可见页退场时释放。
function PdfDisplayImage({
  page,
  loading,
  viewScale,
  displayRevision,
  onLoadDisplayPreview,
  onReleaseDisplayPreview,
}: Pick<DocumentImportPdfSourcePaneProps, 'loading' | 'viewScale' | 'displayRevision' | 'onLoadDisplayPreview' | 'onReleaseDisplayPreview'> & { page: PdfSourcePanePage }) {
  const imageRef = useRef<HTMLImageElement>(null)
  const previewRef = useRef<PdfSourcePanePage | null>(null)
  const renderedWidthRef = useRef(page.width)
  const pendingRef = useRef(false)
  const scheduleRef = useRef<(() => void) | null>(null)
  const callbacksRef = useRef({ load: onLoadDisplayPreview, release: onReleaseDisplayPreview })
  const [previewUrl, setPreviewUrl] = useState(page.previewUrl)

  useEffect(() => {
    callbacksRef.current = { load: onLoadDisplayPreview, release: onReleaseDisplayPreview }
  }, [onLoadDisplayPreview, onReleaseDisplayPreview])

  useEffect(() => () => {
    if (previewRef.current) callbacksRef.current.release(previewRef.current)
  }, [])

  useEffect(() => {
    const image = imageRef.current
    if (!image || loading) return
    let cancelled = false
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const targetWidth = () => Math.min(PDF_RENDER_MAX_DIMENSION, Math.ceil(image.getBoundingClientRect().width * (window.devicePixelRatio || 1)))
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { void refresh() }, PDF_DISPLAY_PREVIEW_DEBOUNCE_MS)
    }
    scheduleRef.current = schedule
    async function refresh() {
      const width = targetWidth()
      if (cancelled || pendingRef.current || width <= renderedWidthRef.current) return
      pendingRef.current = true
      try {
        const preview = await callbacksRef.current.load(page, width, controller.signal)
        if (!preview) return
        if (cancelled) {
          callbacksRef.current.release(preview)
          return
        }
        const previous = previewRef.current
        previewRef.current = preview
        // 即使极端长页受到像素上限约束，也不为同一目标尺寸反复分配画布。
        renderedWidthRef.current = width
        setPreviewUrl(preview.previewUrl)
        if (previous) callbacksRef.current.release(previous)
        if (targetWidth() > width) schedule()
      } catch {
        // 保留原预览；再次点适宽或尺寸变化会重试，不提前标记为成功。
      } finally {
        pendingRef.current = false
        // 适宽/忙碌状态变更只保留最新请求；旧任务完成后再调度，避免同页并行渲染和队列积压。
        if (cancelled) scheduleRef.current?.()
      }
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(image)
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      cancelled = true
      controller.abort()
      if (scheduleRef.current === schedule) scheduleRef.current = null
      clearTimeout(timer)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [page, loading, viewScale, displayRevision])

  return <img ref={imageRef} src={previewUrl} alt={`${page.sourceFileName} 第 ${page.pageNumber} 页`} draggable={false} />
}

// 被回收的整页仍可浏览，只为可见缩略图请求小尺寸副本，滚出时中止并释放。
function PdfThumbnail({ page, loading, onLoadDisplayPreview, onReleaseDisplayPreview }:
  Pick<DocumentImportPdfSourcePaneProps, 'loading' | 'onLoadDisplayPreview' | 'onReleaseDisplayPreview'> & { page: PdfPageEntry }) {
  const ref = useRef<HTMLImageElement>(null)
  const callbacks = useRef({ load: onLoadDisplayPreview, release: onReleaseDisplayPreview })
  useEffect(() => {
    callbacks.current = { load: onLoadDisplayPreview, release: onReleaseDisplayPreview }
  }, [onLoadDisplayPreview, onReleaseDisplayPreview])
  useEffect(() => {
    const image = ref.current
    if (!image || page.file || loading) return
    let disposed = false
    let request: AbortController | undefined
    let thumbnail: PdfSourcePanePage | null = null
    const clear = () => {
      request?.abort()
      request = undefined
      if (thumbnail) callbacks.current.release(thumbnail)
      thumbnail = null
      image.removeAttribute('src')
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (disposed) return
      if (!entry.isIntersecting) return clear()
      if (request) return
      request = new AbortController()
      const width = Math.max(1, Math.ceil(entry.boundingClientRect.width * window.devicePixelRatio))
      const { signal } = request
      void callbacks.current.load(page, width, signal).then((preview) => {
        if (!preview) return
        if (signal.aborted) return callbacks.current.release(preview)
        thumbnail = preview
        image.src = preview.previewUrl
      }).catch(() => { /* 缩略图失败时页码入口仍可加载原页。 */ })
    })
    observer.observe(image)
    return () => { disposed = true; observer.disconnect(); clear() }
  }, [loading, page])
  return <img ref={ref} src={page.previewUrl} alt={`${page.sourceFileName} 第 ${page.pageNumber} 页`} loading="lazy" />
}

export function DocumentImportPdfSourcePane({
  active,
  cropOverlayStyleFor,
  loading,
  displayRevision,
  onLoadDisplayPreview,
  onReleaseDisplayPreview,
  onCropPointerDown,
  onCropPointerMove,
  onCropPointerUp,
  onPageThumbClick,
  onAddCurrentPage,
  source,
  sourceLabel = source.fileName,
  viewScale,
}: DocumentImportPdfSourcePaneProps) {
  const sourcePage = currentPdfPage(source)
  const renderedPagesByNumber = useMemo(() => new Map(source.pages.map((page) => [page.pageNumber, page])), [source.pages])
  const sourcePageNumbers = useMemo(() => {
    if (source.pageCount <= MAX_VISIBLE_PAGE_THUMBNAILS) {
      return Array.from({ length: source.pageCount }, (_, index) => index + 1)
    }
    const activePageNumber = sourcePage?.pageNumber ?? 1
    const windowLength = MAX_VISIBLE_PAGE_THUMBNAILS - 2
    const start = Math.max(1, Math.min(activePageNumber - Math.floor(windowLength / 2), source.pageCount - windowLength + 1))
    // 始终保留首尾页作为跳转入口，中间窗口会随当前页移动，不牺牲大 PDF 的可达性。
    return [...new Set([
      1,
      ...Array.from({ length: windowLength }, (_, index) => start + index),
      source.pageCount,
    ])].sort((left, right) => left - right)
  }, [source.pageCount, sourcePage?.pageNumber])
  const sourceZoomWidth = `${Math.round(viewScale * 100)}%`
  return (
    <div className={active ? 'pdf-source-pane active' : 'pdf-source-pane'} key={source.id}>
      <div className="pdf-page-strip compact" aria-label={`${sourceLabel} 页码缩略图`}>
        {sourcePageNumbers.map((pageNumber) => {
          const renderedPage = renderedPagesByNumber.get(pageNumber)
          const isActivePage = renderedPage?.id === sourcePage?.id
          return (
            <NativeTooltip key={`${source.id}-${pageNumber}`} label={`${sourceLabel} 第 ${pageNumber} 页`}>
            <NativeButton
              aria-label={renderedPage ? `选择第 ${pageNumber} 页` : `加载并选择第 ${pageNumber} 页`}
              aria-pressed={isActivePage}
              className={['pdf-page-thumb', renderedPage ? '' : 'pending', isActivePage ? 'active' : ''].filter(Boolean).join(' ')}
              data-page-number={pageNumber}
              data-source-id={source.id}
              disabled={loading && !renderedPage?.file}
              onClick={onPageThumbClick}
              type="button"
            >
              {renderedPage ? (
                <PdfThumbnail key={renderedPage.id} page={renderedPage} loading={loading}
                  onLoadDisplayPreview={onLoadDisplayPreview} onReleaseDisplayPreview={onReleaseDisplayPreview} />
              ) : (
                <em className="pdf-page-thumb-placeholder">第 {pageNumber} 页</em>
              )}
              <span className="pdf-page-thumb-index">{pageNumber}</span>
            </NativeButton>
            </NativeTooltip>
          )
        })}
      </div>

      <div className="pdf-source-pane-actions">
        <div className="pdf-source-pane-current">
          <span>当前页</span>
          <strong>{sourcePage ? `${sourceLabel} · 第 ${sourcePage.pageNumber} 页` : `${sourceLabel} · 未渲染`}</strong>
        </div>
        <NativeTooltip label={sourcePage ? `将 ${sourceLabel} 第 ${sourcePage.pageNumber} 页整页加入当前素材` : `请先渲染 ${sourceLabel} 当前页`}>
        <NativeButton
          aria-label={sourcePage ? `加入 ${sourceLabel} 第 ${sourcePage.pageNumber} 页到当前素材` : `请先渲染 ${sourceLabel} 当前页`}
          className="native-action-button"
          disabled={loading || !sourcePage}
          leadingIcon={<ImagePlus size={16} />}
          onClick={() => onAddCurrentPage(source.id)}
        >
          当前页加入当前素材
        </NativeButton>
        </NativeTooltip>
      </div>

      {/* 放大后的原页可用键盘浏览，裁切手势仍由内层画布处理。 */}
      <div className="pdf-crop-stage" role="region" aria-label={`${sourceLabel} 页预览`} tabIndex={0} onKeyDown={scrollableKeyDown}>
        {sourcePage ? (
          <div className="pdf-crop-zoom-shell" style={{ width: sourceZoomWidth, minWidth: sourceZoomWidth }}>
            <div
              className="pdf-crop-frame"
              onPointerDown={(event) => onCropPointerDown(event, sourcePage)}
              onPointerMove={(event) => onCropPointerMove(event, sourcePage)}
              onPointerUp={onCropPointerUp}
              onPointerCancel={onCropPointerUp}
            >
              <PdfDisplayImage
                key={sourcePage.id}
                page={sourcePage}
                loading={loading}
                viewScale={viewScale}
                displayRevision={displayRevision}
                onLoadDisplayPreview={onLoadDisplayPreview}
                onReleaseDisplayPreview={onReleaseDisplayPreview}
              />
              {cropOverlayStyleFor(sourcePage, source.cropRect) ? (
                <span className="pdf-crop-rect" style={cropOverlayStyleFor(sourcePage, source.cropRect) ?? undefined} />
              ) : null}
            </div>
          </div>
        ) : (
          <div className="document-pdf-empty compact">
            <ImagePlus size={22} />
            <span>当前来源还没有渲染页，请先设为当前并渲染页码。</span>
          </div>
        )}
      </div>
    </div>
  )
}
