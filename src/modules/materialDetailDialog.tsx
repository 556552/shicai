import { useResourceActionPending } from './useResourceActionPending'
import { DeferredDialog } from './deferredDialogLoading'
import { ArrowUp, Copy, Download, ListTree, Maximize2, Minimize2, Pin, Save, ShieldCheck, Star } from 'lucide-react'
import type { ComponentProps, KeyboardEventHandler, RefObject } from 'react'
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { MaterialDetailViewer, MaterialGroup, MaterialItem, MaterialItemMetaPatch, MaterialVersionEntry, MaterialVersionSnapshot } from './appSupport'
import { materialSourceDetails, materialSourceLabel, materialTags, materialTypeLabel, materialValuePreview, normalizedWeight } from './appSupport'
import { MediaResultGrid, type ResultTextViewMode } from '../resultView'
import type { MediaHistoryPayload } from '../resultTypes'
import { NativeButton, NativeEmptyState, NativePopover, NativeSegmentedControl, NativeSheet, NativeTable, NativeTextArea, useDismissTransition } from '../ui/native'
import { DialogPortal } from '../ui/DialogPortal'
import { DesignStateIcon } from '../ui/DesignStateIcon'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import detailCloseAsset from '../assets/material-detail/close.svg'
import detailSearchAsset from '../assets/material-detail/search.svg'
import '../styles/apple-material-detail.css'
import { runUiAction } from '../ui/asyncAction'
import type { MaterialFieldSchema } from '../customFields'
import { displayCustomFieldValue, materialCustomFieldEntries } from '../customFields'
import { readableMarkdownTitle } from '../markdownUtils'
import { pasteMarkdownIntoField } from './materialRichPaste'
import { sourceArtifactCanonicalText, sourceArtifactOriginalText } from '../sourceArtifact'
import { displayOutlineMode, displayVisibleCopyText } from '../displayEngine'
import { useDisplayAreaTools } from './useDisplayAreaTools'
import { syncOutlineListToActive } from './materialOutlineScroll'
import { ResizableOverlayHandles } from './ResizableOverlayHandles'
import {
  MATERIAL_DETAIL_OVERLAY_DEFAULT_HEIGHT,
  MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH,
  MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH_WITH_OUTLINE,
  MATERIAL_DETAIL_OVERLAY_INSET,
  MATERIAL_DETAIL_OVERLAY_MIN_HEIGHT,
  MATERIAL_DETAIL_OVERLAY_MIN_WIDTH,
  MATERIAL_DETAIL_OVERLAY_STORAGE_KEY,
  MATERIAL_DETAIL_READING_DEFAULT_HEIGHT,
  MATERIAL_DETAIL_READING_DEFAULT_WIDTH,
} from './resizableOverlayPreference'
import { useResizableOverlay } from './useResizableOverlay'
import './resizableOverlayStyleLoader'
const ReadingWorkspacePanel = lazy(() => import('./readingWorkspace').then((m) => ({ default: m.ReadingWorkspacePanel })))
const MaterialRelationsPanel = lazy(() => import('./materialRelationsPanel').then((m) => ({ default: m.MaterialRelationsPanel })))
const MaterialRelationSummaryBar = lazy(() => import('./materialRelationSummary').then((m) => ({ default: m.MaterialRelationSummaryBar })))
const loadMaterialGraphWorkbench = (retry: boolean) => (retry ? import('./materialGraphWorkbench?retry') : import('./materialGraphWorkbench')).then((module) => module.MaterialGraphWorkbench)
const MaterialSectionRandomPanel = lazy(() => import('./materialSectionRandomPanel').then((m) => ({ default: m.MaterialSectionRandomPanel })))
const SourceArtifactDownloads = lazy(() => import('./SourceArtifactDownloads').then((m) => ({ default: m.SourceArtifactDownloads })))
// 查找条只在按下 ⌘F 或点开按钮后才需要；整套检索逻辑不该压在详情弹层的首次打开上。
const FindInPageBar = lazy(() => import('./FindInPageBar').then((m) => ({ default: m.FindInPageBar })))

type MediaResultGridProps = ComponentProps<typeof MediaResultGrid>
type MaterialSectionRandomPanelProps = ComponentProps<typeof import('./materialSectionRandomPanel').MaterialSectionRandomPanel>
export type MaterialDetailMode = 'preview' | 'relations' | 'reading' | 'versions' | 'random'

type MaterialOutlineEntry = {
  id: string
  level: number
  text: string
}

type MaterialOutlineTarget = HTMLElement | Range
type MaterialOutlinePosition = {
  id: string
  top: number
}
const EMPTY_MATERIAL_OUTLINE: MaterialOutlineEntry[] = []
const MATERIAL_OUTLINE_MAX_ENTRIES = 2000
const MATERIAL_OUTLINE_SCAN_MAX_CHARS = 2 * 1024 * 1024
const MATERIAL_VISIBLE_TEXT_SCAN_MAX_CHARS = 64 * 1024

function hasVisibleMaterialText(text: string) {
  if (!text) return false
  if (/\S/.test(text.slice(0, MATERIAL_VISIBLE_TEXT_SCAN_MAX_CHARS))) return true
  // 超长正文不在渲染期全量扫描；无法在预算内证明为空时保守地按有内容展示。
  return text.length > MATERIAL_VISIBLE_TEXT_SCAN_MAX_CHARS
}

function materialOutlineTargetRect(target: MaterialOutlineTarget) {
  return target.getBoundingClientRect()
}

