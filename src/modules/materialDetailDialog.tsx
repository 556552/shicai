import { ArrowUp, Copy, GraduationCap, History, ListTree, Pencil, Pin, RefreshCw, RotateCcw, Save, Settings, ShieldCheck, Star, X } from 'lucide-react'
import type { ComponentProps, KeyboardEventHandler, RefObject } from 'react'
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import type { MaterialDetailViewer, MaterialGroup, MaterialItem, MaterialItemMetaPatch, MaterialVersionEntry, MaterialVersionSnapshot } from './appSupport'
import { materialSourceDetails, materialSourceLabel, materialTags, materialTypeLabel, materialValuePreview, normalizedWeight } from './appSupport'
import { MediaResultGrid } from '../resultView'
import type { MediaHistoryPayload } from '../resultTypes'
import { NativeButton, NativeEmptyState, NativeSegmentedControl, NativeSheet, NativeTable, NativeTextArea } from '../ui/native'
import { DialogPortal } from '../ui/DialogPortal'
import { runUiAction } from '../ui/asyncAction'
import type { MaterialFieldSchema } from '../customFields'
import { displayCustomFieldValue, materialCustomFieldEntries } from '../customFields'
import { readableMarkdownTitle } from '../markdownUtils'
import { sourceArtifactCanonicalText, sourceArtifactOriginalText } from '../sourceArtifact'
const ReadingWorkspacePanel = lazy(() => import('./readingWorkspace').then((m) => ({ default: m.ReadingWorkspacePanel })))
const MaterialRelationsPanel = lazy(() => import('./materialRelationsPanel').then((m) => ({ default: m.MaterialRelationsPanel })))
const MaterialSectionRandomPanel = lazy(() => import('./materialSectionRandomPanel').then((m) => ({ default: m.MaterialSectionRandomPanel })))

type MediaResultGridProps = ComponentProps<typeof MediaResultGrid>
type MaterialSectionRandomPanelProps = ComponentProps<typeof import('./materialSectionRandomPanel').MaterialSectionRandomPanel>
export type MaterialDetailMode = 'preview' | 'relations' | 'reading' | 'versions' | 'random'

type MaterialOutlineEntry = {
  id: string
  level: number
  text: string
}

type MaterialOutlineTarget = HTMLElement | Range
const EMPTY_MATERIAL_OUTLINE: MaterialOutlineEntry[] = []

function materialOutlineTargetRect(target: MaterialOutlineTarget) {
  return target.getBoundingClientRect()
}

function materialOutlineTextRanges(root: HTMLElement, headings: Array<{ text: string }>) {
  const nodes: Text[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    if (node instanceof Text && node.data) nodes.push(node)
    node = walker.nextNode()
  }

  const segments: Array<{ node: Text; start: number; end: number }> = []
  let source = ''
  nodes.forEach((textNode) => {
    const start = source.length
    source += textNode.data
    segments.push({ node: textNode, start, end: source.length })
  })

  let cursor = 0
  return headings.map((heading) => {
    const start = source.indexOf(heading.text, cursor)
    if (start < 0) return null
    const end = start + heading.text.length
    const startSegment = segments.find((segment) => start >= segment.start && start < segment.end)
    const endSegment = segments.find((segment) => end > segment.start && end <= segment.end)
    if (!startSegment || !endSegment) return null
    const range = document.createRange()
    range.setStart(startSegment.node, start - startSegment.start)
    range.setEnd(endSegment.node, end - endSegment.start)
    cursor = end
    return range
  })
}

