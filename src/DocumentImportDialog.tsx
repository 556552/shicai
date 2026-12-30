import { writableMaterialLibraryTargets } from './modules/materialLibraryModes'
import { PreviewTargetGroupMenu } from './DocumentPreviewTargetGroupMenu'
import { DocumentImportEmptyState } from './DocumentImportEmptyState'
import { scrollableKeyDown } from './ui/scrollableKeyboard'
import { useInitialDocumentFile } from './modules/useDocumentImportFocus'
import { useScopedDialogA11y } from './modules/dialogA11y'
import { useUnsavedChangesGuard } from './modules/useUnsavedChangesGuard'
// Apple native command contract evidence: 'fetch_web_document'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ClipboardPaste,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  ImagePlus,
  ListPlus,
  Globe2,
  GitBranch,
  Maximize2,
  Minimize2,
  RefreshCw,
  Save,
  Shuffle,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { pickBrowserFiles } from './backend'
import {
  codeRepositoryImportStatus,
  codeRepositoryPreviewBlocks,
} from './codeRepositoryImport'
import './styles/apple-document-import.css'
import {
  DEFAULT_DOCUMENT_SPLIT_OPTIONS,
  DEFAULT_SMART_SEPARATOR_OPTIONS,
  DOCUMENT_IMPORT_ACCEPT,
  documentSourceType,
  previewSmartDocumentText,
  readingDocumentBlocks,
  shuffleDocumentItems,
  splitDocumentText,
  type DocumentImportDraft,
  type DocumentSaveResult,
  type DocumentSplitMode,
  type DocumentSplitOptions,
  type SmartSeparatorMode,
  type SmartSeparatorResult,
} from './documentImport'
import { readingDocumentSectionBlocks, type DocumentReadingBlock, type DocumentReadingSections } from './documentReadingSections'
import {
  documentSnapshotMetadata,
  readClipboardImportDocument,
  readFetchedWebDocument,
  readImportDocument,
  readableDocumentFromClipboardText,
  type DocumentSourceMetadata,
  type ReadableImportDocument,
} from './documentReaders'
import {
  readDocumentImportPresets,
  writeDocumentImportPresets,
  type DocumentImportPreset,
  type ImageOutputFormat,
} from './documentImportPresets'
import { loadPdfDocument, type PdfDocumentLike } from './pdfDocumentLoader'
import { AsyncResourceCache } from './modules/asyncResourceCache'
import {
  DialogPortal,
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeCheckbox, NativeTextField,
  useDismissTransition
} from './ui/native'
import { BufferedSearchField } from './ui/BufferedSearchField'
import { DocumentImportPdfSourcePane } from './DocumentImportPdfSourcePane'
import { liveRegionRole } from './modules/a11yStatus'
import { DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS } from './modules/appRuntimeConstants'
import { trackProductEvent, useSourceBackend } from './modules/backendHooks'
import { formatFileSize, MAX_IMAGES_PER_MATERIAL, type DocumentImportPolicy } from './modules/appSupport'
import {
  cropOverlayStyleFor,
  cropPreviewFrameStyleFor,
  cropPreviewImageStyleFor,
  imagePoint,
  fixedHeightSliceRects,
  mergeNearbySliceRects,
  MIN_CROP_SIZE,
  normalizeCropRect,
  roundCropRect,
  scaleCropRect,
  type CropRect,
  type PdfPageImage,
} from './modules/documentImportCropGeometry'
import {
  canvasToImageBlob,
  cropImageFileFromPage,
  imageRectAnalysis,
  isBlankImageFileRect,
  trimImageFileRect,
} from './modules/documentImportImageProcessing'
import {
  clampNumber,
  clampPage,
  downloadJson,
  DocumentPreviewMetricsCache,
  errorMessage,
  gallerySourceMeta,
  imageItemStats,
  isPdfImportFile,
  isSmallScreen,
  isSupportedImageImport,
  itemImageSources,
  itemPreviewUrls,
  matchesPreviewFilter,
  nextOrderPreviewNumber,
  normalizedImageMimeType,
  normalizePageRange,
  numberOrEmpty,
  padNumber,
  pageNumberRange,
  randomId,
  renderImportTitle,
  resolveTargetGroupId,
  safeBaseName,
  safeFileName,
  selectNumberValue,
  selectedPresetName,
  smartConfidenceLabel,
  smartImportStatus,
  smartSplitSignature,
  sourceMetadataText,
  sourceTags,
  summarizeSelectedTargets,
  uniqueSourceLabels,
  useVirtualPreviewWindow,
  withImageExtension,
  withSourceTags,
  writeImportReport,
  yieldToBrowser,
  type DocumentPreviewItem,
  type DocumentTargetGroup,
  type ImportReport,
  type PreviewFilter,
} from './modules/documentImportPreviewSupport'
import { batchAnalyzeImageRectsWithWorker, batchSliceImageWithWorker } from './modules/importImageWorkerClient'
import { ImagePreviewViewer } from './resultView'
import type { ImageViewerState, PreviewImage } from './resultTypes'
import { preparePdfRenderSource, releasePdfRenderSource, renderPdfPagesWithWorker } from './pdfRenderWorkerClient'
import { constrainedPdfRenderSize } from './pdfRenderProtocol'
import { PDF_VIEW_SCALE_PRESETS, PDF_MIN_VIEW_SCALE, PDF_MAX_VIEW_SCALE, PDF_VIEW_SCALE_STEP, readPdfViewScale, writePdfViewScale } from './modules/documentPdfViewPreferences'

