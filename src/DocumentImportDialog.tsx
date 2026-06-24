import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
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
  type DocumentSaveResult,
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
  onSaveDrafts: (drafts: DocumentImportDraft[]) => Promise<DocumentSaveResult>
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

type ImportReport = {
  id: string
  fileName: string
  fileSize: number
  targetGroup: string
  totalCount: number
  savedCount: number
  failedCount: number
  cancelled: boolean
  failedMessage?: string
  createdAt: string
}

type PreviewFilter = 'all' | 'selected' | 'unselected' | 'text' | 'image' | 'duplicate' | 'warning'
type ImageOutputFormat = 'image/webp' | 'image/jpeg' | 'image/png'

type DocumentImportPreset = {
  id: string
  name: string
  splitOptions: DocumentSplitOptions
  renderScale: number
  imageOutputFormat: ImageOutputFormat
  imageQuality: number
  autoSliceHeight: number
  skipBlankSlices: boolean
  trimBlankMargins: boolean
  titleTemplate: string
  version: number
}

const PDF_RENDER_SCALE = 1.55
const PDF_INITIAL_RENDER_LIMIT = 6
const DEFAULT_AUTO_SLICE_HEIGHT = 720
const MIN_CROP_SIZE = 24
const IMPORT_REPORTS_KEY = 'random-token-studio-import-reports'
const IMPORT_PRESETS_KEY = 'random-token-studio-document-import-presets'
const MAX_DOCUMENT_IMPORT_ITEMS = 2500
const MAX_RENDER_PAGES_DESKTOP = 12
const MAX_RENDER_PAGES_MOBILE = 4
const MAX_PREVIEW_IMAGE_BYTES = 520 * 1024 * 1024
const MAX_DIRECT_SAVE_IMAGE_BYTES = 380 * 1024 * 1024
const VIRTUAL_PREVIEW_THRESHOLD = 350
const VIRTUAL_PREVIEW_ROW_HEIGHT = 74
const VIRTUAL_PREVIEW_OVERSCAN = 8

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
  const [previewSearch, setPreviewSearch] = useState('')
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all')
  const [renderScale, setRenderScale] = useState(PDF_RENDER_SCALE)
  const [imageOutputFormat, setImageOutputFormat] = useState<ImageOutputFormat>('image/webp')
  const [imageQuality, setImageQuality] = useState(0.9)
  const [skipBlankSlices, setSkipBlankSlices] = useState(true)
  const [trimBlankMargins, setTrimBlankMargins] = useState(true)
  const [titleTemplate, setTitleTemplate] = useState('{文件名}-第{页码}页-{类型}{序号}')
  const [presetName, setPresetName] = useState('')
  const [selectedPreset, setSelectedPreset] = useState('')
  const [importPresets, setImportPresets] = useState<DocumentImportPreset[]>(() => readImportPresets())
  const [lastReport, setLastReport] = useState<ImportReport | null>(null)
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
  const duplicateKeys = useMemo(() => duplicatePreviewKeys(items), [items])
  const importEstimate = useMemo(() => estimateImportItems(selectedItems), [selectedItems])
  const filteredItems = useMemo(
    () => items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => matchesPreviewFilter(item, previewFilter, previewSearch, duplicateKeys)),
    [duplicateKeys, items, previewFilter, previewSearch],
  )
  const virtualPreview = useVirtualPreviewWindow(filteredItems.length)
  const visibleFilteredItems = filteredItems.slice(virtualPreview.start, virtualPreview.end)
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
  const pdfRenderLimit = isSmallScreen() ? MAX_RENDER_PAGES_MOBILE : MAX_RENDER_PAGES_DESKTOP
  const estimatedRenderedSlices = pdfPages.reduce(
    (sum, page) => sum + Math.ceil(page.height / Math.max(MIN_CROP_SIZE, autoSliceHeight || DEFAULT_AUTO_SLICE_HEIGHT)),
    0,
  )
  const storedPresetCount = importPresets.length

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
    const initialLimit = Math.min(PDF_INITIAL_RENDER_LIMIT, pdfRenderLimit, pageCount)
    setPageEnd(initialLimit)

    const textBlocks = splitDocumentText(joinedText, name, textOptions)
    replaceItems(textBlocksToItems(textBlocks))
    const pages = await renderPdfPages(pdf, name, 1, initialLimit)
    replacePdfPages(pages)
    setStatusText(
      textBlocks.length
        ? `已读取 PDF 文本 ${textBlocks.length} 块，并渲染前 ${pages.length} 页图片${pageCount > initialLimit ? '，大文件建议分批渲染' : ''}`
        : `PDF 未读取到可用文本，已渲染前 ${pages.length} 页图片，可直接切片${pageCount > initialLimit ? '，大文件建议分批渲染' : ''}`,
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
    const requestedTo = Math.max(start, end)
    const to = Math.min(requestedTo, from + pdfRenderLimit - 1)
    if (requestedTo > to) {
      setStatusText(`一次最多渲染 ${pdfRenderLimit} 页，已自动截取第 ${from}-${to} 页；请分批处理后续页面`)
    }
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
    appendPreviewItems(next, `已加入 ${next.length} 个整页图片素材`)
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
      appendPreviewItems([item], `已加入第 ${activePage.pageNumber} 页裁剪块`)
      setCropRect(null)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function applyCurrentCropToRenderedPages() {
    if (!activePage || !cropRect) {
      setStatusText('请先框选一个裁剪区域')
      return
    }
    if (!pdfPages.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    setLoading(true)
    try {
      const next: DocumentPreviewItem[] = []
      for (const page of pdfPages) {
        const rect = scaleCropRect(cropRect, activePage, page)
        next.push(await cropPageToPreviewItem(page, rect, `裁剪 ${next.length + 1}`))
      }
      appendPreviewItems(next, `已按当前裁剪区域应用到 ${next.length} 页`)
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
      appendPreviewItems(next, `已按固定高度切出 ${next.length} 块`)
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
      appendPreviewItems(next, `已批量切出 ${next.length} 块`)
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

  function toggleFiltered(checked: boolean) {
    const visibleIds = new Set(filteredItems.map(({ item }) => item.id))
    setItems((current) => current.map((item) => (
      visibleIds.has(item.id) ? { ...item, selected: checked } : item
    )))
  }

  function removeSelectedItems() {
    const selectedIds = new Set(selectedItems.map((item) => item.id))
    revokePreviewItems(selectedItems)
    setItems((current) => current.filter((item) => !selectedIds.has(item.id)))
    setStatusText(`已删除 ${selectedIds.size} 个预览块`)
  }

  function removeItem(itemId: string) {
    const removed = items.find((item) => item.id === itemId)
    if (removed) revokePreviewItems([removed])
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
      title: withSourceTags(item.title, sourceTags(item)),
      text: item.text,
      images: item.images,
      sourceLabel: item.sourceLabel,
      pageNumber: item.pageNumber,
      tags: sourceTags(item),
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
    if (importEstimate.imageBytes > MAX_DIRECT_SAVE_IMAGE_BYTES) {
      setStatusText(`直接保存图片超过 ${formatFileSize(MAX_DIRECT_SAVE_IMAGE_BYTES)}，请分批保存`)
      return
    }
    const result = await onSaveDrafts(drafts)
    if (!result) {
      setStatusText('保存未完成，请先确认目标素材库可用')
      return
    }
    const report = {
      id: randomId(),
      fileName: fileName || pdfState?.fileName || '导入文档',
      fileSize: fileSize || pdfState?.fileSize || 0,
      targetGroup: groupName ?? '',
      totalCount: drafts.length,
      savedCount: result.savedCount,
      failedCount: Math.max(0, drafts.length - result.savedCount),
      cancelled: Boolean(result.cancelled),
      failedMessage: result.failedMessage,
      createdAt: new Date().toISOString(),
    }
    writeImportReport(report)
    setLastReport(report)
    if (result.savedCount > 0) {
      const savedItems = selectedItems.slice(0, result.savedCount)
      const savedIds = new Set(savedItems.map((item) => item.id))
      revokePreviewItems(savedItems)
      setItems((current) => current.filter((item) => !savedIds.has(item.id)))
    }
    if (result.ok) {
      setStatusText(`已保存 ${result.savedCount} 条，并记录导入报告`)
      return
    }
    setStatusText(result.cancelled
      ? `已取消，已保存 ${result.savedCount} 条，剩余内容保留在预览中`
      : `保存中断，已保存 ${result.savedCount} 条，剩余内容保留在预览中`)
  }

  function saveCurrentPreset() {
    const name = presetName.trim() || selectedPresetName(importPresets, selectedPreset) || '文档拆分预设'
    const preset: DocumentImportPreset = {
      id: selectedPreset || randomId(),
      name: name.slice(0, 40),
      splitOptions,
      renderScale,
      imageOutputFormat,
      imageQuality,
      autoSliceHeight,
      skipBlankSlices,
      trimBlankMargins,
      titleTemplate,
      version: 1,
    }
    const next = [preset, ...importPresets.filter((entry) => entry.id !== preset.id)].slice(0, 20)
    setImportPresets(next)
    writeImportPresets(next)
    setSelectedPreset(preset.id)
    setPresetName(preset.name)
    setStatusText(`已保存预设：${preset.name}`)
  }

  function applyImportPreset(presetId: string) {
    const preset = importPresets.find((entry) => entry.id === presetId)
    if (!preset) return
    setSplitOptions(preset.splitOptions)
    setRenderScale(preset.renderScale)
    setImageOutputFormat(preset.imageOutputFormat)
    setImageQuality(preset.imageQuality)
    setAutoSliceHeight(preset.autoSliceHeight)
    setSkipBlankSlices(preset.skipBlankSlices)
    setTrimBlankMargins(preset.trimBlankMargins)
    setTitleTemplate(preset.titleTemplate)
    setPresetName(preset.name)
    setStatusText(`已套用预设：${preset.name}`)
  }

  function exportLastReport() {
    if (!lastReport) return
    downloadJson(
      lastReport,
      `${safeBaseName(lastReport.fileName)}-import-report-${lastReport.createdAt.slice(0, 10)}.json`,
    )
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
    resetItemUrls()
    setItems(nextItems)
    setExpandedIds(new Set())
  }

  function appendPreviewItems(nextItems: DocumentPreviewItem[], message: string) {
    if (!nextItems.length) {
      setStatusText('没有可加入的切片')
      return
    }
    const nextBytes = nextItems.reduce((sum, item) => sum + item.images.reduce((total, file) => total + file.size, 0), 0)
    const currentBytes = estimateImportItems(items).imageBytes
    if (items.length + nextItems.length > MAX_DOCUMENT_IMPORT_ITEMS) {
      revokePreviewItems(nextItems)
      setStatusText(`预览最多保留 ${MAX_DOCUMENT_IMPORT_ITEMS} 块，请先保存或删除部分内容后继续`)
      return
    }
    if (currentBytes + nextBytes > MAX_PREVIEW_IMAGE_BYTES) {
      revokePreviewItems(nextItems)
      setStatusText(`预览图片预计超过 ${formatFileSize(MAX_PREVIEW_IMAGE_BYTES)}，请先分批保存后继续切片`)
      return
    }
    setItems((current) => [...current, ...nextItems])
    setStatusText(message)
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
      title: renderImportTitle(titleTemplate, pdfState?.fileName ?? fileName, page.pageNumber, '整页', page.pageNumber),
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
      imageOutputFormat,
      imageQuality,
    )
    return {
      id: randomId(),
      order: nextOrder(),
      kind: 'image' as const,
      title: renderImportTitle(titleTemplate, pdfState?.fileName ?? fileName, page.pageNumber, suffix, nextOrderPreviewNumber(items.length)),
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
      const rect = trimBlankMargins
        ? await trimImageRect(page.previewUrl, { x: 0, y, width: page.width, height })
        : { x: 0, y, width: page.width, height }
      if (skipBlankSlices && await isBlankImageRect(page.previewUrl, rect)) continue
      next.push(await cropPageToPreviewItem(
        page,
        rect,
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

  function revokePreviewItems(targetItems: DocumentPreviewItem[]) {
    const urls = new Set(targetItems.map((item) => item.previewUrl).filter(Boolean) as string[])
    urls.forEach((url) => URL.revokeObjectURL(url))
    itemUrlsRef.current = itemUrlsRef.current.filter((url) => !urls.has(url))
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
	                  {items.length} 块 · 已选 {selectedItems.length} 块 · 预计 {formatFileSize(importEstimate.imageBytes)} · 预设 {storedPresetCount} 个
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
	                value={previewSearch}
	                onChange={(event) => setPreviewSearch(event.target.value)}
	                placeholder="搜索标题、正文或来源"
	                disabled={loading}
	              />
	              <select
	                value={previewFilter}
	                onChange={(event) => setPreviewFilter(event.target.value as PreviewFilter)}
	                disabled={loading}
	              >
	                <option value="all">全部</option>
	                <option value="selected">已选</option>
	                <option value="unselected">未选</option>
	                <option value="text">文本</option>
	                <option value="image">图片</option>
	                <option value="duplicate">重复</option>
	                <option value="warning">需检查</option>
	              </select>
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
              <button
                className="text-button"
                onClick={() => toggleFiltered(!filteredItems.every(({ item }) => item.selected))}
                disabled={loading || !filteredItems.length}
              >
                <span>筛选全选</span>
              </button>
	              <button className="text-button" onClick={restoreOriginalOrder} disabled={loading || items.length < 2}>
	                <span>原顺序</span>
	              </button>
            </div>

            <div className="document-import-estimate">
              <span>待保存 {selectedItems.length} 条</span>
              <span>文本 {importEstimate.textCount} 条</span>
              <span>图片 {importEstimate.imageCount} 张 / {formatFileSize(importEstimate.imageBytes)}</span>
              <span>预计请求 {formatFileSize(importEstimate.estimatedRequestBytes)} / {importEstimate.estimatedBatches} 批</span>
              {importEstimate.imageBytes > MAX_DIRECT_SAVE_IMAGE_BYTES ? <b>建议分批直接保存</b> : null}
            </div>

	            <div
                className={virtualPreview.enabled ? 'document-preview-list virtualized' : 'document-preview-list'}
                ref={virtualPreview.containerRef}
              >
	              {virtualPreview.before ? <div className="document-virtual-spacer" style={{ height: virtualPreview.before }} /> : null}
	              {filteredItems.length ? visibleFilteredItems.map(({ item, index }) => {
	                const expanded = expandedIds.has(item.id)
                  const duplicate = duplicateKeys.has(previewDuplicateKey(item))
                  const warning = item.images.some((file) => file.size > 2 * 1024 * 1024) || item.text.length > 4000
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
	                      <img src={item.previewUrl} alt={item.title} loading="lazy" />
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
                        {duplicate ? ' · 疑似重复' : ''}
                        {warning ? ' · 需检查' : ''}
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
	              {virtualPreview.after ? <div className="document-virtual-spacer" style={{ height: virtualPreview.after }} /> : null}
	            </div>
          </aside>

          <section className="document-pdf-workbench">
            <div className="document-import-section-head">
              <div>
                <strong>PDF 图片切片</strong>
	                <small>{pdfState ? `${pdfState.pageCount} 页 · 预计切片 ${estimatedRenderedSlices}` : '导入 PDF 后可用'}</small>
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

            <div className="pdf-slice-actions">
              <label>
                <span>渲染倍率</span>
                <input
                  type="number"
                  min={0.8}
                  max={3}
                  step={0.05}
                  value={renderScale}
                  onChange={(event) => setRenderScale(Number(event.target.value))}
                  disabled={loading}
                />
              </label>
              <label>
                <span>图片格式</span>
                <select
                  value={imageOutputFormat}
                  onChange={(event) => setImageOutputFormat(event.target.value as ImageOutputFormat)}
                  disabled={loading}
                >
                  <option value="image/webp">WebP</option>
                  <option value="image/jpeg">JPEG</option>
                  <option value="image/png">PNG</option>
                </select>
              </label>
              <label>
                <span>图片质量</span>
                <input
                  type="number"
                  min={0.5}
                  max={1}
                  step={0.05}
                  value={imageQuality}
                  onChange={(event) => setImageQuality(Number(event.target.value))}
                  disabled={loading}
                />
              </label>
              <label>
                <span>标题模板</span>
                <input
                  value={titleTemplate}
                  onChange={(event) => setTitleTemplate(event.target.value)}
                  disabled={loading}
                />
              </label>
              <label>
                <span>预设名</span>
                <input
                  value={presetName}
                  onChange={(event) => setPresetName(event.target.value)}
                  placeholder="保存导入参数"
                  disabled={loading}
                />
              </label>
              <label>
                <span>当前预设</span>
	                <select
	                  value={selectedPreset}
	                  onChange={(event) => {
                      setSelectedPreset(event.target.value)
                      applyImportPreset(event.target.value)
                    }}
	                  disabled={loading}
	                >
	                  <option value="">未选择</option>
                    {importPresets.map((preset) => (
                      <option key={preset.id} value={preset.id}>{preset.name}</option>
                    ))}
	                </select>
	              </label>
              <button className="text-button" onClick={saveCurrentPreset} disabled={loading}>
                <Save size={17} />
                <span>保存预设</span>
              </button>
	              <label className="toggle">
                <input
                  type="checkbox"
                  checked={skipBlankSlices}
                  onChange={(event) => setSkipBlankSlices(event.target.checked)}
                  disabled={loading}
                />
                <span>跳过空白</span>
              </label>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={trimBlankMargins}
                  onChange={(event) => setTrimBlankMargins(event.target.checked)}
                  disabled={loading}
                />
                <span>裁掉空边</span>
              </label>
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
	                      <img src={page.previewUrl} alt={`第 ${page.pageNumber} 页`} loading="lazy" />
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
                  <button className="text-button" onClick={applyCurrentCropToRenderedPages} disabled={loading || !cropRect || !pdfPages.length}>
                    <ImagePlus size={17} />
                    <span>套用裁剪</span>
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
          <span>
            {loading ? '正在处理文档...' : statusText}
            {lastReport ? ` · 最近保存 ${lastReport.savedCount}/${lastReport.totalCount}` : ''}
          </span>
          <div className="button-row">
	            <button className="text-button danger-text" onClick={removeSelectedItems} disabled={loading || !selectedItems.length}>
	              <Trash2 size={17} />
	              <span>删除选中</span>
	            </button>
            {lastReport ? (
              <button className="text-button" onClick={exportLastReport} disabled={loading}>
                <Download size={17} />
                <span>导出报告</span>
              </button>
            ) : null}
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
    const viewport = page.getViewport({ scale: renderScale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建 PDF 渲染画布')
    await page.render({ canvas, canvasContext: context, viewport }).promise
    const blob = await canvasToImageBlob(canvas, imageOutputFormat, imageQuality)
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

function scaleCropRect(rect: CropRect, sourcePage: PdfPageImage, targetPage: PdfPageImage): CropRect {
  const scaleX = targetPage.width / Math.max(1, sourcePage.width)
  const scaleY = targetPage.height / Math.max(1, sourcePage.height)
  return {
    x: clampNumber(Math.round(rect.x * scaleX), 0, targetPage.width),
    y: clampNumber(Math.round(rect.y * scaleY), 0, targetPage.height),
    width: clampNumber(Math.round(rect.width * scaleX), MIN_CROP_SIZE, targetPage.width),
    height: clampNumber(Math.round(rect.height * scaleY), MIN_CROP_SIZE, targetPage.height),
  }
}

async function cropImageFile(
  sourceUrl: string,
  rect: CropRect,
  fileName: string,
  mimeType: ImageOutputFormat,
  quality: number,
) {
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
  const blob = await canvasToImageBlob(canvas, mimeType, quality)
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

async function isBlankImageRect(sourceUrl: string, rect: CropRect) {
  const stats = await imageRectStats(sourceUrl, rect)
  return stats.darkRatio < 0.006
}

async function trimImageRect(sourceUrl: string, rect: CropRect) {
  const image = await loadImage(sourceUrl)
  const sampleWidth = Math.min(260, Math.max(1, Math.round(rect.width)))
  const sampleHeight = Math.min(260, Math.max(1, Math.round(rect.height)))
  const canvas = document.createElement('canvas')
  canvas.width = sampleWidth
  canvas.height = sampleHeight
  const context = canvas.getContext('2d')
  if (!context) return rect
  context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, sampleWidth, sampleHeight)
  const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data
  let minX = sampleWidth
  let minY = sampleHeight
  let maxX = 0
  let maxY = 0
  for (let y = 0; y < sampleHeight; y += 1) {
    for (let x = 0; x < sampleWidth; x += 1) {
      const offset = (y * sampleWidth + x) * 4
      const gray = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3
      if (gray < 245) {
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
    }
  }
  if (minX > maxX || minY > maxY) return rect
  const pad = 8
  const scaleX = rect.width / sampleWidth
  const scaleY = rect.height / sampleHeight
  return {
    x: Math.max(0, Math.round(rect.x + (minX - pad) * scaleX)),
    y: Math.max(0, Math.round(rect.y + (minY - pad) * scaleY)),
    width: Math.min(rect.width, Math.round((maxX - minX + 1 + pad * 2) * scaleX)),
    height: Math.min(rect.height, Math.round((maxY - minY + 1 + pad * 2) * scaleY)),
  }
}

async function imageRectStats(sourceUrl: string, rect: CropRect) {
  const image = await loadImage(sourceUrl)
  const sampleWidth = Math.min(120, Math.max(1, Math.round(rect.width)))
  const sampleHeight = Math.min(120, Math.max(1, Math.round(rect.height)))
  const canvas = document.createElement('canvas')
  canvas.width = sampleWidth
  canvas.height = sampleHeight
  const context = canvas.getContext('2d')
  if (!context) return { darkRatio: 1 }
  context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, sampleWidth, sampleHeight)
  const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data
  let dark = 0
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const gray = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3
    if (gray < 245) dark += 1
  }
  return { darkRatio: dark / Math.max(1, pixels.length / 4) }
}

function canvasToImageBlob(canvas: HTMLCanvasElement, mimeType: ImageOutputFormat = 'image/webp', quality = 0.9) {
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
      mimeType,
      quality,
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

function estimateImportItems(items: DocumentPreviewItem[]) {
  const imageBytes = items.reduce(
    (sum, item) => sum + item.images.reduce((total, file) => total + file.size, 0),
    0,
  )
  const imageCount = items.reduce((sum, item) => sum + item.images.length, 0)
  const imageItemCount = items.filter((item) => item.images.length).length
  const textCount = items.length - imageItemCount
  const estimatedRequestBytes = Math.round(imageBytes * 1.35)
  const estimatedBatches = Math.max(1, Math.ceil(estimatedRequestBytes / (48 * 1024 * 1024)))
  return { imageBytes, imageCount, imageItemCount, textCount, estimatedRequestBytes, estimatedBatches }
}

function duplicatePreviewKeys(items: DocumentPreviewItem[]) {
  const counts = new Map<string, number>()
  for (const item of items) {
    const key = previewDuplicateKey(item)
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key))
}

function previewDuplicateKey(item: DocumentPreviewItem) {
  if (item.text.trim()) return `text:${item.text.replace(/\s+/g, ' ').trim().toLowerCase()}`
  if (item.images.length) return `image:${item.images.map((file) => `${file.type}:${file.size}`).join('|')}`
  return ''
}

function matchesPreviewFilter(
  item: DocumentPreviewItem,
  filter: PreviewFilter,
  keyword: string,
  duplicateKeys: Set<string>,
) {
  const normalizedKeyword = keyword.trim().toLowerCase()
  if (normalizedKeyword) {
    const haystack = `${item.title}\n${item.text}\n${item.sourceLabel}`.toLowerCase()
    if (!haystack.includes(normalizedKeyword)) return false
  }
  if (filter === 'selected') return item.selected
  if (filter === 'unselected') return !item.selected
  if (filter === 'text') return item.kind === 'text'
  if (filter === 'image') return item.images.length > 0
  if (filter === 'duplicate') return duplicateKeys.has(previewDuplicateKey(item))
  if (filter === 'warning') return item.images.some((file) => file.size > 2 * 1024 * 1024) || item.text.length > 4000
  return true
}

function useVirtualPreviewWindow(total: number) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [range, setRange] = useState({ start: 0, end: total, before: 0, after: 0 })
  const enabled = total > VIRTUAL_PREVIEW_THRESHOLD

  useEffect(() => {
    const container = containerRef.current
    if (!container || !enabled) {
      setRange({ start: 0, end: total, before: 0, after: 0 })
      return
    }
    const update = () => {
      const start = Math.max(0, Math.floor(container.scrollTop / VIRTUAL_PREVIEW_ROW_HEIGHT) - VIRTUAL_PREVIEW_OVERSCAN)
      const visible = Math.ceil(container.clientHeight / VIRTUAL_PREVIEW_ROW_HEIGHT) + VIRTUAL_PREVIEW_OVERSCAN * 2
      const end = Math.min(total, start + visible)
      setRange({
        start,
        end,
        before: start * VIRTUAL_PREVIEW_ROW_HEIGHT,
        after: Math.max(0, (total - end) * VIRTUAL_PREVIEW_ROW_HEIGHT),
      })
    }
    update()
    container.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      container.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [enabled, total])

  return { enabled, containerRef, ...range }
}

function renderImportTitle(template: string, sourceFileName: string, pageNumber: number, type: string, index: number) {
  const baseName = sourceFileName.replace(/\.[^.]+$/, '') || '导入文档'
  const value = (template.trim() || '{文件名}-第{页码}页-{类型}{序号}')
    .replaceAll('{文件名}', baseName)
    .replaceAll('{页码}', String(pageNumber))
    .replaceAll('{类型}', type)
    .replaceAll('{序号}', String(index))
    .replaceAll('{index}', String(index))
  return value.slice(0, 180)
}

function nextOrderPreviewNumber(currentLength: number) {
  return currentLength + 1
}

function isSmallScreen() {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 780px)').matches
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

function sourceTags(item: DocumentPreviewItem) {
  const tags = item.kind === 'text' ? ['来源_文档'] : ['来源_pdf']
  if (item.pageNumber) tags.push(`第${item.pageNumber}页`)
  return tags
}

function withSourceTags(title: string, tags: string[]) {
  const suffix = tags.map((tag) => `#${tag}`).join(' ')
  return suffix ? `${title} ${suffix}`.trim() : title
}

function selectedPresetName(presets: DocumentImportPreset[], presetId: string) {
  return presets.find((preset) => preset.id === presetId)?.name ?? ''
}

function readImportPresets(): DocumentImportPreset[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(IMPORT_PRESETS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.map(normalizeImportPreset).filter((preset): preset is DocumentImportPreset => Boolean(preset))
  } catch {
    return []
  }
}

function normalizeImportPreset(value: unknown): DocumentImportPreset | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Partial<DocumentImportPreset>
  const splitOptions = source.splitOptions && typeof source.splitOptions === 'object'
    ? { ...DEFAULT_DOCUMENT_SPLIT_OPTIONS, ...source.splitOptions }
    : DEFAULT_DOCUMENT_SPLIT_OPTIONS
  return {
    id: `${source.id ?? randomId()}`,
    name: `${source.name ?? '文档拆分预设'}`.slice(0, 40),
    splitOptions,
    renderScale: clampNumber(Number(source.renderScale ?? PDF_RENDER_SCALE), 0.8, 3),
    imageOutputFormat: isImageOutputFormat(source.imageOutputFormat) ? source.imageOutputFormat : 'image/webp',
    imageQuality: clampNumber(Number(source.imageQuality ?? 0.9), 0.5, 1),
    autoSliceHeight: Math.max(MIN_CROP_SIZE, Math.round(Number(source.autoSliceHeight ?? DEFAULT_AUTO_SLICE_HEIGHT))),
    skipBlankSlices: source.skipBlankSlices !== false,
    trimBlankMargins: source.trimBlankMargins !== false,
    titleTemplate: `${source.titleTemplate ?? '{文件名}-第{页码}页-{类型}{序号}'}`,
    version: Number(source.version ?? 1),
  }
}

function isImageOutputFormat(value: unknown): value is ImageOutputFormat {
  return value === 'image/webp' || value === 'image/jpeg' || value === 'image/png'
}

function writeImportPresets(presets: DocumentImportPreset[]) {
  window.localStorage.setItem(IMPORT_PRESETS_KEY, JSON.stringify(presets))
}

function writeImportReport(report: ImportReport) {
  try {
    const current = JSON.parse(window.localStorage.getItem(IMPORT_REPORTS_KEY) ?? '[]')
    const reports = Array.isArray(current) ? current : []
    window.localStorage.setItem(IMPORT_REPORTS_KEY, JSON.stringify([report, ...reports].slice(0, 80)))
  } catch {
    window.localStorage.setItem(IMPORT_REPORTS_KEY, JSON.stringify([report]))
  }
}

function downloadJson(value: unknown, fileName: string) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = withImageExtension(fileName, 'application/json').replace(/\.webp$/, '.json')
  anchor.click()
  URL.revokeObjectURL(url)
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
