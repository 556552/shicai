import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  ImagePlus,
  ListPlus,
  RefreshCw,
  Save,
  Shuffle,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { pickBinaryFileFromBrowser } from './backend'
import {
  DEFAULT_DOCUMENT_SPLIT_OPTIONS,
  DOCUMENT_IMPORT_ACCEPT,
  documentSourceType,
  shuffleDocumentItems,
  splitDocumentText,
  type DocumentImportDraft,
  type DocumentSplitMode,
  type DocumentSplitOptions,
  type DocumentTextBlock,
} from './documentImport'

type DocumentImportDialogProps = {
  disabled: boolean
  groupName: string | null
  onAddDrafts: (drafts: DocumentImportDraft[]) => boolean
  onClose: () => void
  onNotice: (message: string) => void
  onSaveDrafts: (drafts: DocumentImportDraft[]) => Promise<boolean>
}

type PreviewItemKind = 'text' | 'image' | 'gallery'

type DocumentPreviewItem = {
  id: string
  order: number
  kind: PreviewItemKind
  title: string
  text: string
  images: File[]
  selected: boolean
  sourceLabel: string
  pageNumber?: number
  previewUrl?: string
}

type PdfViewportLike = {
  width: number
  height: number
}

type PdfPageLike = {
  getViewport: (params: { scale: number }) => PdfViewportLike
  getTextContent: () => Promise<{ items: unknown[] }>
  render: (params: {
    canvas: HTMLCanvasElement
    canvasContext: CanvasRenderingContext2D
    viewport: PdfViewportLike
  }) => { promise: Promise<void> }
}

type PdfDocumentLike = {
  numPages: number
  getPage: (pageNumber: number) => Promise<PdfPageLike>
  destroy?: () => Promise<void>
}

type PdfPageImage = {
  id: string
  file: File
  pageNumber: number
  previewUrl: string
  width: number
  height: number
}

type CropRect = {
  x: number
  y: number
  width: number
  height: number
}

type PdfState = {
  fileName: string
  fileSize: number
  pageCount: number
  textContent: string
}

const PDF_RENDER_SCALE = 1.55
const PDF_INITIAL_RENDER_LIMIT = 6
const DEFAULT_AUTO_SLICE_HEIGHT = 720
const MIN_CROP_SIZE = 24