function materialOutlineTextRanges(
  root: HTMLElement,
  sourceText: string,
  headings: Array<{ lineNumber: number; text: string }>,
) {
  const nodes: Text[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  let scannedCharacters = 0
  while (node && scannedCharacters < MATERIAL_OUTLINE_SCAN_MAX_CHARS) {
    if (node instanceof Text && node.data) {
      nodes.push(node)
      scannedCharacters += node.data.length
    }
    node = walker.nextNode()
  }

  const segments: Array<{ node: Text; start: number; end: number }> = []
  let source = ''
  nodes.forEach((textNode) => {
    const visibleText = textNode.data.slice(0, Math.max(0, MATERIAL_OUTLINE_SCAN_MAX_CHARS - source.length))
    const start = source.length
    source += visibleText
    segments.push({ node: textNode, start, end: source.length })
  })
  const segmentAt = (offset: number) => {
    let left = 0
    let right = segments.length - 1
    while (left <= right) {
      const middle = Math.floor((left + right) / 2)
      const segment = segments[middle]
      if (offset < segment.start) right = middle - 1
      else if (offset >= segment.end) left = middle + 1
      else return segment
    }
    return undefined
  }

  const normalizedSource = sourceText.replace(/\r\n?/g, '\n')
  const sourceLines = normalizedSource.split('\n')
  const lineOffsets: number[] = []
  let lineOffset = 0
  sourceLines.forEach((line) => {
    lineOffsets.push(lineOffset)
    lineOffset += line.length + 1
  })

  let sourceCursor = 0
  let cursor = 0
  return headings.map((heading) => {
    const sourceLine = sourceLines[heading.lineNumber - 1] ?? ''
    const headingOffsetInLine = sourceLine.indexOf(heading.text)
    const headingSourceOffset = (lineOffsets[heading.lineNumber - 1] ?? 0) + Math.max(0, headingOffsetInLine)
    let remainingOccurrences = 0
    let occurrence = normalizedSource.indexOf(heading.text, sourceCursor)
    while (occurrence >= 0 && occurrence < headingSourceOffset) {
      remainingOccurrences += 1
      occurrence = normalizedSource.indexOf(heading.text, occurrence + heading.text.length)
    }
    sourceCursor = headingSourceOffset + heading.text.length

    let start = source.indexOf(heading.text, cursor)
    while (start >= 0 && remainingOccurrences > 0) {
      remainingOccurrences -= 1
      start = source.indexOf(heading.text, start + heading.text.length)
    }
    if (start < 0) return null
    const end = start + heading.text.length
    const startSegment = segmentAt(start)
    const endSegment = segmentAt(end - 1)
    if (!startSegment || !endSegment) return null
    const range = document.createRange()
    range.setStart(startSegment.node, start - startSegment.start)
    range.setEnd(endSegment.node, end - endSegment.start)
    cursor = Math.max(cursor, end)
    return range
  })
}

function materialOutlineFocusTarget(target: MaterialOutlineTarget) {
  if (target instanceof HTMLElement) return target
  const node = target.startContainer
  const element = node instanceof HTMLElement ? node : node.parentElement
  return element?.closest<HTMLElement>('h1, h2, h3, h4, h5, h6, p, li, blockquote, pre') ?? element
}

function MaterialTextOutline({
  activeId,
  entries,
  onClose,
  onScrollTop,
  onSelect,
  scanLimited,
  truncated,
}: {
  activeId: string
  entries: MaterialOutlineEntry[]
  onClose?: () => void
  onScrollTop: () => void
  onSelect: (entry: MaterialOutlineEntry) => void
  scanLimited: boolean
  truncated: boolean
}) {
  const listRef = useRef<HTMLOListElement>(null)
  const baseLevel = Math.min(...entries.map((entry) => entry.level))
  const outlineLimitTitle = truncated
    ? `超大目录已安全展示前 ${entries.length} 项`
    : scanLimited ? '超长正文仅扫描前 2 MiB，后续标题未计入目录' : undefined

  useEffect(() => {
    const list = listRef.current
    if (!list || !activeId) return
    let frame = 0
    const sync = () => {
      frame = 0
      // 只滚目录列表本身，且仅在高亮项变化后跟一次，不挂到正文的每一次 scroll。
      syncOutlineListToActive(list, list.querySelector<HTMLElement>('[aria-current="location"]'))
    }
    const schedule = () => {
      if (frame) return
      frame = window.requestAnimationFrame(sync)
    }
    schedule()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    observer?.observe(list)
    return () => {
      observer?.disconnect()
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [activeId, entries])

  return (
    <nav className="material-text-outline" aria-label="正文目录">
      <header className="material-text-outline-header">
        <span><ListTree size={15} />目录 · <small title={outlineLimitTitle}>{entries.length} 项{truncated ? '+' : ''}{scanLimited && !truncated ? '*' : ''}</small></span>
        <span className="material-text-outline-actions">
          <NativeButton className="material-text-outline-top" type="button" onClick={onScrollTop}>
            <ArrowUp size={14} />
            <span>顶部</span>
          </NativeButton>
          {onClose ? (
            <NativeButton className="material-text-outline-close" type="button" aria-label="收起目录" title="收起目录（Esc）" onClick={onClose}>
              <span>收起</span>
            </NativeButton>
          ) : null}
        </span>
      </header>
      <ol className="material-text-outline-list" ref={listRef}>
        {entries.map((entry) => (
          <li key={entry.id} data-depth={Math.min(5, Math.max(0, entry.level - baseLevel))}>
            <div role="heading" aria-level={entry.level}>
              <NativeButton
                aria-current={activeId === entry.id ? 'location' : undefined}
                className={activeId === entry.id ? 'material-text-outline-link active' : 'material-text-outline-link'}
                title={entry.text}
                type="button"
                onClick={() => onSelect(entry)}
              >
                {entry.text}
              </NativeButton>
            </div>
          </li>
        ))}
      </ol>
    </nav>
  )
}

const MATERIAL_SOURCE_DETAIL_LABELS: Record<string, string> = {
  author: '作者',
  capturedAt: '快照时间',
  category: '分类',
  chunkKind: '代码块类型',
  chunkStableKey: '代码块标识',
  contentSnapshot: '内容快照',
  cropRect: '裁剪范围',
  fileName: '文件名',
  filePath: '仓库文件路径',
  imageCount: '图片数量',
  importSessionId: '导入任务 ID',
  fileModifiedAt: '文件时间',
  ocr: '文字识别',
  pageNumber: '页码',
  pageSize: '页面尺寸',
  publishedAt: '发布时间',
  repositoryCommit: '提交版本',
  repositoryName: '仓库名称',
  repositoryRef: '分支、标签或提交',
  repositorySource: '仓库来源',
  repositorySourceKind: '仓库来源类型',
  requestedUrl: '原始网址',
  savedAt: '保存时间',
  sliceMode: '切分方式',
  source: '来源类型',
  sourceFileName: '文件名',
  sourceId: '来源 ID',
  sourceLabel: '来源',
  sourceArtifact: '原始快照',
  sourceSnapshotCapturedAt: '仓库快照时间',
  sourceSnapshotId: '仓库快照 ID',
  sourceType: '来源类型',
  sourceUrl: '来源网址',
  sources: '图片来源',
  targetGroupId: '目标素材库 ID',
  language: '代码语言',
  startLine: '起始行',
  endLine: '结束行',
  symbolName: '函数或类',
  title: '标题',
  url: '链接',
}

const MATERIAL_SOURCE_TECHNICAL_KEYS = new Set([
  'chunkStableKey',
  'contentSnapshot',
  'filePath',
  'importSessionId',
  'repositoryCommit',
  'repositoryRef',
  'repositorySourceKind',
  'sourceArtifact',
  'sourceId',
  'sourceSnapshotId',
  'targetGroupId',
])

export type MaterialDetailDialogProps = {
  viewer: MaterialDetailViewer
  payload: MediaHistoryPayload | null
  dialogRef: RefObject<HTMLDivElement | null>
  mode: MaterialDetailMode
  generationEnabled?: boolean
  versions: MaterialVersionEntry[]
  selectedVersionId: number | null
  versionsLoading: boolean
  versionsErrorMessage: string
  restoringVersionId: number | null
  displayDiagnosticsVisible: boolean
  showDiagnostics: boolean
  displayConfig: MediaResultGridProps['displayConfig']
  displayConfigs: MediaResultGridProps['displayConfigs']
  expandedKeys: MediaResultGridProps['expandedKeys']
  onDialogKeyDown: KeyboardEventHandler<HTMLElement>
  onClose: () => void
  onReturnToSearch?: () => void
  onEdit: () => void
  onStartLearning: () => void
  onOpenLearningWorkspace?: () => void
  onOpenRandomGenerator?: () => unknown
  onOpenRelatedMaterial: (item: MaterialItem) => void
  onUpdateMeta: (patch: MaterialItemMetaPatch) => void | Promise<void>
  onRetry: () => void | Promise<void>
  onModeChange: (mode: MaterialDetailMode) => void
  onReloadVersions: () => void | Promise<void>
  onSelectVersion: (versionId: number) => void
  onRestoreVersion: (version: MaterialVersionEntry) => void | Promise<void>
  restoreVersionDisabledReason: (version: MaterialVersionEntry) => string | null
  onToggleDiagnostics: () => void
  onCopyText: (text: string) => void | Promise<void>
  onExportRandomFile: MaterialSectionRandomPanelProps['onExportFile']
  onGenerateRandomServer: MaterialSectionRandomPanelProps['onGenerateServer']
  onSaveRandomHistory: MaterialSectionRandomPanelProps['onSaveHistory']
  onCopyDisplay: MediaResultGridProps['onCopyDisplay']
  onToggleExpanded: MediaResultGridProps['onToggleExpanded']
  onOpenImage: MediaResultGridProps['onOpenImage']
  fieldSchema: MaterialFieldSchema
  groups: Array<Pick<MaterialGroup, 'id' | 'name'>>
}

// eslint-disable-next-line react-refresh/only-export-components -- 纯标签映射需要独立回归测试。
export function materialSourceDetailLabel(key: string) {
  return MATERIAL_SOURCE_DETAIL_LABELS[key] ?? key
}

export function MaterialDetailDialog({
  viewer,
  payload,
  dialogRef,
  mode: requestedMode,
  generationEnabled = true,
  versions,
  selectedVersionId,
  versionsLoading,
  versionsErrorMessage,
  restoringVersionId,
  displayDiagnosticsVisible,
  showDiagnostics,
  displayConfig,
  displayConfigs,
  expandedKeys,
  onDialogKeyDown,
  onClose,
  onReturnToSearch,
  onEdit,
  onStartLearning,
  onOpenLearningWorkspace,
  onOpenRandomGenerator,
  onOpenRelatedMaterial,
  onUpdateMeta,
  onRetry,
  onModeChange,
  onReloadVersions,
  onSelectVersion,
  onRestoreVersion,
  restoreVersionDisabledReason,
  onToggleDiagnostics,
  onCopyText,
  onExportRandomFile,
  onGenerateRandomServer,
  onSaveRandomHistory,
  onCopyDisplay,
  onToggleExpanded,
  onOpenImage,
  fieldSchema,
  groups,
}: MaterialDetailDialogProps) {
  const mutationPending = useResourceActionPending(`material:${viewer.item.id}`)
  // 搜索摘要不含可靠版本与元信息，详情读取完成后才允许写入。
  const metadataPending = mutationPending || Boolean(viewer.loading || viewer.errorMessage)
  // 管理页面可关闭生成入口；保留的外部随机视图状态也必须安全回到预览。
  const mode = !generationEnabled && requestedMode === 'random' ? 'preview' : requestedMode
  const tags = useMemo(() => materialTags({
    ...viewer.item,
    value: viewer.item.value.slice(0, MATERIAL_VISIBLE_TEXT_SCAN_MAX_CHARS),
  }), [viewer.item])
  const sourceNote = viewer.item.note ?? ''
  const viewerTitle = useMemo(() => {
    const sourceTitle = viewer.item.title?.slice(0, 320).trim()
      || materialValuePreview(viewer.item.value.slice(0, 4096)).slice(0, 30)
    // 展示标题去掉 Markdown 标记，不改保存的原文。多行文本导入常把首行加粗写进 title。
    return readableMarkdownTitle(sourceTitle)
  }, [viewer.item])
  const [noteDraftState, setNoteDraftState] = useState(() => ({
    itemId: viewer.item.id,
    sourceNote,
    value: sourceNote,
  }))
  const noteDraft = noteDraftState.itemId === viewer.item.id && noteDraftState.sourceNote === sourceNote
    ? noteDraftState.value
    : sourceNote
  const bodyRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const outlineTargetsRef = useRef(new Map<string, MaterialOutlineTarget>())
  const outlineRestoreFocusRef = useRef<HTMLElement | null>(null)
  const outlinePositionsRef = useRef<MaterialOutlinePosition[]>([])
  const outlineSignatureRef = useRef('')
  const committedOutlineKeyRef = useRef('')
  const outlineIdPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, '') || 'material-outline'
  const outlineSourceKey = `${viewer.item.groupId}:${viewer.item.id}:${viewer.item.revision ?? ''}:${viewer.item.updatedAt}:${viewer.item.value.length}`
  const [outlineState, setOutlineState] = useState<{ entries: MaterialOutlineEntry[]; key: string; scanLimited: boolean; truncated: boolean }>({ entries: [], key: '', scanLimited: false, truncated: false })
  const [activeOutlineId, setActiveOutlineId] = useState('')
  const [sourceViewKey, setSourceViewKey] = useState<string | null>(null)
  // 仅更换素材才收起信息区；收藏或备注回执不应折叠正在编辑的面板。
  const metadataSourceKey = `${viewer.item.groupId}:${viewer.item.id}`
  const [metadataKey, setMetadataKey] = useState<string | null>(null)
  const sourceViewOpen = mode === 'preview' && sourceViewKey === outlineSourceKey
  const [openOutlineSheetKey, setOpenOutlineSheetKey] = useState<string | null>(null)
  const [textViewState, setTextViewState] = useState<{ key: string; mode: ResultTextViewMode }>({ key: '', mode: 'auto' })
  const [exportOpen, setExportOpen] = useState(false)
  const [graphWorkbenchOpen, setGraphWorkbenchOpen] = useState(false)
  const detailDisplayConfig = displayConfigs?.get(viewer.item.groupId) ?? displayConfig
  const outlineMode = displayOutlineMode(detailDisplayConfig?.reader)
  const outlineEnabled = outlineMode !== 'off'
  const outlineEntries = outlineState.key === outlineSourceKey ? outlineState.entries : EMPTY_MATERIAL_OUTLINE
  const outlineScanLimited = outlineState.key === outlineSourceKey && outlineState.scanLimited
  const outlineTruncated = outlineState.key === outlineSourceKey && outlineState.truncated
  const minimumOutlineEntries = outlineMode === 'auto' ? 2 : 1
  const outlineVisible = mode === 'preview' && !sourceViewOpen && outlineEnabled && !viewer.loading && !viewer.errorMessage && Boolean(payload) && outlineEntries.length >= minimumOutlineEntries
  const outlineSheetOpen = outlineVisible && openOutlineSheetKey === outlineSourceKey
  const payloadBodyText = payload?.items[String(viewer.item.id)]?.text ?? ''
  const payloadBodyVisible = useMemo(() => hasVisibleMaterialText(payloadBodyText), [payloadBodyText])
  const previewBodyEmpty = Boolean(payload) && !viewer.loading && !viewer.errorMessage && !payloadBodyVisible && viewer.assets.length === 0
  const textViewMode = textViewState.key === outlineSourceKey ? textViewState.mode : 'auto'
  // 查找与复制排版和结果区共用一套实现，快捷键与反馈不会两处漂移。
  const {
    closeFind,
    copyRich,
    exportHtml,
    htmlExportError,
    exportMarkdown,
    exportPdf,
    findAvailable,
    findOpen,
    handleFindShortcut,
    richCopyLabel,
    setCopySource,
    toggleFind,
  } = useDisplayAreaTools({
    contentKey: `${outlineSourceKey}:${mode}:${sourceViewOpen ? 'source' : 'body'}`,
    exportName: viewerTitle,
    plainText: payloadBodyText || viewer.item.value,
  })
  // 正文查找不应把来源表、备注或阅读检查器的文案计入匹配。
  const findContainerRef = useMemo<RefObject<HTMLElement | null>>(() => ({
    get current() {
      return mode === 'preview' ? previewRef.current?.querySelector<HTMLElement>('.material-detail-copy-source') ?? null
        : bodyRef.current?.querySelector<HTMLElement>('.reading-document') ?? bodyRef.current
    },
  }), [mode])
  const {
    beginResize,
    canResize,
    finishResize,
    geometry: overlayGeometry,
    maximized,
    moveResize,
    overlayClassName,
    resetToDefault,
    resizeWithKeyboard,
    setOverlayElement,
    toggleMaximized,
    viewportBounds,
  } = useResizableOverlay({
    defaultHeight: mode === 'reading' ? MATERIAL_DETAIL_READING_DEFAULT_HEIGHT : MATERIAL_DETAIL_OVERLAY_DEFAULT_HEIGHT,
    defaultWidth: mode === 'reading' ? MATERIAL_DETAIL_READING_DEFAULT_WIDTH : outlineVisible
      ? MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH_WITH_OUTLINE
      : MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH,
    inset: MATERIAL_DETAIL_OVERLAY_INSET,
    minHeight: MATERIAL_DETAIL_OVERLAY_MIN_HEIGHT,
    minWidth: MATERIAL_DETAIL_OVERLAY_MIN_WIDTH,
    storageKey: MATERIAL_DETAIL_OVERLAY_STORAGE_KEY,
  })
  const overlayBounds = viewportBounds()

  useEffect(() => {
    if (mode !== 'preview' || !outlineEnabled || viewer.loading || viewer.errorMessage || !payload) {
      outlineTargetsRef.current = new Map()
      outlinePositionsRef.current = []
      outlineSignatureRef.current = ''
      committedOutlineKeyRef.current = ''
      const clearTimer = window.setTimeout(() => {
        setOutlineState((current) => current.entries.length > 0 || Boolean(current.key) ? { entries: [], key: '', scanLimited: false, truncated: false } : current)
        setActiveOutlineId('')
        setOpenOutlineSheetKey(null)
      }, 0)
      return () => window.clearTimeout(clearTimer)
    }
    const previewRoot = previewRef.current
    if (!previewRoot) return
    let cancelled = false
    let frame = 0
    let refreshSerial = 0

    const removeControlledIds = () => {
      previewRoot.querySelectorAll<HTMLElement>('[data-material-outline-owner]').forEach((heading) => {
        if (heading.dataset.materialOutlineOwner !== outlineIdPrefix) return
        heading.removeAttribute('data-material-outline-owner')
        heading.removeAttribute('id')
        heading.removeAttribute('tabindex')
      })
      previewRoot.querySelectorAll<HTMLElement>('[data-material-outline-focus-owner]').forEach((element) => {
        if (element.dataset.materialOutlineFocusOwner !== outlineIdPrefix) return
        element.removeAttribute('data-material-outline-focus-owner')
        element.removeAttribute('tabindex')
      })
    }

    const refresh = async () => {
      const serial = ++refreshSerial
      // 标题可能从正文首行提取到卡片头或连续阅读标题；扫描完整内容以保留这些目录目标。
      const contentRoot = previewRoot.querySelector<HTMLElement>('.media-result-content, .result-document-item')
      if (!contentRoot) return
      removeControlledIds()

      const candidates: Array<{ level: number; target: MaterialOutlineTarget; text: string }> = []
      const renderedHeadings = contentRoot.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')
      const scanLimited = viewer.item.value.length > MATERIAL_OUTLINE_SCAN_MAX_CHARS
      let truncated = false
      for (const heading of renderedHeadings) {
        if (heading.id === 'user-content-footnote-label' || heading.closest('[data-footnotes]')) continue
        const text = heading.textContent?.replace(/\s+/g, ' ').trim() ?? ''
        if (!text) continue
        if (candidates.length >= MATERIAL_OUTLINE_MAX_ENTRIES) {
          truncated = true
          break
        }
        const level = Number(heading.tagName.slice(1)) || 1
        candidates.push({ level, target: heading, text })
      }

      try {
        const { extractMaterialOutlineHeadings } = await import('./materialSectionRandom')
        const outlineSource = viewer.item.value.slice(0, MATERIAL_OUTLINE_SCAN_MAX_CHARS)
        const sourceHeadings = extractMaterialOutlineHeadings(
          outlineSource,
          MATERIAL_OUTLINE_MAX_ENTRIES + 1,
        )
        // Range只匹配正文，避免隐藏卡片标题与已经渲染的Markdown标题重复计入目录。
        const bodyRoot = contentRoot.querySelector<HTMLElement>('.display-body-clamp-measure, .display-markdown, .result-document-raw') ?? contentRoot
        const cardTitle = contentRoot.querySelector('.media-result-card-head strong[title]')?.textContent?.trim()
        const firstLine = outlineSource.split(/\r?\n/, 1)[0].trim()
        const firstHeading = sourceHeadings[0]
        const titleAtTop = firstHeading?.lineNumber === 1 && cardTitle === firstHeading.text && firstLine === firstHeading.text
        // 已移出正文的首标题不能匹配后文引用，否则会把Range游标推进到中间并漏掉前面的标题。
        const ranges = materialOutlineTextRanges(bodyRoot, outlineSource, titleAtTop ? sourceHeadings.slice(1) : sourceHeadings)
        if (titleAtTop) ranges.unshift(null)
        sourceHeadings.some((heading, index) => {
          const range = ranges[index]
          const rangeElement = range ? materialOutlineFocusTarget(range) : null
          // 普通首行被提升到详情标题时仍定位正文起点；Markdown自带标题继续使用已渲染的目标。
          const target = index === 0 && titleAtTop ? contentRoot : range
          if (!target || (target === range && rangeElement?.closest('h1, h2, h3, h4, h5, h6'))) return false
          if (candidates.length >= MATERIAL_OUTLINE_MAX_ENTRIES) {
            truncated = true
            return true
          }
          candidates.push({ level: heading.level, target, text: heading.text })
          return false
        })
      } catch {
        // 目录后备识别失败不应影响正文展示；已渲染的 Markdown 标题仍然可用。
      }

      if (cancelled || serial !== refreshSerial) return
      // 中文注释：先一次性读完全部 top 再排序。比较器里直接调 materialOutlineTargetRect 会让布局读取
      // 变成 O(n log n) 次——上限 MATERIAL_OUTLINE_MAX_ENTRIES 时是上千次强制同步布局，
      // 而实际只需要 n 次。排序改在预读结果上进行，顺序语义不变。
      const measured = candidates.map((candidate) => ({
        candidate,
        top: materialOutlineTargetRect(candidate.target).top,
      }))
      measured.sort((left, right) => left.top - right.top)
      const orderedCandidates = measured.map((item) => item.candidate)
      const targets = new Map<string, MaterialOutlineTarget>()
      const entries = orderedCandidates.map((candidate, index) => {
        const id = `${outlineIdPrefix}-heading-${index + 1}`
        targets.set(id, candidate.target)
        if (candidate.target instanceof HTMLElement) {
          candidate.target.id = id
          candidate.target.tabIndex = -1
          candidate.target.dataset.materialOutlineOwner = outlineIdPrefix
        } else {
          const focusTarget = materialOutlineFocusTarget(candidate.target)
          if (focusTarget && !focusTarget.hasAttribute('tabindex')) {
            focusTarget.tabIndex = -1
            focusTarget.dataset.materialOutlineFocusOwner = outlineIdPrefix
          }
        }
        return { id, level: candidate.level, text: candidate.text }
      })
      const signature = `${outlineSourceKey}:${truncated ? 'truncated' : 'complete'}:${scanLimited ? 'scan-limited' : 'full-scan'}\n${entries.map((entry) => `${entry.level}:${entry.text}`).join('\n')}`
      outlineTargetsRef.current = targets
      outlinePositionsRef.current = []
      if (signature !== outlineSignatureRef.current) {
        outlineSignatureRef.current = signature
        setOutlineState({ entries, key: outlineSourceKey, scanLimited, truncated })
      }
      const sameSource = committedOutlineKeyRef.current === outlineSourceKey
      committedOutlineKeyRef.current = outlineSourceKey
      setActiveOutlineId((current) => sameSource && entries.some((entry) => entry.id === current) ? current : entries[0]?.id ?? '')
    }

    const scheduleRefresh = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => void refresh())
    }
    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(scheduleRefresh)
    observer?.observe(previewRoot, { childList: true, subtree: true })
    scheduleRefresh()

    return () => {
      cancelled = true
      refreshSerial += 1
      observer?.disconnect()
      window.cancelAnimationFrame(frame)
      outlinePositionsRef.current = []
      removeControlledIds()
    }
  }, [detailDisplayConfig?.markdown?.autoDetect, detailDisplayConfig?.markdown?.enabled, outlineEnabled, outlineIdPrefix, outlineSourceKey, payload, textViewMode, viewer.errorMessage, viewer.item.value, viewer.loading, mode])

  useEffect(() => {
    const body = bodyRef.current
    if (!body || !outlineVisible) return
    let frame = 0
    let scrollPadding = 0
    const measureOutlinePositions = () => {
      const bodyRect = body.getBoundingClientRect()
      scrollPadding = Number.parseFloat(window.getComputedStyle(body).scrollPaddingTop) || 0
      outlinePositionsRef.current = outlineEntries.flatMap((entry) => {
        const target = outlineTargetsRef.current.get(entry.id)
        if (!target) return []
        return [{ id: entry.id, top: body.scrollTop + materialOutlineTargetRect(target).top - bodyRect.top }]
      }).sort((left, right) => left.top - right.top)
    }
    const updateActiveHeading = () => {
      frame = 0
      if (!outlinePositionsRef.current.length) measureOutlinePositions()
      const positions = outlinePositionsRef.current
      const threshold = body.scrollTop + scrollPadding + 1
      let left = 0
      let right = positions.length - 1
      let activeIndex = 0
      while (left <= right) {
        const middle = Math.floor((left + right) / 2)
        if (positions[middle].top <= threshold) {
          activeIndex = middle
          left = middle + 1
        } else {
          right = middle - 1
        }
      }
      let activeId = positions[activeIndex]?.id ?? outlineEntries[0]?.id ?? ''
      if (body.scrollTop + body.clientHeight >= body.scrollHeight - 2) {
        activeId = outlineEntries.at(-1)?.id ?? activeId
      }
      setActiveOutlineId((current) => current === activeId ? current : activeId)
    }
    const scheduleUpdate = () => {
      if (frame) return
      frame = window.requestAnimationFrame(updateActiveHeading)
    }
    const scheduleMeasure = () => {
      outlinePositionsRef.current = []
      scheduleUpdate()
    }
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleMeasure)
    resizeObserver?.observe(body)
    if (previewRef.current) resizeObserver?.observe(previewRef.current)
    body.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleMeasure)
    scheduleMeasure()
    return () => {
      body.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleMeasure)
      resizeObserver?.disconnect()
      window.cancelAnimationFrame(frame)
    }
  }, [outlineEntries, outlineVisible])

  function scrollToOutlineEntry(entry: MaterialOutlineEntry) {
    const body = bodyRef.current
    const target = outlineTargetsRef.current.get(entry.id)
    if (!body || !target) return
    const bodyRect = body.getBoundingClientRect()
    const targetRect = materialOutlineTargetRect(target)
    const scrollPadding = Number.parseFloat(window.getComputedStyle(body).scrollPaddingTop) || 0
    const top = Math.max(0, body.scrollTop + targetRect.top - bodyRect.top - scrollPadding)
    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    body.scrollTo({ top, behavior })
    setActiveOutlineId(entry.id)
    materialOutlineFocusTarget(target)?.focus({ preventScroll: true })
  }

  function selectOutlineEntry(entry: MaterialOutlineEntry) {
    if (!outlineSheetOpen || canResize) {
      scrollToOutlineEntry(entry)
      return
    }
    const target = outlineTargetsRef.current.get(entry.id)
    // Sheet卸载会还焦点；选择目录时还给正文目标，避免默认触发器覆盖跳转焦点。
    outlineRestoreFocusRef.current = target ? materialOutlineFocusTarget(target) ?? null : null
    setOpenOutlineSheetKey(null)
    window.requestAnimationFrame(() => scrollToOutlineEntry(entry))
  }

  function scrollMaterialToTop() {
    const body = bodyRef.current
    if (!body) return
    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    setOpenOutlineSheetKey(null)
    body.scrollTo({ top: 0, behavior })
    setActiveOutlineId(outlineEntries[0]?.id ?? '')
  }

  function setNoteDraft(value: string) {
    setNoteDraftState({ itemId: viewer.item.id, sourceNote, value })
  }

  const { closing, requestClose } = useDismissTransition(onClose)

  return (
    <DialogPortal>
    <>
    <section
      className={`material-detail-overlay${overlayClassName ? ` ${overlayClassName}` : ''}${closing ? ' closing' : ''}`}
      ref={setOverlayElement}
      role="dialog"
      aria-modal="true"
      aria-label="素材详情"
      aria-busy={viewer.loading && (mode !== 'preview' || !payloadBodyVisible)}
      onClick={
        (event) => {
        if (event.target === event.currentTarget) requestClose()
      }}
    >
      <div
        className={`material-detail-dialog${mode === 'reading' ? ' is-reading' : ''}${mode !== 'preview' || sourceViewOpen || viewer.errorMessage ? ' has-workspace-panel' : ''}${findOpen ? ' has-find' : ''}${textViewMode === 'raw' ? ' is-raw' : ''}${outlineSheetOpen && canResize ? ' has-outline' : ''}${closing ? ' closing' : ''}`}
        ref={dialogRef}
        tabIndex={-1}
        data-dialog-escape={outlineSheetOpen && canResize ? 'local' : undefined}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && outlineSheetOpen && canResize) {
            event.preventDefault()
            event.stopPropagation()
            setOpenOutlineSheetKey(null)
            return
          }
          if (handleFindShortcut(event)) {
            setOpenOutlineSheetKey(null)
            return
          }
          onDialogKeyDown(event)
        }}
      >
        <header className="material-detail-header native-dialog-header">
          <div className="material-detail-header-copy">
            <span className="eyebrow">素材详情</span>
            <strong title={viewerTitle}>{viewerTitle}</strong>
            {mode === 'reading' ? <small>{groups.find((group) => group.id === viewer.item.groupId)?.name}</small> : null}
          </div>
          {onReturnToSearch ? <NativeButton className="native-action-button" onClick={() => requestClose(onReturnToSearch)}>返回搜索结果</NativeButton> : null}
          {/* 阅读模式收起视图工具栏，仍保留返回正文的明确路径和键盘焦点。 */}
          {mode === 'reading' ? <NativeButton className="native-action-button" onClick={() => {
            onModeChange('preview')
            window.requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>('.material-detail-mode-toggle [aria-checked="true"]')?.focus({ preventScroll: true }))
          }}>返回预览</NativeButton> : null}
          <NativeButton className="native-icon-action" title="关闭" onClick={requestClose}>
            <NativeAssetIcon asset={detailCloseAsset} size={18} />
          </NativeButton>
        </header>
        <div className="material-detail-workspace">
          <div className="material-detail-toolbar">
            <NativeSegmentedControl<MaterialDetailMode>
              className="material-detail-mode-toggle"
              label="素材详情视图"
              value={mode}
              onChange={(nextMode) => {
                setOpenOutlineSheetKey(null)
                setSourceViewKey(null)
                onModeChange(nextMode)
              }}
              options={[
                { value: 'preview', label: '预览' },
                { value: 'relations', label: '关系', title: '查看双向链接和局部知识图谱' },
                { value: 'reading', label: '阅读', title: '恢复进度、高亮、批注、书签与朗读' },
                { value: 'versions', label: '版本', title: '查看版本历史' },
                ...(generationEnabled ? [{ value: 'random' as const, label: '随机', title: '按正文标题切分并随机生成' }] : []),
              ]}
            />
            {/* 原文和目录模式会收起预览工具，生成入口仍需可用。 */}
            {mode === 'preview' && !generationEnabled && onOpenRandomGenerator ? (
              <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onOpenRandomGenerator)}>前往生成模块</NativeButton>
            ) : null}
            <div className="material-detail-actions">
            {outlineVisible ? (
              <NativeButton
                className="native-action-button material-outline-trigger"
                type="button"
                aria-haspopup={canResize ? undefined : 'dialog'}
                aria-expanded={outlineSheetOpen}
                onClick={(event) => {
                  outlineRestoreFocusRef.current = event.currentTarget
                  setOpenOutlineSheetKey((current) => current === outlineSourceKey ? null : outlineSourceKey)
                }}
              >
                <span>目录 {outlineEntries.length} 项</span>
              </NativeButton>
            ) : null}
            {findAvailable ? (
              <NativeButton
                className={findOpen ? 'native-action-button active' : 'native-action-button'}
                type="button"
                title="在正文中查找（⌘F）"
                aria-label="在正文中查找"
                aria-pressed={findOpen}
                onClick={() => { setOpenOutlineSheetKey(null); toggleFind() }}
              >
                <span>查找</span>
              </NativeButton>
            ) : null}
            <NativeButton className="native-action-button primary" type="button" onClick={onStartLearning}>
              <span>开始学习</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" disabled={metadataPending} onClick={onEdit}>
              <span>编辑</span>
            </NativeButton>
            <NativeButton
              className={displayDiagnosticsVisible ? 'native-action-button active' : 'native-action-button'}
              type="button"
              onClick={onToggleDiagnostics}
            >
              <span>诊断</span>
            </NativeButton>
            {mutationPending ? <small role="status">正在保存素材设置…</small> : null}
            <span className="material-detail-extra-actions">
            <NativeButton className="native-action-button" type="button" aria-expanded={metadataKey === metadataSourceKey} onClick={() => setMetadataKey((current) => current === metadataSourceKey ? null : metadataSourceKey)}>素材信息</NativeButton>
            <NativeButton
              className={viewer.item.favorite ? 'native-icon-action active' : 'native-icon-action'}
              type="button"
              title={mutationPending ? '正在保存素材设置' : viewer.item.favorite ? '取消收藏' : '收藏素材'}
              disabled={metadataPending}
              aria-busy={mutationPending}
              aria-pressed={Boolean(viewer.item.favorite)}
              onClick={() => void onUpdateMeta({ favorite: !viewer.item.favorite })}
            >
              <Star size={17} fill={viewer.item.favorite ? 'currentColor' : 'none'} />
            </NativeButton>
            <NativeButton
              className={viewer.item.pinned ? 'native-icon-action active' : 'native-icon-action'}
              type="button"
              title={mutationPending ? '正在保存素材设置' : viewer.item.pinned ? '取消置顶' : '置顶素材'}
              disabled={metadataPending}
              aria-busy={mutationPending}
              aria-pressed={Boolean(viewer.item.pinned)}
              onClick={() => void onUpdateMeta({ pinned: !viewer.item.pinned })}
            >
              <Pin size={17} fill={viewer.item.pinned ? 'currentColor' : 'none'} />
            </NativeButton>
            {canResize ? (
              <NativeButton
                className={maximized ? 'native-icon-action active' : 'native-icon-action'}
                type="button"
                title={maximized ? '还原弹层大小' : '最大化弹层'}
                aria-label={maximized ? '还原弹层大小' : '最大化弹层'}
                aria-pressed={maximized}
                onClick={toggleMaximized}
              >
                {maximized ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
              </NativeButton>
            ) : null}
            </span>
            </div>
          </div>

        {findOpen && findAvailable ? (
          <Suspense fallback={<div className="display-find-bar native-loading-status" role="status">正在打开正文查找…</div>}>
            <FindInPageBar
              containerRef={findContainerRef}
              contentKey={`${outlineSourceKey}:${mode}:${textViewMode}`}
              onClose={closeFind}
              navigationLabels
              searchIcon={<NativeAssetIcon asset={detailSearchAsset} size={16} />}
              closeIcon={<NativeAssetIcon asset={detailCloseAsset} size={18} />}
            />
          </Suspense>
        ) : null}

        <div className="material-detail-content">
          {outlineSheetOpen && canResize ? (
            <aside className="material-detail-outline material-detail-outline-desktop">
              <MaterialTextOutline
                activeId={activeOutlineId}
                entries={outlineEntries}
                onClose={() => setOpenOutlineSheetKey(null)}
                onScrollTop={scrollMaterialToTop}
                onSelect={selectOutlineEntry}
                scanLimited={outlineScanLimited}
                truncated={outlineTruncated}
              />
            </aside>
          ) : null}
        <div className="material-detail-body" ref={bodyRef}>
          {viewer.errorMessage ? (
            <NativeEmptyState
              className="material-detail-load-error"
              role="alert"
              icon={<DesignStateIcon name="file" />}
              title="素材详情读取失败"
              description={viewer.errorMessage}
              action={<NativeButton className="native-action-button primary" type="button" onClick={() => runUiAction(onRetry)}>重试</NativeButton>}
            />
          ) : null}
          {viewer.loading ? (
            <>
              <small role="status">正在读取素材详情…</small>
              {/* 列表已有的正文先供阅读，附件和来源快照到达后再切换到完整视图。 */}
              {mode === 'preview' && payloadBodyVisible ? (
                <pre className="material-detail-loading-preview">{payloadBodyText.slice(0, MATERIAL_VISIBLE_TEXT_SCAN_MAX_CHARS)}</pre>
              ) : null}
            </>
          ) : viewer.errorMessage ? null : (
            <Suspense fallback={<div className="native-empty-state" role="status" aria-live="polite">正在加载面板组件...</div>}>
              {mode === 'reading' ? (
                <ReadingWorkspacePanel
                  item={viewer.item}
                  groups={groups}
                  linkify={detailDisplayConfig?.reader?.linkify !== false}
                  reader={detailDisplayConfig?.reader}
                  onOpenRelatedMaterial={onOpenRelatedMaterial}
                />
              ) : mode === 'relations' ? (
                <MaterialRelationsPanel
                  item={viewer.item}
                  groups={groups}
                  onOpenMaterial={onOpenRelatedMaterial}
                  onOpenLearningWorkspace={onOpenLearningWorkspace}
                  onOpenGraphWorkbench={() => setGraphWorkbenchOpen(true)}
                />
              ) : mode === 'versions' ? (
                <MaterialVersionPanel
                  versions={versions}
                  showDetails={displayDiagnosticsVisible}
                  selectedVersionId={selectedVersionId}
                  loading={versionsLoading}
                  errorMessage={versionsErrorMessage}
                  restoringVersionId={restoringVersionId}
                  onReload={onReloadVersions}
                  onSelectVersion={onSelectVersion}
                  onRestoreVersion={onRestoreVersion}
                  restoreVersionDisabledReason={restoreVersionDisabledReason}
                />
              ) : mode === 'random' ? (
                <MaterialSectionRandomPanel
                  item={viewer.item}
                  displayConfig={detailDisplayConfig}
                  showDiagnostics={showDiagnostics}
                  onCopyDisplay={onCopyDisplay}
                  onCopyText={onCopyText}
                  onExportFile={onExportRandomFile}
                  onGenerateServer={onGenerateRandomServer}
                  onSaveHistory={onSaveRandomHistory}
                />
              ) : sourceViewOpen ? (
                <MaterialSourceDetailsView viewer={viewer} onBack={() => {
                  setSourceViewKey(null)
                  window.requestAnimationFrame(() => previewRef.current?.querySelector<HTMLElement>('[data-source-inspector-trigger]')?.focus())
                }} />
              ) : (
                <div
                  className="material-detail-preview-stack native-dialog-body native-inspector-section-body"
                  ref={(node) => {
                    previewRef.current = node
                  }}
                >
                  <Suspense fallback={null}>
                    <MaterialRelationSummaryBar
                      itemId={viewer.item.id}
                      summary={viewer.relationSummary}
                      onOpenRelations={() => onModeChange('relations')}
                    />
                  </Suspense>
                  {payload && payloadBodyVisible ? (
                    <div className="material-text-view-toolbar">
                      <NativeSegmentedControl<ResultTextViewMode>
                        className="material-text-view-toggle"
                        label="正文展示方式"
                        value={textViewMode}
                        onChange={(nextMode) => setTextViewState({ key: outlineSourceKey, mode: nextMode })}
                        options={[
                          { value: 'auto', label: '自动' },
                          { value: 'markdown', label: 'Markdown' },
                          { value: 'raw', label: '原文' },
                        ]}
                      />
                      <NativeButton
                        className="native-action-button"
                        type="button"
                        title="连排版一起复制，粘到文档或邮件里保留标题、列表和表格"
                        onClick={() => void runUiAction(copyRich)}
                      >
                        <Copy size={15} aria-hidden="true" />
                        <span>{richCopyLabel}</span>
                      </NativeButton>
                      <span
                        className="material-text-export-anchor"
                        data-dialog-escape={exportOpen ? 'local' : undefined}
                        onKeyDown={(event) => {
                          if (!exportOpen || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat) return
                          event.preventDefault()
                          event.stopPropagation()
                          setExportOpen(false)
                          event.currentTarget.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus()
                        }}
                        onBlur={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget)) setExportOpen(false)
                        }}
                      >
                        <NativePopover
                          open={exportOpen}
                          placement="bottom-end"
                          aria-label="导出正文"
                          anchor={(
                            <NativeButton className="native-action-button" type="button" aria-expanded={exportOpen} onClick={() => setExportOpen((open) => !open)}>
                              <Download size={15} aria-hidden="true" />
                              <span>导出</span>
                            </NativeButton>
                          )}
                        >
                          <header className="material-text-export-header">
                            <strong>导出正文</strong>
                            <NativeButton className="native-icon-action" type="button" title="关闭导出" onClick={() => setExportOpen(false)}>
                              <NativeAssetIcon asset={detailCloseAsset} size={18} />
                            </NativeButton>
                          </header>
                          <div className="material-text-export-options">
                            <NativeButton className="material-text-export-option" type="button" aria-label="Markdown" onClick={() => { setExportOpen(false); exportMarkdown() }}><strong>Markdown</strong></NativeButton>
                            <NativeButton className="material-text-export-option" type="button" aria-label="HTML" onClick={() => { try { exportHtml(); setExportOpen(false) } catch { /* 保留导出菜单并显示正文完整性提示。 */ } }}><strong>HTML</strong><small>带排版的独立网页</small></NativeButton>
                            <NativeButton className="material-text-export-option" type="button" aria-label="打印 / PDF" onClick={() => { setExportOpen(false); void exportPdf() }}><strong>打印 / PDF</strong><small>使用系统打印对话框的「存为 PDF」</small></NativeButton>
                          </div>
                          {htmlExportError ? <p role="status">{htmlExportError}</p> : null}
                        </NativePopover>
                      </span>
                    </div>
                  ) : null}
                  {previewBodyEmpty ? (
                    <NativeEmptyState
                      role="status"
                      aria-live="polite"
                      title="暂无正文"
                      description="当前素材没有可展示的正文内容。"
                    />
                  ) : payload ? (
                    <div
                      className="material-detail-copy-source"
                      ref={setCopySource}
                    >
                    <MediaResultGrid
                      payload={payload}
                      assets={viewer.assets}
                      visibleLimit={1}
                      density="standard"
                      displayMode="card"
                      displayConfig={detailDisplayConfig}
                      displayConfigs={displayConfigs}
                      richTextPreview
                      textViewMode={textViewMode}
                      expandedKeys={expandedKeys}
                      showDiagnostics={showDiagnostics}
                      onCopyDisplay={(display) => {
                        void onCopyText(displayVisibleCopyText(display, detailDisplayConfig))
                      }}
                      onToggleExpanded={onToggleExpanded}
                      fullscreen
                      onOpenImage={onOpenImage}
                    />
                    </div>
                  ) : null}
                  {!findOpen && metadataKey === metadataSourceKey ? <>
                  <small className="material-detail-metadata">
                    {materialTypeLabel(viewer.item)} · 权重 {normalizedWeight(viewer.item.weight)}
                    {tags.map((tag) => <span key={tag}> #{tag}</span>)}
                  </small>
                  <MaterialMetaPanel
                    viewer={viewer}
                    fieldSchema={fieldSchema}
                    noteDraft={noteDraft}
                    mutationPending={metadataPending}
                    onInspect={() => setSourceViewKey(outlineSourceKey)}
                    onNoteDraftChange={setNoteDraft}
                    onSaveNote={() => void onUpdateMeta({ note: noteDraft })}
                    onCopyText={onCopyText}
                  />
                  </> : null}
                </div>
              )}
            </Suspense>
          )}
        </div>
        </div>
        </div>
        <ResizableOverlayHandles
          enabled={canResize && !maximized}
          height={overlayGeometry.height}
          maxHeight={overlayBounds.maxHeight}
          maxWidth={overlayBounds.maxWidth}
          minHeight={MATERIAL_DETAIL_OVERLAY_MIN_HEIGHT}
          minWidth={MATERIAL_DETAIL_OVERLAY_MIN_WIDTH}
          width={overlayGeometry.width}
          onBegin={beginResize}
          onFinish={finishResize}
          onKeyResize={resizeWithKeyboard}
          onMove={moveResize}
          onReset={resetToDefault}
        />
      </div>
    </section>
    {graphWorkbenchOpen ? (
      <DeferredDialog load={loadMaterialGraphWorkbench} label="图谱工作台" onClose={() => setGraphWorkbenchOpen(false)}
        componentProps={{
          groups,
          initialGroupId: viewer.item.groupId,
          initialRootId: viewer.item.id,
          onClose: () => setGraphWorkbenchOpen(false),
          onOpenLibrary: () => { setGraphWorkbenchOpen(false); requestClose() },
          onOpenMaterial: (node) => {
            setGraphWorkbenchOpen(false)
            onOpenRelatedMaterial({ ...viewer.item, id: node.id, groupId: node.groupId, title: node.title, value: node.valuePreview, itemType: node.itemType } as MaterialItem)
          },
        }} />
    ) : null}
    {outlineSheetOpen && !canResize ? (
      <NativeSheet
        className="material-outline-sheet"
        description="选择标题后将跳转到正文中的对应位置。"
        label="正文目录"
        onClose={() => setOpenOutlineSheetKey(null)}
        placement="center"
        resolveRestoreFocusTarget={() => outlineRestoreFocusRef.current}
        title={`目录 · ${outlineEntries.length} 项`}
      >
        <MaterialTextOutline
          activeId={activeOutlineId}
          entries={outlineEntries}
          onScrollTop={scrollMaterialToTop}
          onSelect={selectOutlineEntry}
          scanLimited={outlineScanLimited}
          truncated={outlineTruncated}
        />
      </NativeSheet>
    ) : null}
    </>
    </DialogPortal>
  )
}

