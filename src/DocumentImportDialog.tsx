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
  DEFAULT_SMART_SEPARATOR_OPTIONS,
  DOCUMENT_IMPORT_ACCEPT,
  documentSourceType,
  previewSmartDocumentText,
  shuffleDocumentItems,
  splitDocumentText,
  type DocumentImportDraft,
  type DocumentSaveResult,
  type DocumentSplitMode,
  type DocumentSplitOptions,
  type DocumentTextBlock,
  type SmartSeparatorMode,
  type SmartSeparatorResult,
} from './documentImport'
import {
  DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE,
  DEFAULT_DOCUMENT_OCR_TIMEOUT_MS,
  assessPdfTextLayer,
  documentOcrQualitySummaryText,
  documentOcrSourceMeta,
  isDocumentOcrReviewNeeded,
  normalizeLocalOcrEndpoint,
  summarizeDocumentOcrQuality,
} from './documentOcr'
import { NativeButton, NativeEmptyState } from './ui/native'
import { liveRegionRole } from './modules/a11yStatus'

type DocumentImportDialogProps = {
  disabled: boolean
  groups: DocumentTargetGroup[]
  groupName: string | null
  selectedGroupId: number | null
  onAddDrafts: (drafts: DocumentImportDraft[]) => boolean
  onClose: () => void
  onNotice: (message: string) => void
  onSaveDrafts: (drafts: DocumentImportDraft[]) => Promise<DocumentSaveResult>
}

type DocumentTargetGroup = {
  id: number
  name: string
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
  targetGroupId?: number
  previewUrl?: string
  ocrStatus?: OcrStatus
  ocrConfidence?: number
  ocrConfidenceSource?: OcrConfidenceSource
  ocrEngine?: string
  ocrMessage?: string
  sourceMeta?: Record<string, unknown>
}

type OcrStatus = 'pending' | 'recognized' | 'failed' | 'unsupported'
type OcrConfidenceSource = 'engine' | 'estimated' | 'unknown'

type OcrResult = {
  text: string
  confidence: number | null
  confidenceSource: OcrConfidenceSource
  engine: string
  message?: string
}

type OcrProviderResult = string | Partial<OcrResult>

type OcrProvider = {
  name?: string
  recognize: (file: File, options: { languages: string[] }) => Promise<OcrProviderResult>
}

type OcrRecognizeOptions = {
  languages: string[]
  endpoint?: string
}

type TextDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<TextDetectorResultLike[]>
}

type TextDetectorConstructor = new () => TextDetectorLike

