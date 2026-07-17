import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  ImagePlus,
  ListPlus,
  Maximize2,
  Minimize2,
  RefreshCw,
  Save,
  Shuffle,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { pickBinaryFilesFromBrowser, type BrowserFileReadOptions } from './backend'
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
  readDocumentImportPresets,
  writeDocumentImportPresets,
  type DocumentImportPreset,
  type ImageOutputFormat,
} from './documentImportPresets'
import { loadPdfDocument, type PdfDocumentLike } from './pdfDocumentLoader'
import {
  DialogPortal,
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeTextField
} from './ui/native'
import { DocumentImportPdfSourcePane } from './DocumentImportPdfSourcePane'
import { liveRegionRole } from './modules/a11yStatus'
import { MAX_IMAGES_PER_MATERIAL } from './modules/appSupport'
import { batchAnalyzeImageRectsWithWorker, batchSliceImageWithWorker } from './modules/importImageWorkerClient'
import { ImagePreviewViewer } from './resultView'
import type { ImageViewerState, PreviewImage } from './resultTypes'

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
  previewUrls?: string[]
  sourceMeta?: Record<string, unknown>
}

type PdfPageImage = {
  id: string
  sourceId: string
  sourceFileName: string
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
}

type PdfSource = PdfState & {
  id: string
  pages: PdfPageImage[]
  pageStart: number
  pageEnd: number
  activePageId: string
  cropRect: CropRect | null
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
  createdAt: string
}

type PreviewFilter = 'all' | 'selected' | 'unselected' | 'text' | 'image' | 'duplicate' | 'warning'

type SmartDocumentSplitPreview = {
  signature: string
  result: SmartSeparatorResult
}

