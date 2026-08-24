import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type CSSProperties, useMemo } from 'react'
import { ImagePlus } from 'lucide-react'
import { NativeButton, NativeTooltip } from './ui/native'

const MAX_VISIBLE_PAGE_THUMBNAILS = 80

export type PdfSourcePanePage = {
  id: string
  sourceId: string
  sourceFileName: string
  file: File
  pageNumber: number
  previewUrl: string
  width: number
  height: number
}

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
  pages: PdfSourcePanePage[]
  activePageId: string
  cropRect: PdfSourcePaneCropRect | null
}

type DocumentImportPdfSourcePaneProps = {
  active: boolean
  cropOverlayStyleFor: (page: PdfSourcePanePage, rect: PdfSourcePaneCropRect | null) => CSSProperties | null
  loading: boolean
  onCropPointerDown: (event: ReactPointerEvent<HTMLDivElement>, page: PdfSourcePanePage) => void
  onCropPointerMove: (event: ReactPointerEvent<HTMLDivElement>, page: PdfSourcePanePage) => void
  onCropPointerUp: () => void
  onPageThumbClick: (event: ReactMouseEvent<HTMLButtonElement>) => void
  onAddCurrentPage: (sourceId: string) => void
  source: PdfSourcePaneSource
  sourceLabel?: string
  viewScale: number
}

function currentPageForPdfSource(source: PdfSourcePaneSource) {
  return source.pages.find((page) => page.id === source.activePageId) ?? source.pages[0] ?? null
}

export function DocumentImportPdfSourcePane({
  active,
  cropOverlayStyleFor,
  loading,
  onCropPointerDown,
  onCropPointerMove,
  onCropPointerUp,
  onPageThumbClick,
  onAddCurrentPage,
  source,
  sourceLabel = source.fileName,
  viewScale,
}: DocumentImportPdfSourcePaneProps) {
  const sourcePage = currentPageForPdfSource(source)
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
              disabled={loading && !renderedPage}
              onClick={onPageThumbClick}
              type="button"
            >
              {renderedPage ? (
                <img src={renderedPage.previewUrl} alt={`${sourceLabel} 第 ${pageNumber} 页`} loading="lazy" />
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

      <div className="pdf-crop-stage">
        {sourcePage ? (
          <div className="pdf-crop-zoom-shell" style={{ width: sourceZoomWidth, minWidth: sourceZoomWidth }}>
            <div
              className="pdf-crop-frame"
              onPointerDown={(event) => onCropPointerDown(event, sourcePage)}
              onPointerMove={(event) => onCropPointerMove(event, sourcePage)}
              onPointerUp={onCropPointerUp}
              onPointerCancel={onCropPointerUp}
            >
              <img src={sourcePage.previewUrl} alt={`${source.fileName} 第 ${sourcePage.pageNumber} 页`} draggable={false} />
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