function MaterialTextOutline({
  activeId,
  entries,
  onScrollTop,
  onSelect,
}: {
  activeId: string
  entries: MaterialOutlineEntry[]
  onScrollTop: () => void
  onSelect: (entry: MaterialOutlineEntry) => void
}) {
  const baseLevel = Math.min(...entries.map((entry) => entry.level))
  return (
    <nav className="material-text-outline" aria-label="正文目录">
      <header className="material-text-outline-header">
        <span><ListTree size={15} />目录 <small>{entries.length}</small></span>
        <NativeButton className="material-text-outline-top" type="button" onClick={onScrollTop}>
          <ArrowUp size={14} />
          <span>顶部</span>
        </NativeButton>
      </header>
      <ol className="material-text-outline-list">
        {entries.map((entry) => (
          <li key={entry.id} data-depth={Math.min(5, Math.max(0, entry.level - baseLevel))}>
            <button
              aria-current={activeId === entry.id ? 'location' : undefined}
              className={activeId === entry.id ? 'active' : undefined}
              title={entry.text}
              type="button"
              onClick={() => onSelect(entry)}
            >
              {entry.text}
            </button>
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
  onEdit: () => void
  onStartLearning: () => void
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
  mode,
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
  onEdit,
  onStartLearning,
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
  const tags = materialTags(viewer.item)
  const sourceNote = viewer.item.note ?? ''
  const sourceTitle = viewer.item.title?.trim() || materialValuePreview(viewer.item.value).slice(0, 30)
  const viewerTitle = viewer.item.itemType === 'mixed' ? readableMarkdownTitle(sourceTitle) : sourceTitle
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
  const outlineSignatureRef = useRef('')
  const committedOutlineKeyRef = useRef('')
  const outlineIdPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, '') || 'material-outline'
  const outlineSourceKey = `${viewer.item.id}:${viewer.item.revision ?? ''}:${viewer.item.updatedAt}:${viewer.item.value.length}`
  const [outlineState, setOutlineState] = useState<{ entries: MaterialOutlineEntry[]; key: string }>({ entries: [], key: '' })
  const [activeOutlineId, setActiveOutlineId] = useState('')
  const [openOutlineSheetKey, setOpenOutlineSheetKey] = useState<string | null>(null)
  const showOutline = Boolean(displayConfig?.reader?.showOutline)
  const outlineEntries = outlineState.key === outlineSourceKey ? outlineState.entries : EMPTY_MATERIAL_OUTLINE
  const outlineVisible = mode === 'preview' && showOutline && outlineEntries.length > 0
  const outlineSheetOpen = outlineVisible && openOutlineSheetKey === outlineSourceKey

  useEffect(() => {
    if (mode !== 'preview' || !showOutline || viewer.loading || !payload) {
      outlineTargetsRef.current = new Map()
      outlineSignatureRef.current = ''
      return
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
    }

    const refresh = async () => {
      const serial = ++refreshSerial
      const contentRoot = previewRoot.querySelector<HTMLElement>('.display-markdown')
        ?? previewRoot.querySelector<HTMLElement>('.media-result-content > pre')
      if (!contentRoot) return
      removeControlledIds()

      const candidates: Array<{ level: number; target: MaterialOutlineTarget; text: string }> = []
      const renderedHeadingCounts = new Map<string, number>()
      contentRoot.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6').forEach((heading) => {
        if (heading.id === 'user-content-footnote-label' || heading.closest('[data-footnotes]')) return
        const text = heading.textContent?.replace(/\s+/g, ' ').trim() ?? ''
        if (!text) return
        const level = Number(heading.tagName.slice(1)) || 1
        renderedHeadingCounts.set(text, (renderedHeadingCounts.get(text) ?? 0) + 1)
        candidates.push({ level, target: heading, text })
      })

      try {
        const { extractMaterialOutlineHeadings } = await import('./materialSectionRandom')
        const sourceHeadings = extractMaterialOutlineHeadings(viewer.item.value)
        const ranges = materialOutlineTextRanges(contentRoot, sourceHeadings)
        sourceHeadings.forEach((heading, index) => {
          const renderedCount = renderedHeadingCounts.get(heading.text) ?? 0
          if (renderedCount > 0) {
            renderedHeadingCounts.set(heading.text, renderedCount - 1)
            return
          }
          const range = ranges[index]
          if (range) candidates.push({ level: heading.level, target: range, text: heading.text })
        })
      } catch {
        // 目录后备识别失败不应影响正文展示；已渲染的 Markdown 标题仍然可用。
      }

      if (cancelled || serial !== refreshSerial) return
      candidates.sort((left, right) => materialOutlineTargetRect(left.target).top - materialOutlineTargetRect(right.target).top)
      const targets = new Map<string, MaterialOutlineTarget>()
      const entries = candidates.map((candidate, index) => {
        const id = `${outlineIdPrefix}-heading-${index + 1}`
        targets.set(id, candidate.target)
        if (candidate.target instanceof HTMLElement) {
          candidate.target.id = id
          candidate.target.tabIndex = -1
          candidate.target.dataset.materialOutlineOwner = outlineIdPrefix
        }
        return { id, level: candidate.level, text: candidate.text }
      })
      const signature = `${outlineSourceKey}\n${entries.map((entry) => `${entry.level}:${entry.text}`).join('\n')}`
      outlineTargetsRef.current = targets
      if (signature !== outlineSignatureRef.current) {
        outlineSignatureRef.current = signature
        setOutlineState({ entries, key: outlineSourceKey })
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
      removeControlledIds()
    }
  }, [displayConfig?.markdown?.autoDetect, displayConfig?.markdown?.enabled, outlineIdPrefix, outlineSourceKey, payload, showOutline, viewer.item.value, viewer.loading, mode])

  useEffect(() => {
    const body = bodyRef.current
    if (!body || !outlineVisible) return
    let frame = 0
    const updateActiveHeading = () => {
      frame = 0
      const bodyRect = body.getBoundingClientRect()
      const scrollPadding = Number.parseFloat(window.getComputedStyle(body).scrollPaddingTop) || 0
      let activeId = outlineEntries[0]?.id ?? ''
      outlineEntries.forEach((entry) => {
        const target = outlineTargetsRef.current.get(entry.id)
        if (target && materialOutlineTargetRect(target).top <= bodyRect.top + scrollPadding + 1) activeId = entry.id
      })
      if (body.scrollTop + body.clientHeight >= body.scrollHeight - 2) {
        activeId = outlineEntries.at(-1)?.id ?? activeId
      }
      setActiveOutlineId((current) => current === activeId ? current : activeId)
    }
    const scheduleUpdate = () => {
      if (frame) return
      frame = window.requestAnimationFrame(updateActiveHeading)
    }
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleUpdate)
    resizeObserver?.observe(body)
    if (previewRef.current) resizeObserver?.observe(previewRef.current)
    body.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    scheduleUpdate()
    return () => {
      body.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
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
    if (target instanceof HTMLElement) target.focus({ preventScroll: true })
  }

  function selectOutlineEntry(entry: MaterialOutlineEntry) {
    if (!outlineSheetOpen) {
      scrollToOutlineEntry(entry)
      return
    }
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

  return (
    <DialogPortal>
    <>
    <section
      className="material-detail-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="素材详情"
      aria-busy={viewer.loading}
      data-dialog-busy={viewer.loading ? 'true' : undefined}
      onClick={
        (event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className={outlineVisible ? 'material-detail-dialog has-outline' : 'material-detail-dialog'}
        ref={dialogRef}
        tabIndex={-1}
        onKeyDown={onDialogKeyDown}
      >
        <header className="material-detail-header native-dialog-header">
          <div>
            <span className="eyebrow">{materialTypeLabel(viewer.item)}</span>
            <strong title={viewerTitle}>
              {viewerTitle}
            </strong>
            <small>
              权重 {normalizedWeight(viewer.item.weight)}
              {tags.length ? ` · ${tags.map((tag) => `#${tag}`).join(' ')}` : ''}
            </small>
          </div>
          <div className="button-row">
            <NativeSegmentedControl<MaterialDetailMode>
              className="material-detail-mode-toggle"
              label="素材详情视图"
              value={mode}
              onChange={(nextMode) => {
                setOpenOutlineSheetKey(null)
                onModeChange(nextMode)
              }}
              options={[
                { value: 'preview', label: '预览' },
                { value: 'relations', label: '关系', title: '查看双向链接和局部知识图谱' },
                { value: 'reading', label: '阅读', title: '恢复进度、高亮、批注、书签与朗读' },
                { value: 'versions', label: '版本', title: '查看版本历史' },
                { value: 'random', label: '随机', title: '按正文标题切分并随机生成' },
              ]}
            />
            {outlineVisible ? (
              <NativeButton
                className="native-action-button material-outline-trigger"
                type="button"
                aria-haspopup="dialog"
                aria-expanded={outlineSheetOpen}
                onClick={() => setOpenOutlineSheetKey(outlineSourceKey)}
              >
                <ListTree size={17} />
                <span>目录 {outlineEntries.length}</span>
              </NativeButton>
            ) : null}
            <NativeButton className="native-action-button primary" type="button" onClick={onStartLearning}>
              <GraduationCap size={17} />
              <span>开始学习</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={onEdit}>
              <Pencil size={17} />
              <span>编辑</span>
            </NativeButton>
            <NativeButton
              className={viewer.item.favorite ? 'native-icon-action active' : 'native-icon-action'}
              type="button"
              title={viewer.item.favorite ? '取消收藏' : '收藏素材'}
              aria-pressed={Boolean(viewer.item.favorite)}
              onClick={() => void onUpdateMeta({ favorite: !viewer.item.favorite })}
            >
              <Star size={17} fill={viewer.item.favorite ? 'currentColor' : 'none'} />
            </NativeButton>
            <NativeButton
              className={viewer.item.pinned ? 'native-icon-action active' : 'native-icon-action'}
              type="button"
              title={viewer.item.pinned ? '取消置顶' : '置顶素材'}
              aria-pressed={Boolean(viewer.item.pinned)}
              onClick={() => void onUpdateMeta({ pinned: !viewer.item.pinned })}
            >
              <Pin size={17} fill={viewer.item.pinned ? 'currentColor' : 'none'} />
            </NativeButton>
            <NativeButton
              className={displayDiagnosticsVisible ? 'native-action-button active' : 'native-action-button'}
              type="button"
              onClick={onToggleDiagnostics}
            >
              <Settings size={17} />
              <span>诊断</span>
            </NativeButton>
            <NativeButton className="native-icon-action" title="关闭" onClick={onClose}>
              <X size={20} />
            </NativeButton>
          </div>
        </header>

        <div className="material-detail-content">
          {outlineVisible ? (
            <aside className="material-detail-outline material-detail-outline-desktop">
              <MaterialTextOutline
                activeId={activeOutlineId}
                entries={outlineEntries}
                onScrollTop={scrollMaterialToTop}
                onSelect={selectOutlineEntry}
              />
            </aside>
          ) : null}
        <div className="material-detail-body" ref={bodyRef}>
          {viewer.errorMessage ? (
            <div className="material-detail-error" role="alert">
              <div>
                <strong>素材详情读取失败</strong>
                <span>{viewer.errorMessage}</span>
              </div>
              <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onRetry)}>
                <RefreshCw size={16} />
                <span>重试</span>
              </NativeButton>
            </div>
          ) : null}
          {viewer.loading ? (
            <div className="native-empty-state" role="status" aria-live="polite">正在读取素材详情...</div>
          ) : (
            <Suspense fallback={<div className="native-empty-state" role="status" aria-live="polite">正在加载面板组件...</div>}>
              {mode === 'reading' ? (
                <ReadingWorkspacePanel item={viewer.item} groups={groups} />
              ) : mode === 'relations' ? (
                <MaterialRelationsPanel
                  item={viewer.item}
                  groups={groups}
                  onOpenMaterial={onOpenRelatedMaterial}
                />
              ) : mode === 'versions' ? (
                <MaterialVersionPanel
                  versions={versions}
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
                  displayConfig={displayConfig}
                  showDiagnostics={showDiagnostics}
                  onCopyDisplay={onCopyDisplay}
                  onCopyText={onCopyText}
                  onExportFile={onExportRandomFile}
                  onGenerateServer={onGenerateRandomServer}
                  onSaveHistory={onSaveRandomHistory}
                />
              ) : (
                <div ref={previewRef} className="material-detail-preview-stack native-dialog-body native-inspector-section-body">
                  {payload ? (
                    <MediaResultGrid
                      payload={payload}
                      assets={viewer.assets}
                      visibleLimit={1}
                      density="standard"
                      displayMode="card"
                      displayConfig={displayConfig}
                      displayConfigs={displayConfigs}
                      richTextPreview
                      expandedKeys={expandedKeys}
                      showDiagnostics={showDiagnostics}
                      onCopyDisplay={(display) => {
                        const sourceText = viewer.sourceArtifact?.integrityVerified === false
                          ? ''
                          : sourceArtifactCanonicalText(viewer.sourceArtifact)
                        void onCopyText(sourceText || display.rawText)
                      }}
                      onToggleExpanded={onToggleExpanded}
                      fullscreen
                      onOpenImage={onOpenImage}
                    />
                  ) : null}
                  <MaterialMetaPanel
                    viewer={viewer}
                    fieldSchema={fieldSchema}
                    noteDraft={noteDraft}
                    onNoteDraftChange={setNoteDraft}
                    onSaveNote={() => void onUpdateMeta({ note: noteDraft })}
                    onCopyText={onCopyText}
                  />
                </div>
              )}
            </Suspense>
          )}
        </div>
        </div>
      </div>
    </section>
    {outlineSheetOpen && outlineVisible ? (
      <NativeSheet
        className="material-outline-sheet"
        description="选择标题后将跳转到正文中的对应位置。"
        label="正文目录"
        onClose={() => setOpenOutlineSheetKey(null)}
        title={`目录 · ${outlineEntries.length} 项`}
      >
        <MaterialTextOutline
          activeId={activeOutlineId}
          entries={outlineEntries}
          onScrollTop={scrollMaterialToTop}
          onSelect={selectOutlineEntry}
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
  onNoteDraftChange: (value: string) => void
  onSaveNote: () => void
  onCopyText: (text: string) => void | Promise<void>
}

function MaterialMetaPanel({
  viewer,
  fieldSchema,
  noteDraft,
  onNoteDraftChange,
  onSaveNote,
  onCopyText,
}: MaterialMetaPanelProps) {
  const details = materialSourceDetails(viewer.item)
  const primaryDetails = details.filter((entry) => !MATERIAL_SOURCE_TECHNICAL_KEYS.has(entry.key))
  const technicalDetails = details.filter((entry) => MATERIAL_SOURCE_TECHNICAL_KEYS.has(entry.key))
  const customFields = materialCustomFieldEntries(viewer.item, fieldSchema)
  const noteChanged = noteDraft !== (viewer.item.note ?? '')

  return (
    <section className="material-source-panel native-inspector-section" aria-label="素材来源详情">
      <div className="material-source-panel-head native-inspector-section-header">
        <div>
          <strong>来源详情</strong>
          <small>{materialSourceLabel(viewer.item)}</small>
        </div>
        <NativeButton className="native-action-button" type="button" onClick={onSaveNote} disabled={!noteChanged}>
          <Save size={16} />
          <span>保存备注</span>
        </NativeButton>
      </div>
      <NativeTextArea
        className="material-note-field"
        rows={2}
        value={noteDraft}
        onChange={(event) => onNoteDraftChange(event.target.value)}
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
        <details className="material-source-technical-details">
          <summary><ShieldCheck size={15} aria-hidden="true" /> {viewer.sourceArtifact.integrityVerified === false ? '来源快照校验异常' : '无损来源快照已校验'} · 修订 {viewer.sourceArtifact.revision}</summary>
          <NativeTable className="material-source-details">
            <tbody>
              <tr><th scope="row">完整性哈希</th><td>{viewer.sourceArtifact.manifestSha256}</td></tr>
              <tr><th scope="row">原始格式</th><td>{viewer.sourceArtifact.parts.filter((part) => part.role === 'original').map((part) => part.mimeType).join('、') || '手动正文'}</td></tr>
              <tr><th scope="row">快照大小</th><td>{viewer.sourceArtifact.byteLength.toLocaleString()} 字节</td></tr>
              <tr><th scope="row">采集时间</th><td>{viewer.sourceArtifact.capturedAt || viewer.sourceArtifact.createdAt}</td></tr>
            </tbody>
          </NativeTable>
          <div className="button-row">
            <NativeButton className="native-action-button" type="button" onClick={() => void onCopyText(sourceArtifactCanonicalText(viewer.sourceArtifact))}>
              <Copy size={15} aria-hidden="true" /><span>复制无损正文</span>
            </NativeButton>
            {sourceArtifactOriginalText(viewer.sourceArtifact, 'text/html') ? (
              <NativeButton className="native-action-button" type="button" onClick={() => void onCopyText(sourceArtifactOriginalText(viewer.sourceArtifact, 'text/html'))}>
                <Copy size={15} aria-hidden="true" /><span>复制原始 HTML</span>
              </NativeButton>
            ) : null}
          </div>
        </details>
      ) : null}
    </section>
  )
}

function MaterialSourceDetailsTable({ details }: { details: ReturnType<typeof materialSourceDetails> }) {
  return (
    <NativeTable className="material-source-details">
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
  selectedVersionId,
  loading,
  errorMessage,
  restoringVersionId,
  onReload,
  onSelectVersion,
  onRestoreVersion,
  restoreVersionDisabledReason,
}: MaterialVersionPanelProps) {
  const selectedVersion = versions.find((version) => version.id === selectedVersionId) ?? versions[0] ?? null
  const restoreReason = selectedVersion ? restoreVersionDisabledReason(selectedVersion) : '没有可恢复的版本'

  return (
    <section className="material-version-panel" aria-label="素材版本历史">
      <div className="material-version-toolbar">
        <div>
          <strong>版本历史</strong>
          <small>{versions.length ? `${versions.length} 条变更记录` : '暂无变更记录'}</small>
        </div>
        <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onReload)} disabled={loading}>
          <RefreshCw size={16} />
          <span>{loading ? '读取中' : '刷新'}</span>
        </NativeButton>
      </div>

      {errorMessage ? (
        <div className="material-detail-error" role="alert">
          <div>
            <strong>版本读取失败</strong>
            <span>{errorMessage}</span>
          </div>
          <NativeButton className="native-action-button" type="button" onClick={() => runUiAction(onReload)}>
            <RefreshCw size={16} />
            <span>重试</span>
          </NativeButton>
        </div>
      ) : null}

      {loading && !versions.length ? (
        <NativeEmptyState className="native-empty-state" icon={<History size={20} />} title="正在读取版本" description="版本快照来自数据变更记录。" />
      ) : !versions.length ? (
        <NativeEmptyState className="native-empty-state" icon={<History size={20} />} title="暂无版本记录" description="编辑素材后会在这里显示变更前后的快照。" />
      ) : (
        <div className="material-version-layout">
          <div className="material-version-list" aria-label="版本时间线">
            {versions.map((version) => (
              <NativeButton
                className={version.id === selectedVersion?.id ? 'material-version-row active' : 'material-version-row'}
                key={version.id}
                type="button"
                onClick={() => onSelectVersion(version.id)}
              >
                <strong>{materialVersionActionLabel(version.action)}</strong>
                <span>{version.createdAt}</span>
                <small>{version.actorLabel || '本机操作'}</small>
              </NativeButton>
            ))}
          </div>

          {selectedVersion ? (
            <div className="material-version-detail">
              <div className="material-version-detail-head">
                <div>
                  <span className="eyebrow">{materialVersionActionLabel(selectedVersion.action)}</span>
                  <strong>{selectedVersion.createdAt}</strong>
                  <small>{selectedVersion.actorLabel || '本机操作'}</small>
                </div>
                <NativeButton
                  className="native-action-button"
                  type="button"
                  onClick={() => runUiAction(() => onRestoreVersion(selectedVersion))}
                  disabled={Boolean(restoreReason) || restoringVersionId === selectedVersion.id}
                  title={restoreReason || '恢复到这次变更前的内容'}
                >
                  <RotateCcw size={16} />
                  <span>{restoringVersionId === selectedVersion.id ? '恢复中' : '恢复到变更前'}</span>
                </NativeButton>
              </div>
              {restoreReason ? <small className="material-version-restore-note">{restoreReason}</small> : null}
              <div className="material-version-compare">
                <MaterialVersionSnapshotCard title="变更前" snapshot={selectedVersion.before} compareTo={selectedVersion.after} />
                <MaterialVersionSnapshotCard title="变更后" snapshot={selectedVersion.after} compareTo={selectedVersion.before} />
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}

function MaterialVersionSnapshotCard({
  title,
  snapshot,
  compareTo,
}: {
  title: string
  snapshot: MaterialVersionSnapshot | null
  compareTo: MaterialVersionSnapshot | null
}) {
  if (!snapshot) {
    return (
      <article className="material-version-snapshot">
        <strong>{title}</strong>
        <span className="material-version-empty">没有快照</span>
      </article>
    )
  }

  return (
    <article className="material-version-snapshot">
      <strong>{title}</strong>
      <VersionField label="类型" value={materialTypeLabel(snapshot)} changed={snapshot.itemType !== compareTo?.itemType} />
      <VersionField label="标题" value={snapshot.title || '未设置'} changed={(snapshot.title || '') !== (compareTo?.title || '')} />
      <VersionField label="内容" value={materialVersionText(snapshot)} changed={snapshot.value !== compareTo?.value} multiline />
      <VersionField label="标签" value={snapshot.tags?.length ? snapshot.tags.map((tag) => `#${tag}`).join(' ') : '无'} changed={(snapshot.tags ?? []).join('\n') !== (compareTo?.tags ?? []).join('\n')} />
      <VersionField label="状态" value={snapshot.enabled ? '参与随机' : '已停用'} changed={snapshot.enabled !== compareTo?.enabled} />
      <VersionField label="权重" value={String(normalizedWeight(snapshot.weight))} changed={normalizedWeight(snapshot.weight) !== normalizedWeight(compareTo?.weight ?? 1)} />
      <VersionField label="图片" value={materialVersionAssetText(snapshot)} changed={materialVersionAssetText(snapshot) !== materialVersionAssetText(compareTo)} multiline />
    </article>
  )
}

function VersionField({
  label,
  value,
  changed,
  multiline = false,
}: {
  label: string
  value: string
  changed: boolean
  multiline?: boolean
}) {
  return (
    <div className={changed ? 'material-version-field changed' : 'material-version-field'}>
      <span>{label}</span>
      <em className={multiline ? 'multiline' : undefined}>{value || '空'}</em>
    </div>
  )
}

function materialVersionActionLabel(action: string) {
  if (action === 'update_item') return '编辑文本'
  if (action === 'update_complex_item') return '编辑复杂素材'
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
