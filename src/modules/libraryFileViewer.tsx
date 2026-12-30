import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react'
import { Pause } from 'lucide-react'
import { downloadLibraryFileResource, fetchLibraryFileResource, getLibraryFile, libraryFileResourceUrl, retryLibraryFilePreview } from '../backend'
import type { LibraryFileCapabilities, LibraryFileDetail, LibraryFileOutlineEntry, LibraryFileResource } from '../libraryFileTypes'
import { MarkdownDisplay } from '../MarkdownDisplay'
import { CategoryOutline } from '../ui/CategoryOutline'
import { DialogPortal } from '../ui/DialogPortal'
import { NativeButton } from '../ui/NativeButton'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import { NativePopover } from '../ui/NativePopover'
import moreAsset from '../assets/common/more-horizontal.svg'
import fileTextAsset from '../assets/states/file-text.svg'
import playAsset from '../assets/library-files/play.svg'
import { NativeIconButton } from '../ui/NativeIconButton'
import { NativeTextField } from '../ui/NativeTextField'
import { NativeSlider } from '../ui/NativeSlider'
import { formatFileSize } from './appSupport'
import { IMPORT_SESSION_POLL_MS } from './appRuntimeConstants'
import { useDialogA11y } from './dialogA11y'
import { createLibraryResourceResolver, libraryFileContentIdentity, libraryReadingOutline, libraryHtmlOutline, libraryFragmentTarget, libraryMarkdownSourceLines, libraryResourceLink, libraryOutlineNodes, libraryResourceTree, type LibraryResourceTreeNode } from './libraryFileOutline'
import { libraryTextResourceUrl, LIBRARY_TEXT_BUDGET_ERROR, libraryTextMaxBytes, libraryTextReadable, readLibraryTextResponse } from './libraryFileReading'
import { libraryFileDirectories, pickLibraryDirectory } from './libraryFileDirectories'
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
  capabilities?: LibraryFileCapabilities
  maxTextBytes?: number
  textEncoding?: string
  maxExtractBytes?: number
  onAttach?: (files: File[], fileId: number, role: 'resource' | 'snapshot', directories?: string[]) => Promise<void>
}