type DocumentImportDialogProps = {
  disabled: boolean
  groups: DocumentTargetGroup[]
  groupName: string | null
  importPolicy: DocumentImportPolicy
  selectedGroupId: number | null
  initialFile?: File
  onAddDrafts: (drafts: DocumentImportDraft[]) => boolean
  onClose: () => void
  onNotice: (message: string) => void
  onSaveDrafts: (drafts: DocumentImportDraft[]) => Promise<DocumentSaveResult>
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
const MAX_RENDER_PAGES_DESKTOP = 12
const MAX_RENDER_PAGES_MOBILE = 4

export function DocumentImportDialog({
  disabled,
  groups,
  groupName,
  importPolicy,
  selectedGroupId,
  initialFile,
  onAddDrafts,
  onClose,
  onNotice,
  onSaveDrafts,
}: DocumentImportDialogProps) {
  const sourceBackend = useSourceBackend()
  const overlayRef = useRef<HTMLElement>(null)
  const savingRef = useRef(false)
  const [saving, setSaving] = useState(false)
  const [fileName, setFileName] = useState('')
  const [fileSize, setFileSize] = useState(0)
  const [textContent, setTextContent] = useState('')
  const readingSectionsRef = useRef<DocumentReadingSections | null>(null)
  const [sourceUrlInput, setSourceUrlInput] = useState('')
  const [repositorySourceInput, setRepositorySourceInput] = useState('')
  const [repositoryRefInput, setRepositoryRefInput] = useState('HEAD')
  const [repositorySplitMode, setRepositorySplitMode] = useState<'symbol' | 'file'>('symbol')
  const [advancedSourcesOpen, setAdvancedSourcesOpen] = useState(false)
  const [documentMetadata, setDocumentMetadata] = useState<DocumentSourceMetadata | null>(null)
  const [readingMode, setReadingMode] = useState(false)
  const [splitOptions, setSplitOptions] = useState<DocumentSplitOptions>(DEFAULT_DOCUMENT_SPLIT_OPTIONS)
  const [items, setItems] = useState<DocumentPreviewItem[]>([])
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [shuffleSeed, setShuffleSeed] = useState('')
  const [shuffleRound, setShuffleRound] = useState(0)
  const [pdfSources, setPdfSources] = useState<PdfSource[]>([])
  const [activePdfSourceId, setActivePdfSourceId] = useState('')
  const [primaryPdfSourceId, setPrimaryPdfSourceId] = useState('')
  const [comparisonPdfSourceId, setComparisonPdfSourceId] = useState('')
  const dragStartRef = useRef<{ sourceId: string; x: number; y: number } | null>(null)
  const dragRectRef = useRef<CropRect | null>(null)
  const [draggedItemImage, setDraggedItemImage] = useState<{ itemId: string; imageIndex: number } | null>(null)
  const [activePdfGalleryItemId, setActivePdfGalleryItemId] = useState('')
  const [autoSliceHeight, setAutoSliceHeight] = useState(DEFAULT_AUTO_SLICE_HEIGHT)
  const [previewSearch, setPreviewSearch] = useState('')
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all')
  const [renderScale, setRenderScale] = useState(PDF_RENDER_SCALE)
  const [pdfDisplayRevision, setPdfDisplayRevision] = useState(0)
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
  const [statusText, setStatusText] = useState('请选择文本、DOCX、EPUB、HTML、PDF、图片或输入网址')
  const [sourceRetry, setSourceRetry] = useState<'url' | 'repository' | null>(null)
  const [smartSplitPreview, setSmartSplitPreview] = useState<SmartDocumentSplitPreview | null>(null)
  const [imageViewer, setImageViewer] = useState<ImageViewerState | null>(null)
  const [pdfFullscreen, setPdfFullscreen] = useState(false)
  const [pdfViewScale, setPdfViewScale] = useState(readPdfViewScale)
  const pdfDocumentsRef = useRef(new AsyncResourceCache<string, File, PdfDocumentLike>((pdf) => pdf.destroy?.()))
  const pdfFilesRef = useRef<Map<string, File>>(new Map())
  const pdfWorkerSourcesRef = useRef<Set<string>>(new Set())
  const pageUrlsRef = useRef<string[]>([])
  const itemUrlsRef = useRef<string[]>([])
  const documentJobRef = useRef(0)
  const documentAbortRef = useRef<AbortController | null>(null)
  const orderCounterRef = useRef(0)
  const analyticsFlowIdRef = useRef(randomId())
  const lastTrackedWorkflowStageRef = useRef(0)

  const selectedItems = useMemo(
    () => items.filter((item) => item.selected),
    [items],
  )
  const targetGroups = useMemo(() => {
    if (groups.length) return writableMaterialLibraryTargets(groups)
    return selectedGroupId ? [{ id: selectedGroupId, name: groupName ?? `素材库 ${selectedGroupId}`, path: groupName ?? `素材库 ${selectedGroupId}` }] : []
  }, [groupName, groups, selectedGroupId])
  const targetGroupNames = useMemo(
    () => new Map(targetGroups.map((group) => [group.id, group.path ?? group.name])),
    [targetGroups],
  )
  const resolvedDefaultTargetGroupId = resolveTargetGroupId(defaultTargetGroupId, selectedGroupId, targetGroups)
  const selectedImageItems = selectedItems.filter((item) => item.images.length > 0)
  const activePdfGalleryItem = items.find((item) => item.id === activePdfGalleryItemId && item.images.length > 0) ?? null
  const pdfGalleryTarget = activePdfGalleryItem
  const [previewMetricsCache] = useState(() => new DocumentPreviewMetricsCache())
  const previewMetrics = useMemo(() => previewMetricsCache.summarize(items), [items, previewMetricsCache])
  const { duplicateKeys, estimate: importEstimate } = previewMetrics
  const importWorkflowStage = disabled && items.length ? 3 : loading ? (fileName ? 1 : 0) : items.length ? 2 : 0
  const filteredItems = useMemo(
    () => items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => matchesPreviewFilter(item, previewFilter, previewSearch, duplicateKeys, previewMetrics.keysById.get(item.id))),
    [duplicateKeys, items, previewFilter, previewMetrics, previewSearch],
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
    : fileName || pdfState?.fileName || '文档 / 网页导入当前素材库'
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

  function startDocumentJob() {
    documentAbortRef.current?.abort()
    documentAbortRef.current = new AbortController()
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

  function resetPageUrls() {
    pageUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    pageUrlsRef.current = []
  }

  function resetItemUrls() {
    itemUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    itemUrlsRef.current = []
  }

  function resetTrackedUrls() {
    resetPageUrls()
    resetItemUrls()
  }
  useEffect(() => {
    trackProductEvent('import_opened', {
      correlationId: analyticsFlowIdRef.current,
      step: 'opened',
    })
  }, [])
  useEffect(() => {
    const steps = ['opened', 'parsing', 'preview', 'saving'] as const
    const previous = lastTrackedWorkflowStageRef.current
    if (importWorkflowStage <= previous) return
    for (let index = previous + 1; index <= importWorkflowStage; index += 1) {
      trackProductEvent('import_stage', {
        correlationId: analyticsFlowIdRef.current,
        step: steps[index],
      })
    }
    lastTrackedWorkflowStageRef.current = importWorkflowStage
  }, [importWorkflowStage])
  useEffect(
    () => () => {
      documentJobRef.current += 1
      documentAbortRef.current?.abort()
      pageUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      itemUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      pdfDocumentsRef.current.clear()
      pdfFilesRef.current.clear()
      pdfWorkerSourcesRef.current.forEach(releasePdfRenderSource)
      pdfWorkerSourcesRef.current.clear()
    },
    [],
  )

  useEffect(() => {
    const fallback = targetGroups.find((group) => group.id === selectedGroupId)?.id ?? targetGroups[0]?.id ?? ''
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
    dragStartRef.current = null
    dragRectRef.current = null
    if (renderedPage) {
      setActivePageIdForSource(sourceId, renderedPage.id)
      return
    }
    const pdf = pdfDocumentsRef.current.get(sourceId)
    if (!pdf && !pdfWorkerSourcesRef.current.has(sourceId)) return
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
      if (!isCurrentDocumentJob(jobId)) return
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
    pdfDocumentsRef.current.delete(sourceId)
    pdfFilesRef.current.delete(sourceId)
    pdfWorkerSourcesRef.current.delete(sourceId)
    releasePdfRenderSource(sourceId)
    const nextSources = pdfSources.filter((entry) => entry.id !== sourceId)
    const nextPrimarySourceId = primaryPdfSourceId === sourceId ? nextSources[0]?.id ?? '' : primaryPdfSourceId
    setPdfSources(nextSources)
    if (activePdfSourceId === sourceId) setActivePdfSourceId(nextSources[0]?.id ?? '')
    if (primaryPdfSourceId === sourceId) setPrimaryPdfSourceId(nextPrimarySourceId)
    if (comparisonPdfSourceId === sourceId) setComparisonPdfSourceId(nextSources.find((entry) => entry.id !== nextPrimarySourceId)?.id ?? '')
    if (!nextSources.length) setPdfFullscreen(false)
    dragStartRef.current = null
    dragRectRef.current = null
    setStatusText(nextSources.length ? `已移除 PDF 来源：${source.fileName}` : '已移除所有 PDF 来源，可继续选择文档')
  }

  function resetImportState(clearSourceUrl = true) {
    setSourceRetry(null)
    startDocumentJob()
    setImageViewer(null)
    resetTrackedUrls()
    pdfDocumentsRef.current.clear()
    pdfFilesRef.current.clear()
    pdfWorkerSourcesRef.current.forEach(releasePdfRenderSource)
    pdfWorkerSourcesRef.current.clear()
    orderCounterRef.current = 0
    setFileName('')
    setFileSize(0)
    setTextContent('')
    readingSectionsRef.current = null
    if (clearSourceUrl) setSourceUrlInput('')
    setDocumentMetadata(null)
    setReadingMode(false)
    setItems([])
    setSmartSplitPreview(null)
    setExpandedIds(new Set())
    setShuffleSeed('')
    setShuffleRound(0)
    setPdfSources([])
    setActivePdfSourceId('')
    setPrimaryPdfSourceId('')
    setComparisonPdfSourceId('')
    dragStartRef.current = null
    dragRectRef.current = null
    setDraggedItemImage(null)
    setActivePdfGalleryItemId('')
    setPdfFullscreen(false)
    setPdfViewScale(readPdfViewScale())
    setStatusText('请选择文本、DOCX、EPUB、HTML、PDF、图片或输入网址')
  }

  // 取消保留来源参数，复用已有清理流程停止 PDF/Worker 并忽略迟到结果。
  function cancelDocumentRead() {
    resetImportState(false)
    setLoading(false)
    setStatusText('已取消读取，可重新选择导入来源')
  }

  async function loadDocumentFile(initial?: File) {
    setLoading(true)
    let jobId = startDocumentJob()
    try {
      if (initial && importPolicy.maxFileBytes && initial.size > importPolicy.maxFileBytes) throw new Error(`文档超过当前导入上限 ${formatFileSize(importPolicy.maxFileBytes)}`)
      const importedFiles = initial ? [initial] : await pickBrowserFiles(DOCUMENT_IMPORT_ACCEPT, {
        maxBytes: importPolicy.maxFileBytes,
        maxTotalBytes: importPolicy.maxTotalBytes,
        label: '导入文档',
      })
      if (!isCurrentDocumentJob(jobId)) return
      if (!importedFiles.length) return
      trackProductEvent('import_stage', {
        correlationId: analyticsFlowIdRef.current,
        step: 'reading',
      })
      resetImportState()
      jobId = startDocumentJob()
      if (importedFiles.length > 1) {
        if (!importedFiles.every(isPdfImportFile)) {
          setStatusText('一次选择多个文件时仅支持 PDF，请单独导入其他文档')
          return
        }
        await loadPdfFiles(importedFiles, jobId, false)
        return
      }
      const imported = importedFiles[0]
      if (!imported) return
      setFileName(imported.name)
      setFileSize(imported.size)
      if (isPdfImportFile(imported)) {
        await loadPdfFile(imported, jobId)
        return
      }
      if (isSupportedImageImport(imported.name, imported.type)) {
        loadImageFile(imported, jobId)
        return
      }
      const document = await readImportDocument(imported, {}, documentAbortRef.current?.signal)
      if (!isCurrentDocumentJob(jobId)) return
      applyReadableDocument(document, imported.size)
    } catch (error) {
      if (jobId && !isCurrentDocumentJob(jobId)) return
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (!jobId || isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  async function loadUrlDocument() {
    const requestedUrl = sourceUrlInput.trim()
    if (!requestedUrl) {
      setStatusText('请输入需要导入的网页地址')
      return
    }
    setLoading(true)
    setSourceRetry(null)
    trackProductEvent('import_stage', {
      correlationId: analyticsFlowIdRef.current,
      step: 'reading',
    })
    resetImportState(false)
    setSourceUrlInput(requestedUrl)
    const jobId = startDocumentJob()
    try {
      setStatusText('正在安全读取网页内容')
      const fetched = await sourceBackend.fetchWebDocument(requestedUrl, documentAbortRef.current?.signal)
      if (!isCurrentDocumentJob(jobId)) return
      const document = await readFetchedWebDocument(fetched)
      if (!isCurrentDocumentJob(jobId)) return
      applyReadableDocument(document, new Blob([fetched.html]).size)
    } catch (error) {
      if (!isCurrentDocumentJob(jobId)) return
      // 保留地址和导入参数，用同一入口明确提供失败重试。
      setSourceRetry('url')
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  async function loadClipboardDocument() {
    setLoading(true)
    trackProductEvent('import_stage', {
      correlationId: analyticsFlowIdRef.current,
      step: 'reading',
    })
    resetImportState(false)
    const jobId = startDocumentJob()
    try {
      setStatusText('正在读取剪贴板')
      const document = await readClipboardImportDocument()
      if (!isCurrentDocumentJob(jobId)) return
      applyReadableDocument(document, new Blob([document.content]).size)
    } catch (error) {
      if (!isCurrentDocumentJob(jobId)) return
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  async function handleImportDialogPaste(event: ReactClipboardEvent<HTMLElement>) {
    const target = event.target
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return
    const html = event.clipboardData.getData('text/html')
    const plain = event.clipboardData.getData('text/plain')
    if (!html.trim() && !plain.trim()) return
    event.preventDefault()
    setLoading(true)
    trackProductEvent('import_stage', {
      correlationId: analyticsFlowIdRef.current,
      step: 'reading',
    })
    resetImportState(false)
    const jobId = startDocumentJob()
    try {
      const document = await readableDocumentFromClipboardText(html, plain)
      if (!isCurrentDocumentJob(jobId)) return
      applyReadableDocument(document, new Blob([document.content]).size)
    } catch (error) {
      if (!isCurrentDocumentJob(jobId)) return
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  async function loadCodeRepository() {
    const source = repositorySourceInput.trim()
    const ref = repositoryRefInput.trim() || 'HEAD'
    if (!source) {
      setStatusText('请输入 Git 仓库 HTTPS 地址或已允许的服务器本地路径')
      return
    }
    setLoading(true)
    setSourceRetry(null)
    const jobId = startDocumentJob()
    try {
      setStatusText('正在创建代码仓库只读快照并分析文件结构')
      const result = await sourceBackend.snapshotCodeRepository({
        source,
        ref,
        options: {
          splitMode: repositorySplitMode,
          includeGlobs: [],
          excludeGlobs: [],
          extensions: [],
          maxChunkChars: 24000,
          includeGenerated: false,
        },
        limits: {
          maxFiles: 2000,
          maxFileBytes: 1024 * 1024,
          maxTotalBytes: 32 * 1024 * 1024,
          maxArchiveBytes: 256 * 1024 * 1024,
          maxChunks: 5000,
          gitTimeoutMs: 90000,
        },
      }, documentAbortRef.current?.signal)
      if (!isCurrentDocumentJob(jobId)) return
      const blocks = codeRepositoryPreviewBlocks(result)
      if (!blocks.length) throw new Error('仓库中没有符合当前过滤规则的可导入代码')
      orderCounterRef.current = 0
      setFileName(result.snapshot.repositoryName)
      setFileSize(result.snapshot.totalBytes)
      setTextContent('')
      readingSectionsRef.current = null
      setDocumentMetadata(null)
      setReadingMode(false)
      if (!replaceItems(blocks.map((block) => ({
        id: block.id,
        order: nextOrder(),
        kind: 'text' as const,
        title: block.title,
        text: block.text,
        images: [],
        selected: true,
        sourceLabel: block.sourceLabel,
        targetGroupId: resolvedDefaultTargetGroupId ?? undefined,
        sourceMeta: block.sourceMeta,
      })))) return
      setStatusText(codeRepositoryImportStatus(result))
    } catch (error) {
      if (!isCurrentDocumentJob(jobId)) return
      // 保留地址和导入参数，用同一入口明确提供失败重试。
      setSourceRetry('repository')
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  function applyReadableDocument(document: ReadableImportDocument, sourceSize: number) {
    readingSectionsRef.current = document.sections?.length
      ? { fileName: document.fileName, content: document.content, sections: document.sections }
      : null
    const nextOptions = {
      ...splitOptions,
      mode: document.preferredSplitMode ?? splitOptions.mode,
      sourceType: document.metadata.sourceType,
    }
    setFileName(document.fileName)
    setFileSize(sourceSize)
    setTextContent(document.content)
    setDocumentMetadata(document.metadata)
    setReadingMode(document.readingMode)
    setSplitOptions(nextOptions)
    const preview = previewReadableText(document.content, document.fileName, nextOptions, document.readingMode, document.metadata)
    if (!replaceItems(textBlocksToItems(preview.blocks, document.metadata))) return
    setStatusText(document.readingMode
      ? `已读取 ${document.metadata.title || document.fileName}，将按阅读模式保留完整结构`
      : preview.smartResult
        ? smartImportStatus(preview.blocks.length, preview.smartResult)
        : `已读取 ${document.fileName}，可继续调整拆分规则`)
  }

  function loadImageFile(source: File, documentJobId: number) {
    const mimeType = normalizedImageMimeType(source.name, source.type)
    const file = source.type === mimeType ? source : new File([source], source.name, { type: mimeType })
    const item = imageFileToPreviewItem(file, source.name)
    if (!isCurrentDocumentJob(documentJobId)) return
    setDocumentMetadata({
      sourceType: 'image-ocr',
      sourceFileName: source.name,
      sourceUrl: null,
      author: null,
      publishedAt: source.lastModified ? new Date(source.lastModified).toISOString() : null,
      fileModifiedAt: source.lastModified ? new Date(source.lastModified).toISOString() : null,
      capturedAt: new Date().toISOString(),
      title: safeBaseName(source.name),
      snapshotFormat: 'text',
    })
    if (!replaceItems([item])) return
    setStatusText(`已读取图片 ${source.name}，可直接保存或继续调整分发规则`)
  }

  async function appendPdfSourceFile() {
    setLoading(true)
    const jobId = startDocumentJob()
    try {
      const importedFiles = await pickBrowserFiles('.pdf,application/pdf', {
        maxBytes: importPolicy.maxFileBytes,
        maxTotalBytes: importPolicy.maxTotalBytes,
        label: 'PDF 文件',
      })
      if (!importedFiles.length) return
      if (!importedFiles.every(isPdfImportFile)) {
        setStatusText('请选择 PDF 文件')
        return
      }
      await loadPdfFiles(importedFiles, jobId, true)
    } catch (error) {
      if (!isCurrentDocumentJob(jobId)) return
      setStatusText(errorMessage(error))
      onNotice(errorMessage(error))
    } finally {
      if (isCurrentDocumentJob(jobId)) setLoading(false)
    }
  }

  async function loadPdfFiles(files: File[], jobId: number, append: boolean) {
    let loaded = 0
    for (const [index, file] of files.entries()) {
      await loadPdfFile(file, jobId, !append && index === 0)
      if (!isCurrentDocumentJob(jobId)) return
      loaded += 1
      await yieldToBrowser()
    }
    if (loaded > 1) setStatusText(`已导入 ${loaded} 个 PDF 来源，可双栏对照裁剪并合成为同一条多图素材`)
  }

  async function loadPdfFile(file: File, jobId: number, replaceExisting = true) {
    const name = file.name
    const pdfFileSize = file.size
    const sourceId = randomId()
    pdfFilesRef.current.set(sourceId, file)
    const workerPageCount = await preparePdfRenderSource(sourceId, file, importPolicy.rangeChunkBytes).catch(() => null)
    if (pdfFilesRef.current.get(sourceId) !== file) { releasePdfRenderSource(sourceId); return }
    let pdf: PdfDocumentLike | null = null
    if (workerPageCount) {
      pdfWorkerSourcesRef.current.add(sourceId)
    } else {
      pdf = await ensureMainThreadPdfDocument(sourceId).catch((error: unknown) => {
        // 初始解析失败尚无可移除的来源卡片，不能继续保留大文件引用。
        if (pdfFilesRef.current.get(sourceId) === file) { pdfFilesRef.current.delete(sourceId); releasePdfRenderSource(sourceId) }
        throw error
      })
    }
    if (!isCurrentDocumentJob(jobId)) {
      pdfFilesRef.current.delete(sourceId)
      pdfDocumentsRef.current.delete(sourceId)
      pdfWorkerSourcesRef.current.delete(sourceId)
      releasePdfRenderSource(sourceId)
      return
    }
    if (replaceExisting) {
      setFileName(name)
      setFileSize(pdfFileSize)
      setDocumentMetadata({
        sourceType: 'pdf-text',
        sourceFileName: name,
        sourceUrl: null,
        author: null,
        publishedAt: file.lastModified ? new Date(file.lastModified).toISOString() : null,
        fileModifiedAt: file.lastModified ? new Date(file.lastModified).toISOString() : null,
        capturedAt: new Date().toISOString(),
        title: safeBaseName(name),
        snapshotFormat: 'text',
      })
    }
    const pageCount = workerPageCount ?? pdf?.numPages ?? 0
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
      pdfWorkerSourcesRef.current.delete(sourceId)
      releasePdfRenderSource(sourceId)
      pdfFilesRef.current.delete(sourceId)
      return
    }
    replacePdfPages(pages, sourceId)
    // 中文注释：PDF 导入只进入页面图片工作台，避免文本层自动拆分污染当前多图素材的单条保存语义。
    setStatusText(`${replaceExisting ? '已导入' : '已追加'} ${name}，已渲染前 ${pages.length} 页，可整页加入、裁剪或切片${pageCount > initialLimit ? '，大文件建议分批渲染' : ''}`)
  }

  function rebuildTextPreview() {
    if (!textContent.trim()) {
      setStatusText('当前没有可拆分的文本内容')
      return
    }
    const preview = previewReadableText(
      textContent,
      fileName || pdfState?.fileName || '导入文档',
      splitOptions,
      readingMode,
      documentMetadata,
    )
    const blocks = preview.blocks
    if (!replaceItems(textBlocksToItems(blocks, documentMetadata))) return
    setStatusText(readingMode
      ? `已按阅读模式整理为 ${blocks.length} 卷`
      : preview.smartResult
      ? smartImportStatus(blocks.length, preview.smartResult)
      : `已按当前规则拆分为 ${blocks.length} 块`)
  }

  function previewReadableText(
    content: string,
    name: string,
    options: DocumentSplitOptions,
    preserveReadingMode: boolean,
    metadata: DocumentSourceMetadata | null,
  ) {
    if (preserveReadingMode) {
      setSmartSplitPreview(null)
      return {
        smartResult: null,
        blocks: readingDocumentSectionBlocks(content, name, options.sourceType ?? documentSourceType(name), readingSectionsRef.current)
          ?? readingDocumentBlocks(content, name, options.sourceType ?? documentSourceType(name), metadata?.title),
      }
    }
    return previewTextSplit(content, name, options)
  }

  function updateReadingMode(enabled: boolean) {
    setReadingMode(enabled)
    if (!textContent.trim()) return
    const preview = previewReadableText(
      textContent,
      fileName || '导入文档',
      splitOptions,
      enabled,
      documentMetadata,
    )
    if (!replaceItems(textBlocksToItems(preview.blocks, documentMetadata))) return
    setStatusText(enabled
      ? `已切换阅读模式，保留完整长文${preview.blocks.length > 1 ? `并按存储上限分为 ${preview.blocks.length} 卷` : ''}`
      : `已退出阅读模式，按当前规则拆分为 ${preview.blocks.length} 块`)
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
    if ((!pdf && !source?.id) || !state || !source) return
    if (!pdf && !pdfWorkerSourcesRef.current.has(source.id)) return
    const jobId = startDocumentJob()
    const start = clampPage(pageStart, state.pageCount)
    const end = clampPage(pageEnd, state.pageCount)
    const from = Math.min(start, end)
    const to = Math.max(start, end)
    const pages: PdfPageImage[] = []
    setLoading(true)
    try {
      // 中文注释：按设备合适的批次处理完整页码范围，避免大范围渲染卡住界面或被静默截断。
      for (let batchFrom = from; batchFrom <= to; batchFrom += pdfRenderLimit) {
        const batchTo = Math.min(to, batchFrom + pdfRenderLimit - 1)
        setStatusText(`正在渲染 ${state.fileName} 第 ${batchFrom}-${batchTo} 页`)
        const renderedPages = await renderPdfPages(
          pdf,
          source.id,
          state.fileName,
          batchFrom,
          batchTo,
          () => isCurrentDocumentJob(jobId),
          (pageNumber) => setStatusText(`正在渲染 ${state.fileName} 第 ${pageNumber}/${to} 页`),
        )
        if (!isCurrentDocumentJob(jobId)) {
          revokePdfPages(renderedPages)
          revokePdfPages(pages)
          return
        }
        pages.push(...renderedPages)
        await yieldToBrowser()
      }
      replacePdfPages(pages, source.id)
      setStatusText(`${state.fileName} 已渲染第 ${from}-${to} 页，共 ${pages.length} 页`)
    } catch (error) {
      revokePdfPages(pages)
      if (!isCurrentDocumentJob(jobId)) return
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

  function addSourceCurrentPageToCurrentGallery(sourceId: string) {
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
      const currentBytes = previewMetrics.totalImageBytes
      let incomingBytes = 0
      const nextItems: DocumentPreviewItem[] = []
      for (const page of pages) {
        incomingBytes += page.file.size
        if (importPolicy.maxPreviewImageBytes && currentBytes + incomingBytes > importPolicy.maxPreviewImageBytes) {
          revokePreviewItems(nextItems)
          setStatusText(`预览图片预计超过 ${formatFileSize(importPolicy.maxPreviewImageBytes)}，请先分批保存后继续加入`)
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
      if (!isCurrentDocumentJob(jobId)) return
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
        next.push(await cropPageToPreviewItem(page, rect, `裁剪 ${next.length + 1}`, {}, next.length))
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
        next.push(await cropPageToPreviewItem(page, rect, `跨来源裁剪 ${next.length + 1}`, {}, next.length))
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
        next.push(...await slicePageByHeight(page, autoSliceHeight, next.length))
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
        next.push(...await slicePageByHeight(page, autoSliceHeight, next.length))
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
      const pageItems = await slicePageByWhitespace(page, next.length)
      if (pageItems.length) {
        next.push(...pageItems)
      } else {
        next.push(...await slicePageByHeight(page, autoSliceHeight, next.length))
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
    if (importPolicy.maxPreviewImageBytes && previewMetrics.totalImageBytes + incomingBytes > importPolicy.maxPreviewImageBytes) {
      revokePreviewItems(sourceItems)
      setStatusText(`预览图片预计超过 ${formatFileSize(importPolicy.maxPreviewImageBytes)}，请先分批保存后继续切片`)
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
    const scale = clampNumber(Number(nextScale.toFixed(2)), PDF_MIN_VIEW_SCALE, PDF_MAX_VIEW_SCALE)
    setPdfViewScale(scale)
    writePdfViewScale(scale)
    // 再次点适宽也允许重试失败的显示预览，不改动当前页、裁剪坐标和输出倍率。
    setPdfDisplayRevision((current) => current + 1)
  }

  async function loadPdfDisplayPreview(page: PdfPageImage, pixelWidth: number, signal: AbortSignal) {
    if (pixelWidth <= page.width) return null
    const jobId = documentJobRef.current
    const scale = (page.renderScale ?? PDF_RENDER_SCALE) * pixelWidth / page.width
    const pages = await renderPdfPageNumbers(
      pdfDocumentsRef.current.get(page.sourceId),
      page.sourceId,
      page.sourceFileName,
      [page.pageNumber],
      () => isCurrentDocumentJob(jobId),
      undefined,
      scale,
      signal,
    )
    if (!isCurrentDocumentJob(jobId)) {
      revokePdfPages(pages)
      return null
    }
    // 显示副本只由可见图片持有；原页面继续负责输出和裁剪，避免覆盖用户配置。
    return pages[0] ?? null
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
      const nextSourceLabel = uniqueSourceLabels(nextSources.map((source) =>
        sourceMetadataText(source['fileName']) || sourceMetadataText(source['sourceLabel']),
      )).join(' / ') || item.sourceLabel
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
      const nextSourceLabel = uniqueSourceLabels(nextSources.map((source) =>
        sourceMetadataText(source['fileName']) || sourceMetadataText(source['sourceLabel']),
      )).join(' / ') || item.sourceLabel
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
    const snapshotMeta = documentSnapshotMetadata(
      documentMetadata,
      item.text,
      documentMetadata?.sourceType ?? documentSourceType(item.sourceLabel),
    )
    return {
      ...snapshotMeta,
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

  function addSelectedToDrafts() {
    const drafts = selectedDrafts()
    if (!drafts.length) {
      setStatusText('请先选择要加入的块')
      return
    }
    trackProductEvent('import_stage', {
      correlationId: analyticsFlowIdRef.current,
      step: 'saving',
    })
    if (onAddDrafts(drafts)) {
      completeAnalyticsImportFlow()
      closeDialog('completed')
    }
  }

  async function saveSelectedDirectly() {
    if (savingRef.current || loading) return
    const drafts = selectedDrafts()
    if (!drafts.length) {
      setStatusText('请先选择要保存的块')
      return
    }
    if (importPolicy.maxDirectSaveImageBytes && importEstimate.imageBytes > importPolicy.maxDirectSaveImageBytes) {
      setStatusText(`直接保存图片超过 ${formatFileSize(importPolicy.maxDirectSaveImageBytes)}，请分批保存`)
      return
    }
    trackProductEvent('import_stage', {
      correlationId: analyticsFlowIdRef.current,
      step: 'saving',
    })
    savingRef.current = true
    setSaving(true)
    let result: DocumentSaveResult
    try {
      result = await onSaveDrafts(drafts)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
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
      completeAnalyticsImportFlow()
      closeDialog('completed')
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
    dragStartRef.current = { sourceId: page.sourceId, ...point }
    dragRectRef.current = { x: point.x, y: point.y, width: 1, height: 1 }
    setCropRectForSource(page.sourceId, dragRectRef.current)
  }

  function handleCropPointerMove(event: ReactPointerEvent<HTMLDivElement>, page: PdfPageImage) {
    const dragStart = dragStartRef.current
    if (!dragStart || dragStart.sourceId !== page.sourceId) return
    const image = event.currentTarget.querySelector('img')
    if (!image) return
    const point = imagePoint(event, image, page)
    const rect = normalizeCropRect(dragStart, point, page)
    dragRectRef.current = rect
    const overlay = event.currentTarget.querySelector<HTMLElement>('.pdf-crop-rect')
    const style = cropOverlayStyleFor(page, rect)
    if (overlay && style) Object.assign(overlay.style, style)
  }

  function handleCropPointerUp() {
    const dragStart = dragStartRef.current
    const rect = dragRectRef.current
    if (dragStart && rect) setCropRectForSource(dragStart.sourceId, rect)
    dragStartRef.current = null
    dragRectRef.current = null
  }

  function completeAnalyticsImportFlow() {
    trackProductEvent('import_stage', {
      correlationId: analyticsFlowIdRef.current,
      step: 'completed',
    })
  }

  // 清理放在退场之后：resetImportState 会把预览列表清空，提前执行会让弹层在动画期间先变成空壳。
  const { closing, requestClose } = useDismissTransition(() => {
    resetImportState()
    onClose()
  })

  function finishClose(outcome: 'abandoned' | 'completed') {
    trackProductEvent('import_closed', {
      correlationId: analyticsFlowIdRef.current,
      outcome,
      step: outcome === 'completed' ? 'completed' : undefined,
    })
    requestClose()
  }
  const closeGuard = useUnsavedChangesGuard({
    blocked: loading || saving || closing,
    description: '当前导入来源、拆分预览与尚未保存的修改会丢失。已保存或已提交后台队列的内容不受影响。',
    isDirty: () => Boolean(items.length || textContent || pdfSources.length || sourceUrlInput.trim() || repositorySourceInput.trim()),
    onClose: () => finishClose('abandoned'),
  })
  function closeDialog(outcome: 'abandoned' | 'completed' = 'abandoned') {
    if (outcome === 'completed') finishClose(outcome)
    else closeGuard.requestClose()
  }
  // 自管 Escape，避免全局弹层关闭直接卸载并绕过未保存内容检查。
  useScopedDialogA11y(overlayRef, { active: true, activeKey: 'document-import', onEscape: closeDialog })

  function replaceItems(nextItems: DocumentPreviewItem[]) {
    if (importPolicy.maxPreviewItems && nextItems.length > importPolicy.maxPreviewItems) {
      revokePreviewItems(nextItems)
      setStatusText(`预览最多保留 ${importPolicy.maxPreviewItems} 块，可通过运行时导入策略调整`)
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
    if (importPolicy.maxPreviewItems && items.length + nextItems.length > importPolicy.maxPreviewItems) {
      revokePreviewItems(nextItems)
      setStatusText(`预览最多保留 ${importPolicy.maxPreviewItems} 块，请先保存或调整运行时导入策略`)
      return false
    }
    const nextBytes = nextItems.reduce((sum, item) => sum + item.images.reduce((total, file) => total + file.size, 0), 0)
    const currentBytes = previewMetrics.totalImageBytes
    if (importPolicy.maxPreviewImageBytes && currentBytes + nextBytes > importPolicy.maxPreviewImageBytes) {
      revokePreviewItems(nextItems)
      setStatusText(`预览图片预计超过 ${formatFileSize(importPolicy.maxPreviewImageBytes)}，请先分批保存后继续切片`)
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

  function textBlocksToItems(blocks: DocumentReadingBlock[], metadata = documentMetadata) {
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
      sourceMeta: documentSnapshotMetadata(
        block.sourceTitle && metadata ? { ...metadata, title: block.sourceTitle } : metadata,
        block.text,
        block.sourceType,
      ),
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
    orderOffset = 0,
  ) {
    const file = await cropImageFileFromPage(
      page.file,
      page.previewUrl,
      rect,
      `${safeBaseName(page.sourceFileName)}-p${padNumber(page.pageNumber)}-${safeFileName(suffix)}.webp`,
      imageOutputFormat,
      imageQuality,
    )
    return croppedPageFileToPreviewItem(page, rect, suffix, file, sourceMeta, orderOffset)
  }

  function croppedPageFileToPreviewItem(
    page: PdfPageImage,
    rect: CropRect,
    suffix: string,
    file: File,
    sourceMeta: Record<string, unknown> = {},
    orderOffset = 0,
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
      title: renderImportTitle(titleTemplate, page.sourceFileName, page.pageNumber, suffix, nextOrderPreviewNumber(items.length + orderOffset)),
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

  async function slicePageByHeight(page: PdfPageImage, heightValue: number, orderOffset = 0) {
    const sliceHeight = Math.max(MIN_CROP_SIZE, Math.round(heightValue || DEFAULT_AUTO_SLICE_HEIGHT))
    const baseRects = fixedHeightSliceRects(page, sliceHeight)
    const batchItems = await slicePageByHeightWithWorker(page, baseRects, sliceHeight, orderOffset)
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
        orderOffset + next.length,
      ))
      sliceIndex += 1
      if (sliceIndex % 6 === 0) await yieldToBrowser()
    }
    return next
  }

  async function slicePageByHeightWithWorker(page: PdfPageImage, baseRects: CropRect[], sliceHeight: number, orderOffset = 0) {
    const slices = await batchSliceImageWithWorker(page.file, baseRects, `${safeBaseName(page.sourceFileName)}-p${padNumber(page.pageNumber)}-slice`, imageOutputFormat, imageQuality, trimBlankMargins, skipBlankSlices)
    if (!slices) return null
    return slices.map((slice, index) => croppedPageFileToPreviewItem(page, slice.rect, `切片 ${index + 1}`, slice.file, {
      sliceMode: 'fixed_height',
      sliceIndex: index + 1,
      sliceHeight,
    }, orderOffset + index))
  }

  async function slicePageByWhitespace(page: PdfPageImage, orderOffset = 0) {
    const rects = await detectWhitespaceSliceRects(page)
    const fileNamePrefix = `${safeBaseName(page.sourceFileName)}-p${padNumber(page.pageNumber)}`
    const fileNames = rects.map((_, index) => `${fileNamePrefix}-${safeFileName(`智能切片 ${index + 1}`)}.webp`)
    const slices = await batchSliceImageWithWorker(page.file, rects, fileNamePrefix, imageOutputFormat, imageQuality, trimBlankMargins, skipBlankSlices, fileNames)
    if (slices) {
      return slices.map((slice, index) => {
        const baseRect = rects[slice.sourceIndex] ?? slice.rect
        return croppedPageFileToPreviewItem(page, slice.rect, `智能切片 ${slice.sourceIndex + 1}`, slice.file, {
          sliceMode: 'whitespace',
          sliceIndex: slice.sourceIndex + 1,
          detectedRect: roundCropRect(baseRect),
        }, orderOffset + index)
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
        orderOffset + next.length,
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
    }), page.height, SMART_SLICE_BLANK_GAP / 2)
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

  function revokePdfPages(pages: PdfPageImage[]) {
    const urls = new Set(pages.map((page) => page.previewUrl))
    urls.forEach((url) => URL.revokeObjectURL(url))
    pageUrlsRef.current = pageUrlsRef.current.filter((url) => !urls.has(url))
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

  function renderPdfSourcePane(source: PdfSource) {
    return (
      <DocumentImportPdfSourcePane
        active={source.id === activePdfSource?.id}
        cropOverlayStyleFor={cropOverlayStyleFor}
        loading={loading}
        displayRevision={pdfDisplayRevision}
        onLoadDisplayPreview={loadPdfDisplayPreview}
        onReleaseDisplayPreview={(page) => revokePdfPages([page])}
        onCropPointerDown={handleCropPointerDown}
        onCropPointerMove={handleCropPointerMove}
        onCropPointerUp={handleCropPointerUp}
        onPageThumbClick={handlePdfPageThumbClick}
        onAddCurrentPage={(sourceId) => { void addSourceCurrentPageToCurrentGallery(sourceId) }}
        source={source}
        sourceLabel={pdfSourceDisplayName(source)}
        viewScale={pdfViewScale}
      />
    )
  }

  function pdfSourceDisplayName(source: PdfSource) {
    const sameNameSources = pdfSources.filter((entry) => entry.fileName === source.fileName)
    if (sameNameSources.length < 2) return source.fileName
    return `${source.fileName} · 来源 ${sameNameSources.findIndex((entry) => entry.id === source.id) + 1}`
  }

  useInitialDocumentFile(initialFile, loadDocumentFile)

  return (
    <DialogPortal>
      <section
        className={`document-import-overlay${pdfFullscreen ? ' pdf-fullscreen-open' : ''}${closing ? ' closing' : ''}`}
        ref={overlayRef}
        data-dialog-root
        data-managed-native="true"
        inert={closing || undefined}
        role="dialog"
        aria-modal="true"
        aria-label="文档导入拆分"
        aria-busy={loading || saving}
        data-dialog-busy={loading || saving ? 'true' : undefined}
        onPaste={(event) => { void handleImportDialogPaste(event) }}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeDialog()
        }}
      >
      <div className={`document-import-dialog${pdfFullscreen ? ' pdf-fullscreen-dialog' : ''}${closing ? ' closing' : ''}`}>
        {/* 复用公共弹层标题栏，长标题换行时关闭入口仍位于右侧。 */}
        <header className="document-import-header native-dialog-header">
          <div role="region" aria-label="导入来源信息" tabIndex={0}>
            <strong>{importDisplayName}</strong>
            <p>
              {groupName ? `当前素材库：${groupName}` : '请先选择素材库'}
              {importDisplaySize ? ` · ${formatFileSize(importDisplaySize)}` : ''}
            </p>
          </div>
          <NativeButton autoFocus className="native-icon-action" disabled={loading || saving} leadingIcon={<span className="document-import-close-symbol" aria-hidden="true" />} onClick={() => closeDialog()} title="关闭" />
        </header>

        {/* 来源、预览和操作栏共用可滚动视口，保持短屏下每个命令均可访问。 */}
        <div className="document-import-content" inert={saving || undefined}>
        <ol className="document-import-stages" aria-label="导入进度">
          {['读取', '解析', '拆分', '入库'].map((label, index) => (
            <li aria-current={index === importWorkflowStage ? 'step' : undefined} data-state={index < importWorkflowStage ? 'complete' : index === importWorkflowStage ? 'active' : 'pending'} key={label}>
              <span>{index < importWorkflowStage ? '✓' : index + 1}</span>
              <strong>{label}</strong>
            </li>
          ))}
        </ol>

        <div className="document-import-toolbar">
          <div className="document-toolbar-actions">
            <NativeButton className="native-action-button primary" disabled={disabled || loading} leadingIcon={<Upload size={17} />} onClick={() => { void loadDocumentFile() }} variant="primary">
              选择文档
            </NativeButton>
            <NativeButton className="native-action-button" disabled={disabled || loading} leadingIcon={<ClipboardPaste size={17} />} onClick={() => { void loadClipboardDocument() }}>
              粘贴文本
            </NativeButton>
            <NativeTextField
              className="document-url-field"
              type="url"
              value={sourceUrlInput}
              onChange={(event) => setSourceUrlInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                event.preventDefault()
                void loadUrlDocument()
              }}
              placeholder="https://example.com/article"
              aria-label="网页地址"
              disabled={disabled || loading}
            />
            <NativeButton className="native-action-button" disabled={disabled || loading || !sourceUrlInput.trim()} leadingIcon={<Globe2 size={17} />} onClick={loadUrlDocument}>
              {sourceRetry === 'url' ? '重试导入网址' : '导入网址'}
            </NativeButton>
            <NativeButton
              className={advancedSourcesOpen ? 'native-action-button active' : 'native-action-button'}
              aria-expanded={advancedSourcesOpen}
              leadingIcon={advancedSourcesOpen ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
              onClick={() => setAdvancedSourcesOpen((current) => !current)}
            >
              更多来源
            </NativeButton>
            {advancedSourcesOpen ? (
              <>
                <NativeTextField
                  className="document-url-field"
                  value={repositorySourceInput}
                  onChange={(event) => setRepositorySourceInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    void loadCodeRepository()
                  }}
                  placeholder="https://github.com/org/repo.git"
                  aria-label="代码仓库地址"
                  disabled={disabled || loading}
                />
                <NativeTextField
                  value={repositoryRefInput}
                  onChange={(event) => setRepositoryRefInput(event.target.value)}
                  placeholder="HEAD / main / tag"
                  aria-label="Git 分支、标签或提交"
                  disabled={disabled || loading}
                />
                <NativeMenu
                  value={repositorySplitMode}
                  onChange={(event) => setRepositorySplitMode(event.target.value === 'file' ? 'file' : 'symbol')}
                  aria-label="代码仓库拆分方式"
                  disabled={disabled || loading}
                >
                  <option value="symbol">按函数 / 类</option>
                  <option value="file">按文件</option>
                </NativeMenu>
                <NativeButton className="native-action-button" disabled={disabled || loading || !repositorySourceInput.trim()} leadingIcon={<GitBranch size={17} />} onClick={() => void loadCodeRepository()}>
                  {sourceRetry === 'repository' ? '重试导入仓库' : '导入仓库'}
                </NativeButton>
              </>
            ) : null}
            {pdfSources.length ? (
              <NativeButton className="native-action-button" disabled={disabled || loading} leadingIcon={<ImagePlus size={17} />} onClick={appendPdfSourceFile}>
                追加 PDF
              </NativeButton>
            ) : null}
            {textContent.trim() ? (
              <NativeButton className="native-action-button" disabled={disabled || loading} leadingIcon={<ListPlus size={17} />} onClick={rebuildTextPreview}>
                重新拆分
              </NativeButton>
            ) : null}
          </div>
          <div className="document-toolbar-status" aria-live="polite">
            <span>{items.length} 块</span>
            <span>已选 {selectedItems.length}</span>
            <span>预计 {formatFileSize(importEstimate.estimatedRequestBytes)}</span>
            {loading ? <b>处理中</b> : null}
          </div>
        </div>

        <div className="document-import-body">
          <aside className={items.length ? 'document-import-preview' : 'document-import-preview empty'}>
            <div className="document-import-section-head">
	              <div>
	                <strong>拆分预览</strong>
	                <small>
	                  {items.length} 块 · 已选 {selectedItems.length} 块 · 预计 {formatFileSize(importEstimate.imageBytes)} · 预设 {storedPresetCount} 个
	                </small>
	              </div>
              <NativeCheckbox
                rootClassName="native-toggle"
                label="全选"
                  checked={items.length > 0 && selectedItems.length === items.length}
                  onChange={
                    (event) => toggleAll(event.target.checked)}
              />
            </div>

	            <div className="document-random-row">
                <div className="document-preview-filter-row">
	              <BufferedSearchField
	                value={previewSearch}
	                onValueChange={setPreviewSearch}
	                commitDelayMs={DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS}
	                aria-label="搜索导入预览"
	                placeholder="搜索标题、正文或来源"
	                disabled={loading}
	              />
	              <NativeMenu
	                aria-label="筛选导入预览"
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
                </div>
                <div className="document-preview-seed-row">
	              <NativeTextField
	                aria-label="固定随机种子"
	                value={shuffleSeed}
	                onChange={
	                  (event) => setShuffleSeed(event.target.value)}
	                placeholder="固定随机种子，可留空"
                disabled={loading}
              />
              <NativeButton className="native-icon-action" disabled={loading || items.length < 2} leadingIcon={<Shuffle size={17} />} onClick={
                () => shuffleItems(false)} title="一键打乱" />
                </div>
                <div className="document-preview-selection-row">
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
            </div>

            <div className="document-import-meta">
              <div className="document-import-estimate">
                <span>待保存 {selectedItems.length} 条</span>
                <span>文本 {importEstimate.textCount} 条</span>
                <span>图片 {importEstimate.imageCount} 张 / {formatFileSize(importEstimate.imageBytes)}</span>
                <span>预计请求 {formatFileSize(importEstimate.estimatedRequestBytes)} / {importEstimate.estimatedBatches} 批</span>
                {importPolicy.maxDirectSaveImageBytes && importEstimate.imageBytes > importPolicy.maxDirectSaveImageBytes
                  ? <b>建议分批直接保存</b>
                  : null}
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
                  const duplicate = duplicateKeys.has(previewMetrics.keysById.get(item.id) ?? '')
                  const warning = item.images.some(
                    (file) => file.size > 2 * 1024 * 1024) ||
                    item.text.length > 4000
	                return (
                  <article
                    className={[
                      'document-preview-item',
                      item.kind === 'text' ? 'text-item' : '',
                      item.selected ? 'selected' : '',
                      item.id === pdfGalleryTarget?.id ? 'current-pdf-gallery' : '',
                    ].filter(Boolean).join(' ')}
                    key={item.id}
                  >
                    <NativeCheckbox
                      rootClassName="document-preview-check"
                      checked={item.selected}
                      onChange={() => toggleItem(item.id)}
                      label={index + 1}
                    />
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
                        {item.kind === 'text' ? previewMetricsCache.textStats(item) : imageItemStats(item)}
                        {item.pageNumber ? ` · 第 ${item.pageNumber} 页` : ''}
                        {` · ${itemTargetGroupName(item)}`}
                        {duplicate ? ' · 疑似重复' : ''}
                        {warning ? ' · 需检查' : ''}
	                      </small>
	                    </div>
	                    <div className={item.images.length ? 'document-preview-actions with-images' : 'document-preview-actions'}>
                      <PreviewTargetGroupMenu
                        value={item.targetGroupId ?? ''}
                        defaultLabel={resolvedDefaultTargetGroupId ? targetGroupNames.get(resolvedDefaultTargetGroupId) ?? `素材库 ${resolvedDefaultTargetGroupId}` : '未指定'}
                        groups={targetGroups}
                        disabled={loading || !targetGroups.length}
                        onChange={(next) => updateItemTarget(item.id, next)}
                      />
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
                    <DocumentImportEmptyState loading={loading} disabled={disabled} statusText={statusText}
                      onSelectDocument={loadDocumentFile} onCancelRead={cancelDocumentRead}
                      onRetry={sourceRetry ? () => sourceRetry === 'url' ? loadUrlDocument() : loadCodeRepository() : undefined} />
	              )}
	              {virtualPreview.after ? <div className="document-virtual-spacer" style={{ height: virtualPreview.after }} /> : null}
	            </div>
          </aside>

          {/* PDF 控件暂不可用时，仍让键盘访问可滚动的说明与工作区。 */}
          <section className="document-pdf-workbench" aria-label="PDF 图片切片" tabIndex={!pdfState || loading ? 0 : undefined} onKeyDown={scrollableKeyDown}>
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
                      dragStartRef.current = null
                      dragRectRef.current = null
                    }}>
                      <strong>{pdfSourceDisplayName(source)}</strong>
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
                        <option key={source.id} value={source.id}>{pdfSourceDisplayName(source)}</option>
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
              <div className="pdf-zoom-controls" role="group" aria-label="PDF 显示缩放" tabIndex={!pdfPages.length ? 0 : undefined} onKeyDown={scrollableKeyDown}>
                <NativeButton className="native-icon-action compact" disabled={!pdfPages.length || pdfViewScale <= PDF_MIN_VIEW_SCALE} title="缩小 PDF" onClick={
                  () => updatePdfViewScale(pdfViewScale - PDF_VIEW_SCALE_STEP)}>
                  −
                </NativeButton>
                <span>{pdfViewScaleLabel}</span>
                <NativeButton className="native-icon-action compact" disabled={!pdfPages.length || pdfViewScale >= PDF_MAX_VIEW_SCALE} title="放大 PDF" onClick={
                  () => updatePdfViewScale(pdfViewScale + PDF_VIEW_SCALE_STEP)}>
                  +
                </NativeButton>
                <NativeButton className="native-action-button" aria-pressed={pdfViewScale === 1} disabled={!pdfPages.length} onClick={
                  () => updatePdfViewScale(1)}>
                  适宽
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
                <span className="document-import-file-symbol" aria-hidden="true" />
                <span>{pdfState ? 'PDF 已读取，点击“渲染页码”生成页面图片；大文件建议先渲染 1 页或降低渲染倍率。' : '导入 PDF 后可渲染页面、整页加入、框选裁剪或按固定高度自动切片。'}</span>
              </div>
            )}
          </section>

          <aside className={items.length || pdfSources.length ? 'document-import-inspector' : 'document-import-inspector empty'} aria-label="导入设置">
            <div className="document-import-section-head">
              <div>
                <strong>导入设置</strong>
                <small>{isPdfImportMode ? 'PDF 图片保存、页码分发和输出预设' : '拆分、分发和输出预设'}</small>
              </div>
            </div>

            {!items.length && pdfSources.length === 0 ? (
              <NativeEmptyState
                className="document-inspector-empty-state"
                icon={<span className="document-import-upload-symbol" aria-hidden="true" />}
                title="先选择导入来源"
                description="选择文件、粘贴文本，或输入网页、仓库地址。"
              />
            ) : null}

            {!isPdfImportMode ? (
              <section className="document-inspector-section">
                <div className="document-inspector-title">
                  <strong>拆分策略</strong>
                  <small>{readingMode ? '完整长文优先使用阅读展示，超限时自动分卷' : splitOptions.mode === 'smart' ? '智能分隔会生成解释和置信度' : '导入后可随时重新拆分'}</small>
                </div>
                <NativeCheckbox
                  rootClassName="native-toggle document-reading-mode-toggle"
                  checked={readingMode}
                  onChange={(event) => updateReadingMode(event.target.checked)}
                  disabled={loading || !textContent.trim()}
                  label={<><BookOpen size={15} /><span>阅读模式（保留完整文档）</span></>}
                />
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
                      disabled={loading || readingMode}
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
                      disabled={loading || readingMode || splitOptions.mode !== 'smart'}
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
                      disabled={loading || readingMode}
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
                      disabled={loading || readingMode}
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
                      disabled={loading || readingMode}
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
                      <option key={group.id} value={group.id}>{group.path ?? group.name}</option>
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
                      <option key={group.id} value={group.id}>{group.path ?? group.name}</option>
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
                          <option key={group.id} value={group.id}>{group.path ?? group.name}</option>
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
                      <option key={group.id} value={group.id}>{group.path ?? group.name}</option>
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
                <strong>{isPdfImportMode ? 'PDF 输出' : '输出设置'}</strong>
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
                <NativeCheckbox
                  rootClassName="native-toggle"
                  label="跳过空白"
                    checked={skipBlankSlices}
                    onChange={
                      (event) => setSkipBlankSlices(event.target.checked)}
                    disabled={loading}
                />
                <NativeCheckbox
                  rootClassName="native-toggle"
                  label="裁掉空边"
                    checked={trimBlankMargins}
                    onChange={
                      (event) => setTrimBlankMargins(event.target.checked)}
                    disabled={loading}
                />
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
	            <NativeButton className="native-action-button" disabled={loading} onClick={() => closeDialog()}>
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
	            <NativeButton className="native-action-button document-import-draft-action" disabled={disabled || loading || !selectedItems.length} leadingIcon={<ListPlus size={17} />} onClick={addSelectedToDrafts}>
              加入待保存
            </NativeButton>
            <NativeButton className="native-action-button primary document-import-save-action" disabled={disabled || loading || !selectedItems.length} leadingIcon={<Save size={17} />} onClick={saveSelectedDirectly} variant="primary">
              直接保存
            </NativeButton>
          </div>
        </footer>
        </div>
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
      {closeGuard.confirmation}
    </DialogPortal>
  )

  async function ensurePdfPagesForRange(source: PdfSource, fromPage: number, toPage: number, jobId: number) {
    const pdf = pdfDocumentsRef.current.get(source.id)
    if (!pdf && !pdfWorkerSourcesRef.current.has(source.id)) throw new Error(`PDF 来源不可用：${source.fileName}`)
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
    pdf: PdfDocumentLike | null | undefined,
    sourceId: string,
    name: string,
    fromPage: number,
    toPage: number,
    shouldContinue: () => boolean = () => true,
    onProgress?: (pageNumber: number) => void,
  ) {
    return renderPdfPageNumbers(pdf, sourceId, name, pageNumberRange(fromPage, toPage), shouldContinue, onProgress, renderScale, documentAbortRef.current?.signal)
  }

  async function renderPdfPageNumbers(
    pdf: PdfDocumentLike | null | undefined,
    sourceId: string,
    name: string,
    pageNumbers: number[],
    shouldContinue: () => boolean = () => true,
    onProgress?: (pageNumber: number) => void,
    renderScaleOverride = renderScale,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted()
    const pages: PdfPageImage[] = []
    try {
      if (pdfWorkerSourcesRef.current.has(sourceId) && shouldContinue()) {
        try {
          const renderedPages = await renderPdfPagesWithWorker({
            background: PDF_RENDER_BACKGROUND,
            pageNumbers,
            scale: renderScaleOverride,
            sourceId,
          }, onProgress, signal)
          signal?.throwIfAborted()
          if (!shouldContinue()) return []
          return renderedPages.map((rendered) => pdfPageImageFromBlob(
            rendered.blob,
            rendered.width,
            rendered.height,
            sourceId,
            name,
            rendered.pageNumber,
            rendered.scale,
          ))
        } catch (error) {
          // 用户切页的取消不应误判成 Worker 故障，更不能再启动主线程渲染。
          if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
          // Worker 不支持特殊 PDF 时只对该来源降级，保留主线程兼容路径。
          pdfWorkerSourcesRef.current.delete(sourceId)
          releasePdfRenderSource(sourceId)
        }
      }
      const fallbackPdf = pdf ?? await ensureMainThreadPdfDocument(sourceId)
      signal?.throwIfAborted()
      for (const pageNumber of pageNumbers) {
        signal?.throwIfAborted()
        if (!shouldContinue()) break
        onProgress?.(pageNumber)
        const page = await renderPdfPageImage(fallbackPdf, sourceId, name, pageNumber, renderScaleOverride, signal)
        pages.push(page)
        await yieldToBrowser()
      }
      return pages
    } catch (error) {
      revokePdfPages(pages)
      throw error
    }
  }

  async function ensureMainThreadPdfDocument(sourceId: string) {
    const file = pdfFilesRef.current.get(sourceId)
    if (!file) throw new Error('PDF 来源文件已释放')
    // 同源并发回退共用一次解析，移除/替换后迟到的结果由缓存释放。
    return pdfDocumentsRef.current.load(sourceId, file, () => loadPdfDocument(file, importPolicy.rangeChunkBytes))
  }

  async function renderPdfPageImage(
    pdf: PdfDocumentLike,
    sourceId: string,
    name: string,
    pageNumber: number,
    renderScaleOverride = renderScale,
    signal?: AbortSignal,
  ) {
    const page = await pdf.getPage(pageNumber)
    let canvas: HTMLCanvasElement | null = null
    try {
      signal?.throwIfAborted()
      const requestedViewport = page.getViewport({ scale: renderScaleOverride })
      const constrained = constrainedPdfRenderSize(requestedViewport.width, requestedViewport.height)
      const viewport = constrained.scaleFactor < 1
        ? page.getViewport({ scale: renderScaleOverride * constrained.scaleFactor })
        : requestedViewport
      canvas = document.createElement('canvas')
      canvas.width = constrained.width
      canvas.height = constrained.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法创建 PDF 渲染画布')
      context.fillStyle = PDF_RENDER_BACKGROUND
      context.fillRect(0, 0, canvas.width, canvas.height)
      const renderTask = page.render({ background: PDF_RENDER_BACKGROUND, canvas, canvasContext: context, viewport })
      const cancel = () => renderTask.cancel?.()
      signal?.addEventListener('abort', cancel, { once: true })
      try {
        await renderTask.promise
        signal?.throwIfAborted()
        const blob = await canvasToImageBlob(canvas, 'image/webp', 0.9)
        signal?.throwIfAborted()
        return pdfPageImageFromBlob(blob, canvas.width, canvas.height, sourceId, name, pageNumber, renderScaleOverride * constrained.scaleFactor)
      } finally {
        signal?.removeEventListener('abort', cancel)
      }
    } finally {
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
      }
      page.cleanup?.()
    }
  }

  function pdfPageImageFromBlob(
    blob: Blob,
    width: number,
    height: number,
    sourceId: string,
    name: string,
    pageNumber: number,
    actualRenderScale: number,
  ): PdfPageImage {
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
      renderScale: actualRenderScale,
      width,
      height,
    }
  }
}