type MaterialMetaPanelProps = {
  viewer: MaterialDetailViewer
  fieldSchema: MaterialFieldSchema
  noteDraft: string
  mutationPending: boolean
  onNoteDraftChange: (value: string) => void
  onSaveNote: () => void
  onCopyText: (text: string) => void | Promise<void>
  onInspect: () => void
}

function MaterialMetaPanel({
  viewer,
  fieldSchema,
  noteDraft,
  mutationPending,
  onNoteDraftChange,
  onSaveNote,
  onCopyText,
  onInspect,
}: MaterialMetaPanelProps) {
  const [sourceSnapshotOpen, setSourceSnapshotOpen] = useState(false)
  const details = materialSourceDetails(viewer.item)
  const primaryDetails = details.filter((entry) => !MATERIAL_SOURCE_TECHNICAL_KEYS.has(entry.key))
  const technicalDetails = details.filter((entry) => MATERIAL_SOURCE_TECHNICAL_KEYS.has(entry.key))
  const customFields = materialCustomFieldEntries(viewer.item, fieldSchema)
  const noteChanged = noteDraft !== (viewer.item.note ?? '')
  const sourceArtifactVerified = viewer.sourceArtifact?.integrityVerified === true
  const sourceArtifactHtml = sourceArtifactVerified && viewer.sourceArtifact
    ? sourceArtifactOriginalText(viewer.sourceArtifact, 'text/html')
    : ''

  return (
    <section className="material-source-panel native-inspector-section" aria-label="素材来源详情">
      <div className="material-source-panel-head native-inspector-section-header">
        <div>
          <NativeButton className="native-action-button inline" type="button" data-source-inspector-trigger onClick={onInspect}>来源详情</NativeButton>
          <small>{materialSourceLabel(viewer.item)}</small>
        </div>
        <NativeButton className="native-action-button" type="button" onClick={onSaveNote} disabled={!noteChanged || mutationPending} aria-busy={mutationPending}>
          <Save size={16} />
          <span>{mutationPending ? '正在保存…' : '保存备注'}</span>
        </NativeButton>
      </div>
      <NativeTextArea
        className="material-note-field"
        rows={2}
        value={noteDraft}
        // 保存回执会更新备注基线；等待期间禁止继续输入，避免新草稿被旧回执覆盖。
        disabled={mutationPending}
        onChange={(event) => onNoteDraftChange(event.target.value)}
        onPaste={(event) => {
          void pasteMarkdownIntoField(event, {
            currentValue: noteDraft,
            update: onNoteDraftChange,
          })
        }}
        placeholder="添加素材备注..."
      />
      {customFields.length ? (
        <NativeTable className="material-source-details">
          <tbody>{customFields.map(({ field, value }) => (
            <tr key={field.id}>
              <th scope="row">{field.name}</th>
              <td>{(field.type === 'url' || field.type === 'image') && /^https?:\/\//i.test(String(value))
                ? <a href={String(value)} target="_blank" rel="noreferrer">{displayCustomFieldValue(value)}</a>
                : displayCustomFieldValue(value)}</td>
            </tr>
          ))}</tbody>
        </NativeTable>
      ) : null}
      {details.length ? (
        <>
          {primaryDetails.length ? <MaterialSourceDetailsTable details={primaryDetails} /> : null}
          {technicalDetails.length ? (
            <details className="material-source-technical-details">
              <summary>技术详情 · {technicalDetails.length} 项</summary>
              <MaterialSourceDetailsTable details={technicalDetails} />
            </details>
          ) : null}
        </>
      ) : (
        <small className="material-source-empty">暂无导入来源元数据</small>
      )}
      {viewer.sourceArtifact ? (
        <details className="material-source-technical-details" onToggle={(event) => setSourceSnapshotOpen(event.currentTarget.open)}>
          <summary><ShieldCheck size={15} aria-hidden="true" /> {sourceArtifactVerified
            ? '无损来源快照已校验'
            : viewer.sourceArtifact.integrityVerified === false ? '来源快照校验异常' : '来源快照尚未校验'} · 修订 {viewer.sourceArtifact.revision}</summary>
          {!sourceArtifactVerified ? (
            <small className="material-source-empty" role="status">完整性校验未通过，复制时将使用当前素材正文，原始 HTML 已停用。</small>
          ) : null}
          <NativeTable className="material-source-details">
            <tbody>
              <tr><th scope="row">完整性哈希</th><td>{viewer.sourceArtifact.manifestSha256}</td></tr>
              <tr><th scope="row">原始格式</th><td>{viewer.sourceArtifact.parts.filter((part) => part.role === 'original').map((part) => part.mimeType).join('、') || '手动正文'}</td></tr>
              <tr><th scope="row">快照大小</th><td>{viewer.sourceArtifact.byteLength.toLocaleString()} 字节</td></tr>
              <tr><th scope="row">采集时间</th><td>{viewer.sourceArtifact.capturedAt || viewer.sourceArtifact.createdAt}</td></tr>
            </tbody>
          </NativeTable>
          <div className="button-row">
            <NativeButton className="native-action-button" type="button" onClick={() => void onCopyText(sourceArtifactVerified ? sourceArtifactCanonicalText(viewer.sourceArtifact) : viewer.item.value)}>
              <Copy size={15} aria-hidden="true" /><span>{sourceArtifactVerified ? '复制无损正文' : '复制当前正文'}</span>
            </NativeButton>
            {sourceArtifactHtml ? (
              <NativeButton className="native-action-button" type="button" onClick={() => void onCopyText(sourceArtifactHtml)}>
                <Copy size={15} aria-hidden="true" /><span>复制原始 HTML</span>
              </NativeButton>
            ) : null}
          </div>
          {sourceSnapshotOpen && sourceArtifactVerified && viewer.sourceArtifact.schemaVersion === 2 ? (
            <Suspense fallback={<small className="native-loading-status" role="status">正在加载原文下载…</small>}>
              <SourceArtifactDownloads artifact={viewer.sourceArtifact} />
            </Suspense>
          ) : null}
        </details>
      ) : null}
    </section>
  )
}

