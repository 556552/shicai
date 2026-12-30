import { ChevronLeft, ChevronRight, Minus, Plus, Scan } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from 'pdfjs-dist'
import { constrainedPdfRenderSize } from '../pdfRenderProtocol'
import { ensurePdfRuntimeCompatibility } from '../pdfRuntimeCompat'
import type { LibraryFileOutlineEntry } from '../libraryFileTypes'
import { libraryFileRequestContext } from '../backend'
import { libraryFileContentIdentity } from './libraryFileOutline'
import { NativeButton } from '../ui/NativeButton'
import { NativeTextField } from '../ui/NativeTextField'

type PdfBookmark = { title: string; dest?: string | unknown[] | null; items?: PdfBookmark[] }
export type LibraryPdfPreviewProps = {
  url: string
  initialFit?: 'width' | 'page'
  showControls?: boolean
  targetPage: number
  onOutline: (entries: LibraryFileOutlineEntry[]) => void
  onPageChange?: (page: number) => void
}

/** 原件通过 Range 按需读取。每次只保留当前页画布/文字层，翻页及关闭均取消旧任务。 */
export function LibraryPdfPreview({ url, targetPage, onOutline, onPageChange, initialFit = 'width', showControls = true }: LibraryPdfPreviewProps) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [pageState, setPageState] = useState({ page: targetPage, draft: String(targetPage), target: targetPage })
  const pageNumber = pageState.target === targetPage ? pageState.page : targetPage
  const pageDraft = pageState.target === targetPage ? pageState.draft : String(targetPage)
  const [scale, setScale] = useState(1)
  const [fit, setFit] = useState(initialFit)
  const [size, setSize] = useState({ width: 720, height: 456 })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ outline: onOutline, page: onPageChange })
  useEffect(() => { callbacks.current = { outline: onOutline, page: onPageChange } }, [onOutline, onPageChange])

  const contentIdentity = libraryFileContentIdentity(url)
  useEffect(() => {
    let cancelled = false
    let destroy: (() => Promise<void>) | undefined
    async function load() {
      try {
        ensurePdfRuntimeCompatibility()
        const pdfjs = await import('pdfjs-dist')
        if (cancelled) return
        setLoading(true); setError(''); setDocument(null)
        const worker = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url)
        worker.searchParams.set('v', 'pdf-assets-20260706')
        pdfjs.GlobalWorkerOptions.workerSrc = worker.toString()
        const assetBase = import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : `${import.meta.env.BASE_URL}pdfjs/`
        const assetUrl = (path: string) => new URL(`${assetBase}${path}`, globalThis.location?.href ?? import.meta.url).toString()
        const context = await libraryFileRequestContext()
        if (cancelled) return
        const base = new URL(context.apiBase || window.location.origin)
        const resourceUrl = new URL(url, base)
        if (resourceUrl.origin !== base.origin || !resourceUrl.pathname.startsWith('/api/library-files/')) throw new Error('PDF 地址不属于当前数据服务')
        // PDF Range 请求使用当前身份；旧票据过期也不会中断下一页，凭据仅发往同源文件路由。
        resourceUrl.searchParams.delete('ticket')
        const task = pdfjs.getDocument({ url: resourceUrl.href, httpHeaders: context.headers, withCredentials: true, rangeChunkSize: 1024 * 1024, disableAutoFetch: true, disableStream: true, isImageDecoderSupported: false, cMapUrl: assetUrl('cmaps/'), standardFontDataUrl: assetUrl('standard_fonts/'), wasmUrl: assetUrl('wasm/'), iccUrl: assetUrl('iccs/'), useSystemFonts: true })
        destroy = () => task.destroy()
        const next = await task.promise
        if (cancelled) { await task.destroy(); return }
        setDocument(next)
        const bookmarks = await next.getOutline().catch(() => null)
        const entries = bookmarks?.length ? await libraryPdfOutline(next, bookmarks) : []
        if (!cancelled) callbacks.current.outline(entries)
      } catch (reason) { if (!cancelled) { setError(reason instanceof Error ? reason.message : 'PDF 无法读取'); setLoading(false) } }
    }
    void load()
    return () => { cancelled = true; void destroy?.() }
    // 票据变更不重建 PDF 文档，继续保持当前页及按需读取。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentIdentity, retry])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    let frame = 0
    const observer = new ResizeObserver(([entry]) => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => { const next = { width: Math.max(200, Math.floor(entry.contentRect.width - (initialFit === 'width' ? 32 : 0))), height: Math.max(1, Math.floor(entry.contentRect.height)) }; setSize((current) => current.width === next.width && current.height === next.height ? current : next) })
    })
    observer.observe(viewport)
    return () => { observer.disconnect(); window.cancelAnimationFrame(frame) }
  }, [initialFit])

  useEffect(() => {
    if (!document) return
    let cancelled = false
    let renderTask: RenderTask | undefined
    let textLayer: TextLayer | undefined
    let page: PDFPageProxy | undefined
    const canvas = canvasRef.current
    const text = textRef.current
    const pageRoot = pageRef.current
    if (!canvas || !text || !pageRoot) return
    async function render() {
      try {
        page = await document!.getPage(Math.max(1, Math.min(document!.numPages, pageNumber)))
        if (cancelled) { page.cleanup(); return }
        setLoading(true); setError('')
        const initial = page.getViewport({ scale: 1 })
        // 适页直接使用同一 PDF viewport，画布、文字层和书签坐标保持一致。
        const fittedScale = fit === 'page' ? Math.min(size.width / initial.width, size.height / initial.height) : size.width / initial.width
        const viewport = page.getViewport({ scale: fittedScale * scale })
        const pixelRatio = window.devicePixelRatio || 1
        const constrained = constrainedPdfRenderSize(viewport.width * pixelRatio, viewport.height * pixelRatio)
        const ratio = Math.min(constrained.width / viewport.width, constrained.height / viewport.height)
        canvas!.width = constrained.width; canvas!.height = constrained.height
        canvas!.style.width = `${viewport.width}px`; canvas!.style.height = `${viewport.height}px`
        pageRoot!.style.width = `${viewport.width}px`; pageRoot!.style.height = `${viewport.height}px`
        pageRoot!.style.setProperty('--total-scale-factor', String(viewport.scale))
        text!.replaceChildren()
        const context = canvas!.getContext('2d')
        if (!context) throw new Error('浏览器无法创建 PDF 画布')
        renderTask = page.render({ canvas: canvas!, canvasContext: context, viewport, transform: [ratio, 0, 0, ratio, 0, 0], background: 'white' })
        const pdfjs = await import('pdfjs-dist')
        if (cancelled) return
        textLayer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text!, viewport })
        await Promise.all([renderTask.promise, textLayer.render()])
        if (!cancelled) setLoading(false)
      } catch (reason) { if (!cancelled) { setError(reason instanceof Error ? reason.message : 'PDF 页面无法显示'); setLoading(false) } }
    }
    void render()
    return () => {
      cancelled = true
      renderTask?.cancel(); textLayer?.cancel()
      // 先等待取消绘制再回收 PDF 页，防止新页与旧页共享尚未释放的渲染资源。
      void renderTask?.promise.catch(() => {}).finally(() => page?.cleanup())
      if (!renderTask) page?.cleanup()
      text.replaceChildren(); canvas.width = 0; canvas.height = 0
    }
  }, [document, pageNumber, scale, size.width, size.height, fit])

  function goTo(next: number) {
    const normalized = Math.max(1, Math.min(document?.numPages ?? 1, Math.floor(next) || 1))
    // 受控翻页记录父级即将同步的目标，避免旧 target 与后续书签碰撞；无回调仍可内部翻页。
    setPageState({ page: normalized, draft: String(normalized), target: callbacks.current.page ? normalized : targetPage }); callbacks.current.page?.(normalized)
    viewportRef.current?.scrollTo({ top: 0, left: 0 })
  }
  function commitPageDraft() {
    const trimmed = pageDraft.trim()
    const parsed = trimmed ? Number(trimmed) : NaN
    // 清空或非数字失焦仅恢复当前页码显示，不意外跳回第 1 页并重置滚动位置。
    if (!Number.isFinite(parsed) || Math.floor(parsed) < 1) {
      setPageState({ page: pageNumber, draft: String(pageNumber), target: callbacks.current.page ? pageNumber : targetPage })
      return
    }
    goTo(parsed)
  }
  return (
    <div className="library-pdf-preview">
      <div className="library-pdf-toolbar" hidden={!showControls}><NativeButton title="上一页" disabled={!document || pageNumber <= 1} onClick={() => goTo(pageNumber - 1)}><ChevronLeft size={16} /></NativeButton><label>页码<NativeTextField aria-label="PDF 页码" inputMode="numeric" value={pageDraft} onChange={(event) => setPageState({ page: pageNumber, draft: event.target.value, target: targetPage })} onBlur={commitPageDraft} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) commitPageDraft() }} /></label><span>/ {document?.numPages ?? '…'}</span><NativeButton title="下一页" disabled={!document || pageNumber >= document.numPages} onClick={() => goTo(pageNumber + 1)}><ChevronRight size={16} /></NativeButton><NativeButton title="缩小" disabled={scale <= 0.5} onClick={() => setScale((value) => Math.max(0.5, value - 0.25))}><Minus size={16} /></NativeButton><span>{Math.round(scale * 100)}%</span><NativeButton title="放大" disabled={scale >= 3} onClick={() => setScale((value) => Math.min(3, value + 0.25))}><Plus size={16} /></NativeButton><NativeButton leadingIcon={<Scan size={15} />} onClick={() => { setScale(1); setFit('width') }}>适宽</NativeButton>{initialFit === 'page' ? <NativeButton onClick={() => { setScale(1); setFit('page') }}>适页</NativeButton> : null}</div>
      {loading ? <p role="status">正在读取第 {pageNumber} 页…</p> : null}
      {error ? <div className="library-file-error" role="alert">{error}<NativeButton onClick={() => setRetry((value) => value + 1)}>重试读取 PDF</NativeButton></div> : null}
      <div className="library-pdf-viewport" ref={viewportRef}><div className="library-pdf-page" ref={pageRef}><canvas ref={canvasRef} aria-label={`PDF 第 ${pageNumber} 页`} /><div className="library-pdf-text-layer" ref={textRef} /></div></div>
    </div>
  )
}