type TextDetectorResultLike = {
  rawValue?: string
  boundingBox?: DOMRectReadOnly
  confidence?: number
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

type PdfTextPage = {
  pageNumber: number
  text: string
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
  extractedTextPages: number
}

type ImportReport = {
  id: string
  fileName: string
  fileSize: number
  targetGroup: string
  totalCount: number
  savedCount: number
  queuedCount?: number
  failedCount: number
  cancelled: boolean
  failedMessage?: string
  ocrQuality?: ReturnType<typeof summarizeDocumentOcrQuality>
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

type SmartDocumentSplitPreview = {
  signature: string
  result: SmartSeparatorResult
}

const PDF_RENDER_SCALE = 1.55
const PDF_INITIAL_RENDER_LIMIT = 6
const PDF_INITIAL_TEXT_EXTRACT_LIMIT = 80
const PDF_TEXT_RANGE_EXTRACT_LIMIT_DESKTOP = 120
const PDF_TEXT_RANGE_EXTRACT_LIMIT_MOBILE = 40
const DEFAULT_AUTO_SLICE_HEIGHT = 720
const SMART_SLICE_BAND_HEIGHT = 18
const SMART_SLICE_BLANK_DARK_RATIO = 0.012
const SMART_SLICE_BLANK_GAP = 72
const SMART_SLICE_MIN_CONTENT_HEIGHT = 96
const SMART_SLICE_PADDING = 18
const PDF_WORKER_CACHE_VERSION = 'mjs-mime-20260626'
const MIN_CROP_SIZE = 24
const IMPORT_REPORTS_KEY = 'random-token-studio-import-reports'
const IMPORT_PRESETS_KEY = 'random-token-studio-document-import-presets'
const OCR_SETTINGS_KEY = 'random-token-studio-document-ocr-settings'
const MAX_DOCUMENT_IMPORT_ITEMS = 2500
const MAX_RENDER_PAGES_DESKTOP = 12
const MAX_RENDER_PAGES_MOBILE = 4
const MAX_PREVIEW_IMAGE_BYTES = 520 * 1024 * 1024
const MAX_DIRECT_SAVE_IMAGE_BYTES = 380 * 1024 * 1024
const VIRTUAL_PREVIEW_THRESHOLD = 350
const VIRTUAL_PREVIEW_ROW_HEIGHT = 74
const VIRTUAL_PREVIEW_OVERSCAN = 8
const DEFAULT_OCR_LANGUAGE_HINT = 'zh-Hans,en'
const LOW_OCR_CONFIDENCE = DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE

export function DocumentImportDialog({
  disabled,
  groups,
  groupName,
  selectedGroupId,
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
  const [ocrLanguageHint, setOcrLanguageHint] = useState(DEFAULT_OCR_LANGUAGE_HINT)
  const [ocrEndpoint, setOcrEndpoint] = useState(() => readStoredOcrEndpoint())
  const [skipBlankSlices, setSkipBlankSlices] = useState(true)
  const [trimBlankMargins, setTrimBlankMargins] = useState(true)
  const [titleTemplate, setTitleTemplate] = useState('{文件名}-第{页码}页-{类型}{序号}')
  const [presetName, setPresetName] = useState('')
  const [selectedPreset, setSelectedPreset] = useState('')
  const [importPresets, setImportPresets] = useState<DocumentImportPreset[]>(() => readImportPresets())
  const [lastReport, setLastReport] = useState<ImportReport | null>(null)
  const [defaultTargetGroupId, setDefaultTargetGroupId] = useState<number | ''>(selectedGroupId ?? '')
  const [rangeStart, setRangeStart] = useState(1)
  const [rangeEnd, setRangeEnd] = useState(1)
  const [rangeTargetGroupId, setRangeTargetGroupId] = useState<number | ''>(selectedGroupId ?? '')
  const [keywordRule, setKeywordRule] = useState('')
  const [keywordTargetGroupId, setKeywordTargetGroupId] = useState<number | ''>(selectedGroupId ?? '')
  const [selectedTargetGroupId, setSelectedTargetGroupId] = useState<number | ''>(selectedGroupId ?? '')
  const [loading, setLoading] = useState(false)
  const [statusText, setStatusText] = useState('请选择 Markdown、文本、PDF 或图片文件')
  const [smartSplitPreview, setSmartSplitPreview] = useState<SmartDocumentSplitPreview | null>(null)
  const cropImageRef = useRef<HTMLImageElement | null>(null)
  const pdfDocumentRef = useRef<PdfDocumentLike | null>(null)
  const pageUrlsRef = useRef<string[]>([])
  const itemUrlsRef = useRef<string[]>([])
  const documentJobRef = useRef(0)
  const ocrJobRef = useRef(0)
  const orderCounterRef = useRef(0)

  const selectedItems = useMemo(
    () => items.filter((item) => item.selected),
    [items],
  )
  const targetGroups = useMemo(() => {
    if (groups.length) return groups
    return selectedGroupId ? [{ id: selectedGroupId, name: groupName ?? `素材库 ${selectedGroupId}` }] : []
  }, [groupName, groups, selectedGroupId])
  const targetGroupNames = useMemo(
    () => new Map(targetGroups.map((group) => [group.id, group.name])),
    [targetGroups],
  )
  const resolvedDefaultTargetGroupId = resolveTargetGroupId(defaultTargetGroupId, selectedGroupId, targetGroups)
  const selectedImageItems = selectedItems.filter((item) => item.images.length > 0)
  const ocrReviewItems = useMemo(() => items.filter(isOcrReviewNeeded), [items])
  const selectedOcrReviewItems = selectedItems.filter(isOcrReviewNeeded)
  const selectedRetryableOcrItems = selectedItems.filter((item) => item.images.length > 0 && (item.ocrStatus || isOcrReviewNeeded(item)))
  const ocrQuality = useMemo(() => summarizeDocumentOcrQuality(items), [items])
  const duplicateKeys = useMemo(() => duplicatePreviewKeys(items), [items])
  const importEstimate = useMemo(() => estimateImportItems(selectedItems), [selectedItems])
  const filteredItems = useMemo(
    () => items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => matchesPreviewFilter(item, previewFilter, previewSearch, duplicateKeys)),
    [duplicateKeys, items, previewFilter, previewSearch],
  )
  const { containerRef: virtualPreviewContainerRef, ...virtualPreview } = useVirtualPreviewWindow(filteredItems.length)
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
  const pdfTextRangeLimit = isSmallScreen() ? PDF_TEXT_RANGE_EXTRACT_LIMIT_MOBILE : PDF_TEXT_RANGE_EXTRACT_LIMIT_DESKTOP
  const estimatedRenderedSlices = pdfPages.reduce(
    (sum, page) => sum + Math.ceil(page.height / Math.max(MIN_CROP_SIZE, autoSliceHeight || DEFAULT_AUTO_SLICE_HEIGHT)),
    0,
  )
  const storedPresetCount = importPresets.length
  const activeSmartSplitPreview = smartSplitPreview?.signature === smartSplitSignature(textContent, splitOptions)
    ? smartSplitPreview.result
    : null
  const smartSplitPreviewBlocks = activeSmartSplitPreview?.blockDetails.slice(0, 12) ?? []
  const pdfTextAssessment = pdfState
    ? assessPdfTextLayer({
        pageCount: pdfState.pageCount,
        extractedTextPages: pdfState.extractedTextPages,
        textLength: pdfState.textContent.length,
      })
    : null
  const ocrEndpointLabel = useMemo(() => ocrEndpointStatusText(ocrEndpoint), [ocrEndpoint])

  useEffect(
    () => () => {
      pageUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      itemUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      void pdfDocumentRef.current?.destroy?.()
    },
    [],
  )

  useEffect(() => {
    const fallback = selectedGroupId ?? targetGroups[0]?.id ?? ''
    if (!fallback) return
    const timer = window.setTimeout(() => {
      setDefaultTargetGroupId((current) => current || fallback)
      setRangeTargetGroupId((current) => current || fallback)
      setKeywordTargetGroupId((current) => current || fallback)
      setSelectedTargetGroupId((current) => current || fallback)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [selectedGroupId, targetGroups])

  useEffect(() => {
    writeStoredOcrEndpoint(ocrEndpoint)
  }, [ocrEndpoint])

  async function loadDocumentFile() {
    setLoading(true)
    let jobId = 0
    try {
      const imported = await pickBinaryFileFromBrowser(DOCUMENT_IMPORT_ACCEPT)
      if (!imported) return
      resetImportState()
      jobId = startDocumentJob()
      setFileName(imported.fileName)
      setFileSize(imported.content.byteLength)
      if (/\.pdf$/i.test(imported.fileName) || imported.type === 'application/pdf') {
        await loadPdfFile(imported.fileName, imported.content, jobId)
        return
      }
      if (isSupportedImageImport(imported.fileName, imported.type)) {
        await loadImageFile(imported.fileName, imported.content, imported.type, jobId)
        return
      }

      const content = new TextDecoder('utf-8').decode(imported.content)
      if (!isCurrentDocumentJob(jobId)) return
      const sourceType = documentSourceType(imported.fileName)
      const nextOptions = { ...splitOptions, sourceType }
      setSplitOptions(nextOptions)
      setTextContent(content)
      const preview = previewTextSplit(content, imported.fileName, nextOptions)
      replaceItems(textBlocksToItems(preview.blocks))
      setStatusText(preview.smartResult
        ? smartImportStatus(preview.blocks.length, preview.smartResult)
        : `已读取 ${imported.fileName}，可继续调整拆分规则`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (!jobId || isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  async function loadImageFile(name: string, content: ArrayBuffer, mimeType: string, documentJobId: number) {
    const ocrJobId = startOcrJob()
    const file = new File([content], name, {
      type: normalizedImageMimeType(name, mimeType),
    })
    const item = imageFileToPreviewItem(file, name)
    replaceItems([item])
    setExpandedIds(new Set([item.id]))
    setStatusText(`已读取图片 ${name}，正在 OCR 识别`)
    try {
      const result = await recognizeImageFile(file)
      if (!isCurrentDocumentJob(documentJobId)) return
      if (!isCurrentOcrJob(ocrJobId)) return
      setItems([applyOcrResult(item, result)])
      setStatusText(ocrStatusMessage([result]))
    } catch (error) {
      if (!isCurrentDocumentJob(documentJobId)) return
      if (!isCurrentOcrJob(ocrJobId)) return
      setItems([applyOcrError(item, error)])
      setStatusText(errorMessage(error))
    }
  }

  async function loadPdfFile(name: string, content: ArrayBuffer, jobId: number) {
    const pdf = await loadPdfDocument(content)
    if (!isCurrentDocumentJob(jobId)) {
      await pdf.destroy?.()
      return
    }
    pdfDocumentRef.current = pdf
    const pageCount = pdf.numPages
    const initialTextEnd = Math.min(pageCount, PDF_INITIAL_TEXT_EXTRACT_LIMIT)
    setPdfState({
      fileName: name,
      fileSize: content.byteLength,
      pageCount,
      textContent: '',
      extractedTextPages: 0,
    })
    setPageStart(1)
    const initialLimit = Math.min(PDF_INITIAL_RENDER_LIMIT, pdfRenderLimit, pageCount)
    setPageEnd(initialLimit)
    setStatusText(`正在提取 PDF 前 ${initialTextEnd} 页文本并渲染前 ${initialLimit} 页`)

    const pageTexts = await extractPdfText(pdf, 1, initialTextEnd, () => isCurrentDocumentJob(jobId), (pageNumber) => {
      setStatusText(`正在提取 PDF 文本 ${pageNumber}/${initialTextEnd} 页`)
    })
    if (!isCurrentDocumentJob(jobId)) return
    const textBlocks = applyPdfTextPreview(name, pageCount, pageTexts)
    const pages = await renderPdfPages(pdf, name, 1, initialLimit, () => isCurrentDocumentJob(jobId), (pageNumber) => {
      setStatusText(`正在渲染 PDF 第 ${pageNumber}/${initialLimit} 页`)
    })
    if (!isCurrentDocumentJob(jobId)) {
      revokePdfPages(pages)
      return
    }
    replacePdfPages(pages)
    const assessment = assessPdfTextLayer({
      pageCount,
      extractedTextPages: pageTexts.filter((page) => page.text.trim()).length,
      textLength: pageTexts.reduce((sum, page) => sum + page.text.trim().length, 0),
    })
    if (assessment.shouldAutoOcr && pages.length) {
      setStatusText(`${assessment.reason}，正在自动 OCR 已渲染的 ${pages.length} 页`)
      await recognizePdfPageImages(pages, `已自动加入 ${pages.length} 个 OCR 校对块`)
      return
    }
    setStatusText(
      textBlocks.length
        ? `已读取 PDF 文本 ${textBlocks.length} 块，并渲染前 ${pages.length} 页图片；${assessment.reason}${pageCount > initialTextEnd || pageCount > initialLimit ? '，大文件建议分批处理' : ''}`
        : `PDF 未读取到可用文本，已渲染前 ${pages.length} 页图片，可直接切片${pageCount > initialLimit ? '，大文件建议分批渲染' : ''}`,
    )
  }

  function rebuildTextPreview() {
    if (!textContent.trim()) {
      setStatusText('当前没有可拆分的文本内容')
      return
    }
    const preview = previewTextSplit(textContent, fileName || pdfState?.fileName || '导入文档', splitOptions)
    const blocks = preview.blocks
    replaceItems(textBlocksToItems(blocks))
    setStatusText(preview.smartResult
      ? smartImportStatus(blocks.length, preview.smartResult)
      : `已按当前规则拆分为 ${blocks.length} 块`)
  }

  function applyPdfTextPreview(name: string, pageCount: number, pageTexts: PdfTextPage[]) {
    const joinedText = pdfTextPagesToContent(pageTexts)
    const textOptions: DocumentSplitOptions = {
      ...splitOptions,
      mode: 'page',
      sourceType: 'pdf-text',
    }
    setSplitOptions(textOptions)
    setTextContent(joinedText)
    setPdfState((current) => current
      ? {
          ...current,
          textContent: joinedText,
          extractedTextPages: pageTexts.filter((page) => page.text.trim()).length,
        }
      : {
          fileName: name,
          fileSize,
          pageCount,
          textContent: joinedText,
          extractedTextPages: pageTexts.filter((page) => page.text.trim()).length,
        })
    const textBlocks = previewTextSplit(joinedText, name, textOptions).blocks
    replaceItems(textBlocksToItems(textBlocks))
    return textBlocks
  }

  function previewTextSplit(content: string, name: string, options: DocumentSplitOptions) {
    if (options.mode === 'smart') {
      const preview = previewSmartDocumentText(content, name, options)
      setSmartSplitPreview({
        signature: smartSplitSignature(content, options),
        result: preview.result,
      })
      return {
        smartResult: preview.result,
        blocks: preview.blocks,
      }
    }

    setSmartSplitPreview(null)
    return {
      smartResult: null,
      blocks: splitDocumentText(content, name, options),
    }
  }

  async function renderCurrentPdfRange() {
    const pdf = pdfDocumentRef.current
    const state = pdfState
    if (!pdf || !state) return
    const jobId = startDocumentJob()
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
      const pages = await renderPdfPages(pdf, state.fileName, from, to, () => isCurrentDocumentJob(jobId), (pageNumber) => {
        setStatusText(`正在渲染 PDF 第 ${pageNumber}/${to} 页`)
      })
      if (!isCurrentDocumentJob(jobId)) {
        revokePdfPages(pages)
        return
      }
      replacePdfPages(pages)
      setStatusText(`已渲染第 ${from}-${to} 页，共 ${pages.length} 页`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function extractCurrentPdfTextRange() {
    const pdf = pdfDocumentRef.current
    const state = pdfState
    if (!pdf || !state) return
    const jobId = startDocumentJob()
    const start = clampPage(pageStart, state.pageCount)
    const end = clampPage(pageEnd, state.pageCount)
    const from = Math.min(start, end)
    const requestedTo = Math.max(start, end)
    const to = Math.min(requestedTo, from + pdfTextRangeLimit - 1)
    if (requestedTo > to) {
      setStatusText(`一次最多提取 ${pdfTextRangeLimit} 页文本，已自动截取第 ${from}-${to} 页`)
    }
    setLoading(true)
    try {
      const pageTexts = await extractPdfText(pdf, from, to, () => isCurrentDocumentJob(jobId), (pageNumber) => {
        setStatusText(`正在提取 PDF 文本第 ${pageNumber}/${to} 页`)
      })
      if (!isCurrentDocumentJob(jobId)) return
      const blocks = applyPdfTextPreview(state.fileName, state.pageCount, pageTexts)
      setStatusText(
        blocks.length
          ? `已提取第 ${from}-${to} 页文本，共 ${blocks.length} 块；可继续调整拆分规则`
          : `第 ${from}-${to} 页未提取到可用文本，可使用图片切片或 OCR`,
      )
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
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

  async function ocrRenderedPages() {
    if (!pdfPages.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    await recognizePdfPageImages(pdfPages, `已加入 ${pdfPages.length} 个 OCR 校对块，开始识别`)
  }

  async function recognizePdfPageImages(pages: PdfPageImage[], message: string) {
    const jobId = startOcrJob()
    const next = pages.map((page) => pdfPageToOcrPreviewItem(page))
    if (!appendPreviewItems(next, message)) return
    setExpandedIds((current) => new Set([...current, ...next.map((item) => item.id)]))
    setLoading(true)
    const results: OcrResult[] = []
    try {
      for (const [index, item] of next.entries()) {
        setStatusText(`正在 OCR 第 ${index + 1}/${next.length} 页`)
        try {
          const result = await recognizeImageFile(item.images[0])
          if (!isCurrentOcrJob(jobId)) return
          results.push(result)
          updateOcrPreviewItem(item.id, result)
        } catch (error) {
          if (!isCurrentOcrJob(jobId)) return
          updateOcrPreviewItemError(item.id, error)
        }
      }
      if (!isCurrentOcrJob(jobId)) return
      setStatusText(results.length ? ocrStatusMessage(results) : 'OCR 未识别到可用文本，请人工校对后再保存')
    } finally {
      if (isCurrentOcrJob(jobId)) setLoading(false)
    }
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

  async function smartSliceActivePage() {
    const targets = activePage ? [activePage] : pdfPages
    if (!targets.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    setLoading(true)
    try {
      const next = await smartSlicePages(targets)
      appendPreviewItems(next, `已按空白间隔切出 ${next.length} 块`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function smartSliceRenderedPages() {
    if (!pdfPages.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    setLoading(true)
    try {
      const next = await smartSlicePages(pdfPages)
      appendPreviewItems(next, `已批量按空白间隔切出 ${next.length} 块`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function smartSlicePages(pages: PdfPageImage[]) {
    const next: DocumentPreviewItem[] = []
    for (const [pageIndex, page] of pages.entries()) {
      setStatusText(`正在智能切片第 ${pageIndex + 1}/${pages.length} 页`)
      const pageItems = await slicePageByWhitespace(page)
      if (pageItems.length) {
        next.push(...pageItems)
      } else {
        next.push(...await slicePageByHeight(page, autoSliceHeight))
      }
      await yieldToBrowser()
    }
    return next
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
      targetGroupId: itemTargetGroupId(first),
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

  function updateItemText(itemId: string, text: string) {
    setItems((current) =>
      current.map((item) =>
        item.id === itemId ? applyManualCorrection(item, text) : item,
      ),
    )
  }

  function selectOcrReviewItems() {
    if (!ocrReviewItems.length) {
      setStatusText('当前没有需要校对的 OCR 项')
      return
    }
    const reviewIds = new Set(ocrReviewItems.map((item) => item.id))
    setItems((current) => current.map((item) => (
      reviewIds.has(item.id) ? { ...item, selected: true } : item
    )))
    setPreviewFilter('warning')
    setExpandedIds((current) => new Set([...current, ...ocrReviewItems.slice(0, 30).map((item) => item.id)]))
    setStatusText(`已选中 ${reviewIds.size} 个待校对 OCR 项`)
  }

  function confirmSelectedOcrReview() {
    const reviewIds = new Set(selectedOcrReviewItems.filter((item) => item.text.trim()).map((item) => item.id))
    if (!reviewIds.size) {
      setStatusText('请先选中已有校对文本的 OCR 项')
      return
    }
    setItems((current) => current.map((item) => (
      reviewIds.has(item.id) ? markOcrReviewed(item) : item
    )))
    setStatusText(`已确认 ${reviewIds.size} 个 OCR 校对结果`)
  }

  async function retrySelectedOcr() {
    if (!selectedRetryableOcrItems.length) {
      setStatusText('请先选中需要 OCR 的图片块')
      return
    }
    const targets = selectedRetryableOcrItems.map((item) => ({
      id: item.id,
      file: item.images[0],
    }))
    const targetIds = new Set(targets.map((item) => item.id))
    const jobId = startOcrJob()
    setItems((current) => current.map((item) => (
      targetIds.has(item.id)
        ? { ...item, ocrStatus: 'pending', ocrMessage: '等待批量重新识别' }
        : item
    )))
    setLoading(true)
    const results: OcrResult[] = []
    let failedCount = 0
    try {
      for (const [index, target] of targets.entries()) {
        if (!isCurrentOcrJob(jobId)) return
        setStatusText(`正在批量 OCR ${index + 1}/${targets.length}`)
        try {
          const result = await recognizeImageFile(target.file)
          if (!isCurrentOcrJob(jobId)) return
          results.push(result)
          updateOcrPreviewItem(target.id, result)
        } catch (error) {
          if (!isCurrentOcrJob(jobId)) return
          failedCount += 1
          updateOcrPreviewItemError(target.id, error)
        }
        if ((index + 1) % 3 === 0) await yieldToBrowser()
      }
      if (!isCurrentOcrJob(jobId)) return
      const recognizedText = results.length ? ocrStatusMessage(results) : '未识别到可用文本'
      setStatusText(`批量 OCR 完成：${recognizedText}${failedCount ? `，失败 ${failedCount} 条` : ''}`)
    } finally {
      if (isCurrentOcrJob(jobId)) setLoading(false)
    }
  }

  async function retryItemOcr(itemId: string) {
    const item = items.find((entry) => entry.id === itemId)
    const file = item?.images[0]
    if (!item || !file) return
    const jobId = startOcrJob()
    setItems((current) =>
      current.map((entry) =>
        entry.id === itemId
          ? { ...entry, ocrStatus: 'pending', ocrMessage: '正在重新识别' }
          : entry,
      ),
    )
    setLoading(true)
    try {
      const result = await recognizeImageFile(file)
      if (!isCurrentOcrJob(jobId)) return
      updateOcrPreviewItem(itemId, result)
      setStatusText(ocrStatusMessage([result]))
    } catch (error) {
      if (!isCurrentOcrJob(jobId)) return
      updateOcrPreviewItemError(itemId, error)
      setStatusText(errorMessage(error))
    } finally {
      if (isCurrentOcrJob(jobId)) setLoading(false)
    }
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
      targetGroupId: itemTargetGroupId(item),
      tags: sourceTags(item),
      sourceMeta: sourceMetaForItem(item),
    }))
  }

  function sourceMetaForItem(item: DocumentPreviewItem) {
    return {
      ...(item.sourceMeta ?? {}),
      sourceLabel: item.sourceLabel,
      pageNumber: item.pageNumber ?? null,
      targetGroupId: itemTargetGroupId(item) ?? null,
      imageCount: item.images.length,
      ...documentOcrSourceMeta(item),
    }
  }

  function itemTargetGroupId(item: DocumentPreviewItem) {
    return item.targetGroupId ?? resolvedDefaultTargetGroupId ?? undefined
  }

  function itemTargetGroupName(item: DocumentPreviewItem) {
    const targetId = itemTargetGroupId(item)
    if (!targetId) return '未指定素材库'
    return targetGroupNames.get(targetId) ?? `素材库 ${targetId}`
  }

  function updateItemTarget(itemId: string, targetGroupId: number | '') {
    setItems((current) =>
      current.map((item) =>
        item.id === itemId ? { ...item, targetGroupId: targetGroupId || undefined } : item,
      ),
    )
  }

  function applyTargetToSelected() {
    const targetGroupId = numberOrEmpty(selectedTargetGroupId)
    if (!selectedItems.length || !targetGroupId) return
    const selectedIds = new Set(selectedItems.map((item) => item.id))
    setItems((current) =>
      current.map((item) =>
        selectedIds.has(item.id) ? { ...item, targetGroupId } : item,
      ),
    )
    setStatusText(`已将 ${selectedIds.size} 个选中块分发到 ${targetGroupNames.get(targetGroupId) ?? `素材库 ${targetGroupId}`}`)
  }

  function applyTargetToPageRange() {
    const targetGroupId = numberOrEmpty(rangeTargetGroupId)
    if (!targetGroupId) return
    const from = Math.max(1, Math.min(rangeStart, rangeEnd))
    const to = Math.max(from, Math.max(rangeStart, rangeEnd))
    const changed = items.filter((item) => item.pageNumber && item.pageNumber >= from && item.pageNumber <= to).length
    setItems((current) =>
      current.map((item) => {
        if (!item.pageNumber || item.pageNumber < from || item.pageNumber > to) return item
        return { ...item, targetGroupId }
      }),
    )
    setStatusText(`已将第 ${from}-${to} 页的 ${changed} 个块分发到 ${targetGroupNames.get(targetGroupId) ?? `素材库 ${targetGroupId}`}`)
  }

  function applyTargetByKeyword() {
    const keyword = keywordRule.trim().toLowerCase()
    const targetGroupId = numberOrEmpty(keywordTargetGroupId)
    if (!keyword || !targetGroupId) return
    const changed = items.filter((item) =>
      `${item.title}\n${item.text}\n${item.sourceLabel}`.toLowerCase().includes(keyword),
    ).length
    setItems((current) =>
      current.map((item) => {
        const haystack = `${item.title}\n${item.text}\n${item.sourceLabel}`.toLowerCase()
        if (!haystack.includes(keyword)) return item
        return { ...item, targetGroupId }
      }),
    )
    setStatusText(`已按关键词分发 ${changed} 个块到 ${targetGroupNames.get(targetGroupId) ?? `素材库 ${targetGroupId}`}`)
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
    const acceptedCount = result.queuedCount ?? result.savedCount
    const report = {
      id: randomId(),
      fileName: fileName || pdfState?.fileName || '导入文档',
      fileSize: fileSize || pdfState?.fileSize || 0,
      targetGroup: groupName ?? '',
      totalCount: drafts.length,
      savedCount: result.savedCount,
      queuedCount: result.queuedCount,
      failedCount: Math.max(0, drafts.length - acceptedCount),
      cancelled: Boolean(result.cancelled),
      failedMessage: result.failedMessage,
      ocrQuality,
      createdAt: new Date().toISOString(),
    }
    writeImportReport(report)
    setLastReport(report)
    if (acceptedCount > 0) {
      const savedItems = selectedItems.slice(0, acceptedCount)
      const savedIds = new Set(savedItems.map((item) => item.id))
      revokePreviewItems(savedItems)
      setItems((current) => current.filter((item) => !savedIds.has(item.id)))
    }
    if (result.ok) {
      setStatusText(result.queuedCount
        ? `已暂存 ${result.queuedCount} 条并提交后台导入队列，最终结果可在导入报告查看`
        : `已保存 ${result.savedCount} 条，并记录导入报告`)
      return
    }
    setStatusText(result.cancelled
      ? `已取消，已处理 ${acceptedCount} 条，剩余内容保留在预览中`
      : `保存中断，已处理 ${acceptedCount} 条，剩余内容保留在预览中`)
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
    setSmartSplitPreview(null)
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
    startDocumentJob()
    startOcrJob()
    resetTrackedUrls()
    void pdfDocumentRef.current?.destroy?.()
    pdfDocumentRef.current = null
    orderCounterRef.current = 0
    setFileName('')
    setFileSize(0)
    setTextContent('')
    setItems([])
    setSmartSplitPreview(null)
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
    setStatusText('请选择 Markdown、文本、PDF 或图片文件')
  }

  function replaceItems(nextItems: DocumentPreviewItem[]) {
    retainPreviewItemUrls(nextItems)
    setItems(nextItems)
    setExpandedIds(new Set())
  }

  function appendPreviewItems(nextItems: DocumentPreviewItem[], message: string) {
    if (!nextItems.length) {
      setStatusText('没有可加入的切片')
      return false
    }
    const nextBytes = nextItems.reduce((sum, item) => sum + item.images.reduce((total, file) => total + file.size, 0), 0)
    const currentBytes = estimateImportItems(items).imageBytes
    if (items.length + nextItems.length > MAX_DOCUMENT_IMPORT_ITEMS) {
      revokePreviewItems(nextItems)
      setStatusText(`预览最多保留 ${MAX_DOCUMENT_IMPORT_ITEMS} 块，请先保存或删除部分内容后继续`)
      return false
    }
    if (currentBytes + nextBytes > MAX_PREVIEW_IMAGE_BYTES) {
      revokePreviewItems(nextItems)
      setStatusText(`预览图片预计超过 ${formatFileSize(MAX_PREVIEW_IMAGE_BYTES)}，请先分批保存后继续切片`)
      return false
    }
    setItems((current) => [...current, ...nextItems])
    setStatusText(message)
    return true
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
      targetGroupId: resolvedDefaultTargetGroupId ?? undefined,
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
      targetGroupId: resolvedDefaultTargetGroupId ?? undefined,
      previewUrl: previewUrlForFile(page.file),
      sourceMeta: pdfPageSourceMeta(page, 'page'),
    }
  }

  function pdfPageToOcrPreviewItem(page: PdfPageImage): DocumentPreviewItem {
    return {
      ...pageToPreviewItem(page),
      title: renderImportTitle(titleTemplate, pdfState?.fileName ?? fileName, page.pageNumber, 'OCR', page.pageNumber),
      sourceLabel: `${pdfState?.fileName ?? fileName} · 第 ${page.pageNumber} 页 · OCR`,
      ocrStatus: 'pending',
      ocrConfidenceSource: 'unknown',
      ocrEngine: 'pending',
      ocrMessage: '等待识别',
      sourceMeta: pdfPageSourceMeta(page, 'ocr_page'),
    }
  }

  function imageFileToPreviewItem(file: File, name: string): DocumentPreviewItem {
    return {
      id: randomId(),
      order: nextOrder(),
      kind: 'image',
      title: renderImportTitle(titleTemplate, name, 1, 'OCR', nextOrderPreviewNumber(items.length)),
      text: '',
      images: [file],
      selected: true,
      sourceLabel: `${name} · OCR`,
      targetGroupId: resolvedDefaultTargetGroupId ?? undefined,
      previewUrl: previewUrlForFile(file),
      ocrStatus: 'pending',
      ocrConfidenceSource: 'unknown',
      ocrEngine: 'pending',
      ocrMessage: '等待识别',
      sourceMeta: {
        sourceType: 'image',
        fileName: name,
        sliceMode: 'image_ocr',
      },
    }
  }

  async function cropPageToPreviewItem(
    page: PdfPageImage,
    rect: CropRect,
    suffix: string,
    sourceMeta: Record<string, unknown> = {},
  ) {
    const file = await cropImageFileFromPage(
      page.file,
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
      targetGroupId: resolvedDefaultTargetGroupId ?? undefined,
      previewUrl: previewUrlForFile(file),
      sourceMeta: {
        sourceType: 'pdf',
        fileName: pdfState?.fileName ?? fileName,
        pageNumber: page.pageNumber,
        cropRect: roundCropRect(rect),
        pageSize: { width: Math.round(page.width), height: Math.round(page.height) },
        ...sourceMeta,
      },
    }
  }

  function pdfPageSourceMeta(page: PdfPageImage, sliceMode: string) {
    return {
      sourceType: 'pdf',
      fileName: pdfState?.fileName ?? fileName,
      pageNumber: page.pageNumber,
      pageSize: { width: Math.round(page.width), height: Math.round(page.height) },
      sliceMode,
    }
  }

  async function slicePageByHeight(page: PdfPageImage, heightValue: number) {
    const sliceHeight = Math.max(MIN_CROP_SIZE, Math.round(heightValue || DEFAULT_AUTO_SLICE_HEIGHT))
    const next: DocumentPreviewItem[] = []
    let sliceIndex = 1
    for (let y = 0; y < page.height; y += sliceHeight) {
      const height = Math.min(sliceHeight, page.height - y)
      if (height < MIN_CROP_SIZE) continue
      const baseRect = { x: 0, y, width: page.width, height }
      const rect = trimBlankMargins
        ? await trimImageFileRect(page.file, page.previewUrl, baseRect)
        : baseRect
      if (skipBlankSlices && await isBlankImageFileRect(page.file, page.previewUrl, rect)) continue
      next.push(await cropPageToPreviewItem(
        page,
        rect,
        `切片 ${sliceIndex}`,
        {
          sliceMode: 'fixed_height',
          sliceIndex,
          sliceHeight,
        },
      ))
      sliceIndex += 1
      if (sliceIndex % 6 === 0) await yieldToBrowser()
    }
    return next
  }

  async function slicePageByWhitespace(page: PdfPageImage) {
    const rects = await detectWhitespaceSliceRects(page)
    const next: DocumentPreviewItem[] = []
    for (const [index, baseRect] of rects.entries()) {
      const rect = trimBlankMargins
        ? await trimImageFileRect(page.file, page.previewUrl, baseRect)
        : baseRect
      if (skipBlankSlices && await isBlankImageFileRect(page.file, page.previewUrl, rect)) continue
      next.push(await cropPageToPreviewItem(
        page,
        rect,
        `智能切片 ${index + 1}`,
        {
          sliceMode: 'whitespace',
          sliceIndex: index + 1,
          detectedRect: roundCropRect(baseRect),
        },
      ))
      if ((index + 1) % 6 === 0) await yieldToBrowser()
    }
    return next
  }

  async function detectWhitespaceSliceRects(page: PdfPageImage) {
    const bandHeight = Math.max(10, Math.min(SMART_SLICE_BAND_HEIGHT, Math.round(page.height / 100) || SMART_SLICE_BAND_HEIGHT))
    const ranges: Array<{ start: number; end: number }> = []
    let contentStart: number | null = null
    let lastContentEnd = 0
    let blankRun = 0

    for (let y = 0; y < page.height; y += bandHeight) {
      const height = Math.min(bandHeight, page.height - y)
      const rect = { x: 0, y, width: page.width, height }
      const stats = await imageRectAnalysis(page.file, page.previewUrl, rect, false)
      if (stats.darkRatio >= SMART_SLICE_BLANK_DARK_RATIO) {
        contentStart ??= y
        lastContentEnd = y + height
        blankRun = 0
      } else if (contentStart !== null) {
        blankRun += height
        if (blankRun >= SMART_SLICE_BLANK_GAP && lastContentEnd - contentStart >= SMART_SLICE_MIN_CONTENT_HEIGHT) {
          ranges.push({ start: contentStart, end: lastContentEnd })
          contentStart = null
          blankRun = 0
        }
      }
      if (Math.floor(y / bandHeight) % 18 === 0) await yieldToBrowser()
    }

    if (contentStart !== null && lastContentEnd - contentStart >= SMART_SLICE_MIN_CONTENT_HEIGHT) {
      ranges.push({ start: contentStart, end: lastContentEnd })
    }

    return mergeNearbySliceRects(ranges.map((range) => {
      const y = clampNumber(range.start - SMART_SLICE_PADDING, 0, page.height)
      const bottom = clampNumber(range.end + SMART_SLICE_PADDING, y + MIN_CROP_SIZE, page.height)
      return {
        x: 0,
        y: Math.round(y),
        width: Math.round(page.width),
        height: Math.round(bottom - y),
      }
    }), page.height)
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

  function revokePdfPages(pages: PdfPageImage[]) {
    const urls = new Set(pages.map((page) => page.previewUrl))
    urls.forEach((url) => URL.revokeObjectURL(url))
    pageUrlsRef.current = pageUrlsRef.current.filter((url) => !urls.has(url))
  }

  function resetItemUrls() {
    itemUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    itemUrlsRef.current = []
  }

  function retainPreviewItemUrls(nextItems: DocumentPreviewItem[]) {
    const nextUrls = new Set(nextItems.map((item) => item.previewUrl).filter(Boolean) as string[])
    itemUrlsRef.current.forEach((url) => {
      if (!nextUrls.has(url)) URL.revokeObjectURL(url)
    })
    const retainedUrls = itemUrlsRef.current.filter((url) => nextUrls.has(url))
    const retainedUrlSet = new Set(retainedUrls)
    itemUrlsRef.current = [
      ...retainedUrls,
      ...[...nextUrls].filter((url) => !retainedUrlSet.has(url)),
    ]
  }

  function revokePreviewItems(targetItems: DocumentPreviewItem[]) {
    const urls = new Set(targetItems.map((item) => item.previewUrl).filter(Boolean) as string[])
    urls.forEach((url) => URL.revokeObjectURL(url))
    itemUrlsRef.current = itemUrlsRef.current.filter((url) => !urls.has(url))
  }

  function startDocumentJob() {
    documentJobRef.current += 1
    return documentJobRef.current
  }

  function isCurrentDocumentJob(jobId: number) {
    return documentJobRef.current === jobId
  }

  function startOcrJob() {
    ocrJobRef.current += 1
    return ocrJobRef.current
  }

  function isCurrentOcrJob(jobId: number) {
    return ocrJobRef.current === jobId
  }

  function nextOrder() {
    const order = orderCounterRef.current
    orderCounterRef.current += 1
    return order
  }

  function ocrLanguages() {
    return ocrLanguageHint
      .split(/[,\s，、]+/)
      .map((item) => item.trim())
      .filter(Boolean)
  }

  async function recognizeImageFile(file: File) {
    return recognizeImageText(file, {
      languages: ocrLanguages(),
      endpoint: ocrEndpoint,
    })
  }

  function updateOcrPreviewItem(itemId: string, result: OcrResult) {
    setItems((current) =>
      current.map((item) =>
        item.id === itemId ? applyOcrResult(item, result) : item,
      ),
    )
  }

  function updateOcrPreviewItemError(itemId: string, error: unknown) {
    setItems((current) =>
      current.map((item) =>
        item.id === itemId ? applyOcrError(item, error) : item,
      ),
    )
  }

  return (
    <section
      className="document-import-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="文档导入拆分"
      aria-busy={loading}
      data-dialog-busy={loading ? 'true' : undefined}
    >
      <div className="document-import-dialog">
        <header className="document-import-header">
          <div>
            <span className="eyebrow">文档导入拆分</span>
            <strong>{fileName || 'Markdown / PDF / 图片拆分成素材'}</strong>
            <p>
              {groupName ? `当前素材库：${groupName}` : '请先选择素材库'}
              {fileSize ? ` · ${formatFileSize(fileSize)}` : ''}
            </p>
          </div>
          <NativeButton className="icon-button" disabled={loading} leadingIcon={<X size={20} />} onClick={closeDialog} title="关闭" />
        </header>

        <div className="document-import-toolbar">
          <div className="document-toolbar-actions">
            <NativeButton className="text-button primary" disabled={disabled || loading} leadingIcon={<Upload size={17} />} onClick={loadDocumentFile} variant="primary">
              选择文档
            </NativeButton>
            <NativeButton className="text-button" disabled={disabled || loading || !textContent.trim()} leadingIcon={<ListPlus size={17} />} onClick={rebuildTextPreview}>
              重新拆分
            </NativeButton>
          </div>
          <div className="document-toolbar-status" aria-live="polite">
            <span>{items.length} 块</span>
            <span>已选 {selectedItems.length}</span>
            <span>{formatFileSize(importEstimate.estimatedRequestBytes)}</span>
            {loading ? <b>处理中</b> : null}
          </div>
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
              <NativeButton className="icon-button" disabled={loading || items.length < 2} leadingIcon={<Shuffle size={17} />} onClick={() => shuffleItems(false)} title="一键打乱" />
	              <NativeButton className="icon-button" disabled={loading || items.length < 2} leadingIcon={<RefreshCw size={17} />} onClick={() => shuffleItems(true)} title="刷新重排" />
              <NativeButton
                className="text-button"
                disabled={loading || !filteredItems.length}
                onClick={() => toggleFiltered(!filteredItems.every(({ item }) => item.selected))}
              >
                筛选全选
              </NativeButton>
              <NativeButton className="text-button" disabled={loading || items.length < 2} onClick={restoreOriginalOrder}>
                原顺序
              </NativeButton>
            </div>

            <div className="document-import-meta">
              <div className="document-import-estimate">
                <span>待保存 {selectedItems.length} 条</span>
                <span>文本 {importEstimate.textCount} 条</span>
                <span>图片 {importEstimate.imageCount} 张 / {formatFileSize(importEstimate.imageBytes)}</span>
                <span>预计请求 {formatFileSize(importEstimate.estimatedRequestBytes)} / {importEstimate.estimatedBatches} 批</span>
                <span>OCR待校对 {ocrReviewItems.length} 条</span>
                {ocrQuality.ocrItems ? <span>{documentOcrQualitySummaryText(ocrQuality)}</span> : null}
                {importEstimate.imageBytes > MAX_DIRECT_SAVE_IMAGE_BYTES ? <b>建议分批直接保存</b> : null}
                {ocrReviewItems.length ? <b>请校对 OCR</b> : null}
                {ocrQuality.recommendation === 'configure-provider' ? <b>需配置 OCR 引擎</b> : null}
              </div>

              <div className="button-row">
                <NativeButton className="text-button" disabled={loading || !ocrReviewItems.length} onClick={selectOcrReviewItems}>
                  选中待校对
                </NativeButton>
                <NativeButton className="text-button" disabled={loading || !selectedRetryableOcrItems.length} leadingIcon={<RefreshCw size={17} />} onClick={retrySelectedOcr}>
                  重试选中 OCR
                </NativeButton>
                <NativeButton className="text-button" disabled={loading || !selectedOcrReviewItems.length} leadingIcon={<Check size={17} />} onClick={confirmSelectedOcrReview}>
                  确认选中校对
                </NativeButton>
              </div>

              {activeSmartSplitPreview ? (
                <div className={`document-smart-split-panel ${activeSmartSplitPreview.confidence}`}>
                  <div>
                    <strong>智能分隔解释</strong>
                    <small>
                      {activeSmartSplitPreview.blockCount} 块 · 新增 {activeSmartSplitPreview.insertedCount} 个分隔符 ·
                      置信度 {smartConfidenceLabel(activeSmartSplitPreview.confidence)}
                    </small>
                  </div>
                  {activeSmartSplitPreview.warning ? <p>{activeSmartSplitPreview.warning}</p> : null}
                  <div className="document-smart-split-list">
                    {smartSplitPreviewBlocks.map((block, index) => (
                      <article key={`${block.lineNumber}-${index}-${block.text.slice(0, 16)}`}>
                        <span>{index + 1}</span>
                        <div>
                          <em>
                            {block.reasonLabel} · 第 {block.lineNumber} 行 ·
                            {smartConfidenceLabel(block.confidence)} · {block.score} 分
                          </em>
                          <p>{block.text}</p>
                        </div>
                      </article>
                    ))}
                    {activeSmartSplitPreview.blockDetails.length > smartSplitPreviewBlocks.length ? (
                      <small>仅展示前 {smartSplitPreviewBlocks.length} 块，其余会按同一规则处理。</small>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {ocrQuality.ocrItems ? (
                <div className={`document-ocr-quality ${ocrQuality.needsReview || ocrQuality.failed || ocrQuality.unsupported ? 'warning' : 'ready'}`}>
                  <div>
                    <strong>OCR 质量报告</strong>
                    <small>{documentOcrQualitySummaryText(ocrQuality)}</small>
                  </div>
                  <p>{ocrQualityRecommendationText(ocrQuality.recommendation)}</p>
                </div>
              ) : null}
            </div>

	            <div
                className={[
                  'document-preview-list',
                  virtualPreview.enabled ? 'virtualized' : '',
                  filteredItems.length ? '' : 'empty',
                ].filter(Boolean).join(' ')}
                ref={virtualPreviewContainerRef}
              >
	              {virtualPreview.before ? <div className="document-virtual-spacer" style={{ height: virtualPreview.before }} /> : null}
	              {filteredItems.length ? visibleFilteredItems.map(({ item, index }) => {
	                const expanded = expandedIds.has(item.id)
                  const duplicate = duplicateKeys.has(previewDuplicateKey(item))
                  const warning = item.images.some((file) => file.size > 2 * 1024 * 1024) ||
                    item.text.length > 4000 ||
                    isOcrReviewNeeded(item)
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
	                        {item.kind === 'text' ? formatTextStats(item.text) : imageItemStats(item)}
	                        {item.pageNumber ? ` · 第 ${item.pageNumber} 页` : ''}
                        {` · ${itemTargetGroupName(item)}`}
                        {ocrSummary(item)}
                        {duplicate ? ' · 疑似重复' : ''}
                        {warning ? ' · 需检查' : ''}
	                      </small>
	                    </div>
	                    <div className="document-preview-actions">
                      <select
                        className="document-preview-target"
                        title="目标素材库"
                        value={item.targetGroupId ?? ''}
                        onChange={(event) => updateItemTarget(item.id, selectNumberValue(event.target.value))}
                        disabled={loading || !targetGroups.length}
                      >
                        <option value="">默认：{resolvedDefaultTargetGroupId ? targetGroupNames.get(resolvedDefaultTargetGroupId) ?? `素材库 ${resolvedDefaultTargetGroupId}` : '未指定'}</option>
                        {targetGroups.map((group) => (
                          <option key={group.id} value={group.id}>{group.name}</option>
                        ))}
                      </select>
                      {item.images.length ? (
                        <button className="icon-button compact" title={item.ocrStatus ? '重试 OCR' : 'OCR 识别'} onClick={() => retryItemOcr(item.id)} disabled={loading}>
                          <RefreshCw size={14} />
                        </button>
                      ) : null}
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
                        {item.ocrStatus ? (
                          <label className="document-ocr-editor">
                            <span>OCR 校对文本</span>
                            <textarea
                              value={item.text}
                              onChange={(event) => updateItemText(item.id, event.target.value)}
                              placeholder="识别失败时可在这里人工录入文字"
                              disabled={loading}
                            />
                          </label>
                        ) : item.text ? <pre>{item.text}</pre> : null}
                        {item.ocrMessage ? <span>{item.ocrMessage}</span> : null}
                        {item.images.length ? <span>{item.sourceLabel}</span> : null}
                      </div>
                    ) : null}
	                  </article>
	                )
	              }) : (
	                <NativeEmptyState
	                  className="document-preview-empty-state"
	                  icon={<FileText size={24} />}
	                  title="还没有拆分结果"
	                  description="选择 Markdown、文本、PDF 或图片后，这里会显示可保存的素材块。"
	                  action={(
	                    <NativeButton
	                      className="text-button primary"
	                      disabled={disabled || loading}
	                      leadingIcon={<Upload size={17} />}
	                      onClick={loadDocumentFile}
	                      variant="primary"
	                    >
	                      选择文档
	                    </NativeButton>
	                  )}
	                />
	              )}
	              {virtualPreview.after ? <div className="document-virtual-spacer" style={{ height: virtualPreview.after }} /> : null}
	            </div>
          </aside>

          <section className="document-pdf-workbench">
            <div className="document-import-section-head">
              <div>
                <strong>PDF 图片切片</strong>
	                <small>{pdfState ? `${pdfState.pageCount} 页 · 已提取文本 ${pdfState.extractedTextPages} 页 · 预计切片 ${estimatedRenderedSlices}${pdfTextAssessment ? ` · ${pdfTextAssessment.reason}` : ''}` : '导入 PDF 后可用'}</small>
	              </div>
              <div className="button-row">
                <NativeButton className="text-button" disabled={loading || !pdfPages.length} leadingIcon={<FileText size={17} />} onClick={ocrRenderedPages}>
                  识别已渲染页
                </NativeButton>
                <NativeButton className="text-button" disabled={loading || !pdfPages.length} leadingIcon={<ImagePlus size={17} />} onClick={addRenderedPagesToPreview}>
                  整页加入
                </NativeButton>
              </div>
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
              <NativeButton className="text-button" disabled={!pdfState || loading} leadingIcon={<RefreshCw size={17} />} onClick={renderCurrentPdfRange}>
                渲染页码
              </NativeButton>
              <NativeButton className="text-button" disabled={!pdfState || loading} leadingIcon={<FileText size={17} />} onClick={extractCurrentPdfTextRange}>
                提取文本
              </NativeButton>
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
	                  <NativeButton className="text-button" disabled={loading || !cropRect} leadingIcon={<Check size={17} />} onClick={addCurrentCrop}>
	                    加入裁剪
	                  </NativeButton>
                  <NativeButton className="text-button" disabled={loading || !cropRect || !pdfPages.length} leadingIcon={<ImagePlus size={17} />} onClick={applyCurrentCropToRenderedPages}>
                    套用裁剪
                  </NativeButton>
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
                  <NativeButton className="text-button" disabled={loading || !activePage} leadingIcon={<ListPlus size={17} />} onClick={autoSliceActivePage}>
                    切当前页
                  </NativeButton>
                  <NativeButton className="text-button" disabled={loading || !pdfPages.length} leadingIcon={<ListPlus size={17} />} onClick={autoSliceRenderedPages}>
                    切已渲染页
                  </NativeButton>
                  <NativeButton className="text-button" disabled={loading || !activePage} leadingIcon={<ListPlus size={17} />} onClick={smartSliceActivePage}>
                    智能切当前页
                  </NativeButton>
                  <NativeButton className="text-button" disabled={loading || !pdfPages.length} leadingIcon={<ListPlus size={17} />} onClick={smartSliceRenderedPages}>
                    智能切已渲染页
                  </NativeButton>
                  <NativeButton className="text-button" disabled={loading || selectedImageItems.length < 2} leadingIcon={<ImagePlus size={17} />} onClick={mergeSelectedImages}>
                    合并选中
                  </NativeButton>
                </div>
              </>
            ) : (
              <div className="document-pdf-empty">
                <ImagePlus size={30} />
                <span>导入 PDF 后可渲染页面、OCR 识别、整页加入、框选裁剪或按固定高度自动切片。</span>
              </div>
            )}
          </section>

          <aside className="document-import-inspector" aria-label="导入设置">
            <div className="document-import-section-head">
              <div>
                <strong>导入设置</strong>
                <small>拆分、OCR、分发和输出预设</small>
              </div>
            </div>

            <section className="document-inspector-section">
              <div className="document-inspector-title">
                <strong>拆分策略</strong>
                <small>{splitOptions.mode === 'smart' ? '智能分隔会生成解释和置信度' : '导入后可随时重新拆分'}</small>
              </div>
              <div className="document-inspector-grid">
                <label>
                  <span>拆分方式</span>
                  <select
                    value={splitOptions.mode}
                    onChange={(event) =>
                      setSplitOptions((current) => ({
                        ...current,
                        mode: event.target.value as DocumentSplitMode,
                        minChars: event.target.value === 'smart' && current.mode !== 'smart' && current.minChars === DEFAULT_DOCUMENT_SPLIT_OPTIONS.minChars
                          ? DEFAULT_SMART_SEPARATOR_OPTIONS.minChars
                          : current.minChars,
                      }))
                    }
                    disabled={loading}
                  >
                    <option value="auto">自动</option>
                    <option value="heading">Markdown 标题</option>
                    <option value="blank">空行段落</option>
                    <option value="smart">智能分隔</option>
                    <option value="separator">自定义分隔符</option>
                    <option value="page">PDF 页</option>
                    <option value="fixed">整段按长度</option>
                  </select>
                </label>
                <label>
                  <span>智能模式</span>
                  <select
                    value={splitOptions.smartMode ?? 'balanced'}
                    onChange={(event) =>
                      setSplitOptions((current) => ({
                        ...current,
                        smartMode: event.target.value as SmartSeparatorMode,
                      }))
                    }
                    disabled={loading || splitOptions.mode !== 'smart'}
                  >
                    <option value="conservative">保守</option>
                    <option value="balanced">均衡</option>
                    <option value="aggressive">激进</option>
                  </select>
                </label>
                <label className="wide">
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
            </section>

            <section className="document-inspector-section">
              <div className="document-inspector-title">
                <strong>OCR 处理</strong>
                <small>{ocrQuality.ocrItems ? documentOcrQualitySummaryText(ocrQuality) : '支持本地 OCR 服务和人工校对'}</small>
              </div>
              <div className="document-inspector-grid">
                <label>
                  <span>OCR 语言</span>
                  <input
                    value={ocrLanguageHint}
                    onChange={(event) => setOcrLanguageHint(event.target.value)}
                    placeholder="zh-Hans,en"
                    disabled={loading}
                  />
                </label>
                <label className="wide" title={ocrEndpointLabel}>
                  <span>本地 OCR 地址</span>
                  <input
                    value={ocrEndpoint}
                    onChange={(event) => setOcrEndpoint(event.target.value)}
                    placeholder="http://127.0.0.1:8866/ocr"
                    disabled={loading}
                  />
                </label>
              </div>
            </section>

            <section className="document-inspector-section">
              <div className="document-inspector-title">
                <strong>分发规则</strong>
                <small>按默认库、页码、关键词或当前选择批量指定目标</small>
              </div>
              <div className="document-distribution-panel">
                <label>
                  <span>默认目标库</span>
                  <select
                    value={defaultTargetGroupId}
                    onChange={(event) => setDefaultTargetGroupId(selectNumberValue(event.target.value))}
                    disabled={loading || !targetGroups.length}
                  >
                    {targetGroups.map((group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>页码从</span>
                  <input
                    type="number"
                    min={1}
                    value={rangeStart}
                    onChange={(event) => setRangeStart(Number(event.target.value))}
                    disabled={loading}
                  />
                </label>
                <label>
                  <span>页码到</span>
                  <input
                    type="number"
                    min={1}
                    value={rangeEnd}
                    onChange={(event) => setRangeEnd(Number(event.target.value))}
                    disabled={loading}
                  />
                </label>
                <label>
                  <span>分发到</span>
                  <select
                    value={rangeTargetGroupId}
                    onChange={(event) => setRangeTargetGroupId(selectNumberValue(event.target.value))}
                    disabled={loading || !targetGroups.length}
                  >
                    {targetGroups.map((group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </select>
                </label>
                <NativeButton className="text-button" onClick={applyTargetToPageRange} disabled={loading || !targetGroups.length}>
                  按页码分发
                </NativeButton>
                <label className="wide">
                  <span>标题/正文关键词</span>
                  <input
                    value={keywordRule}
                    onChange={(event) => setKeywordRule(event.target.value)}
                    placeholder="例如：核心方法"
                    disabled={loading}
                  />
                </label>
                <label>
                  <span>分发到</span>
                  <select
                    value={keywordTargetGroupId}
                    onChange={(event) => setKeywordTargetGroupId(selectNumberValue(event.target.value))}
                    disabled={loading || !targetGroups.length}
                  >
                    {targetGroups.map((group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </select>
                </label>
                <NativeButton className="text-button" onClick={applyTargetByKeyword} disabled={loading || !keywordRule.trim() || !targetGroups.length}>
                  按关键词分发
                </NativeButton>
                <label>
                  <span>选中分发到</span>
                  <select
                    value={selectedTargetGroupId}
                    onChange={(event) => setSelectedTargetGroupId(selectNumberValue(event.target.value))}
                    disabled={loading || !targetGroups.length}
                  >
                    {targetGroups.map((group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </select>
                </label>
                <NativeButton className="text-button" onClick={applyTargetToSelected} disabled={loading || !selectedItems.length || !targetGroups.length}>
                  应用选中
                </NativeButton>
              </div>
            </section>

            <section className="document-inspector-section">
              <div className="document-inspector-title">
                <strong>PDF 输出</strong>
                <small>当前预设 {selectedPreset ? importPresets.find((preset) => preset.id === selectedPreset)?.name ?? '已选择' : '未选择'}</small>
              </div>
              <div className="pdf-slice-actions document-inspector-grid">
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
                <label className="wide">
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
                <NativeButton className="text-button" onClick={saveCurrentPreset} disabled={loading} leadingIcon={<Save size={17} />}>
                  保存预设
                </NativeButton>
              </div>
            </section>
          </aside>
        </div>

        <footer className="document-import-footer">
          <span role={liveRegionRole(loading ? '正在处理文档...' : statusText)} aria-live={loading ? 'polite' : undefined}>
            {loading ? '正在处理文档...' : statusText}
            {lastReport ? ` · 最近${lastReport.queuedCount ? '提交' : '保存'} ${(lastReport.queuedCount ?? lastReport.savedCount)}/${lastReport.totalCount}` : ''}
          </span>
          <div className="button-row">
	            <NativeButton className="text-button danger-text" disabled={loading || !selectedItems.length} leadingIcon={<Trash2 size={17} />} onClick={removeSelectedItems} variant="danger">
	              删除选中
	            </NativeButton>
            {lastReport ? (
              <NativeButton className="text-button" disabled={loading} leadingIcon={<Download size={17} />} onClick={exportLastReport}>
                导出报告
              </NativeButton>
            ) : null}
	            <NativeButton className="text-button" disabled={disabled || loading || !selectedItems.length} leadingIcon={<ListPlus size={17} />} onClick={addSelectedToDrafts}>
              加入待保存
            </NativeButton>
            <NativeButton className="text-button primary" disabled={disabled || loading || !selectedItems.length} leadingIcon={<Save size={17} />} onClick={saveSelectedDirectly} variant="primary">
              直接保存
            </NativeButton>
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
    shouldContinue: () => boolean = () => true,
    onProgress?: (pageNumber: number) => void,
  ) {
    const pages: PdfPageImage[] = []
    for (let pageNumber = fromPage; pageNumber <= toPage; pageNumber += 1) {
      if (!shouldContinue()) break
      onProgress?.(pageNumber)
      const page = await renderPdfPageImage(pdf, name, pageNumber)
      pages.push(page)
      if (pageNumber % 2 === 0) await yieldToBrowser()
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
  const workerUrl = new URL(
    'pdfjs-dist/build/pdf.worker.mjs',
    import.meta.url,
  )
  workerUrl.searchParams.set('v', PDF_WORKER_CACHE_VERSION)
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.toString()
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(content.slice(0)) })
  return loadingTask.promise as unknown as Promise<PdfDocumentLike>
}

async function extractPdfText(
  pdf: PdfDocumentLike,
  fromPage = 1,
  toPage = pdf.numPages,
  shouldContinue: () => boolean = () => true,
  onProgress?: (pageNumber: number) => void,
) {
  const pages: PdfTextPage[] = []
  for (let pageNumber = fromPage; pageNumber <= toPage; pageNumber += 1) {
    if (!shouldContinue()) break
    onProgress?.(pageNumber)
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    const text = content.items
      .map(pdfTextItemValue)
      .join(' ')
      .replace(/\s+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
    pages.push({ pageNumber, text })
    if (pageNumber % 4 === 0) await yieldToBrowser()
  }
  return pages
}

function pdfTextPagesToContent(pageTexts: PdfTextPage[]) {
  const maxPage = Math.max(0, ...pageTexts.map((page) => page.pageNumber))
  const pages = Array.from({ length: maxPage }, () => '')
  for (const page of pageTexts) {
    if (page.pageNumber >= 1) pages[page.pageNumber - 1] = page.text
  }
  return pages.join('\n\f\n')
}

function yieldToBrowser() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0))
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

function roundCropRect(rect: CropRect): CropRect {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  }
}

function mergeNearbySliceRects(rects: CropRect[], pageHeight: number) {
  const sorted = rects
    .filter((rect) => rect.height >= MIN_CROP_SIZE)
    .sort((left, right) => left.y - right.y)
  const merged: CropRect[] = []
  for (const rect of sorted) {
    const last = merged.at(-1)
    if (last && rect.y - (last.y + last.height) <= SMART_SLICE_BLANK_GAP / 2) {
      const bottom = Math.min(pageHeight, Math.max(last.y + last.height, rect.y + rect.height))
      last.height = Math.round(bottom - last.y)
      continue
    }
    merged.push({ ...rect })
  }
  return merged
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

async function cropImageFileFromPage(
  sourceFile: File,
  fallbackUrl: string,
  rect: CropRect,
  fileName: string,
  mimeType: ImageOutputFormat,
  quality: number,
) {
  const workerFile = await cropImageFileWithWorker(sourceFile, rect, fileName, mimeType, quality)
  if (workerFile) return workerFile
  return cropImageFile(fallbackUrl, rect, fileName, mimeType, quality)
}

async function cropImageFileWithWorker(
  file: File,
  rect: CropRect,
  fileName: string,
  mimeType: ImageOutputFormat,
  quality: number,
) {
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null
  }
  try {
    const worker = new Worker(new URL('./importWorker.ts', import.meta.url), { type: 'module' })
    const result = await new Promise<{ blob: Blob; fileName: string; mimeType: string }>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('图片裁剪超时'))
      }, 45_000)
      worker.onmessage = (event: MessageEvent<{ type: string; blob?: Blob; fileName?: string; mimeType?: string; message?: string }>) => {
        window.clearTimeout(timer)
        worker.terminate()
        if (event.data.type === 'error') {
          reject(new Error(event.data.message || '图片裁剪失败'))
          return
        }
        if (event.data.type !== 'croppedImage' || !event.data.blob) {
          reject(new Error('图片裁剪返回异常'))
          return
        }
        resolve({
          blob: event.data.blob,
          fileName: event.data.fileName ?? fileName,
          mimeType: event.data.mimeType ?? event.data.blob.type,
        })
      }
      worker.onerror = (event) => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(event.error ?? new Error(event.message))
      }
      worker.postMessage({
        type: 'cropImage',
        file,
        rect,
        fileName,
        mimeType,
        quality,
      })
    })
    return new File([result.blob], withImageExtension(result.fileName, result.mimeType), {
      type: result.mimeType,
    })
  } catch {
    return null
  }
}

async function trimImageFileRect(file: File, fallbackUrl: string, rect: CropRect) {
  const workerResult = await analyzeImageRectWithWorker(file, rect, true)
  return workerResult?.trimRect ?? trimImageRect(fallbackUrl, rect)
}

async function isBlankImageFileRect(file: File, fallbackUrl: string, rect: CropRect) {
  const stats = await imageRectAnalysis(file, fallbackUrl, rect, false)
  return stats.darkRatio < 0.006
}

async function imageRectAnalysis(file: File, fallbackUrl: string, rect: CropRect, trim: boolean) {
  const workerResult = await analyzeImageRectWithWorker(file, rect, trim)
  return workerResult ?? await imageRectStats(fallbackUrl, rect)
}

async function analyzeImageRectWithWorker(file: File, rect: CropRect, trim: boolean) {
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null
  }
  try {
    const worker = new Worker(new URL('./importWorker.ts', import.meta.url), { type: 'module' })
    return await new Promise<{ darkRatio: number; trimRect: CropRect }>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('图片采样超时'))
      }, 30_000)
      worker.onmessage = (event: MessageEvent<{ type: string; darkRatio?: number; trimRect?: CropRect; message?: string }>) => {
        window.clearTimeout(timer)
        worker.terminate()
        if (event.data.type === 'error') {
          reject(new Error(event.data.message || '图片采样失败'))
          return
        }
        if (event.data.type !== 'imageRectAnalysis' || typeof event.data.darkRatio !== 'number' || !event.data.trimRect) {
          reject(new Error('图片采样返回异常'))
          return
        }
        resolve({
          darkRatio: event.data.darkRatio,
          trimRect: event.data.trimRect,
        })
      }
      worker.onerror = (event) => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(event.error ?? new Error(event.message))
      }
      worker.postMessage({
        type: 'analyzeImageRect',
        file,
        rect,
        trim,
      })
    })
  } catch {
    return null
  }
}

function loadImage(sourceUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('无法读取裁剪图片'))
    image.src = sourceUrl
  })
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

function smartConfidenceLabel(confidence: 'high' | 'medium' | 'low') {
  if (confidence === 'high') return '高'
  if (confidence === 'medium') return '中'
  return '低'
}

function smartImportStatus(blockCount: number, result: SmartSeparatorResult) {
  return `已智能分隔为 ${blockCount} 块，置信度 ${smartConfidenceLabel(result.confidence)}${result.warning ? `；${result.warning}` : ''}`
}

function ocrQualityRecommendationText(recommendation: ReturnType<typeof summarizeDocumentOcrQuality>['recommendation']) {
  if (recommendation === 'configure-provider') return '当前环境没有可用 OCR 引擎，请接入本地运行时、本机命令桥接或内网 HTTP OCR provider 后重试。'
  if (recommendation === 'retry') return '存在 OCR 失败项，建议批量重试；仍失败的内容可人工录入后确认。'
  if (recommendation === 'review') return '存在低置信度或等待项，请人工校对后再保存为正式素材。'
  return 'OCR 结果已达到保存条件，报告会随导入任务一并保存。'
}

function smartSplitSignature(text: string, options: DocumentSplitOptions) {
  if (options.mode !== 'smart') return ''
  return JSON.stringify([
    text.length,
    text.slice(0, 80),
    text.slice(-80),
    options.separator,
    options.minChars,
    options.maxChars,
    options.smartMode ?? '',
    options.sourceType ?? '',
  ])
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
  if (filter === 'warning') {
    return item.images.some((file) => file.size > 2 * 1024 * 1024) || item.text.length > 4000 || isOcrReviewNeeded(item)
  }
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

class UnsupportedOcrError extends Error {
  constructor() {
    super('当前环境没有可用 OCR 引擎，请接入本地 OCR provider 或使用支持 TextDetector 的浏览器后重试')
  }
}

async function recognizeImageText(file: File, options: OcrRecognizeOptions): Promise<OcrResult> {
  const provider = localRuntimeOcrProvider()
  if (provider) return normalizeProviderOcrResult(await provider.recognize(file, { languages: options.languages }), provider.name ?? 'local-runtime-ocr')

  const endpoint = configuredLocalOcrEndpoint(options.endpoint)
  if (endpoint) return recognizeViaLocalHttp(file, endpoint, options.languages)

  const detector = browserTextDetector()
  if (!detector || typeof createImageBitmap !== 'function') throw new UnsupportedOcrError()

  const bitmap = await createImageBitmap(file)
  try {
    const detections = await detector.detect(bitmap)
    const sorted = [...detections].sort(compareTextDetectionPosition)
    const text = normalizeOcrText(sorted.map((entry) => entry.rawValue ?? '').join('\n'))
    const engineConfidence = averageConfidence(sorted.map((entry) => entry.confidence))
    const confidence = engineConfidence ?? estimateOcrConfidence(text)
    return {
      text,
      confidence,
      confidenceSource: engineConfidence === null ? 'estimated' : 'engine',
      engine: 'browser-text-detector',
      message: text ? undefined : '未识别到文字，可手动校对录入',
    }
  } finally {
    bitmap.close()
  }
}

async function recognizeViaLocalHttp(file: File, endpoint: string, languages: string[]): Promise<OcrResult> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), DEFAULT_DOCUMENT_OCR_TIMEOUT_MS)
  try {
    const formData = new FormData()
    formData.append('file', file, file.name || 'ocr-image')
    formData.append('languages', languages.join(','))
    formData.append('localOnly', 'true')
    const response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`本地 OCR 返回 ${response.status}`)
    const contentType = response.headers.get('content-type') ?? ''
    const payload = contentType.includes('application/json') ? await response.json() : await response.text()
    return normalizeProviderOcrResult(normalizeLocalHttpOcrPayload(payload), 'local-http-ocr')
  } finally {
    window.clearTimeout(timeout)
  }
}

function localRuntimeOcrProvider() {
  const host = globalThis as {
    randomTokenStudioLocalOcr?: OcrProvider
    randomTokenStudioOcr?: OcrProvider
    randomTokenStudioOcrProvider?: OcrProvider
  }
  const candidate = host.randomTokenStudioLocalOcr ?? host.randomTokenStudioOcr ?? host.randomTokenStudioOcrProvider
  return typeof candidate?.recognize === 'function' ? candidate : null
}

function readStoredOcrEndpoint() {
  try {
    const saved = window.localStorage.getItem(OCR_SETTINGS_KEY)
    if (!saved) return ''
    const parsed = JSON.parse(saved) as { endpoint?: unknown }
    return typeof parsed.endpoint === 'string' ? parsed.endpoint : ''
  } catch {
    return ''
  }
}

function writeStoredOcrEndpoint(endpoint: string) {
  const value = endpoint.trim()
  if (!value) {
    window.localStorage.removeItem(OCR_SETTINGS_KEY)
    return
  }
  window.localStorage.setItem(OCR_SETTINGS_KEY, JSON.stringify({ endpoint: value }))
}

function ocrEndpointStatusText(endpoint: string) {
  const value = endpoint.trim()
  if (!value) return '未配置本地 OCR 地址'
  return normalizeLocalOcrEndpoint(value)
    ? '本地 OCR 地址仅在当前设备或内网使用'
    : '地址无效：仅允许 localhost、127.0.0.1、内网 IP 或 .local'
}

function configuredLocalOcrEndpoint(value: unknown) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return ''
  const endpoint = normalizeLocalOcrEndpoint(raw)
  if (!endpoint) throw new Error('本地 OCR 地址只允许 localhost、127.0.0.1、内网 IP 或 .local 地址')
  return endpoint
}

function normalizeLocalHttpOcrPayload(payload: unknown): OcrProviderResult {
  if (typeof payload === 'string') return payload
  if (!payload || typeof payload !== 'object') return ''
  const value = payload as Record<string, unknown>
  const nested = value.result ?? value.data ?? value.payload
  if (nested && nested !== payload) return normalizeLocalHttpOcrPayload(nested)
  const text = typeof value.text === 'string'
    ? value.text
    : typeof value.fullText === 'string'
      ? value.fullText
      : textFromOcrLines(value.lines ?? value.blocks ?? value.items)
  return {
    text,
    confidence: normalizeConfidence(value.confidence ?? value.score),
    confidenceSource: typeof value.confidence === 'number' || typeof value.score === 'number' ? 'engine' : 'estimated',
    engine: typeof value.engine === 'string' ? value.engine : 'local-http-ocr',
    message: typeof value.message === 'string' ? value.message : undefined,
  }
}

function browserTextDetector() {
  const Detector = (globalThis as { TextDetector?: TextDetectorConstructor }).TextDetector
  return Detector ? new Detector() : null
}

function normalizeProviderOcrResult(value: OcrProviderResult, fallbackEngine: string): OcrResult {
  if (typeof value === 'string') {
    const text = normalizeOcrText(value)
    return {
      text,
      confidence: estimateOcrConfidence(text),
      confidenceSource: 'estimated',
      engine: fallbackEngine,
      message: text ? undefined : '未识别到文字，可手动校对录入',
    }
  }
  const text = normalizeOcrText(value.text ?? '')
  const confidence = normalizeConfidence(value.confidence) ?? estimateOcrConfidence(text)
  return {
    text,
    confidence,
    confidenceSource: value.confidence === null || value.confidence === undefined ? 'estimated' : value.confidenceSource ?? 'engine',
    engine: value.engine ?? fallbackEngine,
    message: value.message,
  }
}

function textFromOcrLines(value: unknown) {
  if (!Array.isArray(value)) return ''
  return value
    .map((entry) => {
      if (typeof entry === 'string') return entry
      if (!entry || typeof entry !== 'object') return ''
      const line = entry as Record<string, unknown>
      return typeof line.text === 'string'
        ? line.text
        : typeof line.rawValue === 'string'
          ? line.rawValue
          : ''
    })
    .filter(Boolean)
    .join('\n')
}

function applyOcrResult(item: DocumentPreviewItem, result: OcrResult): DocumentPreviewItem {
  const text = normalizeOcrText(result.text)
  return {
    ...item,
    text,
    ocrStatus: text ? 'recognized' : 'failed',
    ocrConfidence: result.confidence ?? undefined,
    ocrConfidenceSource: result.confidenceSource,
    ocrEngine: result.engine,
    ocrMessage: result.message ?? (text ? `OCR 引擎：${result.engine}` : '未识别到文字，可手动校对录入'),
  }
}

function applyOcrError(item: DocumentPreviewItem, error: unknown): DocumentPreviewItem {
  return {
    ...item,
    ocrStatus: error instanceof UnsupportedOcrError ? 'unsupported' : 'failed',
    ocrConfidence: undefined,
    ocrConfidenceSource: 'unknown',
    ocrEngine: 'unavailable',
    ocrMessage: errorMessage(error),
  }
}

function applyManualCorrection(item: DocumentPreviewItem, text: string): DocumentPreviewItem {
  if (!item.ocrStatus) return { ...item, text }
  const normalizedText = normalizeOcrText(text)
  const hasText = normalizedText.trim().length > 0
  return {
    ...item,
    text: normalizedText,
    ocrStatus: hasText ? 'recognized' : item.ocrStatus,
    ocrConfidence: hasText ? undefined : item.ocrConfidence,
    ocrConfidenceSource: hasText ? 'unknown' : item.ocrConfidenceSource,
    ocrEngine: hasText ? 'manual-correction' : item.ocrEngine,
    ocrMessage: hasText ? '已人工校对' : item.ocrMessage,
  }
}

function markOcrReviewed(item: DocumentPreviewItem): DocumentPreviewItem {
  if (!item.ocrStatus) return item
  const text = normalizeOcrText(item.text)
  if (!text.trim()) return item
  return {
    ...item,
    text,
    ocrStatus: 'recognized',
    ocrConfidence: undefined,
    ocrConfidenceSource: 'unknown',
    ocrEngine: item.ocrEngine === 'manual-correction' ? item.ocrEngine : 'manual-review',
    ocrMessage: '已人工确认',
  }
}

function ocrStatusMessage(results: OcrResult[]) {
  const recognized = results.filter((result) => result.text.trim()).length
  const lowConfidence = results.filter((result) =>
    result.confidence !== null && result.confidence < LOW_OCR_CONFIDENCE,
  ).length
  const confidenceText = lowConfidence ? `，${lowConfidence} 条建议校对` : ''
  return `OCR 已识别 ${recognized}/${results.length} 条${confidenceText}`
}

function imageItemStats(item: DocumentPreviewItem) {
  const textStats = item.text.trim() ? ` · ${formatTextStats(item.text)}` : ''
  return `${item.images.length} 张图片${textStats}`
}

function ocrSummary(item: DocumentPreviewItem) {
  if (!item.ocrStatus) return ''
  const labels: Record<OcrStatus, string> = {
    pending: 'OCR 等待',
    recognized: 'OCR 已识别',
    failed: 'OCR 失败',
    unsupported: 'OCR 不可用',
  }
  const confidence = item.ocrConfidence === undefined
    ? ''
    : ` · ${formatOcrConfidence(item.ocrConfidence, item.ocrConfidenceSource)}`
  return ` · ${labels[item.ocrStatus]}${confidence}`
}

function isOcrReviewNeeded(item: DocumentPreviewItem) {
  return isDocumentOcrReviewNeeded(item, LOW_OCR_CONFIDENCE)
}

function formatOcrConfidence(value: number, source: OcrConfidenceSource = 'unknown') {
  const label = source === 'estimated' ? '估算置信度' : source === 'engine' ? '置信度' : '置信度'
  return `${label} ${Math.round(clampNumber(value, 0, 1) * 100)}%`
}

function compareTextDetectionPosition(left: TextDetectorResultLike, right: TextDetectorResultLike) {
  const leftBox = left.boundingBox
  const rightBox = right.boundingBox
  if (!leftBox || !rightBox) return 0
  return leftBox.top - rightBox.top || leftBox.left - rightBox.left
}

function averageConfidence(values: Array<number | undefined>) {
  const valid = values
    .map((value) => normalizeConfidence(value))
    .filter((value): value is number => value !== null)
  if (!valid.length) return null
  return valid.reduce((sum, value) => sum + value, 0) / valid.length
}

function normalizeConfidence(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return clampNumber(value > 1 ? value / 100 : value, 0, 1)
}

function estimateOcrConfidence(text: string) {
  const compact = text.replace(/\s/g, '')
  if (!compact) return 0
  const suspicious = compact.match(/[�□■●○]/g)?.length ?? 0
  const lengthScore = Math.min(0.2, compact.length / 500 * 0.2)
  const suspiciousPenalty = Math.min(0.35, (suspicious / Math.max(1, compact.length)) * 2)
  return clampNumber(0.62 + lengthScore - suspiciousPenalty, 0.4, 0.86)
}

function normalizeOcrText(text: string) {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function isSupportedImageImport(fileName: string, mimeType: string) {
  return isImageMimeType(mimeType) || /\.(?:png|jpe?g|webp)$/i.test(fileName)
}

function normalizedImageMimeType(fileName: string, mimeType: string) {
  if (isImageMimeType(mimeType)) return mimeType
  if (/\.png$/i.test(fileName)) return 'image/png'
  if (/\.webp$/i.test(fileName)) return 'image/webp'
  return 'image/jpeg'
}

function isImageMimeType(value: string) {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp'
}

function resolveTargetGroupId(
  value: number | '',
  selectedGroupId: number | null,
  groups: DocumentTargetGroup[],
) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return selectedGroupId ?? groups[0]?.id ?? null
}

function selectNumberValue(value: string): number | '' {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : ''
}

function numberOrEmpty(value: number | '') {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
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
  const tags = item.ocrStatus ? ['来源_ocr'] : item.kind === 'text' ? ['来源_文档'] : ['来源_pdf']
  if (item.pageNumber) tags.push(`第${item.pageNumber}页`)
  if (item.ocrConfidence !== undefined) tags.push(`OCR置信度${Math.round(item.ocrConfidence * 100)}`)
  if (isOcrReviewNeeded(item)) tags.push('OCR待校对')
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
