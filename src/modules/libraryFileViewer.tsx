import { Download, FileText, FolderPlus, RefreshCw, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { downloadLibraryFileResource, fetchLibraryFileResource, getLibraryFile, libraryFileResourceUrl, retryLibraryFilePreview } from '../backend'
import type { LibraryFileDetail, LibraryFileOutlineEntry, LibraryFileResource } from '../libraryFileTypes'
import { MarkdownDisplay } from '../MarkdownDisplay'
import { CategoryOutline } from '../ui/CategoryOutline'
import { DialogPortal } from '../ui/DialogPortal'
import { NativeButton } from '../ui/NativeButton'
import { NativeTextField } from '../ui/NativeTextField'
import { formatFileSize } from './appSupport'
import { IMPORT_SESSION_POLL_MS } from './appRuntimeConstants'
import { useDialogA11y } from './dialogA11y'
import { createLibraryResourceResolver, libraryFileContentIdentity, libraryReadingOutline, libraryOutlineNodes, libraryResourceTree, type LibraryResourceTreeNode } from './libraryFileOutline'
import { MarkdownImageViewer } from './markdownImageViewer'
import '../styles/apple-library-files.css'
import '../styles/apple-category-outline.css'

const LibraryPdfPreview = lazy(() => import('./libraryPdfPreview').then((module) => ({ default: module.LibraryPdfPreview })))
const errorMessage = (reason: unknown) => reason instanceof Error ? reason.message : String(reason)
export type LibraryFileViewerProps = {
  fileId: number
  onClose: () => void
  onNotice?: (message: string) => void
  onChanged?: () => void
  onExtract?: (file: File) => Promise<void>
  onAttach?: (files: File[], fileId: number, role: 'resource' | 'snapshot') => Promise<void>
}

export function LibraryFileViewer({ fileId, onClose, onNotice, onChanged, onExtract, onAttach }: LibraryFileViewerProps) {
  const [detail, setDetail] = useState<LibraryFileDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [sourceView, setSourceView] = useState(false)
  const [zoomImage, setZoomImage] = useState(false)
  const [outline, setOutline] = useState<LibraryFileOutlineEntry[]>([])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [selectedOutline, setSelectedOutline] = useState<string | null>(null)
  const [headingTargetLine, setHeadingTargetLine] = useState<number | undefined>()
  const [headingJump, setHeadingJump] = useState(0)
  const [pdfTargetPage, setPdfTargetPage] = useState(1)
  const [selectedResource, setSelectedResource] = useState<string | null>(null)
  const root = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  const resourceInput = useRef<HTMLInputElement>(null)
  const resourceDirectoryInput = useRef<HTMLInputElement>(null)
  const snapshotInput = useRef<HTMLInputElement>(null)
  const notice = useRef(onNotice)
  useEffect(() => { notice.current = onNotice }, [onNotice])
  const resource = detail?.resources.find((entry) => (entry.relativePath || entry.fileName) === selectedResource)
  const anchorPrefix = `library-file-${fileId}`
  const lastRefresh = useRef(0)
  const reload = useCallback(async (preserveReading = false) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setError('')
    try {
      const next = await getLibraryFile(fileId, { signal: controller.signal })
      if (controller.signal.aborted) return
      lastRefresh.current = Date.now()
      setDetail(next)
      if (!preserveReading) setOutline(next.outline?.length ? next.outline : next.metadata?.documentOutline ?? [])
    } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)) }
    finally { if (!controller.signal.aborted) setLoading(false) }
  }, [fileId])

  useDialogA11y({ active: true, activeKey: `library-file-${fileId}`, onEscape: onClose, constrainToRef: root })
  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(() => { if (!cancelled) void reload() })
    return () => { cancelled = true; request.current?.abort() }
  }, [reload])
  const processing = detail?.preview.status === 'pending' || detail?.preview.status === 'processing'
  useEffect(() => {
    if (!processing) return
    const timer = window.setTimeout(() => { void reload() }, IMPORT_SESSION_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [processing, detail, reload])

  const kind = detail?.preview.kind ?? 'download'
  const previewPath = detail?.preview.url || detail?.previewUrl || detail?.originalUrl || ''
  const previewUrl = previewPath ? libraryFileResourceUrl(previewPath) : ''
  const contentKey = `${fileId}:${detail?.file.revision ?? 0}:${libraryFileContentIdentity(previewPath)}`
  const activeKind = resource ? resourcePreviewKind(resource) : kind
  useEffect(() => {
    const renew = () => { if (document.visibilityState === 'visible') void reload(true) }
    const visible = () => { if (Date.now() - lastRefresh.current >= 10 * 60 * 1000) renew() }
    const timer = window.setInterval(renew, 10 * 60 * 1000)
    document.addEventListener('visibilitychange', visible)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', visible) }
  }, [reload])
  useEffect(() => {
    if (!detail || !['markdown', 'text'].includes(kind)) return
    const controller = new AbortController()
    const current = detail
    async function read() {
      try {
        const source = typeof current.content === 'string' ? current.content : await (await fetchLibraryFileResource(previewPath, controller.signal)).text()
        if (controller.signal.aborted) return
        setText(source)
        if (kind === 'markdown') setOutline(libraryReadingOutline(source, current, current.preview.resourcePath || current.preview.relativePath || current.file.relativePath))
      } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)) }
    }
    void read()
    return () => controller.abort()
    // 内容只随文件版本/预览资源改变，轮询状态不重复读取整篇文档。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey, kind])

  const resolveResource = useMemo(() => createLibraryResourceResolver(detail?.resources ?? [], detail?.preview.resourcePath || detail?.preview.relativePath || detail?.file.relativePath || '', libraryFileResourceUrl, detail?.metadata?.resourceLinks), [detail])
  const outlineNodes = useMemo(() => libraryOutlineNodes(outline, collapsed), [outline, collapsed])
  const resourceTree = useMemo(() => libraryResourceTree(detail?.resources ?? [], detail?.metadata?.directories), [detail])

  useEffect(() => {
    if (!headingTargetLine || sourceView || activeKind !== 'markdown') return
    const body = content.current
    if (!body) return
    const find = () => {
      const heading = body.querySelector<HTMLElement>(`#${anchorPrefix}-line-${headingTargetLine}`)
      if (!heading) return false
      heading.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return true
    }
    if (find()) return
    const observer = new MutationObserver(() => { if (find()) observer.disconnect() })
    observer.observe(body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [anchorPrefix, headingTargetLine, headingJump, activeKind, sourceView])

  function selectHeading(id: string) {
    const entry = outline.find((candidate) => candidate.id === id)
    if (!entry) return
    setSelectedOutline(id)
    setHeadingJump((value) => value + 1)
    if (entry.target.startsWith('page:')) setPdfTargetPage(Math.max(1, Number(entry.target.slice(5)) || 1))
    else if (entry.target.startsWith('line:')) {
      // PDF 没有书签时使用源 Word 目录，跳转到阅读副本而非伪造 PDF 页码。
      if (activeKind !== 'markdown') { const reading = detail?.resources.find((candidate) => /(?:^|\/)reading\.md$/i.test(candidate.relativePath)); if (reading) setSelectedResource(reading.relativePath) }
      setSourceView(false); setHeadingTargetLine(Number(entry.target.slice(5)))
    }
    else if (entry.target.startsWith('#')) {
      const frame = content.current?.querySelector<HTMLIFrameElement>('iframe')
      if (frame) frame.src = `${previewUrl.split('#')[0]}${entry.target}`
    }
  }
  async function attach(files: File[], role: 'resource' | 'snapshot') {
    if (!files.length || !onAttach) return
    setBusy(true)
    try { await onAttach(files, fileId, role); await reload(); onChanged?.() }
    catch (reason) { notice.current?.(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  async function downloadFresh(resourceId?: number) {
    try {
      // 下载开始前刷新短期票据，长时间阅读后仍可下载，不把长期访问令牌放到 URL。
      const fresh = await getLibraryFile(fileId)
      setDetail(fresh)
      const selected = resourceId ? fresh.resources.find((entry) => entry.id === resourceId) : undefined
      if (resourceId && !selected) throw new Error('资源已更新，请刷新后重试')
      await downloadLibraryFileResource(selected?.url ?? fresh.originalUrl, selected?.fileName ?? fresh.file.fileName)
    } catch (reason) { notice.current?.(errorMessage(reason)) }
  }
  async function extract() {
    if (!detail || !onExtract) return
    setBusy(true)
    try { const bytes = await (await fetchLibraryFileResource(detail.originalUrl)).blob(); await onExtract(new File([bytes], detail.file.fileName, { type: detail.file.mimeType })) }
    catch (reason) { notice.current?.(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  async function retry() {
    setBusy(true)
    try { await retryLibraryFilePreview(fileId); await reload(); onChanged?.() }
    catch (reason) { notice.current?.(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  const renderResource = (node: LibraryResourceTreeNode) => node.children.length || node.directory ? (
    <details className="library-resource-directory" key={node.path} open><summary>{node.name}{!node.children.length ? ' · 空目录' : ''}</summary><div>{node.resource ? <NativeButton className="library-resource-link" onClick={() => { setSelectedResource(node.path); setPdfTargetPage(1) }}>{node.name}</NativeButton> : null}{node.children.map(renderResource)}</div></details>
  ) : (
    <NativeButton key={node.path} className={selectedResource === node.path ? 'library-resource-link selected' : 'library-resource-link'} onClick={() => { setSelectedResource(node.path); setPdfTargetPage(1) }} title={node.path}>{node.name}<small>{node.resource?.role === 'snapshot' ? '查看快照' : formatFileSize(node.resource?.fileSize ?? 0)}</small></NativeButton>
  )

  return (
    <DialogPortal>
      <section className="library-file-viewer-overlay" data-dialog-root role="dialog" aria-modal="true" aria-label={`查看文件：${detail?.file.fileName ?? '读取中'}`} ref={root} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
        <div className="library-file-viewer">
          <header className="library-file-viewer-header"><div><span className="eyebrow">文件素材</span><strong>{detail?.file.fileName ?? '正在读取文件…'}</strong>{detail ? <small>{detail.file.mimeType} · {formatFileSize(detail.file.fileSize)} · 原件长期保存</small> : null}</div><NativeButton className="native-icon-action" title="关闭文件查看器" onClick={onClose}><X size={20} /></NativeButton></header>
          <div className="library-file-viewer-actions">
            <NativeButton leadingIcon={<Download size={16} />} disabled={!detail} onClick={() => downloadFresh()}>下载原文件</NativeButton>
            {onAttach ? <><NativeButton leadingIcon={<FolderPlus size={16} />} disabled={busy} onClick={() => resourceInput.current?.click()}>添加资源</NativeButton><NativeButton disabled={busy} onClick={() => resourceDirectoryInput.current?.click()}>添加资源目录</NativeButton><NativeButton leadingIcon={<FileText size={16} />} disabled={busy} onClick={() => snapshotInput.current?.click()}>添加 PDF / HTML 查看快照</NativeButton></> : null}
            {onExtract ? <NativeButton disabled={busy || !detail} onClick={extract}>解析为素材</NativeButton> : null}
            {kind === 'markdown' ? <NativeButton onClick={() => setSourceView((value) => !value)}>{sourceView ? '阅读文档' : '查看 Markdown 原文'}</NativeButton> : null}
            <NativeButton title="刷新文件详情" disabled={busy || loading} onClick={() => { void reload() }}><RefreshCw size={16} /></NativeButton>
            <NativeTextField ref={resourceInput} hidden type="file" multiple onChange={(event) => { void attach(Array.from(event.target.files ?? []), 'resource'); event.target.value = '' }} />
            <NativeTextField ref={resourceDirectoryInput} hidden type="file" multiple {...{ webkitdirectory: '' }} onChange={(event) => { void attach(Array.from(event.target.files ?? []), 'resource'); event.target.value = '' }} />
            <NativeTextField ref={snapshotInput} hidden type="file" accept=".pdf,.html,.htm,application/pdf,text/html" onChange={(event) => { void attach(Array.from(event.target.files ?? []), 'snapshot'); event.target.value = '' }} />
          </div>
          <div className="library-file-viewer-layout">
            <aside className="library-file-sidebar" aria-label="文档目录与资源">
              <div className="library-file-sidebar-title"><strong>完整目录</strong>{outline.length ? <NativeButton onClick={() => setCollapsed((current) => current.size ? new Set() : new Set(outline.map((entry) => entry.id)))}>{collapsed.size ? '全部展开' : '全部收起'}</NativeButton> : null}</div>
              {outline.length ? <CategoryOutline ariaLabel="完整文档层级目录" mobileRootLabel="文档目录" nodes={outlineNodes} selectedKey={selectedOutline} onSelect={selectHeading} onToggle={(key) => setCollapsed((current) => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next })} /> : <p className="library-file-empty">{processing || loading ? '目录处理中…' : '文档没有标题目录'}</p>}
              <details className="library-file-resource-section" open><summary>原目录资源 · {detail?.resources.length ?? 0} 个</summary>{resourceTree.length ? resourceTree.map(renderResource) : <p className="library-file-empty">可添加原文引用的图片和配套资源。</p>}</details>
              {resource ? <div className="library-resource-info"><strong>{resource.fileName}</strong><small>{resource.relativePath}</small><NativeButton onClick={() => downloadFresh(resource.id)}>下载资源</NativeButton>{/^image\//.test(resource.mimeType) ? <img src={libraryFileResourceUrl(resource.url)} alt={resource.fileName} loading="lazy" /> : null}</div> : null}
            </aside>
            <div className="library-file-content" ref={content}>
              {loading ? <p role="status">正在读取文件…</p> : null}
              {error ? <p className="library-file-error" role="alert">{error}<NativeButton onClick={() => { void reload() }}>重试</NativeButton></p> : null}
              {processing ? <p className="library-file-processing" role="status">原文件已保存，正在准备预览与完整目录…</p> : null}
              {detail?.preview.error ? <div className="library-file-preview-warning"><p>{detail.preview.error}</p><NativeButton disabled={busy} onClick={retry}>重试预览</NativeButton></div> : null}
              {detail && !selectedResource ? <>
                {kind === 'markdown' ? sourceView ? <pre className="library-file-source">{text}</pre> : <MarkdownDisplay source={text} resourceResolver={resolveResource} headingAnchorPrefix={anchorPrefix} headingTargetLine={headingTargetLine} /> : null}
                {kind === 'text' ? <pre className="library-file-source">{text}</pre> : null}
                {kind === 'pdf' && previewUrl ? <Suspense fallback={<p role="status">正在加载 PDF 查看器…</p>}><LibraryPdfPreview key={contentKey} url={previewUrl} targetPage={pdfTargetPage} onOutline={(entries) => setOutline(entries.length ? entries : detail.outline?.length ? detail.outline : detail.metadata?.documentOutline ?? [])} onPageChange={setPdfTargetPage} /></Suspense> : null}
                {kind === 'image' && previewUrl ? <div className="library-file-image"><NativeButton className="library-image-open" title="放大图片" onClick={() => setZoomImage(true)}><img src={previewUrl} alt={detail.file.fileName} decoding="async" /></NativeButton></div> : null}
                {kind === 'audio' ? <audio className="library-file-media" src={previewUrl} controls preload="metadata" /> : null}
                {kind === 'video' ? <video className="library-file-media" src={previewUrl} controls preload="metadata" /> : null}
                {kind === 'html' && previewUrl ? <iframe className="library-file-html" title={`${detail.file.fileName} 隔离预览`} src={previewUrl} sandbox="allow-same-origin" referrerPolicy="no-referrer" /> : null}
                {['archive', 'download'].includes(kind) && !processing ? <div className="library-file-fallback"><FileText size={38} /><h3>原文件已完整保存</h3><p>此格式需要配套查看快照。上传 PDF 或 HTML 快照后，可直接在这里阅读；原件与关联资源一同保留。</p><NativeButton onClick={() => downloadFresh()}>下载原文件</NativeButton>{onAttach ? <NativeButton onClick={() => snapshotInput.current?.click()}>添加查看快照</NativeButton> : null}</div> : null}
              </> : null}
              {selectedResource ? <div className="library-selected-resource"><NativeButton onClick={() => { setSelectedResource(null); setOutline(kind === 'markdown' ? libraryReadingOutline(text, detail ?? undefined, detail?.preview.resourcePath || detail?.preview.relativePath || detail?.file.relativePath) : detail?.outline?.length ? detail.outline : detail?.metadata?.documentOutline ?? []); setPdfTargetPage(1) }}>返回文档</NativeButton><h3>{resource?.fileName ?? selectedResource}</h3>{resource ? <LibraryResourcePreview key={resource.id} resource={resource} resources={detail?.resources ?? []} resourceLinks={detail?.metadata?.resourceLinks} documentOutline={detail?.metadata?.documentOutline} anchorPrefix={anchorPrefix} targetLine={headingTargetLine} targetPage={pdfTargetPage} onOutline={setOutline} onPageChange={setPdfTargetPage} /> : null}</div> : null}
            </div>
          </div>
        </div>
      </section>
      {zoomImage && previewUrl ? <MarkdownImageViewer src={previewUrl} alt={detail?.file.fileName ?? ''} onClose={() => setZoomImage(false)} /> : null}
    </DialogPortal>
  )
}

function resourcePreviewKind(resource: LibraryFileResource) {
  if (/\.(?:md|markdown)$/i.test(resource.fileName) || /text\/markdown/.test(resource.mimeType)) return 'markdown'
  if (resource.mimeType === 'application/pdf' || /\.pdf$/i.test(resource.fileName)) return 'pdf'
  if (/^image\//.test(resource.mimeType)) return 'image'
  if (/^audio\//.test(resource.mimeType)) return 'audio'
  if (/^video\//.test(resource.mimeType)) return 'video'
  if (/text\/html/.test(resource.mimeType) || /\.html?$/i.test(resource.fileName)) return 'html'
  if (/^(?:text\/|application\/(?:json|xml))/.test(resource.mimeType) || /\.(?:txt|csv|tsv|json|xml|yaml|yml|log|js|jsx|ts|tsx|py|java|c|cpp|h|css|sh)$/i.test(resource.fileName)) return 'text'
  return 'download'
}

function LibraryResourcePreview({ resource, resources, resourceLinks, documentOutline, anchorPrefix, targetLine, targetPage, onOutline, onPageChange }: {
  resource: LibraryFileResource
  resources: LibraryFileResource[]
  resourceLinks?: Record<string, string>
  documentOutline?: LibraryFileOutlineEntry[]
  anchorPrefix: string
  targetLine?: number
  targetPage: number
  onOutline: (outline: LibraryFileOutlineEntry[]) => void
  onPageChange: (page: number) => void
}) {
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const kind = resourcePreviewKind(resource)
  const callbacks = useRef(onOutline)
  useEffect(() => { callbacks.current = onOutline }, [onOutline])
  const resourceKey = `${resource.id}:${libraryFileContentIdentity(resource.url)}`
  useEffect(() => {
    if (kind !== 'markdown' && kind !== 'text') return
    const controller = new AbortController()
    async function read() {
      try {
        const text = await (await fetchLibraryFileResource(resource.url, controller.signal)).text()
        if (!controller.signal.aborted) { setSource(text); callbacks.current(kind === 'markdown' ? libraryReadingOutline(text, { metadata: { documentOutline }, outline: [] }, resource.relativePath) : []) }
      } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)) }
    }
    void read()
    return () => controller.abort()
    // 续期只更新资源票据，正文和目录保持当前阅读状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resourceKey, kind])
  const resolve = useMemo(() => createLibraryResourceResolver(resources, resource.relativePath, libraryFileResourceUrl, resourceLinks), [resources, resource.relativePath, resourceLinks])
  const url = libraryFileResourceUrl(resource.url)
  if (error) return <p className="library-file-error" role="alert">{error}</p>
  if (kind === 'markdown') return <MarkdownDisplay source={source} resourceResolver={resolve} headingAnchorPrefix={anchorPrefix} headingTargetLine={targetLine} />
  if (kind === 'text') return <pre className="library-file-source">{source}</pre>
  if (kind === 'image') return <img src={url} alt={resource.fileName} className="library-resource-image" />
  if (kind === 'audio') return <audio className="library-file-media" src={url} controls preload="metadata" />
  if (kind === 'video') return <video className="library-file-media" src={url} controls preload="metadata" />
  if (kind === 'html') return <iframe className="library-file-html" title={resource.fileName} src={url} sandbox="allow-same-origin" />
  if (kind === 'pdf') return <Suspense fallback={<p role="status">正在加载 PDF…</p>}><LibraryPdfPreview url={url} targetPage={targetPage} onPageChange={onPageChange} onOutline={onOutline} /></Suspense>
  return <p>资源已完整保存，可从左侧下载原件。</p>
}