export function DocumentImportDialog({
  disabled,
  groupName,
  onAddDrafts,
  onClose,
  onNotice,
  onSaveDrafts,
}: DocumentImportDialogProps) {
  const [fileName, setFileName] = useState('')
  const [fileSize, setFileSize] = useState(0)
  const [textContent, setTextContent] = useState('')
  const [splitOptions, setSplitOptions] = useState<DocumentSplitOptions>(DEFAULT_DOCUMENT_SPLIT_OPTIONS)
  const [items, setItems] = useState<DocumentPreviewItem[]>([])
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [shuffleSeed, setShuffleSeed] = useState('')
  const [shuffleRound, setShuffleRound] = useState(0)
  const [pdfState, setPdfState] = useState<PdfState | null>(null)
  const [pdfPages, setPdfPages] = useState<PdfPageImage[]>([])
  const [pageStart, setPageStart] = useState(1)
  const [pageEnd, setPageEnd] = useState(1)
  const [activePageId, setActivePageId] = useState('')
  const [cropRect, setCropRect] = useState<CropRect | null>(null)
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null)
  const [autoSliceHeight, setAutoSliceHeight] = useState(DEFAULT_AUTO_SLICE_HEIGHT)
  const [loading, setLoading] = useState(false)
  const [statusText, setStatusText] = useState('请选择 Markdown、文本或 PDF 文件')
  const cropImageRef = useRef<HTMLImageElement | null>(null)
  const pdfDocumentRef = useRef<PdfDocumentLike | null>(null)
  const pageUrlsRef = useRef<string[]>([])
  const itemUrlsRef = useRef<string[]>([])
  const orderCounterRef = useRef(0)

  const selectedItems = useMemo(
    () => items.filter((item) => item.selected),
    [items],
  )
  const selectedImageItems = selectedItems.filter((item) => item.images.length > 0)
  const activePage = useMemo(
    () => pdfPages.find((page) => page.id === activePageId) ?? pdfPages[0] ?? null,
    [activePageId, pdfPages],
  )
  const cropOverlayStyle = activePage && cropRect
    ? {
        left: `${(cropRect.x / activePage.width) * 100}%`,
        top: `${(cropRect.y / activePage.height) * 100}%`,
        width: `${(cropRect.width / activePage.width) * 100}%`,
        height: `${(cropRect.height / activePage.height) * 100}%`,
      }
    : null

  useEffect(
    () => () => {
      pageUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      itemUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      void pdfDocumentRef.current?.destroy?.()
    },
    [],
  )

  async function loadDocumentFile() {
    setLoading(true)
    try {
      const imported = await pickBinaryFileFromBrowser(DOCUMENT_IMPORT_ACCEPT)
      if (!imported) return
      resetImportState()
      setFileName(imported.fileName)
      setFileSize(imported.content.byteLength)
      if (/\.pdf$/i.test(imported.fileName) || imported.type === 'application/pdf') {
        await loadPdfFile(imported.fileName, imported.content)
        return
      }

      const content = new TextDecoder('utf-8').decode(imported.content)
      const sourceType = documentSourceType(imported.fileName)
      const nextOptions = { ...splitOptions, sourceType }
      setSplitOptions(nextOptions)
      setTextContent(content)
      replaceItems(textBlocksToItems(splitDocumentText(content, imported.fileName, nextOptions)))
      setStatusText(`已读取 ${imported.fileName}，可继续调整拆分规则`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function loadPdfFile(name: string, content: ArrayBuffer) {
    const pdf = await loadPdfDocument(content)
    pdfDocumentRef.current = pdf
    const pageTexts = await extractPdfText(pdf)
    const joinedText = pageTexts.join('\n\f\n')
    const textOptions: DocumentSplitOptions = {
      ...splitOptions,
      mode: 'page',
      sourceType: 'pdf-text',
    }
    const pageCount = pdf.numPages
    setPdfState({
      fileName: name,
      fileSize: content.byteLength,
      pageCount,
      textContent: joinedText,
    })
    setSplitOptions(textOptions)
    setTextContent(joinedText)
    setPageStart(1)
    setPageEnd(Math.min(PDF_INITIAL_RENDER_LIMIT, pageCount))

    const textBlocks = splitDocumentText(joinedText, name, textOptions)
    replaceItems(textBlocksToItems(textBlocks))
    const pages = await renderPdfPages(pdf, name, 1, Math.min(PDF_INITIAL_RENDER_LIMIT, pageCount))
    replacePdfPages(pages)
    setStatusText(
      textBlocks.length
        ? `已读取 PDF 文本 ${textBlocks.length} 块，并渲染前 ${pages.length} 页图片`
        : `PDF 未读取到可用文本，已渲染前 ${pages.length} 页图片，可直接切片`,
    )
  }

  function rebuildTextPreview() {
    if (!textContent.trim()) {
      setStatusText('当前没有可拆分的文本内容')
      return
    }
    const blocks = splitDocumentText(textContent, fileName || pdfState?.fileName || '导入文档', splitOptions)
    replaceItems(textBlocksToItems(blocks))
    setStatusText(`已按当前规则拆分为 ${blocks.length} 块`)
  }

  async function renderCurrentPdfRange() {
    const pdf = pdfDocumentRef.current
    const state = pdfState
    if (!pdf || !state) return
    const start = clampPage(pageStart, state.pageCount)
    const end = clampPage(pageEnd, state.pageCount)
    const from = Math.min(start, end)
    const to = Math.max(start, end)
    setLoading(true)
    try {
      resetPageUrls()
      setPdfPages([])
      const pages = await renderPdfPages(pdf, state.fileName, from, to)
      replacePdfPages(pages)
      setStatusText(`已渲染第 ${from}-${to} 页，共 ${pages.length} 页`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  function addRenderedPagesToPreview() {
    if (!pdfPages.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    const next = pdfPages.map((page) => pageToPreviewItem(page))
    setItems((current) => [...current, ...next])
    setStatusText(`已加入 ${next.length} 个整页图片素材`)
  }

  async function addCurrentCrop() {
    if (!activePage || !cropRect) {
      setStatusText('请先在页面上拖拽框选区域')
      return
    }
    if (cropRect.width < MIN_CROP_SIZE || cropRect.height < MIN_CROP_SIZE) {
      setStatusText('裁剪区域太小，请重新框选')
      return
    }
    setLoading(true)
    try {
      const item = await cropPageToPreviewItem(activePage, cropRect, `裁剪 ${items.length + 1}`)
      setItems((current) => [...current, item])
      setCropRect(null)
      setStatusText(`已加入第 ${activePage.pageNumber} 页裁剪块`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function autoSliceActivePage() {
    const targets = activePage ? [activePage] : pdfPages
    if (!targets.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    setLoading(true)
    try {
      const next: DocumentPreviewItem[] = []
      for (const page of targets) {
        next.push(...await slicePageByHeight(page, autoSliceHeight))
      }
      setItems((current) => [...current, ...next])
      setStatusText(`已按固定高度切出 ${next.length} 块`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function autoSliceRenderedPages() {
    if (!pdfPages.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    setLoading(true)
    try {
      const next: DocumentPreviewItem[] = []
      for (const page of pdfPages) {
        next.push(...await slicePageByHeight(page, autoSliceHeight))
      }
      setItems((current) => [...current, ...next])
      setStatusText(`已批量切出 ${next.length} 块`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  function mergeSelectedImages() {
    if (selectedImageItems.length < 2) {
      setStatusText('至少选择 2 个图片块才能合并')
      return
    }
    const mergedImages = selectedImageItems.flatMap((item) => item.images)
    const first = selectedImageItems[0]
    const previewUrl = previewUrlForFile(mergedImages[0])
    const mergedItem: DocumentPreviewItem = {
      id: randomId(),
      order: nextOrder(),
      kind: mergedImages.length > 1 ? 'gallery' : 'image',
      title: `${first.title} 等 ${selectedImageItems.length} 块`,
      text: '',
      images: mergedImages,
      selected: true,
      sourceLabel: selectedImageItems.map((item) => item.sourceLabel).join(' / '),
      pageNumber: first.pageNumber,
      previewUrl,
    }
    const selectedIds = new Set(selectedImageItems.map((item) => item.id))
    setItems((current) => [...current.filter((item) => !selectedIds.has(item.id)), mergedItem])
    setStatusText(`已合并 ${selectedImageItems.length} 个图片块`)
  }

  function shuffleItems(refresh = false) {
    if (items.length < 2) return
    const nextRound = refresh ? shuffleRound + 1 : shuffleRound
    const seed = shuffleSeed.trim() || randomId()
    const effectiveSeed = refresh ? `${seed}:${nextRound}` : seed
    setItems((current) => shuffleDocumentItems(current, effectiveSeed))
    setShuffleRound(nextRound)
    setStatusText(shuffleSeed.trim() ? `已按种子 ${effectiveSeed} 重排` : '已随机打乱预览顺序')
  }

  function restoreOriginalOrder() {
    setItems((current) => [...current].sort((left, right) => left.order - right.order))
    setStatusText('已恢复原始顺序')
  }

  function toggleItem(itemId: string) {
    setItems((current) =>
      current.map((item) =>
        item.id === itemId ? { ...item, selected: !item.selected } : item,
      ),
    )
  }

  function toggleAll(checked: boolean) {
    setItems((current) => current.map((item) => ({ ...item, selected: checked })))
  }

  function removeSelectedItems() {
    const selectedIds = new Set(selectedItems.map((item) => item.id))
    setItems((current) => current.filter((item) => !selectedIds.has(item.id)))
    setStatusText(`已删除 ${selectedIds.size} 个预览块`)
  }

  function removeItem(itemId: string) {
    setItems((current) => current.filter((item) => item.id !== itemId))
  }

  function moveItem(itemId: string, direction: -1 | 1) {
    setItems((current) => {
      const index = current.findIndex((item) => item.id === itemId)
      const target = index + direction
      if (index < 0 || target < 0 || target >= current.length) return current
      const next = [...current]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  function toggleExpanded(itemId: string) {
    setExpandedIds((current) => {
      const next = new Set(current)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  function selectedDrafts() {
    return selectedItems.map((item) => ({
      title: item.title,
      text: item.text,
      images: item.images,
    }))
  }

  async function addSelectedToDrafts() {
    const drafts = selectedDrafts()
    if (!drafts.length) {
      setStatusText('请先选择要加入的块')
      return
    }
    if (onAddDrafts(drafts)) closeDialog()
  }

  async function saveSelectedDirectly() {
    const drafts = selectedDrafts()
    if (!drafts.length) {
      setStatusText('请先选择要保存的块')
      return
    }
    const saved = await onSaveDrafts(drafts)
    if (saved) closeDialog()
  }

  function handleCropPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!activePage || !cropImageRef.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = imagePoint(event, cropImageRef.current, activePage)
    setDragStart(point)
    setCropRect({ x: point.x, y: point.y, width: 1, height: 1 })
  }

  function handleCropPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!activePage || !dragStart || !cropImageRef.current) return
    const point = imagePoint(event, cropImageRef.current, activePage)
    setCropRect(normalizeCropRect(dragStart, point, activePage))
  }

  function handleCropPointerUp() {
    setDragStart(null)
  }

  function closeDialog() {
    resetImportState()
    onClose()
  }

  function resetImportState() {
    resetTrackedUrls()
    void pdfDocumentRef.current?.destroy?.()
    pdfDocumentRef.current = null
    orderCounterRef.current = 0
    setFileName('')
    setFileSize(0)
    setTextContent('')
    setItems([])
    setExpandedIds(new Set())
    setShuffleSeed('')
    setShuffleRound(0)
    setPdfState(null)
    setPdfPages([])
    setPageStart(1)
    setPageEnd(1)
    setActivePageId('')
    setCropRect(null)
    setDragStart(null)
    setStatusText('请选择 Markdown、文本或 PDF 文件')
  }

  function replaceItems(nextItems: DocumentPreviewItem[]) {
    setItems(nextItems)
    setExpandedIds(new Set())
  }

  function replacePdfPages(nextPages: PdfPageImage[]) {
    setPdfPages(nextPages)
    setActivePageId(nextPages[0]?.id ?? '')
    setCropRect(null)
  }

  function textBlocksToItems(blocks: DocumentTextBlock[]) {
    orderCounterRef.current = 0
    return blocks.map((block) => ({
      id: block.id,
      order: nextOrder(),
      kind: 'text' as const,
      title: block.title,
      text: block.text,
      images: [],
      selected: true,
      sourceLabel: block.sourceLabel,
      pageNumber: block.pageNumber,
    }))
  }

  function pageToPreviewItem(page: PdfPageImage): DocumentPreviewItem {
    return {
      id: randomId(),
      order: nextOrder(),
      kind: 'image',
      title: `${pdfState?.fileName ?? fileName} 第 ${page.pageNumber} 页`,
      text: '',
      images: [page.file],
      selected: true,
      sourceLabel: `${pdfState?.fileName ?? fileName} · 第 ${page.pageNumber} 页`,
      pageNumber: page.pageNumber,
      previewUrl: previewUrlForFile(page.file),
    }
  }

  async function cropPageToPreviewItem(page: PdfPageImage, rect: CropRect, suffix: string) {
    const file = await cropImageFile(
      page.previewUrl,
      rect,
      `${safeBaseName(pdfState?.fileName ?? fileName)}-p${padNumber(page.pageNumber)}-${safeFileName(suffix)}.webp`,
    )
    return {
      id: randomId(),
      order: nextOrder(),
      kind: 'image' as const,
      title: `${pdfState?.fileName ?? fileName} 第 ${page.pageNumber} 页 ${suffix}`,
      text: '',
      images: [file],
      selected: true,
      sourceLabel: `${pdfState?.fileName ?? fileName} · 第 ${page.pageNumber} 页`,
      pageNumber: page.pageNumber,
      previewUrl: previewUrlForFile(file),
    }
  }

  async function slicePageByHeight(page: PdfPageImage, heightValue: number) {
    const sliceHeight = Math.max(MIN_CROP_SIZE, Math.round(heightValue || DEFAULT_AUTO_SLICE_HEIGHT))
    const next: DocumentPreviewItem[] = []
    let sliceIndex = 1
    for (let y = 0; y < page.height; y += sliceHeight) {
      const height = Math.min(sliceHeight, page.height - y)
      if (height < MIN_CROP_SIZE) continue
      next.push(await cropPageToPreviewItem(
        page,
        { x: 0, y, width: page.width, height },
        `切片 ${sliceIndex}`,
      ))
      sliceIndex += 1
    }
    return next
  }

  function previewUrlForFile(file: File) {
    const url = URL.createObjectURL(file)
    itemUrlsRef.current.push(url)
    return url
  }

  function trackPageUrl(url: string) {
    pageUrlsRef.current.push(url)
    return url
  }

  function resetTrackedUrls() {
    resetPageUrls()
    resetItemUrls()
  }

  function resetPageUrls() {
    pageUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    pageUrlsRef.current = []
  }

  function resetItemUrls() {
    itemUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    itemUrlsRef.current = []
  }

  function nextOrder() {
    const order = orderCounterRef.current
    orderCounterRef.current += 1
    return order
  }

  return (
    <section className="document-import-overlay" role="dialog" aria-modal="true" aria-label="文档导入拆分">
      <div className="document-import-dialog">
        <header className="document-import-header">
          <div>
            <span className="eyebrow">文档导入拆分</span>
            <strong>{fileName || 'Markdown / PDF 拆分成素材'}</strong>
            <p>
              {groupName ? `当前素材库：${groupName}` : '请先选择素材库'}
              {fileSize ? ` · ${formatFileSize(fileSize)}` : ''}
            </p>
          </div>
          <button className="icon-button" title="关闭" onClick={closeDialog} disabled={loading}>
            <X size={20} />
          </button>
        </header>

        <div className="document-import-toolbar">
          <button className="text-button primary" onClick={loadDocumentFile} disabled={disabled || loading}>
            <Upload size={17} />
            <span>选择文档</span>
          </button>
          <button className="text-button" onClick={rebuildTextPreview} disabled={disabled || loading || !textContent.trim()}>
            <ListPlus size={17} />
            <span>重新拆分</span>
          </button>
          <label>
            <span>拆分方式</span>
            <select
              value={splitOptions.mode}
              onChange={(event) =>
                setSplitOptions((current) => ({
                  ...current,
                  mode: event.target.value as DocumentSplitMode,
                }))
              }
              disabled={loading}
            >
              <option value="auto">自动</option>
              <option value="heading">Markdown 标题</option>
              <option value="blank">空行段落</option>
              <option value="separator">自定义分隔符</option>
              <option value="page">PDF 页</option>
              <option value="fixed">整段按长度</option>
            </select>
          </label>
          <label>
            <span>分隔符</span>
            <input
              value={splitOptions.separator}
              onChange={(event) =>
                setSplitOptions((current) => ({ ...current, separator: event.target.value }))
              }
              disabled={loading}
            />
          </label>
          <label>
            <span>最小字数</span>
            <input
              type="number"
              min={0}
              value={splitOptions.minChars}
              onChange={(event) =>
                setSplitOptions((current) => ({ ...current, minChars: Number(event.target.value) }))
              }
              disabled={loading}
            />
          </label>
          <label>
            <span>最大字数</span>
            <input
              type="number"
              min={80}
              value={splitOptions.maxChars}
              onChange={(event) =>
                setSplitOptions((current) => ({ ...current, maxChars: Number(event.target.value) }))
              }
              disabled={loading}
            />
          </label>
        </div>

        <div className="document-import-body">
          <aside className="document-import-preview">
            <div className="document-import-section-head">
              <div>
                <strong>拆分预览</strong>
                <small>
                  {items.length} 块 · 已选 {selectedItems.length} 块
                </small>
              </div>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={items.length > 0 && selectedItems.length === items.length}
                  onChange={(event) => toggleAll(event.target.checked)}
                />
                <span>全选</span>
              </label>
            </div>

            <div className="document-random-row">
              <input
                value={shuffleSeed}
                onChange={(event) => setShuffleSeed(event.target.value)}
                placeholder="固定随机种子，可留空"
                disabled={loading}
              />
              <button className="icon-button" title="一键打乱" onClick={() => shuffleItems(false)} disabled={loading || items.length < 2}>
                <Shuffle size={17} />
              </button>
              <button className="icon-button" title="刷新重排" onClick={() => shuffleItems(true)} disabled={loading || items.length < 2}>
                <RefreshCw size={17} />
              </button>
              <button className="text-button" onClick={restoreOriginalOrder} disabled={loading || items.length < 2}>
                <span>原顺序</span>
              </button>
            </div>

            <div className="document-preview-list">
              {items.length ? items.map((item, index) => {
                const expanded = expandedIds.has(item.id)
                return (
                  <article className={item.selected ? 'document-preview-item selected' : 'document-preview-item'} key={item.id}>
                    <label className="document-preview-check">
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={() => toggleItem(item.id)}
                      />
                      <span>{index + 1}</span>
                    </label>
                    {item.previewUrl ? (
                      <img src={item.previewUrl} alt={item.title} />
                    ) : (
                      <FileText size={18} />
                    )}
                    <div className="document-preview-main">
                      <button type="button" onClick={() => toggleExpanded(item.id)}>
                        {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        <strong>{item.title}</strong>
                      </button>
                      <small>
                        {item.kind === 'text' ? formatTextStats(item.text) : `${item.images.length} 张图片`}
                        {item.pageNumber ? ` · 第 ${item.pageNumber} 页` : ''}
                      </small>
                    </div>
                    <div className="document-preview-actions">
                      <button className="icon-button compact" title="上移" onClick={() => moveItem(item.id, -1)} disabled={index === 0}>
                        <ArrowUp size={14} />
                      </button>
                      <button className="icon-button compact" title="下移" onClick={() => moveItem(item.id, 1)} disabled={index === items.length - 1}>
                        <ArrowDown size={14} />
                      </button>
                      <button className="icon-button compact danger" title="删除" onClick={() => removeItem(item.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                    {expanded ? (
                      <div className="document-preview-detail">
                        {item.text ? <pre>{item.text}</pre> : null}
                        {item.images.length ? <span>{item.sourceLabel}</span> : null}
                      </div>
                    ) : null}
                  </article>
                )
              }) : (
                <div className="empty-state">导入文档后会在这里预览拆分结果</div>
              )}
            </div>
          </aside>

          <section className="document-pdf-workbench">
            <div className="document-import-section-head">
              <div>
                <strong>PDF 图片切片</strong>
                <small>{pdfState ? `${pdfState.pageCount} 页` : '导入 PDF 后可用'}</small>
              </div>
              <button className="text-button" onClick={addRenderedPagesToPreview} disabled={loading || !pdfPages.length}>
                <ImagePlus size={17} />
                <span>整页加入</span>
              </button>
            </div>

            <div className="pdf-range-row">
              <label>
                <span>起始页</span>
                <input
                  type="number"
                  min={1}
                  max={pdfState?.pageCount ?? 1}
                  value={pageStart}
                  onChange={(event) => setPageStart(Number(event.target.value))}
                  disabled={!pdfState || loading}
                />
              </label>
              <label>
                <span>结束页</span>
                <input
                  type="number"
                  min={1}
                  max={pdfState?.pageCount ?? 1}
                  value={pageEnd}
                  onChange={(event) => setPageEnd(Number(event.target.value))}
                  disabled={!pdfState || loading}
                />
              </label>
              <button className="text-button" onClick={renderCurrentPdfRange} disabled={!pdfState || loading}>
                <RefreshCw size={17} />
                <span>渲染页码</span>
              </button>
            </div>

            {pdfPages.length ? (
              <>
                <div className="pdf-page-strip">
                  {pdfPages.map((page) => (
                    <button
                      className={page.id === activePage?.id ? 'active' : ''}
                      key={page.id}
                      onClick={() => {
                        setActivePageId(page.id)
                        setCropRect(null)
                      }}
                      type="button"
                    >
                      <img src={page.previewUrl} alt={`第 ${page.pageNumber} 页`} />
                      <span>{page.pageNumber}</span>
                    </button>
                  ))}
                </div>

                <div className="pdf-crop-stage">
                  {activePage ? (
                    <div
                      className="pdf-crop-frame"
                      onPointerDown={handleCropPointerDown}
                      onPointerMove={handleCropPointerMove}
                      onPointerUp={handleCropPointerUp}
                      onPointerCancel={handleCropPointerUp}
                    >
                      <img ref={cropImageRef} src={activePage.previewUrl} alt={`第 ${activePage.pageNumber} 页`} draggable={false} />
                      {cropOverlayStyle ? <span className="pdf-crop-rect" style={cropOverlayStyle} /> : null}
                    </div>
                  ) : null}
                </div>

                <div className="pdf-slice-actions">
                  <button className="text-button" onClick={addCurrentCrop} disabled={loading || !cropRect}>
                    <Check size={17} />
                    <span>加入裁剪</span>
                  </button>
                  <label>
                    <span>切片高度</span>
                    <input
                      type="number"
                      min={MIN_CROP_SIZE}
                      value={autoSliceHeight}
                      onChange={(event) => setAutoSliceHeight(Number(event.target.value))}
                      disabled={loading}
                    />
                  </label>
                  <button className="text-button" onClick={autoSliceActivePage} disabled={loading || !activePage}>
                    <ListPlus size={17} />
                    <span>切当前页</span>
                  </button>
                  <button className="text-button" onClick={autoSliceRenderedPages} disabled={loading || !pdfPages.length}>
                    <ListPlus size={17} />
                    <span>切已渲染页</span>
                  </button>
                  <button className="text-button" onClick={mergeSelectedImages} disabled={loading || selectedImageItems.length < 2}>
                    <ImagePlus size={17} />
                    <span>合并选中</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="document-pdf-empty">
                <ImagePlus size={30} />
                <span>导入 PDF 后可渲染页面、整页加入、框选裁剪或按固定高度自动切片。</span>
              </div>
            )}
          </section>
        </div>

        <footer className="document-import-footer">
          <span>{loading ? '正在处理文档...' : statusText}</span>
          <div className="button-row">
            <button className="text-button danger-text" onClick={removeSelectedItems} disabled={loading || !selectedItems.length}>
              <Trash2 size={17} />
              <span>删除选中</span>
            </button>
            <button className="text-button" onClick={addSelectedToDrafts} disabled={disabled || loading || !selectedItems.length}>
              <ListPlus size={17} />
              <span>加入待保存</span>
            </button>
            <button className="text-button primary" onClick={saveSelectedDirectly} disabled={disabled || loading || !selectedItems.length}>
              <Save size={17} />
              <span>直接保存</span>
            </button>
          </div>
        </footer>
      </div>
    </section>
  )

  async function renderPdfPages(
    pdf: PdfDocumentLike,
    name: string,
    fromPage: number,
    toPage: number,
  ) {
    const pages: PdfPageImage[] = []
    for (let pageNumber = fromPage; pageNumber <= toPage; pageNumber += 1) {
      const page = await renderPdfPageImage(pdf, name, pageNumber)
      pages.push(page)
    }
    return pages
  }

  async function renderPdfPageImage(pdf: PdfDocumentLike, name: string, pageNumber: number) {
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: PDF_RENDER_SCALE })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建 PDF 渲染画布')
    await page.render({ canvas, canvasContext: context, viewport }).promise
    const blob = await canvasToImageBlob(canvas)
    const file = new File([blob], withImageExtension(`${safeBaseName(name)}-p${padNumber(pageNumber)}`, blob.type), {
      type: blob.type,
    })
    return {
      id: `pdf-page-${pageNumber}-${randomId()}`,
      file,
      pageNumber,
      previewUrl: trackPageUrl(URL.createObjectURL(file)),
      width: canvas.width,
      height: canvas.height,
    }
  }
}

async function loadPdfDocument(content: ArrayBuffer) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.mjs',
    import.meta.url,
  ).toString()
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(content.slice(0)) })
  return loadingTask.promise as unknown as Promise<PdfDocumentLike>
}

async function extractPdfText(pdf: PdfDocumentLike) {
  const pages: string[] = []
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    const text = content.items
      .map(pdfTextItemValue)
      .join(' ')
      .replace(/\s+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
    pages.push(text)
  }
  return pages
}

function pdfTextItemValue(item: unknown) {
  if (!item || typeof item !== 'object' || !('str' in item)) return ''
  const value = (item as { str?: unknown }).str
  return typeof value === 'string' ? value : ''
}

function imagePoint(
  event: ReactPointerEvent<HTMLDivElement>,
  image: HTMLImageElement,
  page: PdfPageImage,
) {
  const bounds = image.getBoundingClientRect()
  const x = ((event.clientX - bounds.left) / bounds.width) * page.width
  const y = ((event.clientY - bounds.top) / bounds.height) * page.height
  return {
    x: clampNumber(x, 0, page.width),
    y: clampNumber(y, 0, page.height),
  }
}

function normalizeCropRect(
  start: { x: number; y: number },
  end: { x: number; y: number },
  page: PdfPageImage,
): CropRect {
  const x = clampNumber(Math.min(start.x, end.x), 0, page.width)
  const y = clampNumber(Math.min(start.y, end.y), 0, page.height)
  const right = clampNumber(Math.max(start.x, end.x), 0, page.width)
  const bottom = clampNumber(Math.max(start.y, end.y), 0, page.height)
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(1, Math.round(right - x)),
    height: Math.max(1, Math.round(bottom - y)),
  }
}

async function cropImageFile(sourceUrl: string, rect: CropRect, fileName: string) {
  const image = await loadImage(sourceUrl)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(rect.width))
  canvas.height = Math.max(1, Math.round(rect.height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建裁剪画布')
  context.drawImage(
    image,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  const blob = await canvasToImageBlob(canvas)
  return new File([blob], withImageExtension(fileName, blob.type), { type: blob.type })
}

function loadImage(sourceUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('无法读取裁剪图片'))
    image.src = sourceUrl
  })
}

function canvasToImageBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob)
          return
        }
        canvas.toBlob(
          (fallback) => {
            if (fallback) resolve(fallback)
            else reject(new Error('无法生成图片切片'))
          },
          'image/png',
        )
      },
      'image/webp',
      0.9,
    )
  })
}

function clampPage(value: number, pageCount: number) {
  return Math.min(pageCount, Math.max(1, Math.round(value || 1)))
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function formatTextStats(text: string) {
  const normalized = text.replace(/\r\n|\r/g, '\n').trim()
  const lineCount = normalized ? normalized.split('\n').length : 0
  return `${lineCount} 行 / ${normalized.length} 字符`
}

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function safeBaseName(fileName: string) {
  return safeFileName((fileName || 'document').replace(/\.[^.]+$/, ''))
}

function safeFileName(value: string) {
  return value
    .trim()
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'slice'
}

function withImageExtension(fileName: string, mimeType: string) {
  const extension = mimeType === 'image/png' ? '.png' : mimeType === 'image/jpeg' ? '.jpg' : '.webp'
  return `${fileName.replace(/\.[^.]+$/, '')}${extension}`
}

function padNumber(value: number) {
  return String(value).padStart(3, '0')
}

function randomId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