/** 所有层级的书签保留原始顺序；命名目标和对象引用都解析成可导航页码。 */
async function libraryPdfOutline(document: PDFDocumentProxy, bookmarks: PdfBookmark[]): Promise<LibraryFileOutlineEntry[]> {
  const entries: LibraryFileOutlineEntry[] = []
  const destinations = new Map<string, number>()
  async function visit(nodes: PdfBookmark[], level: number, parentId: string | null) {
    for (const node of nodes) {
      let page = 1
      try {
        const destination = node.dest
        if (typeof destination === 'string') {
          const cached = destinations.get(destination)
          if (cached) page = cached
          else { const resolved = await document.getDestination(destination); if (resolved) { page = typeof resolved[0] === 'number' ? resolved[0] + 1 : await document.getPageIndex(resolved[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0]) + 1; destinations.set(destination, page) } }
        } else if (Array.isArray(destination) && destination.length) page = typeof destination[0] === 'number' ? destination[0] + 1 : await document.getPageIndex(destination[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0]) + 1
      } catch { /* 损坏书签仍出现在目录中，回到第一页查看，不丢弃它的子目录。 */ }
      const id = `pdf-bookmark-${entries.length + 1}`
      entries.push({ id, title: node.title || '无标题', level, parentId, target: `page:${page}` })
      if (node.items?.length) await visit(node.items, level + 1, id)
    }
  }
  await visit(bookmarks, 1, null)
  return entries
}