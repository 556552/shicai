import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type CSSProperties } from 'react'
import { ImagePlus, ListPlus } from 'lucide-react'
import { NativeButton } from './ui/native'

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
  onSliceCurrentPage: (source: PdfSourcePaneSource) => void
  source: PdfSourcePaneSource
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
  onSliceCurrentPage,
  source,
  viewScale,
}: DocumentImportPdfSourcePaneProps) {
  const sourcePage = currentPageForPdfSource(source)
  const sourcePageNumbers = Array.from({ length: source.pageCount }, (_, index) => index + 1)
  const sourceZoomWidth = `${Math.round(viewScale * 100)}%`
  return (
    <div className={active ? 'pdf-source-pane active' : 'pdf-source-pane'} key={source.id}>
      <div className="pdf-page-strip compact" aria-label={`${source.fileName} 页码缩略图`}>
        {sourcePageNumbers.map((pageNumber) => {
          const renderedPage = source.pages.find((page) => page.pageNumber === pageNumber)
          const isActivePage = renderedPage?.id === sourcePage?.id
          return (
            <NativeButton
              aria-label={renderedPage ? `选择第 ${pageNumber} 页` : `加载并选择第 ${pageNumber} 页`}
              aria-pressed={isActivePage}
              className={['pdf-page-thumb', renderedPage ? '' : 'pending', isActivePage ? 'active' : ''].filter(Boolean).join(' ')}
              data-page-number={pageNumber}
              data-source-id={source.id}
              disabled={loading && !renderedPage}
              key={`${source.id}-${pageNumber}`}
              onClick={onPageThumbClick}
              title={`${source.fileName} 第 ${pageNumber} 页`}
              type="button"
            >
              {renderedPage ? (
                <img src={renderedPage.previewUrl} alt={`${source.fileName} 第 ${pageNumber} 页`} loading="lazy" />
              ) : (
                <em className="pdf-page-thumb-placeholder">第 {pageNumber} 页</em>
              )}
              <span className="pdf-page-thumb-index">{pageNumber}</span>
            </NativeButton>
          )
        })}
      </div>

      <div className="pdf-source-pane-actions">
        <div className="pdf-source-pane-current">
          <span>当前页</span>
          <strong>{sourcePage ? `${source.fileName} · 第 ${sourcePage.pageNumber} 页` : `${source.fileName} · 未渲染`}</strong>
        </div>
        <NativeButton
          aria-label={sourcePage ? `切 ${source.fileName} 第 ${sourcePage.pageNumber} 页到当前素材` : `请先渲染 ${source.fileName} 当前页`}
          className="native-action-button"
          disabled={loading || !sourcePage}
          leadingIcon={<ListPlus size={16} />}
          onClick={() => onSliceCurrentPage(source)}
          title={sourcePage ? `将 ${source.fileName} 第 ${sourcePage.pageNumber} 页切片加入当前素材` : `请先渲染 ${source.fileName} 当前页`}
        >
          切当前页到当前素材
        </NativeButton>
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