function MaterialSourceDetailsView({ viewer, onBack }: { viewer: MaterialDetailViewer; onBack: () => void }) {
  const details = materialSourceDetails(viewer.item)
  return (
    <section className="material-source-inspector" aria-label="素材来源详情">
      <header><strong>素材来源详情</strong><small>来源与导入信息</small></header>
      {details.length ? <MaterialSourceDetailsTable details={details} withHeader /> : <NativeEmptyState title="未附带来源信息" description="导入来源和处理信息会在这里显示。" />}
      {viewer.sourceArtifact?.integrityVerified === false ? <small className="material-source-integrity-note" role="status">完整性校验未通过时，复制将使用当前素材正文，原始 HTML 停用。</small> : null}
      <NativeButton className="native-action-button" type="button" onClick={onBack}>返回预览</NativeButton>
    </section>
  )
}

function MaterialSourceDetailsTable({ details, withHeader = false }: { details: ReturnType<typeof materialSourceDetails>; withHeader?: boolean }) {
  return (
    <NativeTable className="material-source-details">
      {withHeader ? <thead><tr><th scope="col">项目</th><th scope="col">内容</th></tr></thead> : null}
      <tbody>
        {details.map((entry) => (
          <tr key={`${entry.key}:${entry.value}`}>
            <th scope="row">{materialSourceDetailLabel(entry.key)}</th>
            <td>{isSourceUrlDetail(entry.key, entry.value) ? (
              <a href={entry.value} target="_blank" rel="noreferrer">{entry.value}</a>
            ) : entry.value}</td>
          </tr>
        ))}
      </tbody>
    </NativeTable>
  )
}