const PDF_RENDER_SCALE = 1.55
const PDF_INITIAL_RENDER_LIMIT = 1
const DEFAULT_AUTO_SLICE_HEIGHT = 720
const SMART_SLICE_BAND_HEIGHT = 18
const SMART_SLICE_BLANK_DARK_RATIO = 0.012
const SMART_SLICE_BLANK_GAP = 72
const SMART_SLICE_MIN_CONTENT_HEIGHT = 96
const SMART_SLICE_PADDING = 18
const PDF_RENDER_BACKGROUND = 'white'
const MIN_CROP_SIZE = 24
const IMPORT_REPORTS_KEY = 'random-token-studio-import-reports'
const DOCUMENT_IMPORT_MAX_FILE_BYTES = optionalFileSizeLimit(import.meta.env.VITE_DOCUMENT_IMPORT_MAX_FILE_BYTES) ?? 100 * 1024 * 1024
const DOCUMENT_IMPORT_MAX_TOTAL_BYTES = optionalFileSizeLimit(import.meta.env.VITE_DOCUMENT_IMPORT_MAX_TOTAL_BYTES) ?? 300 * 1024 * 1024
const MAX_DOCUMENT_IMPORT_ITEMS = Math.min(100000, Math.max(100, Math.floor(Number(import.meta.env.VITE_DOCUMENT_IMPORT_MAX_ITEMS) || 5000)))
// 中文注释：默认容量兼顾大型文档和浏览器稳定性，特殊部署可通过 VITE_DOCUMENT_IMPORT_MAX_* 调整。
const DOCUMENT_IMPORT_FILE_READ_LIMITS = {
  maxBytes: DOCUMENT_IMPORT_MAX_FILE_BYTES,
  maxTotalBytes: DOCUMENT_IMPORT_MAX_TOTAL_BYTES,
} satisfies Pick<BrowserFileReadOptions, 'maxBytes' | 'maxTotalBytes'>
const MAX_RENDER_PAGES_DESKTOP = 12
const MAX_RENDER_PAGES_MOBILE = 4
const MAX_PREVIEW_IMAGE_BYTES = 520 * 1024 * 1024
const MAX_DIRECT_SAVE_IMAGE_BYTES = 380 * 1024 * 1024
const PDF_VIEW_SCALE_PRESETS = [0.01, 0.05, 0.1, 0.14, 0.2, 0.3, 0.4, 0.5]
const DEFAULT_PDF_VIEW_SCALE = 0.2
const PDF_MIN_VIEW_SCALE = PDF_VIEW_SCALE_PRESETS[0]
const PDF_MAX_VIEW_SCALE = 2.5
const PDF_VIEW_SCALE_STEP = 0.05
const VIRTUAL_PREVIEW_THRESHOLD = 350
const VIRTUAL_PREVIEW_ROW_HEIGHT = 74
const VIRTUAL_PREVIEW_OVERSCAN = 8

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
  const [pdfSources, setPdfSources] = useState<PdfSource[]>([])
  const [activePdfSourceId, setActivePdfSourceId] = useState('')
  const [primaryPdfSourceId, setPrimaryPdfSourceId] = useState('')
  const [comparisonPdfSourceId, setComparisonPdfSourceId] = useState('')
  const [dragStart, setDragStart] = useState<{ sourceId: string; x: number; y: number } | null>(null)
  const [draggedItemImage, setDraggedItemImage] = useState<{ itemId: string; imageIndex: number } | null>(null)
  const [activePdfGalleryItemId, setActivePdfGalleryItemId] = useState('')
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
  const [importPresets, setImportPresets] = useState<DocumentImportPreset[]>(() => readDocumentImportPresets())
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
  const [imageViewer, setImageViewer] = useState<ImageViewerState | null>(null)
  const [pdfFullscreen, setPdfFullscreen] = useState(false)
  const [pdfViewScale, setPdfViewScale] = useState(DEFAULT_PDF_VIEW_SCALE)
  const pdfDocumentsRef = useRef<Map<string, PdfDocumentLike>>(new Map())
  const pageUrlsRef = useRef<string[]>([])
  const itemUrlsRef = useRef<string[]>([])
  const documentJobRef = useRef(0)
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
  const activePdfGalleryItem = items.find((item) => item.id === activePdfGalleryItemId && item.images.length > 0) ?? null
  const pdfGalleryTarget = activePdfGalleryItem
  const duplicateKeys = useMemo(() => duplicatePreviewKeys(items), [items])
  const importEstimate = useMemo(() => estimateImportItems(selectedItems), [selectedItems])
  const importWorkflowStage = disabled && items.length ? 3 : loading ? (fileName ? 1 : 0) : items.length ? 2 : 0
  const filteredItems = useMemo(
    () => items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => matchesPreviewFilter(item, previewFilter, previewSearch, duplicateKeys)),
    [duplicateKeys, items, previewFilter, previewSearch],
  )
  const { containerRef: virtualPreviewContainerRef, ...virtualPreview } = useVirtualPreviewWindow(filteredItems.length)
  const visibleFilteredItems = filteredItems.slice(virtualPreview.start, virtualPreview.end)
  const activePdfSource = useMemo(
    () => pdfSources.find((source) => source.id === activePdfSourceId) ?? pdfSources[0] ?? null,
    [activePdfSourceId, pdfSources],
  )
  const primaryPdfSource = useMemo(
    () => pdfSources.find((source) => source.id === primaryPdfSourceId) ?? activePdfSource ?? pdfSources[0] ?? null,
    [activePdfSource, pdfSources, primaryPdfSourceId],
  )
  const comparisonPdfSource = useMemo(() => {
    if (!primaryPdfSource) return null
    const selected = pdfSources.find((source) => source.id === comparisonPdfSourceId && source.id !== primaryPdfSource.id)
    return selected ?? pdfSources.find((source) => source.id !== primaryPdfSource.id) ?? null
  }, [comparisonPdfSourceId, pdfSources, primaryPdfSource])
  const totalRenderedPdfPages = useMemo(
    () => pdfSources.reduce((sum, source) => sum + source.pages.length, 0),
    [pdfSources],
  )
  const pdfState = activePdfSource
    ? {
        fileName: activePdfSource.fileName,
        fileSize: activePdfSource.fileSize,
        pageCount: activePdfSource.pageCount,
      }
    : null
  const pdfPages = useMemo(() => activePdfSource?.pages ?? [], [activePdfSource])
  const pageStart = activePdfSource?.pageStart ?? 1
  const pageEnd = activePdfSource?.pageEnd ?? 1
  const activePageId = activePdfSource?.activePageId ?? ''
  const cropRect = activePdfSource?.cropRect ?? null
  const activePage = useMemo(
    () => pdfPages.find((page) => page.id === activePageId) ?? pdfPages[0] ?? null,
    [activePageId, pdfPages],
  )
  const cropPreviewFrameStyle = cropPreviewFrameStyleFor(activePage, cropRect)
  const cropPreviewImageStyle = cropPreviewImageStyleFor(activePage, cropRect)
  const cropTargetGroupName = resolvedDefaultTargetGroupId
    ? targetGroupNames.get(resolvedDefaultTargetGroupId) ?? `素材库 ${resolvedDefaultTargetGroupId}`
    : '未指定素材库'
  const isPdfImportMode = Boolean(pdfState)

  useEffect(() => {
    if (!pdfFullscreen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      setPdfFullscreen(false)
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [pdfFullscreen])
  const selectedTargetSummary = selectedItems.length
    ? summarizeSelectedTargets(selectedItems, targetGroupNames, resolvedDefaultTargetGroupId)
    : `新加入图片默认保存到 ${cropTargetGroupName}`
  const selectedImageCount = selectedItems.reduce((sum, item) => sum + item.images.length, 0)
  const hasValidCropRect = Boolean(activePage && cropRect && cropRect.width >= MIN_CROP_SIZE && cropRect.height >= MIN_CROP_SIZE)
  const cropSelectionSummary = activePage && cropRect
    ? `第 ${activePage.pageNumber} 页 · ${Math.round(cropRect.width)} x ${Math.round(cropRect.height)} px${hasValidCropRect ? '' : ' · 区域太小'}`
    : ''
  const pdfViewScaleLabel = `${Math.round(pdfViewScale * 100)}%`
  const pdfTotalFileSize = pdfSources.reduce((sum, source) => sum + source.fileSize, 0)
  const importDisplayName = pdfSources.length > 1
    ? `${pdfSources.length} 个 PDF 来源`
    : fileName || pdfState?.fileName || 'Markdown / PDF / 图片拆分成素材'
  const importDisplaySize = pdfSources.length ? pdfTotalFileSize : fileSize
  const pdfRenderLimit = isSmallScreen() ? MAX_RENDER_PAGES_MOBILE : MAX_RENDER_PAGES_DESKTOP
  const estimatedRenderedSlices = pdfPages.reduce(
    (sum, page) => sum + Math.ceil(page.height / Math.max(MIN_CROP_SIZE, autoSliceHeight || DEFAULT_AUTO_SLICE_HEIGHT)),
    0,
  )
  const storedPresetCount = importPresets.length
  const activeSmartSplitPreview = smartSplitPreview?.signature === smartSplitSignature(textContent, splitOptions)
    ? smartSplitPreview.result
    : null
  const smartSplitPreviewBlocks = activeSmartSplitPreview?.blockDetails.slice(0, 12) ?? []
  useEffect(
    () => () => {
      pageUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      itemUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      pdfDocumentsRef.current.forEach((pdf) => {
        void pdf.destroy?.()
      })
      pdfDocumentsRef.current.clear()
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

  function updatePdfSource(sourceId: string, updater: (source: PdfSource) => PdfSource) {
    setPdfSources((current) => current.map((source) => (
      source.id === sourceId ? updater(source) : source
    )))
  }

  function updateActivePdfSource(updater: (source: PdfSource) => PdfSource) {
    const sourceId = activePdfSource?.id
    if (!sourceId) return
    updatePdfSource(sourceId, updater)
  }

  function setPageStart(value: number) {
    updateActivePdfSource((source) => ({ ...source, pageStart: value }))
  }

  function setPageEnd(value: number) {
    updateActivePdfSource((source) => ({ ...source, pageEnd: value }))
  }

  function setActivePageIdForSource(sourceId: string, value: string) {
    updatePdfSource(sourceId, (source) => ({ ...source, activePageId: value }))
  }

  function setCropRect(value: CropRect | null) {
    updateActivePdfSource((source) => ({ ...source, cropRect: value }))
  }

  function setCropRectForSource(sourceId: string, value: CropRect | null) {
    updatePdfSource(sourceId, (source) => ({ ...source, cropRect: value }))
  }

  async function selectPdfPageForSource(sourceId: string, pageNumber: number) {
    const source = pdfSources.find((entry) => entry.id === sourceId)
    if (!source) return
    const renderedPage = source.pages.find((page) => page.pageNumber === pageNumber)
    setActivePdfSourceId(sourceId)
    setCropRectForSource(sourceId, null)
    setDragStart(null)
    if (renderedPage) {
      setActivePageIdForSource(sourceId, renderedPage.id)
      return
    }
    const pdf = pdfDocumentsRef.current.get(sourceId)
    if (!pdf) return
    const jobId = startDocumentJob()
    setLoading(true)
    setStatusText(`正在渲染 ${source.fileName} 第 ${pageNumber}/${source.pageCount} 页`)
    try {
      const pages = await renderPdfPages(pdf, sourceId, source.fileName, pageNumber, pageNumber, () => isCurrentDocumentJob(jobId))
      const page = pages[0]
      if (!isCurrentDocumentJob(jobId) || !page) {
        revokePdfPages(pages)
        return
      }
      setPdfSources((current) => current.map((entry) => {
        if (entry.id !== sourceId) return entry
        const nextPages = [...entry.pages.filter((candidate) => candidate.pageNumber !== pageNumber), page]
          .sort((left, right) => left.pageNumber - right.pageNumber)
        return {
          ...entry,
          pages: nextPages,
          activePageId: page.id,
          cropRect: null,
        }
      }))
      setStatusText(`${source.fileName} 第 ${pageNumber} 页已加载，可框选节选`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  function handlePdfPageThumbClick(event: ReactMouseEvent<HTMLButtonElement>) {
    const sourceId = event.currentTarget.dataset.sourceId ?? ''
    const pageNumber = Number(event.currentTarget.dataset.pageNumber ?? 0)
    if (!sourceId || !Number.isFinite(pageNumber) || pageNumber < 1) return
    void selectPdfPageForSource(sourceId, pageNumber)
  }

  function removePdfSource(sourceId: string) {
    const source = pdfSources.find((entry) => entry.id === sourceId)
    if (!source) return
    revokePdfPages(source.pages)
    const pdf = pdfDocumentsRef.current.get(sourceId)
    pdfDocumentsRef.current.delete(sourceId)
    void pdf?.destroy?.()
    const nextSources = pdfSources.filter((entry) => entry.id !== sourceId)
    const nextPrimarySourceId = primaryPdfSourceId === sourceId ? nextSources[0]?.id ?? '' : primaryPdfSourceId
    setPdfSources(nextSources)
    if (activePdfSourceId === sourceId) setActivePdfSourceId(nextSources[0]?.id ?? '')
    if (primaryPdfSourceId === sourceId) setPrimaryPdfSourceId(nextPrimarySourceId)
    if (comparisonPdfSourceId === sourceId) setComparisonPdfSourceId(nextSources.find((entry) => entry.id !== nextPrimarySourceId)?.id ?? '')
    if (!nextSources.length) setPdfFullscreen(false)
    setDragStart(null)
    setStatusText(nextSources.length ? `已移除 PDF 来源：${source.fileName}` : '已移除所有 PDF 来源，可继续选择文档')
  }

  async function loadDocumentFile() {
    setLoading(true)
    let jobId = 0
    try {
      const importedFiles = await pickBinaryFilesFromBrowser(DOCUMENT_IMPORT_ACCEPT, {
        ...DOCUMENT_IMPORT_FILE_READ_LIMITS,
        label: '导入文档',
      })
      if (!importedFiles.length) return
      resetImportState()
      jobId = startDocumentJob()
      if (importedFiles.length > 1) {
        if (!importedFiles.every(isPdfImportFile)) {
          setStatusText('一次选择多个文件时仅支持 PDF，请单独导入 Markdown、文本或图片')
          return
        }
        await loadPdfFiles(importedFiles, jobId, false)
        return
      }
      const imported = importedFiles[0]
      if (!imported) return
      setFileName(imported.fileName)
      setFileSize(imported.content.byteLength)
      if (isPdfImportFile(imported)) {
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
      if (!replaceItems(textBlocksToItems(preview.blocks))) return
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
    const file = new File([content], name, {
      type: normalizedImageMimeType(name, mimeType),
    })
    const item = imageFileToPreviewItem(file, name)
    if (!isCurrentDocumentJob(documentJobId)) return
    if (!replaceItems([item])) return
    setStatusText(`已读取图片 ${name}，可直接保存或继续调整分发规则`)
  }

  async function appendPdfSourceFile() {
    setLoading(true)
    const jobId = startDocumentJob()
    try {
      const importedFiles = await pickBinaryFilesFromBrowser('.pdf,application/pdf', {
        ...DOCUMENT_IMPORT_FILE_READ_LIMITS,
        label: 'PDF 文件',
      })
      if (!importedFiles.length) return
      if (!importedFiles.every(isPdfImportFile)) {
        setStatusText('请选择 PDF 文件')
        return
      }
      await loadPdfFiles(importedFiles, jobId, true)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  async function loadPdfFiles(files: Array<{ fileName: string; content: ArrayBuffer; type: string }>, jobId: number, append: boolean) {
    let loaded = 0
    for (const [index, file] of files.entries()) {
      await loadPdfFile(file.fileName, file.content, jobId, !append && index === 0)
      if (!isCurrentDocumentJob(jobId)) return
      loaded += 1
      await yieldToBrowser()
    }
    if (loaded > 1) setStatusText(`已导入 ${loaded} 个 PDF 来源，可双栏对照裁剪并合成为同一条多图素材`)
  }

  async function loadPdfFile(name: string, content: ArrayBuffer, jobId: number, replaceExisting = true) {
    const pdfFileSize = content.byteLength
    const pdf = await loadPdfDocument(content)
    if (!isCurrentDocumentJob(jobId)) {
      await pdf.destroy?.()
      return
    }
    if (replaceExisting) {
      setFileName(name)
      setFileSize(pdfFileSize)
    }
    const sourceId = randomId()
    pdfDocumentsRef.current.set(sourceId, pdf)
    const pageCount = pdf.numPages
    const initialLimit = Math.min(PDF_INITIAL_RENDER_LIMIT, pdfRenderLimit, pageCount)
    const source: PdfSource = {
      id: sourceId,
      fileName: name,
      fileSize: pdfFileSize,
      pageCount,
      pages: [],
      pageStart: 1,
      pageEnd: initialLimit,
      activePageId: '',
      cropRect: null,
    }
    if (replaceExisting) {
      setActivePdfSourceId(sourceId)
      setPrimaryPdfSourceId(sourceId)
    } else {
      setActivePdfSourceId((current) => current || sourceId)
      setPrimaryPdfSourceId((current) => current || sourceId)
    }
    setPdfSources((current) => replaceExisting ? [source] : [...current, source])
    setStatusText(`正在渲染 ${name} 前 ${initialLimit} 页`)

    const pages = await renderPdfPages(pdf, sourceId, name, 1, initialLimit, () => isCurrentDocumentJob(jobId), (pageNumber) => {
      setStatusText(`正在渲染 ${name} 第 ${pageNumber}/${initialLimit} 页`)
    })
    if (!isCurrentDocumentJob(jobId)) {
      revokePdfPages(pages)
      pdfDocumentsRef.current.delete(sourceId)
      await pdf.destroy?.()
      return
    }
    replacePdfPages(pages, sourceId)
    setStatusText(`${replaceExisting ? '已导入' : '已追加'} ${name}，已渲染前 ${pages.length} 页，可整页加入、裁剪或切片${pageCount > initialLimit ? '，大文件建议分批渲染' : ''}`)
  }

  function rebuildTextPreview() {
    if (!textContent.trim()) {
      setStatusText('当前没有可拆分的文本内容')
      return
    }
    const preview = previewTextSplit(textContent, fileName || pdfState?.fileName || '导入文档', splitOptions)
    const blocks = preview.blocks
    if (!replaceItems(textBlocksToItems(blocks))) return
    setStatusText(preview.smartResult
      ? smartImportStatus(blocks.length, preview.smartResult)
      : `已按当前规则拆分为 ${blocks.length} 块`)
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
    const source = activePdfSource
    const pdf = source ? pdfDocumentsRef.current.get(source.id) : null
    const state = pdfState
    if (!pdf || !state || !source) return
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
      const pages = await renderPdfPages(pdf, source.id, state.fileName, from, to, () => isCurrentDocumentJob(jobId), (pageNumber) => {
        setStatusText(`正在渲染 ${state.fileName} 第 ${pageNumber}/${to} 页`)
      })
      if (!isCurrentDocumentJob(jobId)) {
        revokePdfPages(pages)
        return
      }
      replacePdfPages(pages, source.id)
      setStatusText(`${state.fileName} 已渲染第 ${from}-${to} 页，共 ${pages.length} 页`)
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

  async function addSourceCurrentPageToCurrentGallery(sourceId: string) {
    const source = pdfSources.find((entry) => entry.id === sourceId)
    if (!source) return setStatusText('PDF 来源不存在，请重新选择文档')
    const page = source.pages.find((entry) => entry.id === source.activePageId) ?? source.pages[0] ?? null
    if (!page) return setStatusText(`请先渲染 ${source.fileName} 当前页`)
    setActivePdfSourceId(source.id)
    setLoading(true)
    try {
      setStatusText(`正在加入 ${source.fileName} 第 ${page.pageNumber} 页`)
      const next = [pageToPreviewItem(page)]
      const target = pdfGalleryTarget
      const message = target
        ? `已将 ${source.fileName} 第 ${page.pageNumber} 页整页加入「${target.title}」`
        : `已将 ${source.fileName} 第 ${page.pageNumber} 页整页创建为当前多图素材`
      addPreviewItemsToCurrentGallery(next, message)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function addRenderedPdfPagesToCurrentGallery() {
    if (!activePdfSource || !pdfPages.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    await addPdfPagesToCurrentGallery(
      [{ source: activePdfSource, pages: [...pdfPages].sort((left, right) => left.pageNumber - right.pageNumber) }],
      '已渲染页',
    )
  }

  async function addCurrentPdfRangePagesToCurrentGallery() {
    if (!activePdfSource) {
      setStatusText('请先导入 PDF')
      return
    }
    const range = normalizePageRange(pageStart, pageEnd, activePdfSource.pageCount)
    await addPdfPagesToCurrentGallery(
      [{ source: activePdfSource, from: range.from, to: range.to }],
      `第 ${range.from}-${range.to} 页`,
    )
  }

  async function addCurrentPdfAllPagesToCurrentGallery() {
    if (!activePdfSource) {
      setStatusText('请先导入 PDF')
      return
    }
    await addPdfPagesToCurrentGallery(
      [{ source: activePdfSource, from: 1, to: activePdfSource.pageCount }],
      '当前 PDF 全部页',
    )
  }

  async function addAllPdfSourcesPagesToCurrentGallery() {
    if (pdfSources.length < 1) {
      setStatusText('请先导入 PDF')
      return
    }
    await addPdfPagesToCurrentGallery(
      pdfSources.map((source) => ({ source, from: 1, to: source.pageCount })),
      '全部 PDF 来源',
    )
  }

  async function addPdfPagesToCurrentGallery(
    requests: Array<{ source: PdfSource; from?: number; to?: number; pages?: PdfPageImage[] }>,
    label: string,
  ) {
    const totalPages = requests.reduce((sum, request) => {
      if (request.pages) return sum + request.pages.length
      const range = normalizePageRange(request.from ?? 1, request.to ?? request.source.pageCount, request.source.pageCount)
      return sum + range.to - range.from + 1
    }, 0)
    if (!totalPages) {
      setStatusText('没有可加入的 PDF 页面')
      return
    }
    if (!canAppendImagesToCurrentGallery(totalPages)) return
    const jobId = startDocumentJob()
    setLoading(true)
    try {
      const pages: PdfPageImage[] = []
      for (const request of requests) {
        if (!isCurrentDocumentJob(jobId)) return
        const sourcePages = request.pages ?? await ensurePdfPagesForRange(
          request.source,
          request.from ?? 1,
          request.to ?? request.source.pageCount,
          jobId,
        )
        pages.push(...sourcePages)
        setStatusText(`正在准备 ${label}：${pages.length}/${totalPages} 页`)
        await yieldToBrowser()
      }
      if (!isCurrentDocumentJob(jobId)) return
      const currentBytes = estimateImportItems(items).imageBytes
      let incomingBytes = 0
      const nextItems: DocumentPreviewItem[] = []
      for (const page of pages) {
        incomingBytes += page.file.size
        if (currentBytes + incomingBytes > MAX_PREVIEW_IMAGE_BYTES) {
          revokePreviewItems(nextItems)
          setStatusText(`预览图片预计超过 ${formatFileSize(MAX_PREVIEW_IMAGE_BYTES)}，请先分批保存后继续加入`)
          return
        }
        nextItems.push(pageToPreviewItem(page))
      }
      const target = pdfGalleryTarget
      const message = target
        ? `已将 ${label} ${nextItems.length} 页整页加入「${target.title}」，当前素材共 ${target.images.length + nextItems.length} 张图`
        : `已用 ${label} ${nextItems.length} 页整页创建当前多图素材`
      addPreviewItemsToCurrentGallery(nextItems, message)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  function canAppendImagesToCurrentGallery(count: number) {
    const currentCount = pdfGalleryTarget?.images.length ?? 0
    if (currentCount + count > MAX_IMAGES_PER_MATERIAL) {
      setStatusText(`单条素材最多 ${MAX_IMAGES_PER_MATERIAL} 张图片，当前已有 ${currentCount} 张，本次不能再加入 ${count} 张`)
      return false
    }
    return true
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
      const target = pdfGalleryTarget
      const item = await cropPageToPreviewItem(activePage, cropRect, target ? `图片 ${target.images.length + 1}` : '图片 1')
      const message = target
        ? `已追加到当前多图素材「${target.title}」，现在共 ${target.images.length + 1} 张图`
        : `已创建当前多图素材，第 ${activePage.pageNumber} 页裁剪图已加入`
      if (addPreviewItemsToCurrentGallery([item], message)) {
        setCropRect(null)
      }
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function appendCurrentCropToSelectedImageItem() {
    const targetItem = selectedImageItems.length === 1 ? selectedImageItems[0] : null
    if (!targetItem) {
      setStatusText('请先在左侧选中 1 条图片素材，再把当前裁剪追加进去')
      return
    }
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
      const item = await cropPageToPreviewItem(activePage, cropRect, `追加 ${targetItem.images.length + 1}`)
      if (targetItem.images.length + item.images.length > MAX_IMAGES_PER_MATERIAL) {
        revokePreviewItems([item])
        setStatusText(`单条素材最多 ${MAX_IMAGES_PER_MATERIAL} 张图片，请先保存当前素材或新建下一条`)
        return
      }
      appendImagesToItem(
        targetItem.id,
        item.images,
        itemImageSources(item),
        item.sourceLabel,
        itemPreviewUrls(item),
      )
      setActivePdfGalleryItemId(targetItem.id)
      setCropRect(null)
      setStatusText(`已把当前裁剪追加到「${targetItem.title}」，该素材现在有 ${targetItem.images.length + 1} 张图片`)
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
      addPreviewItemsToCurrentGallery(next, `已把 ${next.length} 个已渲染页裁剪图加入当前多图素材`)
    } catch (error) {
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function applyCurrentCropToAllPdfSources() {
    if (!activePage || !cropRect) {
      setStatusText('请先框选一个裁剪区域')
      return
    }
    const targets = pdfSources.flatMap((source) => source.pages)
    if (!targets.length) {
      setStatusText('请先渲染 PDF 页面')
      return
    }
    setLoading(true)
    try {
      const next: DocumentPreviewItem[] = []
      for (const page of targets) {
        const rect = scaleCropRect(cropRect, activePage, page)
        next.push(await cropPageToPreviewItem(page, rect, `跨来源裁剪 ${next.length + 1}`))
        if (next.length % 6 === 0) await yieldToBrowser()
      }
      addPreviewItemsToCurrentGallery(next, `已将 ${pdfSources.length} 个 PDF 来源的 ${next.length} 张裁剪图加入当前多图素材`)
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

  function addPreviewItemsToCurrentGallery(sourceItems: DocumentPreviewItem[], message: string) {
    if (!sourceItems.length) {
      setStatusText('没有可加入的裁剪图')
      return false
    }
    const incomingImages = sourceItems.flatMap((item) => item.images)
    if (!incomingImages.length) {
      revokePreviewItems(sourceItems)
      setStatusText('没有可加入的图片')
      return false
    }
    const target = pdfGalleryTarget
    if ((target?.images.length ?? 0) + incomingImages.length > MAX_IMAGES_PER_MATERIAL) {
      revokePreviewItems(sourceItems)
      setStatusText(`单条素材最多 ${MAX_IMAGES_PER_MATERIAL} 张图片，请先保存当前素材或新建下一条`)
      return false
    }
    const incomingBytes = incomingImages.reduce((sum, file) => sum + file.size, 0)
    if (estimateImportItems(items).imageBytes + incomingBytes > MAX_PREVIEW_IMAGE_BYTES) {
      revokePreviewItems(sourceItems)
      setStatusText(`预览图片预计超过 ${formatFileSize(MAX_PREVIEW_IMAGE_BYTES)}，请先分批保存后继续切片`)
      return false
    }

    const incomingSources = sourceItems.flatMap((item) => itemImageSources(item))
    const incomingPreviewUrls = sourceItems.flatMap((item) => itemPreviewUrls(item))
    const incomingSourceLabel = uniqueSourceLabels(sourceItems.map((item) => item.sourceLabel)).join(' / ')

    if (target) {
      appendImagesToItem(target.id, incomingImages, incomingSources, incomingSourceLabel, incomingPreviewUrls)
      setActivePdfGalleryItemId(target.id)
      setStatusText(message)
      return true
    }

    const galleryItem = previewItemsToGalleryItem(sourceItems)
    if (!galleryItem) {
      revokePreviewItems(sourceItems)
      setStatusText('没有可加入的图片')
      return false
    }
    if (appendPreviewItems([galleryItem], message)) {
      setActivePdfGalleryItemId(galleryItem.id)
      return true
    }
    return false
  }

  function previewItemsToGalleryItem(sourceItems: DocumentPreviewItem[]) {
    const first = sourceItems[0]
    if (!first) return null
    const images = sourceItems.flatMap((item) => item.images)
    const firstImage = images[0]
    if (!firstImage) return null
    const sources = sourceItems.flatMap((item) => itemImageSources(item))
    const previewUrls = sourceItems.flatMap((item) => itemPreviewUrls(item))
    const sourceLabel = uniqueSourceLabels(sourceItems.map((item) => item.sourceLabel)).join(' / ') || first.sourceLabel
    return {
      id: randomId(),
      order: nextOrder(),
      kind: images.length > 1 ? 'gallery' as const : 'image' as const,
      title: sourceItems.length > 1 ? `${first.title} 等 ${sourceItems.length} 张` : first.title,
      text: '',
      images,
      selected: true,
      sourceLabel,
      pageNumber: first.pageNumber,
      targetGroupId: itemTargetGroupId(first),
      previewUrl: previewUrls[0] ?? previewUrlForFile(firstImage),
      previewUrls,
      sourceMeta: gallerySourceMeta(sources, sourceLabel),
    }
  }

  function startNextPdfGalleryItem() {
    setActivePdfGalleryItemId('')
    setStatusText('已准备创建下一条多图素材，下次裁切会生成新的素材')
  }

  function setPdfGalleryTarget(item: DocumentPreviewItem) {
    if (!item.images.length) return
    setActivePdfGalleryItemId(item.id)
    setPreviewFilter('all')
    setStatusText(`当前裁切会继续加入「${item.title}」`)
  }

  function previewCurrentPdfGallery() {
    if (!pdfGalleryTarget) {
      setStatusText('当前还没有多图素材，请先裁切一张图片')
      return
    }
    openPreviewItem(pdfGalleryTarget)
  }

  function updatePdfViewScale(nextScale: number) {
    setPdfViewScale(clampNumber(Number(nextScale.toFixed(2)), PDF_MIN_VIEW_SCALE, PDF_MAX_VIEW_SCALE))
  }

  function mergeSelectedImages() {
    if (selectedImageItems.length < 2) {
      setStatusText('至少选择 2 个图片块才能合并')
      return
    }
    const mergedImages = selectedImageItems.flatMap((item) => item.images)
    const first = selectedImageItems[0]
    const firstImage = mergedImages[0]
    if (!first || !firstImage) return
    const sources = selectedImageItems.flatMap((item) => itemImageSources(item))
    const existingPreviewUrls = selectedImageItems.flatMap((item) => itemPreviewUrls(item))
    const mergedPreviewUrls = mergedImages.map((image, index) => existingPreviewUrls[index] ?? previewUrlForFile(image))
    const previewUrl = mergedPreviewUrls[0] ?? previewUrlForFile(firstImage)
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
      previewUrls: mergedPreviewUrls,
      sourceMeta: gallerySourceMeta(sources, selectedImageItems.map((item) => item.sourceLabel).join(' / ')),
    }
    const selectedIds = new Set(selectedImageItems.map((item) => item.id))
    setItems((current) => [...current.filter((item) => !selectedIds.has(item.id)), mergedItem])
    setActivePdfGalleryItemId(mergedItem.id)
    setStatusText(`已合并 ${selectedImageItems.length} 个图片块`)
  }

  function appendImagesToItem(
    itemId: string,
    images: File[],
    sources: Record<string, unknown>[],
    sourceLabel: string,
    previewUrls: string[] = [],
  ) {
    if (!images.length) return
    setItems((current) => current.map((item) => {
      if (item.id !== itemId) return item
      const nextImages = [...item.images, ...images]
      const nextSources = [...itemImageSources(item), ...sources]
      const existingPreviewUrls = itemPreviewUrls(item)
      const nextPreviewUrls = [
        ...existingPreviewUrls,
        ...images.map((image, index) => previewUrls[index] ?? previewUrlForFile(image)),
      ]
      const nextSourceLabel = uniqueSourceLabels([item.sourceLabel, sourceLabel]).join(' / ') || item.sourceLabel
      return {
        ...item,
        kind: nextImages.length > 1 ? 'gallery' : 'image',
        images: nextImages,
        selected: true,
        sourceLabel: nextSourceLabel,
        previewUrl: nextPreviewUrls[0] ?? item.previewUrl,
        previewUrls: nextPreviewUrls,
        sourceMeta: gallerySourceMeta(nextSources, nextSourceLabel),
      }
    }))
    setPreviewFilter('all')
  }

  function moveItemImage(itemId: string, imageIndex: number, direction: -1 | 1) {
    moveItemImageTo(itemId, imageIndex, imageIndex + direction)
  }

  function moveItemImageTo(itemId: string, imageIndex: number, targetIndex: number) {
    setImageViewer(null)
    setItems((current) => current.map((item) => {
      if (item.id !== itemId) return item
      if (imageIndex === targetIndex || targetIndex < 0 || targetIndex >= item.images.length) return item
      const nextImages = [...item.images]
      const [image] = nextImages.splice(imageIndex, 1)
      if (!image) return item
      nextImages.splice(targetIndex, 0, image)
      const nextSources = itemImageSources(item)
      const [source] = nextSources.splice(imageIndex, 1)
      if (source) nextSources.splice(targetIndex, 0, source)
      const nextPreviewUrls = itemPreviewUrls(item)
      const [previewUrl] = nextPreviewUrls.splice(imageIndex, 1)
      if (previewUrl) nextPreviewUrls.splice(targetIndex, 0, previewUrl)
      const nextSourceLabel = uniqueSourceLabels(nextSources.map((source) => `${source['fileName'] ?? source['sourceLabel'] ?? ''}`)).join(' / ') || item.sourceLabel
      return {
        ...item,
        images: nextImages,
        previewUrl: nextPreviewUrls[0] ?? item.previewUrl,
        previewUrls: nextPreviewUrls,
        sourceLabel: nextSourceLabel,
        sourceMeta: gallerySourceMeta(nextSources, nextSourceLabel),
      }
    }))
  }

  function handleItemImageDragStart(event: ReactDragEvent<HTMLElement>, itemId: string, imageIndex: number) {
    setDraggedItemImage({ itemId, imageIndex })
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `${itemId}:${imageIndex}`)
  }

  function handleItemImageDrop(event: ReactDragEvent<HTMLElement>, itemId: string, imageIndex: number) {
    event.preventDefault()
    const dragged = draggedItemImage
    setDraggedItemImage(null)
    if (!dragged || dragged.itemId !== itemId || dragged.imageIndex === imageIndex) return
    moveItemImageTo(itemId, dragged.imageIndex, imageIndex)
  }

  function removeItemImage(itemId: string, imageIndex: number) {
    const target = items.find((item) => item.id === itemId)
    if (target && target.id === activePdfGalleryItemId && target.images.length <= 1) setActivePdfGalleryItemId('')
    setImageViewer(null)
    setItems((current) => current.flatMap((item) => {
      if (item.id !== itemId) return [item]
      if (imageIndex < 0 || imageIndex >= item.images.length) return [item]
      const nextImages = item.images.filter((_, index) => index !== imageIndex)
      const nextSources = itemImageSources(item).filter((_, index) => index !== imageIndex)
      const removedPreviewUrl = itemPreviewUrls(item)[imageIndex]
      if (removedPreviewUrl) {
        URL.revokeObjectURL(removedPreviewUrl)
        itemUrlsRef.current = itemUrlsRef.current.filter((url) => url !== removedPreviewUrl)
      }
      const nextPreviewUrls = itemPreviewUrls(item).filter((_, index) => index !== imageIndex)
      if (!nextImages.length) {
        revokePreviewItems([item])
        return []
      }
      const nextSourceLabel = uniqueSourceLabels(nextSources.map((source) => `${source['fileName'] ?? source['sourceLabel'] ?? ''}`)).join(' / ') || item.sourceLabel
      return [{
        ...item,
        kind: nextImages.length > 1 ? 'gallery' : 'image',
        images: nextImages,
        previewUrl: nextPreviewUrls[0] ?? item.previewUrl,
        previewUrls: nextPreviewUrls,
        sourceLabel: nextSourceLabel,
        sourceMeta: gallerySourceMeta(nextSources, nextSourceLabel),
      }]
    }))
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
    setImageViewer(null)
    revokePreviewItems(selectedItems)
    setItems((current) => current.filter((item) => !selectedIds.has(item.id)))
    if (activePdfGalleryItemId && selectedIds.has(activePdfGalleryItemId)) setActivePdfGalleryItemId('')
    setStatusText(`已删除 ${selectedIds.size} 个预览块`)
  }

  function removeItem(itemId: string) {
    const removed = items.find((item) => item.id === itemId)
    setImageViewer(null)
    if (removed) revokePreviewItems([removed])
    setItems((current) => current.filter((item) => item.id !== itemId))
    if (activePdfGalleryItemId === itemId) setActivePdfGalleryItemId('')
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
    const sources = itemImageSources(item)
    return {
      ...(item.sourceMeta ?? {}),
      sourceType: item.images.length > 1 ? 'pdf-gallery' : sources[0]?.sourceType ?? item.sourceMeta?.sourceType,
      sources,
      sourceLabel: item.sourceLabel,
      pageNumber: item.pageNumber ?? null,
      targetGroupId: itemTargetGroupId(item) ?? null,
      imageCount: item.images.length,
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

  function openPreviewItem(item: DocumentPreviewItem, imageIndex = 0) {
    if (!item.images.length) {
      toggleExpanded(item.id)
      return
    }

    const imageItems = filteredItems.map((entry) => entry.item).filter((entry) => entry.images.length)
    const sourceItems = imageItems.some((entry) => entry.id === item.id) ? imageItems : [item]
    const images: PreviewImage[] = []
    let targetIndex = 0

    sourceItems.forEach((sourceItem, itemIndex) => {
      sourceItem.images.forEach((file, fileIndex) => {
        const src = itemPreviewUrls(sourceItem)[fileIndex] ?? (fileIndex === 0 && sourceItem.previewUrl ? sourceItem.previewUrl : previewUrlForFile(file))
        if (sourceItem.id === item.id && fileIndex === imageIndex) targetIndex = images.length
        images.push({
          src,
          thumbnailSrc: sourceItem.previewUrl ?? src,
          fileName: file.name || sourceItem.title,
          fileSize: file.size,
          caption: sourceItem.title,
          resultIndex: itemIndex,
          imageIndex: fileIndex,
          imageCount: sourceItem.images.length,
        })
      })
    })

    if (images.length) setImageViewer({ images, index: targetIndex })
  }

  function moveImageViewer(index: number) {
    setImageViewer((current) => (current ? { ...current, index } : current))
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
      fileName: importDisplayName || '导入文档',
      fileSize: importDisplaySize || 0,
      targetGroup: groupName ?? '',
      totalCount: drafts.length,
      savedCount: result.savedCount,
      queuedCount: result.queuedCount,
      failedCount: Math.max(0, drafts.length - acceptedCount),
      cancelled: Boolean(result.cancelled),
      failedMessage: result.failedMessage,
      createdAt: new Date().toISOString(),
    }
    writeImportReport(report)
    setLastReport(report)
    if (acceptedCount > 0) {
      const savedItems = selectedItems.slice(0, acceptedCount)
      const savedIds = new Set(savedItems.map((item) => item.id))
      revokePreviewItems(savedItems)
      setItems((current) => current.filter((item) => !savedIds.has(item.id)))
      if (activePdfGalleryItemId && savedIds.has(activePdfGalleryItemId)) setActivePdfGalleryItemId('')
    }
    if (result.ok) {
      setStatusText(result.queuedCount
        ? `已暂存 ${result.queuedCount} 条并提交后台导入队列，最终结果可在导入报告查看`
        : `已保存 ${result.savedCount} 条，并记录导入报告`)
      closeDialog()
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
    writeDocumentImportPresets(next)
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

  function handleCropPointerDown(event: ReactPointerEvent<HTMLDivElement>, page: PdfPageImage) {
    const image = event.currentTarget.querySelector('img')
    if (!image) return
    event.currentTarget.setPointerCapture(event.pointerId)
    setActivePdfSourceId(page.sourceId)
    setActivePageIdForSource(page.sourceId, page.id)
    const point = imagePoint(event, image, page)
    setDragStart({ sourceId: page.sourceId, ...point })
    setCropRectForSource(page.sourceId, { x: point.x, y: point.y, width: 1, height: 1 })
  }

  function handleCropPointerMove(event: ReactPointerEvent<HTMLDivElement>, page: PdfPageImage) {
    if (!dragStart || dragStart.sourceId !== page.sourceId) return
    const image = event.currentTarget.querySelector('img')
    if (!image) return
    const point = imagePoint(event, image, page)
    setCropRectForSource(page.sourceId, normalizeCropRect(dragStart, point, page))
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
    setImageViewer(null)
    resetTrackedUrls()
    pdfDocumentsRef.current.forEach((pdf) => {
      void pdf.destroy?.()
    })
    pdfDocumentsRef.current.clear()
    orderCounterRef.current = 0
    setFileName('')
    setFileSize(0)
    setTextContent('')
    setItems([])
    setSmartSplitPreview(null)
    setExpandedIds(new Set())
    setShuffleSeed('')
    setShuffleRound(0)
    setPdfSources([])
    setActivePdfSourceId('')
    setPrimaryPdfSourceId('')
    setComparisonPdfSourceId('')
    setDragStart(null)
    setDraggedItemImage(null)
    setActivePdfGalleryItemId('')
    setPdfFullscreen(false)
    setPdfViewScale(DEFAULT_PDF_VIEW_SCALE)
    setStatusText('请选择 Markdown、文本、PDF 或图片文件')
  }

  function replaceItems(nextItems: DocumentPreviewItem[]) {
    if (nextItems.length > MAX_DOCUMENT_IMPORT_ITEMS) {
      revokePreviewItems(nextItems)
      setStatusText(`预览最多保留 ${MAX_DOCUMENT_IMPORT_ITEMS} 块，可通过 VITE_DOCUMENT_IMPORT_MAX_ITEMS 调整`)
      return false
    }
    retainPreviewItemUrls(nextItems)
    setItems(nextItems)
    setExpandedIds(new Set())
    setActivePdfGalleryItemId('')
    return true
  }

  function appendPreviewItems(nextItems: DocumentPreviewItem[], message: string) {
    if (!nextItems.length) {
      setStatusText('没有可加入的切片')
      return false
    }
    if (items.length + nextItems.length > MAX_DOCUMENT_IMPORT_ITEMS) {
      revokePreviewItems(nextItems)
      setStatusText(`预览最多保留 ${MAX_DOCUMENT_IMPORT_ITEMS} 块，请先保存或调整 VITE_DOCUMENT_IMPORT_MAX_ITEMS`)
      return false
    }
    const nextBytes = nextItems.reduce((sum, item) => sum + item.images.reduce((total, file) => total + file.size, 0), 0)
    const currentBytes = estimateImportItems(items).imageBytes
    if (currentBytes + nextBytes > MAX_PREVIEW_IMAGE_BYTES) {
      revokePreviewItems(nextItems)
      setStatusText(`预览图片预计超过 ${formatFileSize(MAX_PREVIEW_IMAGE_BYTES)}，请先分批保存后继续切片`)
      return false
    }
    setItems((current) => [...current, ...nextItems])
    setPreviewFilter('all')
    window.setTimeout(() => {
      const container = virtualPreviewContainerRef.current
      if (container) container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
    }, 0)
    setStatusText(message)
    return true
  }

  function replacePdfPages(nextPages: PdfPageImage[], sourceId = activePdfSource?.id ?? '') {
    if (!sourceId) return
    setPdfSources((current) => current.map((source) => {
      if (source.id !== sourceId) return source
      revokePdfPages(source.pages)
      return {
        ...source,
        pages: nextPages,
        activePageId: nextPages[0]?.id ?? '',
        cropRect: null,
      }
    }))
  }

  function mergePdfPages(nextPages: PdfPageImage[], sourceId: string) {
    if (!sourceId || !nextPages.length) return
    setPdfSources((current) => current.map((source) => {
      if (source.id !== sourceId) return source
      const pagesByNumber = new Map(source.pages.map((page) => [page.pageNumber, page]))
      for (const page of nextPages) {
        const previous = pagesByNumber.get(page.pageNumber)
        if (previous && previous.id !== page.id) revokePdfPages([previous])
        pagesByNumber.set(page.pageNumber, page)
      }
      const pages = [...pagesByNumber.values()].sort((left, right) => left.pageNumber - right.pageNumber)
      return {
        ...source,
        pages,
        activePageId: (source.activePageId || pages[0]?.id) ?? '',
      }
    }))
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
    const pageSource = pdfPageSourceMeta(page, 'page')
    const previewUrl = previewUrlForFile(page.file)
    return {
      id: randomId(),
      order: nextOrder(),
      kind: 'image',
      title: renderImportTitle(titleTemplate, page.sourceFileName, page.pageNumber, '整页', page.pageNumber),
      text: '',
      images: [page.file],
      selected: true,
      sourceLabel: `${page.sourceFileName} · 第 ${page.pageNumber} 页`,
      pageNumber: page.pageNumber,
      targetGroupId: resolvedDefaultTargetGroupId ?? undefined,
      previewUrl,
      previewUrls: [previewUrl],
      sourceMeta: {
        ...pageSource,
        sources: [pageSource],
      },
    }
  }

  function imageFileToPreviewItem(file: File, name: string): DocumentPreviewItem {
    const previewUrl = previewUrlForFile(file)
    return {
      id: randomId(),
      order: nextOrder(),
      kind: 'image',
      title: renderImportTitle(titleTemplate, name, 1, '图片', nextOrderPreviewNumber(items.length)),
      text: '',
      images: [file],
      selected: true,
      sourceLabel: `${name} · 图片`,
      targetGroupId: resolvedDefaultTargetGroupId ?? undefined,
      previewUrl,
      previewUrls: [previewUrl],
      sourceMeta: {
        sourceType: 'image',
        fileName: name,
        sliceMode: 'image',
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
      `${safeBaseName(page.sourceFileName)}-p${padNumber(page.pageNumber)}-${safeFileName(suffix)}.webp`,
      imageOutputFormat,
      imageQuality,
    )
    return croppedPageFileToPreviewItem(page, rect, suffix, file, sourceMeta)
  }

  function croppedPageFileToPreviewItem(
    page: PdfPageImage,
    rect: CropRect,
    suffix: string,
    file: File,
    sourceMeta: Record<string, unknown> = {},
  ) {
    const previewUrl = previewUrlForFile(file)
    const itemSourceMeta = {
      sourceType: 'pdf',
      sourceId: page.sourceId,
      fileName: page.sourceFileName,
      pageNumber: page.pageNumber,
      cropRect: roundCropRect(rect),
      pageSize: { width: Math.round(page.width), height: Math.round(page.height) },
      ...sourceMeta,
    }
    return {
      id: randomId(),
      order: nextOrder(),
      kind: 'image' as const,
      title: renderImportTitle(titleTemplate, page.sourceFileName, page.pageNumber, suffix, nextOrderPreviewNumber(items.length)),
      text: '',
      images: [file],
      selected: true,
      sourceLabel: `${page.sourceFileName} · 第 ${page.pageNumber} 页`,
      pageNumber: page.pageNumber,
      targetGroupId: resolvedDefaultTargetGroupId ?? undefined,
      previewUrl,
      previewUrls: [previewUrl],
      sourceMeta: {
        ...itemSourceMeta,
        sources: [itemSourceMeta],
      },
    }
  }

  function pdfPageSourceMeta(page: PdfPageImage, sliceMode: string) {
    return {
      sourceType: 'pdf',
      sourceId: page.sourceId,
      fileName: page.sourceFileName,
      pageNumber: page.pageNumber,
      pageSize: { width: Math.round(page.width), height: Math.round(page.height) },
      sliceMode,
    }
  }

  async function slicePageByHeight(page: PdfPageImage, heightValue: number) {
    const sliceHeight = Math.max(MIN_CROP_SIZE, Math.round(heightValue || DEFAULT_AUTO_SLICE_HEIGHT))
    const baseRects: CropRect[] = []
    for (let y = 0; y < page.height; y += sliceHeight) {
      const height = Math.min(sliceHeight, page.height - y)
      if (height >= MIN_CROP_SIZE) baseRects.push({ x: 0, y, width: page.width, height })
    }
    const batchItems = await slicePageByHeightWithWorker(page, baseRects, sliceHeight)
    if (batchItems) return batchItems
    const next: DocumentPreviewItem[] = []
    let sliceIndex = 1
    for (const baseRect of baseRects) {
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

  async function slicePageByHeightWithWorker(page: PdfPageImage, baseRects: CropRect[], sliceHeight: number) {
    const slices = await batchSliceImageWithWorker(page.file, baseRects, `${safeBaseName(page.sourceFileName)}-p${padNumber(page.pageNumber)}-slice`, imageOutputFormat, imageQuality, trimBlankMargins, skipBlankSlices)
    if (!slices) return null
    return slices.map((slice, index) => croppedPageFileToPreviewItem(page, slice.rect, `切片 ${index + 1}`, slice.file, {
      sliceMode: 'fixed_height',
      sliceIndex: index + 1,
      sliceHeight,
    }))
  }

  async function slicePageByWhitespace(page: PdfPageImage) {
    const rects = await detectWhitespaceSliceRects(page)
    const fileNamePrefix = `${safeBaseName(page.sourceFileName)}-p${padNumber(page.pageNumber)}`
    const fileNames = rects.map((_, index) => `${fileNamePrefix}-${safeFileName(`智能切片 ${index + 1}`)}.webp`)
    const slices = await batchSliceImageWithWorker(page.file, rects, fileNamePrefix, imageOutputFormat, imageQuality, trimBlankMargins, skipBlankSlices, fileNames)
    if (slices) {
      return slices.map((slice) => {
        const baseRect = rects[slice.sourceIndex] ?? slice.rect
        return croppedPageFileToPreviewItem(page, slice.rect, `智能切片 ${slice.sourceIndex + 1}`, slice.file, {
          sliceMode: 'whitespace',
          sliceIndex: slice.sourceIndex + 1,
          detectedRect: roundCropRect(baseRect),
        })
      })
    }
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
    const bandRects: CropRect[] = []
    for (let y = 0; y < page.height; y += bandHeight) {
      bandRects.push({ x: 0, y, width: page.width, height: Math.min(bandHeight, page.height - y) })
    }
    const batchAnalyses = await batchAnalyzeImageRectsWithWorker(page.file, bandRects, false)
    const ranges: Array<{ start: number; end: number }> = []
    let contentStart: number | null = null
    let lastContentEnd = 0
    let blankRun = 0

    for (const [index, rect] of bandRects.entries()) {
      const stats = batchAnalyses?.[index] ?? await imageRectAnalysis(page.file, page.previewUrl, rect, false)
      const { y, height } = rect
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
      if (index % 18 === 0) await yieldToBrowser()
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
    const nextUrls = new Set(nextItems.flatMap((item) => itemPreviewUrls(item)).filter(Boolean))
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
    const urls = new Set(targetItems.flatMap((item) => itemPreviewUrls(item)).filter(Boolean))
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

  function nextOrder() {
    const order = orderCounterRef.current
    orderCounterRef.current += 1
    return order
  }

  function renderPdfSourcePane(source: PdfSource) {
    return (
      <DocumentImportPdfSourcePane
        active={source.id === activePdfSource?.id}
        cropOverlayStyleFor={cropOverlayStyleFor}
        loading={loading}
        onCropPointerDown={handleCropPointerDown}
        onCropPointerMove={handleCropPointerMove}
        onCropPointerUp={handleCropPointerUp}
        onPageThumbClick={handlePdfPageThumbClick}
        onAddCurrentPage={(sourceId) => { void addSourceCurrentPageToCurrentGallery(sourceId) }}
        source={source}
        viewScale={pdfViewScale}
      />
    )
  }

  return (
    <DialogPortal>
      <section
        className={pdfFullscreen ? 'document-import-overlay pdf-fullscreen-open' : 'document-import-overlay'}
        role="dialog"
        aria-modal="true"
        aria-label="文档导入拆分"
        aria-busy={loading}
        data-dialog-busy={loading ? 'true' : undefined}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeDialog()
        }}
      >
      <div className={pdfFullscreen ? 'document-import-dialog pdf-fullscreen-dialog' : 'document-import-dialog'}>
        <header className="document-import-header">
          <div>
            <span className="eyebrow">文档导入拆分</span>
            <strong>{importDisplayName}</strong>
            <p>
              {groupName ? `当前素材库：${groupName}` : '请先选择素材库'}
              {importDisplaySize ? ` · ${formatFileSize(importDisplaySize)}` : ''}
            </p>
          </div>
          <NativeButton className="native-icon-action" disabled={loading} leadingIcon={<X size={20} />} onClick={closeDialog} title="关闭" />
        </header>

        <ol className="document-import-stages" aria-label="导入进度">
          {['上传', '解析', '识别', '保存'].map((label, index) => (
            <li data-state={index < importWorkflowStage ? 'complete' : index === importWorkflowStage ? 'active' : 'pending'} key={label}>
              <span>{index < importWorkflowStage ? '✓' : index + 1}</span>
              <strong>{label}</strong>
            </li>
          ))}
        </ol>

        <div className="document-import-toolbar">
          <div className="document-toolbar-actions">
            <NativeButton className="native-action-button primary" disabled={disabled || loading} leadingIcon={<Upload size={17} />} onClick={loadDocumentFile} variant="primary">
              选择文档
            </NativeButton>
            <NativeButton className="native-action-button" disabled={disabled || loading} leadingIcon={<ImagePlus size={17} />} onClick={appendPdfSourceFile}>
              追加 PDF
            </NativeButton>
            <NativeButton className="native-action-button" disabled={disabled || loading || !textContent.trim()} leadingIcon={<ListPlus size={17} />} onClick={rebuildTextPreview}>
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
              <label className="native-toggle">
                <NativeTextField
                  type="checkbox"
                  checked={items.length > 0 && selectedItems.length === items.length}
                  onChange={
                    (event) => toggleAll(event.target.checked)}
                />
                <span>全选</span>
              </label>
            </div>

	            <div className="document-random-row">
	              <NativeTextField
	                value={previewSearch}
	                onChange={
	                  (event) => setPreviewSearch(event.target.value)}
	                placeholder="搜索标题、正文或来源"
	                disabled={loading}
	              />
	              <NativeMenu
	                value={previewFilter}
	                onChange={
	                  (event) => setPreviewFilter(event.target.value as PreviewFilter)}
	                disabled={loading}
	              >
	                <option value="all">全部</option>
	                <option value="selected">已选</option>
	                <option value="unselected">未选</option>
	                <option value="text">文本</option>
	                <option value="image">图片</option>
	                <option value="duplicate">重复</option>
	                <option value="warning">需检查</option>
	              </NativeMenu>
	              <NativeTextField
	                value={shuffleSeed}
	                onChange={
	                  (event) => setShuffleSeed(event.target.value)}
	                placeholder="固定随机种子，可留空"
                disabled={loading}
              />
              <NativeButton className="native-icon-action" disabled={loading || items.length < 2} leadingIcon={<Shuffle size={17} />} onClick={
                () => shuffleItems(false)} title="一键打乱" />
	              <NativeButton className="native-icon-action" disabled={loading || items.length < 2} leadingIcon={<RefreshCw size={17} />} onClick={
	                () => shuffleItems(true)} title="刷新重排" />
              <NativeButton
                className="native-action-button"
                disabled={loading || !filteredItems.length}
                onClick={
                  () => toggleFiltered(!filteredItems.every(
                  ({ item }) => item.selected))}
              >
                筛选全选
              </NativeButton>
              <NativeButton className="native-action-button" disabled={loading || items.length < 2} onClick={restoreOriginalOrder}>
                原顺序
              </NativeButton>
            </div>

            <div className="document-import-meta">
              <div className="document-import-estimate">
                <span>待保存 {selectedItems.length} 条</span>
                <span>文本 {importEstimate.textCount} 条</span>
                <span>图片 {importEstimate.imageCount} 张 / {formatFileSize(importEstimate.imageBytes)}</span>
                <span>预计请求 {formatFileSize(importEstimate.estimatedRequestBytes)} / {importEstimate.estimatedBatches} 批</span>
                {importEstimate.imageBytes > MAX_DIRECT_SAVE_IMAGE_BYTES ? <b>建议分批直接保存</b> : null}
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
                    {smartSplitPreviewBlocks.map(
                      (block, index) => (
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
	              {filteredItems.length ? visibleFilteredItems.map(
	                ({ item, index }) => {
                  const expanded = expandedIds.has(item.id)
                  const duplicate = duplicateKeys.has(previewDuplicateKey(item))
                  const warning = item.images.some(
                    (file) => file.size > 2 * 1024 * 1024) ||
                    item.text.length > 4000
	                return (
                  <article
                    className={[
                      'document-preview-item',
                      item.selected ? 'selected' : '',
                      item.id === pdfGalleryTarget?.id ? 'current-pdf-gallery' : '',
                    ].filter(Boolean).join(' ')}
                    key={item.id}
                  >
                    <label className="document-preview-check">
                      <NativeTextField
                        type="checkbox"
                        checked={item.selected}
                        onChange={
                          () => toggleItem(item.id)}
                      />
                      <span>{index + 1}</span>
                    </label>
	                    {item.previewUrl ? (
                      <NativeButton
                        className="document-preview-thumb-button"
                        onClick={
                          () => openPreviewItem(item)}
                        title="预览图片"
                      >
                        <img
                          className="document-preview-thumb-image"
                          src={item.previewUrl}
                          alt={item.title}
                          loading="lazy"
                        />
                      </NativeButton>
                    ) : (
                      <FileText size={18} />
                    )}
                    <div className="document-preview-main">
                      <NativeButton
                        type="button"
                        onClick={
                          () => openPreviewItem(item)}
                        title={item.images.length ? '预览图片' : '展开详情'}
                      >
                        {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        <strong>{item.title}</strong>
                      </NativeButton>
	                      <small>
                        {item.kind === 'text' ? formatTextStats(item.text) : imageItemStats(item)}
                        {item.pageNumber ? ` · 第 ${item.pageNumber} 页` : ''}
                        {` · ${itemTargetGroupName(item)}`}
                        {duplicate ? ' · 疑似重复' : ''}
                        {warning ? ' · 需检查' : ''}
	                      </small>
	                    </div>
	                    <div className="document-preview-actions">
                      <NativeMenu
                        className="document-preview-target"
                        title="目标素材库"
                        value={item.targetGroupId ?? ''}
                        onChange={
                          (event) => updateItemTarget(item.id, selectNumberValue(event.target.value))}
                        disabled={loading || !targetGroups.length}
                      >
                        <option value="">默认：{resolvedDefaultTargetGroupId ? targetGroupNames.get(resolvedDefaultTargetGroupId) ?? `素材库 ${resolvedDefaultTargetGroupId}` : '未指定'}</option>
                        {targetGroups.map(
                          (group) => (
                          <option key={group.id} value={group.id}>{group.name}</option>
                        ))}
                      </NativeMenu>
                      {item.images.length ? (
                        <NativeButton
                          className={item.id === pdfGalleryTarget?.id ? 'native-icon-action compact primary' : 'native-icon-action compact'}
                          title="继续裁切到这条多图素材"
                          onClick={
                            () => setPdfGalleryTarget(item)}
                        >
                          <ImagePlus size={14} />
                        </NativeButton>
                      ) : null}
                      <NativeButton className="native-icon-action compact" title="上移" onClick={
                        () => moveItem(item.id, -1)} disabled={index === 0}>
                        <ArrowUp size={14} />
                      </NativeButton>
                      <NativeButton className="native-icon-action compact" title="下移" onClick={
                        () => moveItem(item.id, 1)} disabled={index === items.length - 1}>
                        <ArrowDown size={14} />
                      </NativeButton>
                      <NativeButton className="native-icon-action compact danger" title="删除" onClick={
                        () => removeItem(item.id)}>
                        <Trash2 size={14} />
                      </NativeButton>
                    </div>
                    {item.images.length > 1 ? (
                      <div className="document-gallery-editor">
                        {item.images.map(
                          (image, imageIndex) => (
                          <div
                            className={draggedItemImage?.itemId === item.id && draggedItemImage.imageIndex === imageIndex ? 'document-gallery-editor-item dragging' : 'document-gallery-editor-item'}
                            draggable
                            key={`${item.id}-${image.name}-${imageIndex}`}
                            onDragStart={
                              (event) => handleItemImageDragStart(event, item.id, imageIndex)}
                            onDragOver={
                              (event) => event.preventDefault()}
                            onDrop={
                              (event) => handleItemImageDrop(event, item.id, imageIndex)}
                            onDragEnd={
                              () => setDraggedItemImage(null)}
                          >
                            <NativeButton
                              className="document-gallery-thumb"
                              onClick={
                                () => openPreviewItem(item, imageIndex)}
                              title={`预览第 ${imageIndex + 1} 张图`}
                            >
                              <img src={itemPreviewUrls(item)[imageIndex] ?? item.previewUrl ?? ''} alt={`${item.title} 第 ${imageIndex + 1} 张`} loading="lazy" />
                            </NativeButton>
                            <span>{imageIndex + 1}</span>
                            <div className="button-row">
                              <NativeButton className="native-icon-action compact" title="图片前移" disabled={imageIndex === 0} onClick={
                                () => moveItemImage(item.id, imageIndex, -1)}>
                                <ArrowUp size={13} />
                              </NativeButton>
                              <NativeButton className="native-icon-action compact" title="图片后移" disabled={imageIndex === item.images.length - 1} onClick={
                                () => moveItemImage(item.id, imageIndex, 1)}>
                                <ArrowDown size={13} />
                              </NativeButton>
                              <NativeButton className="native-icon-action compact danger" title="删除这张图" onClick={
                                () => removeItemImage(item.id, imageIndex)}>
                                <Trash2 size={13} />
                              </NativeButton>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {expanded ? (
                      <div className="document-preview-detail">
                        {item.text ? <pre>{item.text}</pre> : null}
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
	                      className="native-action-button primary"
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
	                <small>{pdfState ? `${pdfState.fileName} · ${pdfState.pageCount} 页 · ${pdfSources.length} 个来源 · 已渲染 ${totalRenderedPdfPages} 页 · 预计切片 ${estimatedRenderedSlices}` : '导入 PDF 后可用'}</small>
	              </div>
              <div className="button-row">
                {pdfState ? (
                  <NativeButton
                    className={pdfFullscreen ? 'native-action-button active' : 'native-action-button'}
                    leadingIcon={pdfFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
                    onClick={
                      () => setPdfFullscreen(
                      (current) => !current)}
                    aria-pressed={pdfFullscreen}
                  >
                    {pdfFullscreen ? '退出全屏' : '全屏编辑'}
                  </NativeButton>
                ) : null}
                <NativeButton className="native-action-button" disabled={loading || !pdfPages.length} leadingIcon={<ImagePlus size={17} />} onClick={addRenderedPagesToPreview}>
                  整页加入
                </NativeButton>
                <NativeButton className="native-action-button" disabled={loading || !pdfPages.length} leadingIcon={<ImagePlus size={17} />} onClick={addRenderedPdfPagesToCurrentGallery}>
                  整页入当前
                </NativeButton>
              </div>
            </div>

            {pdfSources.length ? (
              <div className="pdf-source-tabs">
                {pdfSources.map(
                  (source) => (
                  <div className={source.id === primaryPdfSource?.id ? 'pdf-source-tab active' : 'pdf-source-tab'} key={source.id}>
                    <NativeButton type="button" onClick={
                      () => {
                      setActivePdfSourceId(source.id)
                      setPrimaryPdfSourceId(source.id)
                      setDragStart(null)
                    }}>
                      <strong>{source.fileName}</strong>
                      <span>{source.pageCount} 页 · 已渲染 {source.pages.length}</span>
                    </NativeButton>
                    <NativeButton className="native-icon-action compact danger" title="移除 PDF 来源" disabled={loading} onClick={
                      () => removePdfSource(source.id)}>
                      <X size={13} />
                    </NativeButton>
                  </div>
                ))}
                {pdfSources.length > 1 ? (
                  <label className="pdf-compare-select">
                    <span>对照</span>
                    <NativeMenu
                      value={comparisonPdfSource?.id ?? ''}
                      onChange={
                        (event) => setComparisonPdfSourceId(event.target.value)}
                      disabled={loading}
                    >
                      {pdfSources.filter(
                        (source) => source.id !== primaryPdfSource?.id).map(
                        (source) => (
                        <option key={source.id} value={source.id}>{source.fileName}</option>
                      ))}
                    </NativeMenu>
                  </label>
                ) : null}
              </div>
            ) : null}

            <div className="pdf-range-row">
              <label>
                <span>起始页</span>
                <NativeTextField
                  type="number"
                  min={1}
                  max={pdfState?.pageCount ?? 1}
                  value={pageStart}
                  onChange={
                    (event) => setPageStart(Number(event.target.value))}
                  disabled={!pdfState || loading}
                />
              </label>
              <label>
                <span>结束页</span>
                <NativeTextField
                  type="number"
                  min={1}
                  max={pdfState?.pageCount ?? 1}
                  value={pageEnd}
                  onChange={
                    (event) => setPageEnd(Number(event.target.value))}
                  disabled={!pdfState || loading}
                />
              </label>
              <NativeButton className="native-action-button" disabled={!pdfState || loading} leadingIcon={<RefreshCw size={17} />} onClick={renderCurrentPdfRange}>
                渲染页码
              </NativeButton>
              <div className="pdf-zoom-controls" aria-label="PDF 显示缩放">
                <NativeButton className="native-icon-action compact" disabled={!pdfPages.length || pdfViewScale <= PDF_MIN_VIEW_SCALE} title="缩小 PDF" onClick={
                  () => updatePdfViewScale(pdfViewScale - PDF_VIEW_SCALE_STEP)}>
                  <ZoomOut size={15} />
                </NativeButton>
                <span>{pdfViewScaleLabel}</span>
                <NativeButton className="native-icon-action compact" disabled={!pdfPages.length || pdfViewScale >= PDF_MAX_VIEW_SCALE} title="放大 PDF" onClick={
                  () => updatePdfViewScale(pdfViewScale + PDF_VIEW_SCALE_STEP)}>
                  <ZoomIn size={15} />
                </NativeButton>
                <div className="pdf-zoom-presets" aria-label="PDF 缩放预设">
                  {PDF_VIEW_SCALE_PRESETS.map(
                    (scale) => (
                    <NativeButton
                      className={Math.abs(pdfViewScale - scale) < 0.001 ? 'native-action-button compact active' : 'native-action-button compact'}
                      disabled={!pdfPages.length}
                      key={scale}
                      onClick={
                        () => updatePdfViewScale(scale)}
                      type="button"
                    >
                      {Math.round(scale * 100)}%
                    </NativeButton>
                  ))}
                </div>
                <NativeButton className="native-action-button" disabled={!pdfPages.length} onClick={
                  () => updatePdfViewScale(1)}>
                  适宽
                </NativeButton>
              </div>
            </div>

            {pdfPages.length ? (
              <>
                <div className={pdfGalleryTarget ? 'pdf-gallery-session active' : 'pdf-gallery-session'}>
                  <div className="pdf-gallery-session-copy">
                    <strong>当前多图素材</strong>
                    <small>
                      {pdfGalleryTarget
                        ? `${pdfGalleryTarget.title} · ${pdfGalleryTarget.images.length}/${MAX_IMAGES_PER_MATERIAL} 张 · ${itemTargetGroupName(pdfGalleryTarget)}`
                        : '第一次加入会创建一条素材，后续裁切默认追加到这条素材。'}
                    </small>
                  </div>
                  {pdfGalleryTarget ? (
                    <div className="pdf-gallery-session-thumbs">
                      {pdfGalleryTarget.images.map(
                        (image, imageIndex) => (
                        <div className="pdf-gallery-session-thumb-wrap" key={`${pdfGalleryTarget.id}-${image.name}-${imageIndex}`}>
                          <NativeButton
                            className="pdf-gallery-session-thumb"
                            title={`预览第 ${imageIndex + 1} 张图`}
                            onClick={
                              () => openPreviewItem(pdfGalleryTarget, imageIndex)}
                          >
                            <img src={itemPreviewUrls(pdfGalleryTarget)[imageIndex] ?? pdfGalleryTarget.previewUrl ?? ''} alt={`${pdfGalleryTarget.title} 第 ${imageIndex + 1} 张`} loading="lazy" />
                            <span>{imageIndex + 1}</span>
                          </NativeButton>
                          <NativeButton
                            aria-label={`删除第 ${imageIndex + 1} 张图`}
                            className="pdf-gallery-session-thumb-remove native-icon-action compact danger"
                            onClick={
                              (event) => {
                              event.stopPropagation()
                              removeItemImage(pdfGalleryTarget.id, imageIndex)
                            }}
                            title={`删除第 ${imageIndex + 1} 张图`}
                            type="button"
                          >
                            <X size={11} />
                          </NativeButton>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="button-row">
                    <NativeButton className="native-action-button" disabled={!pdfGalleryTarget} leadingIcon={<Eye size={16} />} onClick={previewCurrentPdfGallery}>
                      预览当前素材
                    </NativeButton>
                    <NativeButton className="native-action-button" disabled={loading || !pdfPages.length} leadingIcon={<ImagePlus size={16} />} onClick={addRenderedPdfPagesToCurrentGallery}>
                      已渲染页入当前
                    </NativeButton>
                    <NativeButton className="native-action-button" disabled={loading || !activePdfSource} leadingIcon={<ImagePlus size={16} />} onClick={addCurrentPdfRangePagesToCurrentGallery}>
                      页码入当前
                    </NativeButton>
                    <NativeButton className="native-action-button" disabled={!pdfGalleryTarget} onClick={startNextPdfGalleryItem}>
                      新建下一条素材
                    </NativeButton>
                  </div>
                </div>

                <div className={comparisonPdfSource ? 'pdf-dual-editor' : 'pdf-dual-editor single'}>
                  {primaryPdfSource ? renderPdfSourcePane(primaryPdfSource) : null}
                  {comparisonPdfSource ? renderPdfSourcePane(comparisonPdfSource) : null}
                </div>

                {activePage && cropRect ? (
                  <div className={hasValidCropRect ? 'pdf-crop-selection-panel' : 'pdf-crop-selection-panel invalid'}>
                    <div
                      className="pdf-crop-selection-preview"
                      style={{
                        ...cropPreviewFrameStyle,
                      }}
                    >
                      <img
                        src={activePage.previewUrl}
                        alt="当前框选预览"
                        draggable={false}
                        style={{
                          display: 'block',
                          maxWidth: 'none',
                          objectFit: 'fill',
                          ...cropPreviewImageStyle,
                        }}
                      />
                    </div>
                    <div className="pdf-crop-selection-copy">
                      <strong>当前框选</strong>
                      <small>{cropSelectionSummary}</small>
                      <small>保存目标：{pdfGalleryTarget ? itemTargetGroupName(pdfGalleryTarget) : cropTargetGroupName}</small>
                      <small>{pdfGalleryTarget ? '加入后会追加到当前多图素材。' : '加入后会创建一条多图素材，后续裁切自动追加。'}</small>
                      <div className="button-row">
                        <NativeButton
                          className="native-action-button primary"
                          disabled={loading || !hasValidCropRect}
                          leadingIcon={<Check size={17} />}
                          onClick={addCurrentCrop}
                          variant="primary"
                        >
                          {pdfGalleryTarget ? '加入当前素材' : '创建多图素材'}
                        </NativeButton>
                        <NativeButton
                          className="native-action-button"
                          disabled={loading || !hasValidCropRect || selectedImageItems.length !== 1}
                          leadingIcon={<ImagePlus size={17} />}
                          onClick={appendCurrentCropToSelectedImageItem}
                        >
                          追加到左侧选中
                        </NativeButton>
                        <NativeButton
                          className="native-action-button"
                          disabled={loading || !hasValidCropRect || !pdfPages.length}
                          leadingIcon={<ImagePlus size={17} />}
                          onClick={applyCurrentCropToRenderedPages}
                        >
                          多页加入当前素材
                        </NativeButton>
                        <NativeButton
                          className="native-action-button"
                          disabled={loading || !hasValidCropRect || totalRenderedPdfPages < 1}
                          leadingIcon={<ImagePlus size={17} />}
                          onClick={applyCurrentCropToAllPdfSources}
                        >
                          全部来源加入当前素材
                        </NativeButton>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="pdf-slice-actions">
	                  <NativeButton className="native-action-button" disabled={loading || !hasValidCropRect} leadingIcon={<Check size={17} />} onClick={addCurrentCrop}>
	                    {pdfGalleryTarget ? '加入当前' : '创建素材'}
	                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || !hasValidCropRect || selectedImageItems.length !== 1} leadingIcon={<ImagePlus size={17} />} onClick={appendCurrentCropToSelectedImageItem}>
                    追加选中
                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || !hasValidCropRect || !pdfPages.length} leadingIcon={<ImagePlus size={17} />} onClick={applyCurrentCropToRenderedPages}>
                    多页加入
                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || !hasValidCropRect || totalRenderedPdfPages < 1} leadingIcon={<ImagePlus size={17} />} onClick={applyCurrentCropToAllPdfSources}>
                    全部来源
                  </NativeButton>
	                  <label>
                    <span>切片高度</span>
                    <NativeTextField
                      type="number"
                      min={MIN_CROP_SIZE}
                      value={autoSliceHeight}
                      onChange={
                        (event) => setAutoSliceHeight(Number(event.target.value))}
                      disabled={loading}
                    />
                  </label>
                  <NativeButton className="native-action-button" disabled={loading || !activePage} leadingIcon={<ListPlus size={17} />} onClick={autoSliceActivePage}>
                    切当前页
                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || !pdfPages.length} leadingIcon={<ListPlus size={17} />} onClick={autoSliceRenderedPages}>
                    切已渲染页
                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || !activePage} leadingIcon={<ListPlus size={17} />} onClick={smartSliceActivePage}>
                    智能当前页
                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || !pdfPages.length} leadingIcon={<ListPlus size={17} />} onClick={smartSliceRenderedPages}>
                    智能已渲染页
                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || !activePdfSource} leadingIcon={<ImagePlus size={17} />} onClick={addCurrentPdfAllPagesToCurrentGallery}>
                    当前PDF全部页
                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || pdfSources.length < 1} leadingIcon={<ImagePlus size={17} />} onClick={addAllPdfSourcesPagesToCurrentGallery}>
                    全部PDF来源
                  </NativeButton>
                  <NativeButton className="native-action-button" disabled={loading || selectedImageItems.length < 2} leadingIcon={<ImagePlus size={17} />} onClick={mergeSelectedImages}>
                    合并选中
                  </NativeButton>
                </div>
              </>
            ) : (
              <div className="document-pdf-empty">
                <ImagePlus size={30} />
                <span>{pdfState ? 'PDF 已读取，点击“渲染页码”生成页面图片；大文件建议先渲染 1 页或降低渲染倍率。' : '导入 PDF 后可渲染页面、整页加入、框选裁剪或按固定高度自动切片。'}</span>
              </div>
            )}
          </section>

          <aside className="document-import-inspector" aria-label="导入设置">
            <div className="document-import-section-head">
              <div>
                <strong>导入设置</strong>
                <small>{isPdfImportMode ? 'PDF 图片保存、页码分发和输出预设' : '拆分、分发和输出预设'}</small>
              </div>
            </div>

            {!isPdfImportMode ? (
              <section className="document-inspector-section">
                <div className="document-inspector-title">
                  <strong>拆分策略</strong>
                  <small>{splitOptions.mode === 'smart' ? '智能分隔会生成解释和置信度' : '导入后可随时重新拆分'}</small>
                </div>
                <div className="document-inspector-grid">
                  <label>
                    <span>拆分方式</span>
                    <NativeMenu
                      value={splitOptions.mode}
                      onChange={
                        (event) =>
                        setSplitOptions(
                          (current) => ({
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
                    </NativeMenu>
                  </label>
                  <label>
                    <span>智能模式</span>
                    <NativeMenu
                      value={splitOptions.smartMode ?? 'balanced'}
                      onChange={
                        (event) =>
                        setSplitOptions(
                          (current) => ({
                          ...current,
                          smartMode: event.target.value as SmartSeparatorMode,
                        }))
                      }
                      disabled={loading || splitOptions.mode !== 'smart'}
                    >
                      <option value="conservative">保守</option>
                      <option value="balanced">均衡</option>
                      <option value="aggressive">激进</option>
                    </NativeMenu>
                  </label>
                  <label className="wide">
                    <span>分隔符</span>
                    <NativeTextField
                      value={splitOptions.separator}
                      onChange={
                        (event) =>
                        setSplitOptions(
                          (current) => ({ ...current, separator: event.target.value }))
                      }
                      disabled={loading}
                    />
                  </label>
                  <label>
                    <span>最小字数</span>
                    <NativeTextField
                      type="number"
                      min={0}
                      value={splitOptions.minChars}
                      onChange={
                        (event) =>
                        setSplitOptions(
                          (current) => ({ ...current, minChars: Number(event.target.value) }))
                      }
                      disabled={loading}
                    />
                  </label>
                  <label>
                    <span>最大字数</span>
                    <NativeTextField
                      type="number"
                      min={80}
                      value={splitOptions.maxChars}
                      onChange={
                        (event) =>
                        setSplitOptions(
                          (current) => ({ ...current, maxChars: Number(event.target.value) }))
                      }
                      disabled={loading}
                    />
                  </label>
                </div>
              </section>
            ) : null}

            <section className="document-inspector-section">
              <div className="document-inspector-title">
                <strong>{isPdfImportMode ? 'PDF 保存目标' : '分发规则'}</strong>
                <small>{isPdfImportMode ? '确认图片保存素材库，支持按页码或选中项批量指定' : '按默认库、页码、关键词或当前选择批量指定目标'}</small>
              </div>
              {isPdfImportMode ? (
                <div className="document-target-summary">
                  <div>
                    <span>默认保存到</span>
                    <strong>{cropTargetGroupName}</strong>
                  </div>
                  <div>
                    <span>{selectedItems.length ? `已选 ${selectedItems.length} 块 / ${selectedImageCount} 张图` : '当前选择'}</span>
                    <strong>{selectedTargetSummary}</strong>
                  </div>
                </div>
              ) : null}
              <div className="document-distribution-panel">
                <label>
                  <span>默认目标库</span>
                  <NativeMenu
                    value={defaultTargetGroupId}
                    onChange={
                      (event) => setDefaultTargetGroupId(selectNumberValue(event.target.value))}
                    disabled={loading || !targetGroups.length}
                  >
                    {targetGroups.map(
                      (group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </NativeMenu>
                </label>
                <label>
                  <span>页码从</span>
                  <NativeTextField
                    type="number"
                    min={1}
                    value={rangeStart}
                    onChange={
                      (event) => setRangeStart(Number(event.target.value))}
                    disabled={loading}
                  />
                </label>
                <label>
                  <span>页码到</span>
                  <NativeTextField
                    type="number"
                    min={1}
                    value={rangeEnd}
                    onChange={
                      (event) => setRangeEnd(Number(event.target.value))}
                    disabled={loading}
                  />
                </label>
                <label>
                  <span>分发到</span>
                  <NativeMenu
                    value={rangeTargetGroupId}
                    onChange={
                      (event) => setRangeTargetGroupId(selectNumberValue(event.target.value))}
                    disabled={loading || !targetGroups.length}
                  >
                    {targetGroups.map(
                      (group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </NativeMenu>
                </label>
                <NativeButton className="native-action-button" onClick={applyTargetToPageRange} disabled={loading || !targetGroups.length}>
                  按页码分发
                </NativeButton>
                {!isPdfImportMode ? (
                  <>
                    <label className="wide">
                      <span>标题/正文关键词</span>
                      <NativeTextField
                        value={keywordRule}
                        onChange={
                          (event) => setKeywordRule(event.target.value)}
                        placeholder="例如：核心方法"
                        disabled={loading}
                      />
                    </label>
                    <label>
                      <span>分发到</span>
                      <NativeMenu
                        value={keywordTargetGroupId}
                        onChange={
                          (event) => setKeywordTargetGroupId(selectNumberValue(event.target.value))}
                        disabled={loading || !targetGroups.length}
                      >
                        {targetGroups.map(
                          (group) => (
                          <option key={group.id} value={group.id}>{group.name}</option>
                        ))}
                      </NativeMenu>
                    </label>
                    <NativeButton className="native-action-button" onClick={applyTargetByKeyword} disabled={loading || !keywordRule.trim() || !targetGroups.length}>
                      按关键词分发
                    </NativeButton>
                  </>
                ) : null}
                <label>
                  <span>选中分发到</span>
                  <NativeMenu
                    value={selectedTargetGroupId}
                    onChange={
                      (event) => setSelectedTargetGroupId(selectNumberValue(event.target.value))}
                    disabled={loading || !targetGroups.length}
                  >
                    {targetGroups.map(
                      (group) => (
                      <option key={group.id} value={group.id}>{group.name}</option>
                    ))}
                  </NativeMenu>
                </label>
                <NativeButton className="native-action-button" onClick={applyTargetToSelected} disabled={loading || !selectedItems.length || !targetGroups.length}>
                  应用选中
                </NativeButton>
              </div>
            </section>

            <section className="document-inspector-section">
              <div className="document-inspector-title">
                <strong>PDF 输出</strong>
                <small>当前预设 {selectedPreset ? importPresets.find(
                  (preset) => preset.id === selectedPreset)?.name ?? '已选择' : '未选择'}</small>
              </div>
              <div className="pdf-slice-actions document-inspector-grid">
                <label>
                  <span>渲染倍率</span>
                  <NativeTextField
                    type="number"
                    min={0.8}
                    max={3}
                    step={0.05}
                    value={renderScale}
                    onChange={
                      (event) => setRenderScale(Number(event.target.value))}
                    disabled={loading}
                  />
                </label>
                <label>
                  <span>图片格式</span>
                  <NativeMenu
                    value={imageOutputFormat}
                    onChange={
                      (event) => setImageOutputFormat(event.target.value as ImageOutputFormat)}
                    disabled={loading}
                  >
                    <option value="image/webp">WebP</option>
                    <option value="image/jpeg">JPEG</option>
                    <option value="image/png">PNG</option>
                  </NativeMenu>
                </label>
                <label>
                  <span>图片质量</span>
                  <NativeTextField
                    type="number"
                    min={0.5}
                    max={1}
                    step={0.05}
                    value={imageQuality}
                    onChange={
                      (event) => setImageQuality(Number(event.target.value))}
                    disabled={loading}
                  />
                </label>
                <label className="wide">
                  <span>标题模板</span>
                  <NativeTextField
                    value={titleTemplate}
                    onChange={
                      (event) => setTitleTemplate(event.target.value)}
                    disabled={loading}
                  />
                </label>
                <label>
                  <span>预设名</span>
                  <NativeTextField
                    value={presetName}
                    onChange={
                      (event) => setPresetName(event.target.value)}
                    placeholder="保存导入参数"
                    disabled={loading}
                  />
                </label>
                <label>
                  <span>当前预设</span>
                  <NativeMenu
                    value={selectedPreset}
                    onChange={
                      (event) => {
                      setSelectedPreset(event.target.value)
                      applyImportPreset(event.target.value)
                    }}
                    disabled={loading}
                  >
                    <option value="">未选择</option>
                    {importPresets.map(
                      (preset) => (
                      <option key={preset.id} value={preset.id}>{preset.name}</option>
                    ))}
                  </NativeMenu>
                </label>
                <label className="native-toggle">
                  <NativeTextField
                    type="checkbox"
                    checked={skipBlankSlices}
                    onChange={
                      (event) => setSkipBlankSlices(event.target.checked)}
                    disabled={loading}
                  />
                  <span>跳过空白</span>
                </label>
                <label className="native-toggle">
                  <NativeTextField
                    type="checkbox"
                    checked={trimBlankMargins}
                    onChange={
                      (event) => setTrimBlankMargins(event.target.checked)}
                    disabled={loading}
                  />
                  <span>裁掉空边</span>
                </label>
                <NativeButton className="native-action-button" onClick={saveCurrentPreset} disabled={loading} leadingIcon={<Save size={17} />}>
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
	            <NativeButton className="native-action-button" disabled={loading} onClick={closeDialog}>
	              取消
	            </NativeButton>
	            <NativeButton className="native-action-button danger-text" disabled={loading || !selectedItems.length} leadingIcon={<Trash2 size={17} />} onClick={removeSelectedItems} variant="danger">
	              删除选中
	            </NativeButton>
            {lastReport ? (
              <NativeButton className="native-action-button" disabled={loading} leadingIcon={<Download size={17} />} onClick={exportLastReport}>
                导出报告
              </NativeButton>
            ) : null}
	            <NativeButton className="native-action-button" disabled={disabled || loading || !selectedItems.length} leadingIcon={<ListPlus size={17} />} onClick={addSelectedToDrafts}>
              加入待保存
            </NativeButton>
            <NativeButton className="native-action-button primary" disabled={disabled || loading || !selectedItems.length} leadingIcon={<Save size={17} />} onClick={saveSelectedDirectly} variant="primary">
              直接保存
            </NativeButton>
          </div>
        </footer>
      </div>
      {imageViewer ? (
        <ImagePreviewViewer
          viewer={imageViewer}
          onClose={
            () => setImageViewer(null)}
          onMove={moveImageViewer}
        />
      ) : null}
      </section>
    </DialogPortal>
  )

  async function ensurePdfPagesForRange(source: PdfSource, fromPage: number, toPage: number, jobId: number) {
    const pdf = pdfDocumentsRef.current.get(source.id)
    if (!pdf) throw new Error(`PDF 来源不可用：${source.fileName}`)
    const range = normalizePageRange(fromPage, toPage, source.pageCount)
    const pageNumbers = pageNumberRange(range.from, range.to)
    const pagesByNumber = new Map(source.pages.map((page) => [page.pageNumber, page]))
    const missingPageNumbers = pageNumbers.filter((pageNumber) => !pagesByNumber.has(pageNumber))

    for (let index = 0; index < missingPageNumbers.length; index += pdfRenderLimit) {
      if (!isCurrentDocumentJob(jobId)) return []
      const batch = missingPageNumbers.slice(index, index + pdfRenderLimit)
      const first = batch[0] ?? range.from
      const last = batch.at(-1) ?? first
      setStatusText(`正在渲染 ${source.fileName} 第 ${first}-${last} 页`)
      const renderedPages = await renderPdfPageNumbers(pdf, source.id, source.fileName, batch, () => isCurrentDocumentJob(jobId), (pageNumber) => {
        setStatusText(`正在渲染 ${source.fileName} 第 ${pageNumber}/${source.pageCount} 页`)
      })
      if (!isCurrentDocumentJob(jobId)) {
        revokePdfPages(renderedPages)
        return []
      }
      renderedPages.forEach((page) => pagesByNumber.set(page.pageNumber, page))
      mergePdfPages(renderedPages, source.id)
      await yieldToBrowser()
    }

    return pageNumbers
      .map((pageNumber) => pagesByNumber.get(pageNumber))
      .filter((page): page is PdfPageImage => Boolean(page))
  }

  async function renderPdfPages(
    pdf: PdfDocumentLike,
    sourceId: string,
    name: string,
    fromPage: number,
    toPage: number,
    shouldContinue: () => boolean = () => true,
    onProgress?: (pageNumber: number) => void,
  ) {
    return renderPdfPageNumbers(pdf, sourceId, name, pageNumberRange(fromPage, toPage), shouldContinue, onProgress)
  }

  async function renderPdfPageNumbers(
    pdf: PdfDocumentLike,
    sourceId: string,
    name: string,
    pageNumbers: number[],
    shouldContinue: () => boolean = () => true,
    onProgress?: (pageNumber: number) => void,
  ) {
    const pages: PdfPageImage[] = []
    try {
      for (const [index, pageNumber] of pageNumbers.entries()) {
        if (!shouldContinue()) break
        onProgress?.(pageNumber)
        const page = await renderPdfPageImage(pdf, sourceId, name, pageNumber)
        pages.push(page)
        if ((index + 1) % 2 === 0) await yieldToBrowser()
      }
      return pages
    } catch (error) {
      revokePdfPages(pages)
      throw error
    }
  }

  async function renderPdfPageImage(pdf: PdfDocumentLike, sourceId: string, name: string, pageNumber: number) {
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: renderScale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建 PDF 渲染画布')
    context.fillStyle = PDF_RENDER_BACKGROUND
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ background: PDF_RENDER_BACKGROUND, canvas, canvasContext: context, viewport }).promise
    const blob = await canvasToImageBlob(canvas, 'image/webp', 0.9)
    const file = new File([blob], withImageExtension(`${safeBaseName(name)}-p${padNumber(pageNumber)}`, blob.type), {
      type: blob.type,
    })
    return {
      id: `pdf-page-${pageNumber}-${randomId()}`,
      sourceId,
      sourceFileName: name,
      file,
      pageNumber,
      previewUrl: trackPageUrl(URL.createObjectURL(file)),
      width: canvas.width,
      height: canvas.height,
    }
  }
}

function yieldToBrowser() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0))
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

function cropOverlayStyleFor(page: PdfPageImage | null, rect: CropRect | null) {
  if (!page || !rect) return null
  return {
    left: `${(rect.x / page.width) * 100}%`,
    top: `${(rect.y / page.height) * 100}%`,
    width: `${(rect.width / page.width) * 100}%`,
    height: `${(rect.height / page.height) * 100}%`,
  }
}

function cropPreviewFrameStyleFor(page: PdfPageImage | null, rect: CropRect | null) {
  if (!page || !rect) return undefined
  return { aspectRatio: `${Math.max(1, Math.round(rect.width))} / ${Math.max(1, Math.round(rect.height))}` }
}

function cropPreviewImageStyleFor(page: PdfPageImage | null, rect: CropRect | null) {
  if (!page || !rect) return undefined
  return {
    width: `${(page.width / Math.max(1, rect.width)) * 100}%`,
    height: `${(page.height / Math.max(1, rect.height)) * 100}%`,
    transform: `translate(-${(rect.x / page.width) * 100}%, -${(rect.y / page.height) * 100}%)`,
    transformOrigin: 'top left',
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

function normalizePageRange(start: number, end: number, pageCount: number) {
  const from = clampPage(Math.min(start, end), pageCount)
  const to = clampPage(Math.max(start, end), pageCount)
  return { from, to }
}

function pageNumberRange(fromPage: number, toPage: number) {
  const from = Math.min(fromPage, toPage)
  const to = Math.max(fromPage, toPage)
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)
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

function optionalFileSizeLimit(value: unknown) {
  const size = Number(value)
  return Number.isFinite(size) && size > 0 ? Math.floor(size) : null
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
  if (item.images.length) return `image:${item.images.map(
    (file) => `${file.type}:${file.size}`).join('|')}`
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
    return item.images.some((file) => file.size > 2 * 1024 * 1024) || item.text.length > 4000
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

function imageItemStats(item: DocumentPreviewItem) {
  const textStats = item.text.trim() ? ` · ${formatTextStats(item.text)}` : ''
  return `${item.images.length} 张图片${textStats}`
}

function isSupportedImageImport(fileName: string, mimeType: string) {
  return isImageMimeType(mimeType) || /\.(?:png|jpe?g|webp)$/i.test(fileName)
}

function isPdfImportFile(file: { fileName: string; type: string }) {
  return /\.pdf$/i.test(file.fileName) || file.type === 'application/pdf'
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
  const tags = item.kind === 'text' ? ['来源_文档'] : item.pageNumber ? ['来源_pdf'] : ['来源_图片']
  if (item.images.length > 1) tags.push('多图素材')
  if (item.pageNumber) tags.push(`第${item.pageNumber}页`)
  return tags
}

function itemImageSources(item: DocumentPreviewItem): Record<string, unknown>[] {
  const sourceMeta = item.sourceMeta ?? {}
  const sources = Array.isArray(sourceMeta.sources)
    ? sourceMeta.sources.filter((source): source is Record<string, unknown> => Boolean(source) && typeof source === 'object')
    : []
  if (sources.length) {
    return item.images.map((_, index) => ({
      ...sources[Math.min(index, sources.length - 1)],
      imageIndex: index,
    }))
  }
  return item.images.map((_, index) => ({
    ...sourceMeta,
    sourceLabel: item.sourceLabel,
    pageNumber: item.pageNumber ?? null,
    imageIndex: index,
  }))
}

function itemPreviewUrls(item: DocumentPreviewItem) {
  if (item.previewUrls?.length) return item.previewUrls
  return item.previewUrl ? [item.previewUrl] : []
}

function gallerySourceMeta(sources: Record<string, unknown>[], sourceLabel: string) {
  const normalizedSources: Record<string, unknown>[] = sources.map((source, index) => ({
    ...source,
    imageIndex: index,
  }))
  const fileNames = uniqueSourceLabels(normalizedSources.map((source) => `${source['fileName'] ?? ''}`).filter(Boolean))
  return {
    sourceType: 'pdf-gallery',
    sourceLabel,
    fileNames,
    imageCount: normalizedSources.length,
    sources: normalizedSources,
  }
}

function uniqueSourceLabels(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function summarizeSelectedTargets(
  items: DocumentPreviewItem[],
  groupNames: Map<number, string>,
  fallbackGroupId: number | null,
) {
  const counts = new Map<string, number>()
  items.forEach((item) => {
    const targetGroupId = item.targetGroupId ?? fallbackGroupId
    const targetName = targetGroupId ? groupNames.get(targetGroupId) ?? `素材库 ${targetGroupId}` : '未指定素材库'
    counts.set(targetName, (counts.get(targetName) ?? 0) + 1)
  })
  const parts = [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 2)
    .map(([name, count]) => `${name} ${count} 块`)
  return counts.size > 2 ? `${parts.join('，')}，另 ${counts.size - 2} 个素材库` : parts.join('，')
}

function withSourceTags(title: string, tags: string[]) {
  const suffix = tags.map((tag) => `#${tag}`).join(' ')
  return suffix ? `${title} ${suffix}`.trim() : title
}

function selectedPresetName(presets: DocumentImportPreset[], presetId: string) {
  return presets.find((preset) => preset.id === presetId)?.name ?? ''
}

function writeLocalStorageItem(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 导入预设和报告属于辅助信息，存储失败时不应影响当前导入流程。
  }
}

function writeImportReport(report: ImportReport) {
  try {
    const current = JSON.parse(window.localStorage.getItem(IMPORT_REPORTS_KEY) ?? '[]')
    const reports = Array.isArray(current) ? current : []
    writeLocalStorageItem(IMPORT_REPORTS_KEY, JSON.stringify([report, ...reports].slice(0, 80)))
  } catch {
    writeLocalStorageItem(IMPORT_REPORTS_KEY, JSON.stringify([report]))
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