export function LibraryFileViewer({ fileId, onClose, onNotice, onChanged, onExtract, onAttach, capabilities, maxTextBytes, textEncoding, maxExtractBytes }: LibraryFileViewerProps) {
  const [detail, setDetail] = useState<LibraryFileDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [attachmentError, setAttachmentError] = useState('')
  const [textError, setTextError] = useState('')
  const [readRetry, setReadRetry] = useState(0)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [sourceView, setSourceView] = useState(false)
  const [zoomImage, setZoomImage] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [groupResources, setGroupResources] = useState(false)
  const [pdfControls, setPdfControls] = useState(false)
  const [mediaControls, setMediaControls] = useState(false)
  const [outline, setOutline] = useState<LibraryFileOutlineEntry[]>([])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [selectedOutline, setSelectedOutline] = useState<string | null>(null)
  const [headingTargetLine, setHeadingTargetLine] = useState<number | undefined>()
  const [headingJump, setHeadingJump] = useState(0)
  const [pdfTargetPage, setPdfTargetPage] = useState(1)
  const [pendingFragment, setPendingFragment] = useState<string | null>(null)
  const [selectedResource, setSelectedResource] = useState<number | null>(null)
  const root = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  const resourceInput = useRef<HTMLInputElement>(null)
  const resourceDirectoryInput = useRef<HTMLInputElement>(null)
  const snapshotInput = useRef<HTMLInputElement>(null)
  const notice = useRef(onNotice)
  useEffect(() => { notice.current = onNotice }, [onNotice])
  const resource = detail?.resources.find((entry) => entry.id === selectedResource)
  const anchorPrefix = `library-file-${fileId}`
  const lastRefresh = useRef(0)
  const readSession = useRef<string | undefined>(undefined)
  const previousContent = useRef('')
  const mainPdfOutline = useRef<LibraryFileOutlineEntry[]>([])
  const selectedResourceRef = useRef(selectedResource)
  useEffect(() => { selectedResourceRef.current = selectedResource }, [selectedResource])
  const applyDetail = useCallback((next: LibraryFileDetail) => {
    if (readSession.current && next.readSession && readSession.current !== next.readSession) notice.current?.('阅读会话已重新建立；页面资源已更新，可继续阅读。')
    readSession.current = next.readSession
    const identity = `${next.file.revision}:${libraryFileContentIdentity(next.preview.url || next.previewUrl || next.originalUrl)}`
    if (identity !== previousContent.current) {
      setTextError('')
      mainPdfOutline.current = []
    }
    if (identity !== previousContent.current && selectedResourceRef.current === null) setOutline(next.outline?.length ? next.outline : next.metadata?.documentOutline ?? [])
    previousContent.current = identity
    lastRefresh.current = Date.now()
    setDetail(next)
  }, [])
  const reload = useCallback(async (retryReading = false) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setError('')
    try {
      const next = await getLibraryFile(fileId, { signal: controller.signal, readSession: readSession.current })
      if (controller.signal.aborted) return
      applyDetail(next)
      // 用户刷新/重试才重新读取正文与预览；自动续期只更新票据，保留滚动与媒体状态。
      if (retryReading) setReadRetry((value) => value + 1)
    } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)) }
    finally { if (!controller.signal.aborted) setLoading(false) }
  }, [fileId, applyDetail])

  useDialogA11y({ active: true, activeKey: `library-file-${fileId}`, onEscape: () => { if (busy) return; if (menuOpen) { setMenuOpen(false); root.current?.querySelector<HTMLButtonElement>('[aria-label="更多文件操作"]')?.focus() } else onClose() }, constrainToRef: root })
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
  const textBudget = libraryTextMaxBytes(detail, maxTextBytes)
  const canReadText = detail ? libraryTextReadable(detail, textBudget) : false
  const activeKind = resource ? resourcePreviewKind(resource) : kind
  const renewInterval = Math.max(1000, Math.floor((detail?.readSessionTtlMs ?? 15 * 60 * 1000) * 2 / 3))
  useEffect(() => {
    const renew = () => { if (document.visibilityState === 'visible') void reload() }
    const visible = () => { if (Date.now() - lastRefresh.current >= renewInterval) renew() }
    const timer = window.setInterval(renew, renewInterval)
    document.addEventListener('visibilitychange', visible)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', visible) }
  }, [reload, renewInterval])
  useEffect(() => {
    if (!detail || !['markdown', 'text'].includes(kind) || !canReadText) return
    const controller = new AbortController()
    const current = detail
    async function read() {
      try {
        const source = typeof current.content === 'string' ? current.content : await readLibraryTextResponse(await fetchLibraryFileResource(previewPath, controller.signal), textBudget, current.preview.textEncoding || textEncoding)
        if (controller.signal.aborted) return
        setText(source)
        setTextError('')
        if (kind === 'markdown' && selectedResourceRef.current === null) setOutline(libraryReadingOutline(source, current, current.preview.resourcePath || current.preview.relativePath || current.file.relativePath, true))
      } catch (reason) { if (!controller.signal.aborted) setTextError(errorMessage(reason)) }
    }
    void read()
    return () => controller.abort()
    // 正文随内容版本或用户显式重试读取，轮询续期不重复读取整篇文档。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey, kind, canReadText, textBudget, textEncoding, readRetry])

  const resolveResource = useMemo(() => createLibraryResourceResolver(detail?.resources ?? [], detail?.preview.resourcePath || detail?.preview.relativePath || detail?.file.relativePath || '', libraryFileResourceUrl, detail?.metadata?.resourceLinks), [detail])
  const outlineNodes = useMemo(() => libraryOutlineNodes(outline, collapsed).map((node) => ({ ...node, description: undefined })), [outline, collapsed])
  const resourceTree = useMemo(() => libraryResourceTree(detail?.resources ?? [], detail?.metadata?.directories), [detail])

  useEffect(() => {
    if (!headingTargetLine || sourceView || activeKind !== 'markdown') return
    const body = content.current
    if (!body) return
    const find = () => {
      const heading = body.querySelector<HTMLElement>(`#${anchorPrefix}-line-${headingTargetLine}, [data-source-line="${headingTargetLine}"]`)
      if (!heading) return false
      heading.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return true
    }
    if (find()) return
    const observer = new MutationObserver(() => { if (find()) observer.disconnect() })
    observer.observe(body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [anchorPrefix, headingTargetLine, headingJump, activeKind, sourceView])

  useEffect(() => {
    if (!pendingFragment) return
    const entry = libraryFragmentTarget(outline, pendingFragment)
    if (!entry) return
    let cancelled = false
    void Promise.resolve().then(() => {
      if (cancelled) return
      if (entry.target.startsWith('line:')) { setHeadingTargetLine(Number(entry.target.slice(5))); setHeadingJump((value) => value + 1) }
      else if (entry.target.startsWith('page:')) setPdfTargetPage(Number(entry.target.slice(5)))
      setSelectedOutline(entry.id); setPendingFragment(null)
    })
    return () => { cancelled = true }
  }, [pendingFragment, outline])

  function selectHeading(id: string) {
    if (resource && ['image', 'audio', 'video'].includes(activeKind)) setSelectedResource(null)
    const entry = outline.find((candidate) => candidate.id === id)
    if (!entry) return
    setSelectedOutline(id)
    setHeadingJump((value) => value + 1)
    if (entry.target.startsWith('page:')) setPdfTargetPage(Math.max(1, Number(entry.target.slice(5)) || 1))
    else if (entry.target.startsWith('line:')) {
      // PDF 没有书签时使用源 Word 目录，跳转到阅读副本而非伪造 PDF 页码。
      if (activeKind !== 'markdown') { const reading = detail?.resources.find((candidate) => /(?:^|\/)reading\.md$/i.test(candidate.relativePath)); if (reading) setSelectedResource(reading.id) }
      setSourceView(false); setHeadingTargetLine(Number(entry.target.slice(5)))
    }
    else if (entry.target.startsWith('#')) {
      const frame = content.current?.querySelector<HTMLIFrameElement>('iframe')
      if (frame) frame.src = `${(resource ? libraryFileResourceUrl(resource.url) : previewUrl).split('#')[0]}${entry.target}`
    }
  }
  async function attach(files: File[], role: 'resource' | 'snapshot', directories = libraryFileDirectories(files)) {
    if ((!files.length && !directories.length) || !onAttach) return
    setBusy(true)
    setAttachmentError('')
    try { await onAttach(files, fileId, role, directories); setAttachmentError('') }
    // 查看器内已保留错误；不重复弹出会遮挡上传队列重试的全局通知。
    catch (reason) { setAttachmentError(errorMessage(reason)) }
    // 部分成功也刷新资源；上传操作错误独立保留，不被详情续期或正文重试清掉。
    finally { await reload(); setBusy(false); onChanged?.() }
  }
  async function downloadFresh(resourceId?: number) {
    try {
      // 下载开始前刷新短期票据，长时间阅读后仍可下载，不把长期访问令牌放到 URL。
      const fresh = await getLibraryFile(fileId, { readSession: readSession.current })
      applyDetail(fresh)
      const selected = resourceId ? fresh.resources.find((entry) => entry.id === resourceId) : undefined
      if (resourceId && !selected) throw new Error('资源已更新，请刷新后重试')
      await downloadLibraryFileResource(selected?.url ?? fresh.originalUrl, selected?.fileName ?? fresh.file.fileName)
    } catch (reason) { notice.current?.(errorMessage(reason)) }
  }
  async function extract() {
    if (!detail || !onExtract) return
    setBusy(true)
    try {
      if (maxExtractBytes && detail.file.fileSize > maxExtractBytes) throw new Error(`文件超过当前文档导入上限 ${formatFileSize(maxExtractBytes)}，原件已保留`)
      const fresh = await getLibraryFile(fileId, { readSession: readSession.current }); applyDetail(fresh)
      const bytes = await (await fetchLibraryFileResource(fresh.originalUrl)).blob()
      await onExtract(new File([bytes], fresh.file.fileName, { type: fresh.file.mimeType }))
      onClose()
    }
    catch (reason) { notice.current?.(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  async function retry() {
    setBusy(true)
    try { await retryLibraryFilePreview(fileId); await reload(); onChanged?.() }
    catch (reason) { notice.current?.(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  const navigateResourceLink = useCallback((url: string) => {
    if (!detail) return false
    if (url.startsWith('#')) { if (!libraryFragmentTarget(outline, url)) return false; setPendingFragment(url); return true }
    const target = libraryResourceLink(detail.resources, url)
    if (!target) return false
    setPendingFragment(target.fragment || null)
    if (selectedResourceRef.current === target.resource.id) return true
    setSelectedResource(target.resource.id); setSourceView(false); setPdfTargetPage(1); setOutline([])
    setHeadingTargetLine(undefined); setSelectedOutline(null); setHeadingJump((value) => value + 1)
    return true
  }, [detail, outline])
  async function selectResourceDirectory() {
    try { const selection = await pickLibraryDirectory(capabilities ?? {}); if (selection) await attach(selection.files, 'resource', selection.directories); else resourceDirectoryInput.current?.click() }
    catch (reason) { if (!(reason instanceof DOMException && reason.name === 'AbortError')) notice.current?.(errorMessage(reason)) }
  }
  // 图片与媒体保留主文档目录；只有独立文档资源才接管目录和翻页状态。
  const resourceButton = (entry: LibraryFileResource) => <NativeButton key={entry.id} aria-pressed={selectedResource === entry.id} className={selectedResource === entry.id ? 'library-resource-link selected' : 'library-resource-link'} onClick={() => { setSourceView(false); if (selectedResource === entry.id) return; setSelectedResource(entry.id); setOutline(['markdown', 'text', 'html', 'pdf'].includes(resourcePreviewKind(entry)) ? [] : mainDocumentOutline()); setPendingFragment(null); setPdfTargetPage(1); setHeadingTargetLine(undefined); setSelectedOutline(null) }} title={`${entry.relativePath} · ${formatFileSize(entry.fileSize)}`} aria-label={`${entry.relativePath} · ${entry.role === 'snapshot' ? '查看快照' : entry.role === 'preview' ? '阅读副本' : '原资源'}`}><strong>{entry.relativePath || entry.fileName}</strong><small>{entry.role === 'snapshot' ? '查看快照' : entry.role === 'preview' ? '阅读副本' : '原资源'}</small></NativeButton>
  const renderResource = (node: LibraryResourceTreeNode) => node.children.length || node.directory ? (
    <details className="library-resource-directory" key={node.path} open><summary>{node.name}{!node.children.length && !node.resources?.length ? ' · 空目录' : ''}</summary><div>{node.resources?.map(resourceButton)}{node.children.map(renderResource)}</div></details>
  ) : <div key={node.path}>{node.resources?.map(resourceButton)}</div>
  function mainDocumentOutline() {
    if (kind === 'markdown') return libraryReadingOutline(text, detail ?? undefined, detail?.preview.resourcePath || detail?.preview.relativePath || detail?.file.relativePath, true)
    if (detail?.outline?.length) return detail.outline
    if (detail?.metadata?.documentOutline?.length) return detail.metadata.documentOutline
    return mainPdfOutline.current
  }
  function returnToDocument() {
    setSelectedResource(null); setSourceView(false); setOutline(mainDocumentOutline()); setPdfTargetPage(1)
  }

  useEffect(() => {
    if (!menuOpen) return
    const close = (event: PointerEvent) => { if (!root.current?.querySelector('.native-popover-anchor')?.contains(event.target as Node)) setMenuOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [menuOpen])
  // 文件元信息保留在标题提示和无障碍说明中，让标题栏继续使用设计稿的两行结构。
  const fileDescription = detail ? `${detail.file.mimeType} · ${formatFileSize(detail.file.fileSize)} · 原件长期保存` : undefined

  return (
    <DialogPortal>
      <section className="library-file-viewer-overlay" data-dialog-root role="dialog" aria-modal="true" aria-label={`查看文件：${detail?.file.fileName ?? '读取中'}`} aria-busy={busy || undefined} data-dialog-busy={busy ? 'true' : undefined} ref={root} onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose() }}>
        <div className="library-file-viewer">
          <header className="library-file-viewer-header"><div><span className="library-file-header-caption">文件素材</span><strong title={fileDescription}>{detail?.file.fileName ?? '正在读取文件…'}</strong>{fileDescription ? <small className="visually-hidden">{fileDescription}</small> : null}</div><div className="library-file-button-row">
            <NativePopover open={menuOpen} placement="bottom-end" role="menu" aria-label="更多文件操作" anchor={<NativeIconButton icon={<NativeAssetIcon asset={moreAsset} size={18} />} label="更多文件操作" aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)} />}>
              <NativeButton role="menuitem" data-dialog-autofocus title="刷新文件详情" disabled={busy || loading} onClick={() => { setMenuOpen(false); void reload(true) }}>刷新文件详情</NativeButton>
              {outline.length ? <NativeButton role="menuitem" onClick={() => { setCollapsed((current) => current.size ? new Set() : new Set(outline.map((entry) => entry.id))); setMenuOpen(false) }}>{collapsed.size ? '全部展开' : '全部收起'}</NativeButton> : null}
              <NativeButton role="menuitem" onClick={() => { setGroupResources((value) => !value); setMenuOpen(false) }}>{groupResources ? '按路径列出资源' : '按目录查看资源'}</NativeButton>
              {['audio', 'video'].includes(activeKind) ? <NativeButton role="menuitem" onClick={() => { setMediaControls((value) => !value); setMenuOpen(false) }}>{mediaControls ? '使用简洁播放器' : '使用系统播放器控件'}</NativeButton> : null}
              {activeKind === 'pdf' ? <NativeButton role="menuitem" onClick={() => { setPdfControls((value) => !value); setMenuOpen(false) }}>{pdfControls ? '隐藏 PDF 控件' : '显示 PDF 控件'}</NativeButton> : null}
              {resource ? <NativeButton role="menuitem" onClick={() => { setMenuOpen(false); void downloadFresh(resource.id) }}>下载资源</NativeButton> : null}
            </NativePopover><NativeIconButton icon={<NativeCloseIcon />} label="关闭文件查看器" onClick={onClose} />
          </div></header>
          <div style={{ minWidth: 0 }}>
            <div className="library-file-viewer-actions">
              <NativeButton data-file-action="download" disabled={!detail} onClick={() => downloadFresh()}>下载原文件</NativeButton>
              {onAttach ? <><NativeButton data-file-action="resource" disabled={busy} onClick={() => resourceInput.current?.click()}>添加资源</NativeButton><NativeButton data-file-action="directory" disabled={busy} onClick={() => { void selectResourceDirectory() }}>添加资源目录</NativeButton><NativeButton data-file-action="snapshot" disabled={busy} onClick={() => snapshotInput.current?.click()}>添加 PDF / HTML 查看快照</NativeButton></> : null}
              {onExtract ? <NativeButton data-file-action="extract" disabled={busy || !detail} onClick={extract}>解析为素材</NativeButton> : null}
              <NativeButton data-file-action={activeKind === 'markdown' && !sourceView ? 'source' : 'read'} disabled={!detail} onClick={() => { if (activeKind === 'markdown') setSourceView((value) => !value); else returnToDocument() }}>{activeKind === 'markdown' && !sourceView ? '查看 Markdown 原文' : '阅读文档'}</NativeButton>
              <NativeTextField ref={resourceInput} hidden type="file" multiple onChange={(event) => { void attach(Array.from(event.target.files ?? []), 'resource'); event.target.value = '' }} />
              <NativeTextField ref={resourceDirectoryInput} hidden type="file" multiple {...{ webkitdirectory: '' }} onChange={(event) => { void attach(Array.from(event.target.files ?? []), 'resource'); event.target.value = '' }} />
              <NativeTextField ref={snapshotInput} hidden type="file" accept=".pdf,.html,.htm,application/pdf,text/html" onChange={(event) => { void attach(Array.from(event.target.files ?? []), 'snapshot'); event.target.value = '' }} />
            </div>
            {attachmentError ? <p className="library-file-error" role="alert">{attachmentError}</p> : null}
          </div>
          <div className="library-file-viewer-layout">
            <aside className="library-file-sidebar" aria-label="文档目录与资源">
              <div className="library-file-sidebar-title"><strong>完整目录</strong></div>
              {outline.length ? <CategoryOutline treeOnly wrapLabels={false} ariaLabel="完整文档层级目录" mobileRootLabel="文档目录" nodes={outlineNodes} selectedKey={selectedOutline ?? outlineNodes[0]?.key ?? null} onSelect={selectHeading} onToggle={(key) => setCollapsed((current) => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next })} /> : <p className="library-file-empty">{processing || loading ? '目录处理中…' : '文档没有标题目录'}</p>}
              <details className="library-file-resource-section" open><summary>原目录资源 · {detail?.resources.length ?? 0} 个</summary>{resourceTree.length ? groupResources ? resourceTree.map(renderResource) : detail?.resources.map(resourceButton) : <p className="library-file-empty">可添加原文引用的图片和配套资源。</p>}</details>
            </aside>
            <div className="library-file-content" ref={content}>
              {loading ? <p className="native-loading-status" role="status">正在读取文件…</p> : null}
              {error || (selectedResource === null && textError) ? <LibraryPreviewError message={error || textError} onRetry={() => { void reload(true) }} /> : null}
              {processing ? <p className="library-file-processing" role="status">原文件已保存，正在准备预览与完整目录…</p> : null}
              {detail?.preview.error ? <div className="library-file-preview-warning"><p>{detail.preview.error}</p><NativeButton disabled={busy} onClick={retry}>重试预览</NativeButton></div> : null}
              {detail && selectedResource === null ? <>
                {kind === 'markdown' && canReadText ? sourceView ? <pre className="library-file-source">{text}</pre> : <MarkdownDisplay guardComplexity source={text} resourceResolver={resolveResource} headingAnchorPrefix={anchorPrefix} headingTargetLine={headingTargetLine} sourceLineMapping={libraryMarkdownSourceLines} onResourceLink={navigateResourceLink} /> : null}
                {kind === 'text' && canReadText ? <pre className="library-file-source">{text}</pre> : null}
                {['markdown', 'text'].includes(kind) && !canReadText && !processing && !detail.preview.error ? <p className="library-file-preview-warning">{LIBRARY_TEXT_BUDGET_ERROR}</p> : null}
                {kind === 'pdf' && previewUrl ? <Suspense fallback={<p className="native-loading-status" role="status">正在加载 PDF 查看器…</p>}><LibraryPdfPreview key={`${contentKey}:${readRetry}`} url={previewUrl} initialFit="page" showControls={pdfControls} targetPage={pdfTargetPage} onOutline={(entries) => {
                  const next = entries.length ? entries : detail.outline?.length ? detail.outline : detail.metadata?.documentOutline ?? []
                  mainPdfOutline.current = next
                  setOutline(next)
                }} onPageChange={setPdfTargetPage} /></Suspense> : null}
                {(kind === 'image' || kind === 'audio' || kind === 'video') && previewUrl ? <LibraryMediaPreview key={`${contentKey}:${readRetry}`} kind={kind} nativeControls={mediaControls} url={previewUrl} name={detail.file.fileName} onOpenImage={kind === 'image' ? () => setZoomImage(true) : undefined} /> : null}
                {/* 版式快照保留同源资源读取，服务端 CSP 与 iframe 双重禁止脚本。 */}
                {kind === 'html' && previewUrl ? <iframe key={`${contentKey}:${readRetry}`} className="library-file-html" title={`${detail.file.fileName} 隔离预览`} src={previewUrl} sandbox="allow-same-origin" referrerPolicy="no-referrer" /> : null}
                {['archive', 'download'].includes(kind) && !processing ? <div className="library-file-fallback"><div className="library-file-fallback-message"><NativeAssetIcon asset={fileTextAsset} size={24} /><h3>原文件已完整保存</h3><p>添加 PDF 或 HTML 快照即可在线阅读。</p></div><div className="library-file-button-row"><NativeButton data-file-action="download" onClick={() => downloadFresh()}>下载原文件</NativeButton>{onAttach ? <NativeButton data-file-action="attach-snapshot" onClick={() => snapshotInput.current?.click()}>添加查看快照</NativeButton> : null}</div></div> : null}
              </> : null}
              {selectedResource ? <div className="library-selected-resource"><NativeButton onClick={returnToDocument}>返回文档</NativeButton><div className="library-resource-heading"><h3>{resource?.relativePath ?? selectedResource}</h3>{resource ? <p>{resource.role === 'snapshot' ? '查看快照' : '原资源'} · {formatFileSize(resource.fileSize)}</p> : null}</div>{resource ? <LibraryResourcePreview key={libraryResourceContentKey(resource)} resource={resource} resources={detail?.resources ?? []} resourceLinks={detail?.metadata?.resourceLinks} documentOutline={detail?.metadata?.documentOutline} anchorPrefix={anchorPrefix} targetLine={headingTargetLine} targetPage={pdfTargetPage} sourceView={sourceView} pdfControls={pdfControls} mediaControls={mediaControls} readRetry={readRetry} maxTextBytes={textBudget} textEncoding={textEncoding} onResourceLink={navigateResourceLink} onOutline={setOutline} onPageChange={setPdfTargetPage} /> : null}</div> : null}
            </div>
          </div>
        </div>
      </section>
      {zoomImage && previewUrl ? <MarkdownImageViewer src={previewUrl} alt={detail?.file.fileName ?? ''} onClose={() => setZoomImage(false)} /> : null}
    </DialogPortal>
  )
}

/** 正文和媒体共用设计稿的说明面与独立重试操作，失败原因仍保留实际服务端信息。 */
function LibraryPreviewError({ message, label = '重试', onRetry }: { message: string; label?: string; onRetry: () => void }) {
  return <div role="alert"><p className="library-file-preview-warning">{message}</p><NativeButton variant="primary" onClick={onRetry}>{label}</NativeButton></div>
}

/** 主文档与关联媒体共用失败提示；仅局部重试或显式刷新重建元素，续期不打断播放。 */
function LibraryMediaPreview({ kind, url, name, onOpenImage, nativeControls = true }: {
  kind: 'image' | 'audio' | 'video'
  url: string
  name: string
  onOpenImage?: () => void
  nativeControls?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const media = useRef<HTMLMediaElement | null>(null)
  const [playback, setPlayback] = useState({ duration: 0, time: 0, paused: true })
  if (failed) return <LibraryPreviewError message="无法读取当前文件，请重试。原文件保持保存。" label="重试预览" onRetry={() => setFailed(false)} />
  const onError = () => setFailed(true)
  if (kind === 'image') {
    const image = <img src={url} alt={name} className={onOpenImage ? undefined : 'library-resource-image'} decoding="async" onError={onError} />
    return onOpenImage ? <div className="library-file-image"><NativeButton className="library-image-open" title="放大图片" onClick={onOpenImage}>{image}</NativeButton></div> : <figure className="library-file-media-frame">{image}<figcaption>{name}</figcaption></figure>
  }
  const syncPlayback = (element: HTMLMediaElement) => setPlayback({ duration: Number.isFinite(element.duration) ? element.duration : 0, time: element.currentTime, paused: element.paused })
  const togglePlayback = () => { const element = media.current; if (!element) return; if (element.paused) void element.play().catch((reason: unknown) => { /* 缓冲中主动暂停/关闭会中止 play Promise，不是原文件读取失败。 */ if ((reason as { name?: string })?.name !== 'AbortError') setFailed(true) }); else element.pause() }
  const events = { onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) => syncPlayback(event.currentTarget), onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) => syncPlayback(event.currentTarget), onPlay: (event: SyntheticEvent<HTMLMediaElement>) => syncPlayback(event.currentTarget), onPause: (event: SyntheticEvent<HTMLMediaElement>) => syncPlayback(event.currentTarget), onError }
  // 简洁控件驱动同一个真实媒体元素；切回系统控件不会重建资源或丢失播放位置。
  const player = kind === 'audio' ? <audio className="library-file-media" ref={(element) => { media.current = element }} src={url} controls={nativeControls} hidden={!nativeControls} preload="metadata" {...events} /> : <video className="library-file-media" ref={(element) => { media.current = element }} src={url} controls={nativeControls} preload="metadata" onClick={nativeControls ? undefined : togglePlayback} {...events} />
  const playButton = <NativeIconButton icon={playback.paused ? <NativeAssetIcon asset={playAsset} size={28} /> : <Pause size={24} aria-hidden="true" />} label={playback.paused ? '播放' : '暂停'} onClick={togglePlayback} />
  return <figure className="library-file-media-frame library-file-player-frame">
    {kind === 'video' ? <div className="library-file-video-surface">{player}{!nativeControls ? playButton : null}</div> : <>{player}{!nativeControls ? playButton : null}</>}
    {!nativeControls ? <div className="library-file-button-row library-media-timeline"><NativeSlider className="library-file-button-row" label={libraryPlaybackTime(playback.time)} valueText={`${libraryPlaybackTime(playback.time)} / ${libraryPlaybackTime(playback.duration)}`} aria-label="播放进度" min={0} max={playback.duration || 0} step={0.1} value={playback.time} onChange={(event) => { const element = media.current; if (element) { element.currentTime = Math.max(0, Math.min(playback.duration, event.currentTarget.valueAsNumber || 0)); syncPlayback(element) } }} /><span>{libraryPlaybackTime(playback.duration)}</span></div> : <figcaption>{name} · {libraryPlaybackTime(playback.time)} / {libraryPlaybackTime(playback.duration)}</figcaption>}
  </figure>
}

function libraryPlaybackTime(value: number) {
  const seconds = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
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

/** 内容哈希识别等长替换；短期票据不是内容身份，续期不重建 PDF/HTML/媒体。 */
function libraryResourceContentKey(resource: LibraryFileResource) {
  return `${resource.id}:${resource.sha256 || resource.fileSize}:${libraryFileContentIdentity(resource.url)}`
}

function LibraryResourcePreview({ resource, resources, resourceLinks, documentOutline, anchorPrefix, targetLine, targetPage, sourceView, pdfControls, mediaControls, readRetry, maxTextBytes, textEncoding, onResourceLink, onOutline, onPageChange }: {
  resource: LibraryFileResource
  resources: LibraryFileResource[]
  resourceLinks?: Record<string, string>
  documentOutline?: LibraryFileOutlineEntry[]
  anchorPrefix: string
  targetLine?: number
  targetPage: number
  sourceView: boolean
  pdfControls: boolean
  mediaControls: boolean
  readRetry: number
  maxTextBytes: number
  textEncoding?: string
  onResourceLink: (url: string) => boolean
  onOutline: (outline: LibraryFileOutlineEntry[]) => void
  onPageChange: (page: number) => void
}) {
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const [localReadRetry, setLocalReadRetry] = useState(0)
  const kind = resourcePreviewKind(resource)
  const callbacks = useRef(onOutline)
  useEffect(() => { callbacks.current = onOutline }, [onOutline])
  const resourceKey = libraryResourceContentKey(resource)
  useEffect(() => {
    if (!['markdown', 'text', 'html'].includes(kind)) return
    if (resource.fileSize > maxTextBytes) return
    const controller = new AbortController()
    async function read() {
      try {
        const text = await readLibraryTextResponse(await fetchLibraryFileResource(libraryTextResourceUrl(resource.url), controller.signal), maxTextBytes, textEncoding)
        if (!controller.signal.aborted) { setSource(text); setError(''); callbacks.current(kind === 'markdown' ? libraryReadingOutline(text, { metadata: { documentOutline } }, resource.relativePath) : kind === 'html' ? libraryHtmlOutline(text) : []) }
      } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)) }
    }
    void read()
    return () => controller.abort()
    // 续期只更新资源票据，正文和目录保持当前阅读状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resourceKey, kind, resource.fileSize, maxTextBytes, textEncoding, readRetry, localReadRetry])
  const resolve = useMemo(() => createLibraryResourceResolver(resources, resource.relativePath, libraryFileResourceUrl, resourceLinks), [resources, resource.relativePath, resourceLinks])
  const url = libraryFileResourceUrl(resource.url)
  if (['markdown', 'text', 'html'].includes(kind) && resource.fileSize > maxTextBytes) return <p className="library-file-preview-warning">{LIBRARY_TEXT_BUDGET_ERROR}</p>
  if (error) return <LibraryPreviewError message={error} label="重试读取资源" onRetry={() => setLocalReadRetry((value) => value + 1)} />
  if (kind === 'markdown') return sourceView ? <pre className="library-file-source">{source}</pre> : <MarkdownDisplay guardComplexity source={source} resourceResolver={resolve} headingAnchorPrefix={anchorPrefix} headingTargetLine={targetLine} sourceLineMapping={libraryMarkdownSourceLines} onResourceLink={onResourceLink} />
  if (kind === 'text') return <pre className="library-file-source">{source}</pre>
  if (kind === 'image' || kind === 'audio' || kind === 'video') return <LibraryMediaPreview key={`${resourceKey}:${readRetry}`} kind={kind} nativeControls={mediaControls} url={url} name={resource.fileName} />
  if (kind === 'html') return <iframe key={`${resourceKey}:${readRetry}`} className="library-file-html" title={resource.fileName} src={url} sandbox="allow-same-origin" referrerPolicy="no-referrer" />
  if (kind === 'pdf') return <Suspense fallback={<p className="native-loading-status" role="status">正在加载 PDF…</p>}><LibraryPdfPreview key={`${resourceKey}:${readRetry}`} url={url} initialFit="page" showControls={pdfControls} targetPage={targetPage} onPageChange={onPageChange} onOutline={onOutline} /></Suspense>
  return <p>资源已完整保存，可在更多文件操作中下载资源。</p>
}