function isSourceUrlDetail(key: string, value: string) {
  return (key === 'sourceUrl' || key === 'requestedUrl' || key === 'repositorySource' || key === 'url') && /^https?:\/\//i.test(value)
}

type MaterialVersionPanelProps = {
  versions: MaterialVersionEntry[]
  showDetails: boolean
  selectedVersionId: number | null
  loading: boolean
  errorMessage: string
  restoringVersionId: number | null
  onReload: () => void | Promise<void>
  onSelectVersion: (versionId: number) => void
  onRestoreVersion: (version: MaterialVersionEntry) => void | Promise<void>
  restoreVersionDisabledReason: (version: MaterialVersionEntry) => string | null
}

function MaterialVersionPanel({
  versions,
  showDetails,
  selectedVersionId,
  loading,
  errorMessage,
  restoringVersionId,
  onReload,
  onSelectVersion,
  onRestoreVersion,
  restoreVersionDisabledReason,
}: MaterialVersionPanelProps) {
  const [snapshotOpen, setSnapshotOpen] = useState(false)
  const selectedVersion = versions.find((version) => version.id === selectedVersionId) ?? versions[0] ?? null
  const restoreReason = selectedVersion ? restoreVersionDisabledReason(selectedVersion) : '没有可恢复的版本'
  const fields = useMemo(() => selectedVersion ? materialVersionComparisonFields(selectedVersion) : [], [selectedVersion])
  const changedFields = fields.filter((field) => field.changed)
  const unchangedFields = fields.filter((field) => !field.changed)
  const reloadButton = (
    <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onReload)} disabled={loading}>
      {loading ? '读取中' : '刷新'}
    </NativeButton>
  )
  const emptyIcon = <DesignStateIcon name="file" />

  return (
    <section className="material-version-panel" aria-label="素材版本历史">
      {versions.length ? (
        <>
          <div className="material-version-toolbar">{reloadButton}</div>
          <div className="material-version-heading">
            <strong>版本历史</strong>
            <p>编辑素材后显示变更前后的快照。</p>
          </div>
        </>
      ) : null}

      {errorMessage ? (
        <NativeEmptyState
          className="material-version-empty-state"
          icon={emptyIcon}
          title="版本读取失败"
          description={errorMessage}
          action={reloadButton}
          role="alert"
        />
      ) : null}

      {!versions.length ? !errorMessage ? (
        <NativeEmptyState
          className="material-version-empty-state"
          icon={emptyIcon}
          title={loading ? '正在读取版本' : '暂无版本记录'}
          description={loading ? '版本快照来自数据变更记录。' : '编辑素材后会在这里显示变更前后的快照。'}
          action={loading ? undefined : reloadButton}
          role="status"
        />
      ) : null : (
        <div className="material-version-layout">
          <div className="material-version-list" aria-label="版本时间线">
            {versions.map((version) => (
              <NativeButton
                className={version.id === selectedVersion?.id ? 'material-version-row active' : 'material-version-row'}
                key={version.id}
                type="button"
                aria-pressed={version.id === selectedVersion?.id}
                onClick={() => onSelectVersion(version.id)}
              >
                <strong>{materialVersionActionLabel(version.action)}</strong>
                <span>{version.createdAt} · {version.actorLabel || '本机操作'}</span>
              </NativeButton>
            ))}
          </div>

          {selectedVersion ? (
            <div className="material-version-detail">
              {/* 优先对比变化字段；未变化字段和完整快照仍可展开查看。 */}
              <MaterialVersionComparisonTable fields={changedFields.length ? changedFields : fields} />
              <NativeButton
                className="native-action-button"
                type="button"
                onClick={() => runUiAction(() => onRestoreVersion(selectedVersion))}
                disabled={Boolean(restoreReason) || restoringVersionId === selectedVersion.id}
                title={restoreReason || '恢复到这次变更前的内容'}
              >
                {restoringVersionId === selectedVersion.id ? '恢复中' : '恢复此版本'}
              </NativeButton>
              {restoreReason ? <small className="material-version-restore-note">{restoreReason}</small> : null}
              {showDetails ? <>
              {changedFields.length && unchangedFields.length ? (
                <details className="material-version-more">
                  <summary>未变更字段 · {unchangedFields.length} 项</summary>
                  <MaterialVersionComparisonTable fields={unchangedFields} />
                </details>
              ) : null}
              <details className="material-version-more" onToggle={(event) => setSnapshotOpen(event.currentTarget.open)}>
                <summary>完整快照</summary>
                {snapshotOpen ? <NativeTable className="material-version-comparison-table">
                  <thead><tr><th scope="col">变更前</th><th scope="col">变更后</th></tr></thead>
                  <tbody><tr>{[selectedVersion.before, selectedVersion.after].map((snapshot, index) => (
                    <td key={index}><pre className="material-version-snapshot-data">{snapshot ? JSON.stringify(snapshot, null, 2) : '没有快照'}</pre></td>
                  ))}</tr></tbody>
                </NativeTable> : null}
              </details>
              </> : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}

type MaterialVersionComparisonField = {
  label: string
  before: string
  after: string
  changed: boolean
}

function materialVersionComparisonFields(version: MaterialVersionEntry): MaterialVersionComparisonField[] {
  const before = version.before
  const after = version.after
  // 展示映射共用同一组字段，避免两张独立快照卡的字段和顺序逐渐不一致。
  const field = (
    label: string,
    read: (snapshot: MaterialVersionSnapshot) => string,
    compare: (snapshot: MaterialVersionSnapshot) => unknown = read,
  ): MaterialVersionComparisonField => {
    const beforeValue = before ? compare(before) : null
    const afterValue = after ? compare(after) : null
    return {
      label,
      before: before ? read(before) : '没有快照',
      after: after ? read(after) : '没有快照',
      // 长正文直接比较字符串，不为未展开的快照逐次复制整段 JSON。
      changed: beforeValue !== null && typeof beforeValue === 'object' || afterValue !== null && typeof afterValue === 'object'
        ? JSON.stringify(beforeValue) !== JSON.stringify(afterValue) : beforeValue !== afterValue,
    }
  }

  return [
    field('类型', materialTypeLabel),
    field('标题', (snapshot) => snapshot.title || '未设置'),
    field('内容', materialVersionText, (snapshot) => snapshot.value),
    field('标签', (snapshot) => snapshot.tags?.map((tag) => `#${tag}`).join(' ') || '无'),
    field('状态', (snapshot) => snapshot.enabled ? '参与随机' : '已停用'),
    field('权重', (snapshot) => String(normalizedWeight(snapshot.weight))),
    field('图片', materialVersionAssetText, (snapshot) => snapshot.assets),
  ]
}

function MaterialVersionComparisonTable({ fields }: { fields: MaterialVersionComparisonField[] }) {
  return (
    <NativeTable className="material-version-comparison-table">
      <thead><tr><th scope="col">变更前</th><th scope="col">变更后</th></tr></thead>
      <tbody>{fields.map((field) => (
        <tr key={field.label}>
          <td><div className="material-version-cell"><span>{field.label}：</span>{field.before}</div></td>
          <td><div className="material-version-cell"><span>{field.label}：</span>{field.after}</div></td>
        </tr>
      ))}</tbody>
    </NativeTable>
  )
}

function materialVersionActionLabel(action: string) {
  if (action === 'update_item') return '更新内容'
  if (action === 'add_items' || action === 'add_items_with_fields') return '首次保存'
  if (action === 'update_complex_item') return '更新内容'
  if (action === 'delete_item') return '删除素材'
  if (action === 'commit_import_session') return '导入写入'
  if (action === 'rollback_import_session') return '导入回滚'
  return action || '素材变更'
}

function materialVersionText(snapshot: MaterialVersionSnapshot | null | undefined) {
  if (!snapshot) return '无'
  const value = `${snapshot.value ?? ''}`.trim()
  if (!value && snapshot.assets?.length) return '仅图片'
  return value || '空'
}

function materialVersionAssetText(snapshot: MaterialVersionSnapshot | null | undefined) {
  const assets = snapshot?.assets ?? []
  if (!assets.length) return '无'
  return assets.map((asset) => asset.fileName || `图片 ${asset.id}`).join('\n')
}
