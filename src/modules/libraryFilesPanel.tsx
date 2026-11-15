import { X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { deleteLibraryFile, listLibraryFiles, loadLibraryFileCapabilities, moveLibraryFile, restoreLibraryFile, retryLibraryFilePreview, updateLibraryFileDirectories, uploadLibraryFile } from '../backend'
import type { LibraryFile, LibraryFileCapabilities, LibraryFileList, LibraryFileUploadResult } from '../libraryFileTypes'
import { BufferedSearchField } from '../ui/BufferedSearchField'
import { NativeButton } from '../ui/NativeButton'
import { NativeIconButton } from '../ui/NativeIconButton'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import { NativePopover } from '../ui/NativePopover'
import moreAsset from '../assets/common/more-horizontal.svg'
import { NativeTextField } from '../ui/NativeTextField'
import { NativeSelectField } from '../ui/NativeSelectField'
import { NativeMenu } from '../ui/NativeMenu'
import { formatFileSize } from './appSupport'
import { droppedLibraryFiles, emptyLibraryDirectoryArchive, libraryFileDirectories, pickLibraryDirectory } from './libraryFileDirectories'
import { IMPORT_SESSION_POLL_MS } from './appRuntimeConstants'
import '../styles/apple-library-files.css'

const LibraryFileViewer = lazy(() => import('./libraryFileViewer').then((module) => ({ default: module.LibraryFileViewer })))
const FILE_PAGE_SIZE = 40
type UploadEntry = { id: string; file: File; relativePath: string; directories?: string[]; parentFileId?: number; role?: 'resource' | 'snapshot'; progress: number; status: 'waiting' | 'uploading' | 'done' | 'failed'; error?: string }
type BundleDraft = { files: File[]; mainPath: string; directories: string[] }
const filePath = (file: File) => file.webkitRelativePath || file.name
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

export type LibraryFilesPanelProps = {
  groupId: number
  groups?: Array<{ id: number; name: string; path?: string }>
  disabled?: boolean
  showFileTools?: boolean
  onNotice?: (message: string) => void
  onExtract?: (file: File) => Promise<void>
  maxExtractBytes?: number
}

/** 文件保存独立于随机素材的写入和状态，上传不占用应用的全局 busy。 */
export function LibraryFilesPanel({ groupId, groups = [], disabled = false, showFileTools = false, onNotice, onExtract, maxExtractBytes }: LibraryFilesPanelProps) {
  const [page, setPage] = useState<LibraryFileList>({ items: [], total: 0, hasMore: false, limit: FILE_PAGE_SIZE, offset: 0 })
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'active' | 'deleted'>('active')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [capabilities, setCapabilities] = useState<LibraryFileCapabilities>({})
  const [uploads, setUploads] = useState<UploadEntry[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState<{ message: string; failed: boolean } | null>(null)
  const [bundle, setBundle] = useState<BundleDraft | null>(null)
  const [bundleRetry, setBundleRetry] = useState<{ entries: UploadEntry[]; directories: string[] } | null>(null)
  const [viewerId, setViewerId] = useState<number | null>(null)
  const [movingId, setMovingId] = useState<number | null>(null)
  const [menuId, setMenuId] = useState<number | null>(null)
  const [moveTarget, setMoveTarget] = useState('')
  const [actionId, setActionId] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const panelRoot = useRef<HTMLElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const directoryInput = useRef<HTMLInputElement>(null)
  const loadRequest = useRef<AbortController | null>(null)
  const uploadRequest = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  const currentGroup = useRef(groupId)
  const notice = useRef(onNotice)
  const loadedCount = useRef(FILE_PAGE_SIZE)
  function notify(message: string) { setError(message); notice.current?.(message) }

  useEffect(() => {
    if (menuId === null) return
    const row = panelRoot.current?.querySelector(`[data-library-file-id="${menuId}"]`)?.parentElement
    const close = (event: PointerEvent) => { if (!row?.contains(event.target as Node)) setMenuId(null) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [menuId])

  useEffect(() => { currentGroup.current = groupId; notice.current = onNotice }, [groupId, onNotice])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; loadRequest.current?.abort(); uploadRequest.current?.abort() } }, [])
  useEffect(() => { void loadLibraryFileCapabilities().then(setCapabilities).catch(() => {}) }, [])

  const reload = useCallback(async (append = false, offset = 0, count = FILE_PAGE_SIZE) => {
    loadRequest.current?.abort()
    const controller = new AbortController()
    loadRequest.current = controller
    setLoading(true)
    setError('')
    try {
      const next = await listLibraryFiles({ groupId, query, status, limit: FILE_PAGE_SIZE, offset }, { signal: controller.signal })
      // 后台刷新与操作只刷新已打开的分页窗口，不把用户退回第一页。
      if (!append) {
        while (next.hasMore && next.items.length < count && !controller.signal.aborted) {
          const more = await listLibraryFiles({ groupId, query, status, limit: FILE_PAGE_SIZE, offset: offset + next.items.length }, { signal: controller.signal })
          if (!more.items.length) break
          next.items.push(...more.items); next.total = more.total; next.hasMore = more.hasMore
        }
      }
      if (controller.signal.aborted || !mounted.current) return
      setPage((current) => { const page = append ? { ...next, items: [...current.items, ...next.items] } : next; loadedCount.current = page.items.length; return page })
    } catch (reason) {
      if (!controller.signal.aborted && mounted.current) setError(messageOf(reason))
    } finally { if (!controller.signal.aborted && mounted.current) setLoading(false) }
  }, [groupId, query, status])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(() => { if (!cancelled) void reload() })
    return () => { cancelled = true; loadRequest.current?.abort() }
  }, [reload])
  const refresh = useCallback(() => reload(false, 0, Math.max(FILE_PAGE_SIZE, loadedCount.current)), [reload])
  const processing = page.items.some((file) => file.previewStatus === 'pending' || file.previewStatus === 'processing')
  useEffect(() => {
    if (!processing || uploading) return
    const timer = window.setTimeout(() => { void refresh() }, IMPORT_SESSION_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [processing, page, uploading, refresh])

  async function transfer(entries: UploadEntry[], bundleMode = false, directories: string[] = []): Promise<string | undefined> {
    if (uploadRequest.current || uploading) return '正在上传文件，请完成或取消当前上传后再试'
    if (disabled) return '当前素材库暂时不可写，请稍后重试'
    if (!entries.length) return
    directories = directories.length ? directories : entries[0]?.directories ?? []
    const uploadGroup = groupId
    const maxBytes = capabilities.maxFileBytes
    if (maxBytes && entries.some((entry) => entry.file.size > maxBytes)) { const message = `单文件超过当前保存上限 ${formatFileSize(maxBytes)}`; notify(message); return message }
    if (bundleMode && capabilities.maxResources && entries.length > capabilities.maxResources + 1) { const message = '文件包资源数量超过当前配置上限'; notify(message); return message }
    if (capabilities.maxDirectories && directories.length > capabilities.maxDirectories) { const message = '目录数量超过当前保存上限'; notify(message); return message }
    const controller = new AbortController()
    uploadRequest.current = controller
    setUploading(true)
    setUploadResult(null)
    const queued = entries.map((entry, index) => ({ ...entry, ...(index === 0 && directories.length ? { directories } : {}), ...(bundleMode && index > 0 ? { role: 'resource' as const } : {}) }))
    setUploads((current) => [...current.filter((entry) => !entries.some((next) => next.id === entry.id)), ...queued])
    if (bundleMode) setBundleRetry(null)
    let parentFileId: number | undefined
    let saved = 0
    let failureMessage = ''
    for (const [index, entry] of entries.entries()) {
      if (controller.signal.aborted) break
      const update = (patch: Partial<UploadEntry>) => { if (mounted.current) setUploads((current) => current.map((item) => item.id === entry.id ? { ...item, ...patch } : item)) }
      const assignedParent = entry.parentFileId ?? (bundleMode && index > 0 ? parentFileId : undefined)
      if (bundleMode && index > 0 && !assignedParent) { update({ status: 'failed', error: '主文档尚未保存，请重试整个文件包' }); continue }
      update({ status: 'uploading', error: undefined, parentFileId: assignedParent, role: assignedParent ? entry.role ?? 'resource' : undefined })
      try {
        const result: LibraryFileUploadResult = await uploadLibraryFile(entry.file, {
          groupId: uploadGroup,
          relativePath: entry.relativePath,
          requestId: entry.id,
          parentFileId: assignedParent,
          role: assignedParent ? entry.role ?? 'resource' : undefined,
          signal: controller.signal,
          onProgress: (progress) => update({ progress }),
        })
        if (bundleMode && index === 0) parentFileId = result.file.id
        if (index === 0 && directories.length) await updateLibraryFileDirectories(assignedParent ?? result.file.id, directories)
        update({ status: 'done', progress: 100 })
        saved += 1
      } catch (reason) { const error = controller.signal.aborted ? '上传已取消，可重试' : messageOf(reason); failureMessage ||= error; update({ status: 'failed', error }) }
    }
    if (!mounted.current) return
    if (bundleMode && !parentFileId) setBundleRetry({ entries: entries.map((entry) => ({ ...entry, progress: 0, status: 'waiting' as const })), directories })
    if (bundleMode && parentFileId) setUploads((current) => current.map((entry) => queued.some((item) => item.id === entry.id && item.role === 'resource') ? { ...entry, parentFileId } : entry))
    if (controller.signal.aborted) setUploads((current) => current.map((entry) => entries.some((next) => next.id === entry.id) && entry.status === 'waiting' ? { ...entry, status: 'failed', error: '尚未上传，可重试' } : entry))
    setUploading(false)
    uploadRequest.current = null
    if (currentGroup.current === uploadGroup) await refresh()
    // 直接上传只返回失败结果；查看器附件入口可据此在当前对话框显示错误，队列继续保留重试信息。
    const failed = entries.length - saved
    const message = failed ? `已保存 ${saved} 个文件，${failed} 个未完成：${failureMessage || '上传已取消'}。未完成文件已保留在上传记录，可重试。` : `已保存 ${saved} 个文件`
    // 上传结果留在队列内，避免全局浮层遮挡连续重试；查看器仍接收失败结果。
    setUploadResult({ message, failed: failed > 0 })
    return failed ? message : undefined
  }

  const entriesFor = (files: File[], parentFileId?: number, role?: 'resource' | 'snapshot'): UploadEntry[] => files.map((file) => ({ id: crypto.randomUUID(), file, relativePath: filePath(file), parentFileId, role, progress: 0, status: 'waiting' }))
  function stageBundle(files: File[], directories = libraryFileDirectories(files)) {
    if (!files.length) { if (directories.length) void emptyLibraryDirectoryArchive(directories).then((file) => transfer(entriesFor([file]))).catch((reason) => notify(messageOf(reason))); return }
    const candidates = [...files].sort((left, right) => /(?:^|\/)(?:readme|index)\.(?:md|markdown|html?)$/i.test(filePath(left)) ? -1 : /(?:^|\/)(?:readme|index)\.(?:md|markdown|html?)$/i.test(filePath(right)) ? 1 : 0)
    const main = candidates.find((file) => /\.(?:md|markdown|html?|docx?|pdf)$/i.test(file.name)) ?? candidates[0]
    setBundle({ files, mainPath: filePath(main), directories })
  }
  async function handleDrop(event: DragEvent) {
    event.preventDefault(); setDragging(false)
    if (uploading || disabled) return
    try {
      const selection = await droppedLibraryFiles(event.dataTransfer, capabilities)
      if (selection.directories.length || selection.files.some((file) => file.webkitRelativePath)) stageBundle(selection.files, selection.directories)
      else await transfer(entriesFor(selection.files))
    } catch (reason) { notify(messageOf(reason)) }
  }
  async function selectDirectory() {
    try { const selection = await pickLibraryDirectory(capabilities); if (selection) stageBundle(selection.files, selection.directories); else { notice.current?.('当前浏览器目录选择无法列出空目录；使用 ZIP 或拖放目录可完整保留。'); directoryInput.current?.click() } }
    catch (reason) { if (!(reason instanceof DOMException && reason.name === 'AbortError')) notify(messageOf(reason)) }
  }

  async function perform(file: LibraryFile, action: () => Promise<unknown>) {
    setActionId(file.id)
    try { await action(); await refresh(); setMovingId(null) }
    catch (reason) { notify(messageOf(reason)) }
    finally { setActionId(null) }
  }

  return (
    <section ref={panelRoot} className="library-files-panel" aria-label="文件保存中转" title={capabilities.maxFileBytes ? `单文件上限 ${formatFileSize(capabilities.maxFileBytes)}` : undefined} onKeyDownCapture={(event) => { if (event.key === 'Escape' && menuId !== null) { event.preventDefault(); event.stopPropagation(); const anchor = panelRoot.current?.querySelector(`[data-library-file-id="${menuId}"]`)?.parentElement?.querySelector<HTMLButtonElement>('.native-icon-button'); setMenuId(null); anchor?.focus({ preventScroll: true }) } }}>
      <div hidden={status === 'deleted'} className={dragging ? 'library-file-drop-zone dragging' : 'library-file-drop-zone'} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { void handleDrop(event) }}>
        <div hidden={Boolean(bundle || uploads.length)}><strong>保存原文件，随时查看与下载</strong><p>支持所有文件类型。Markdown 与图片资源可按原目录一起保存，ZIP 文件包保留原件与完整资源。</p></div>
        <div className="library-file-button-row">
          <NativeButton data-file-action="choose-file" onClick={() => fileInput.current?.click()} disabled={disabled || uploading}>选择文件</NativeButton>
          <NativeButton data-file-action="choose-directory" onClick={() => { void selectDirectory() }} disabled={disabled || uploading}>文档与资源目录</NativeButton>
        </div>
        <NativeTextField ref={fileInput} type="file" multiple hidden onChange={(event) => { void transfer(entriesFor(Array.from(event.target.files ?? []))); event.target.value = '' }} />
        <NativeTextField ref={directoryInput} type="file" multiple hidden {...{ webkitdirectory: '' }} onChange={(event) => { stageBundle(Array.from(event.target.files ?? [])); event.target.value = '' }} />
      </div>
      {bundle ? <div className="library-file-bundle"><div><strong>文件包主文档</strong><p>{bundle.files.length} 个文件 · {bundle.directories.length} 个目录，关联资源按原路径保存。</p></div><label className="library-file-bundle-field"><span>文件包主文档</span><NativeMenu value={bundle.mainPath} onChange={(event) => setBundle({ ...bundle, mainPath: event.currentTarget.value })}>{bundle.files.map((file) => <option key={filePath(file)} value={filePath(file)}>{filePath(file)}</option>)}</NativeMenu></label><div className="library-file-list">{bundle.files.map((file) => <div className="library-file-open" key={filePath(file)}><strong>{filePath(file)}</strong><small>{filePath(file) === bundle.mainPath ? '主文档' : '关联资源'}</small></div>)}</div><div className="library-file-button-row"><NativeButton data-file-action="save-bundle" variant="primary" disabled={uploading || disabled} onClick={() => { const main = bundle.files.find((file) => filePath(file) === bundle.mainPath)!; void transfer(entriesFor([main, ...bundle.files.filter((file) => file !== main)]), true, bundle.directories); setBundle(null) }}>保存完整文件包</NativeButton><NativeButton onClick={() => setBundle(null)}>取消</NativeButton></div></div> : null}
      {bundleRetry ? <div className="library-file-preview-warning">主文档尚未完成保存，关联资源保留在上传队列中。<NativeButton disabled={uploading} onClick={() => { void transfer(bundleRetry.entries, true, bundleRetry.directories) }}>重试完整文件包</NativeButton></div> : null}
      {uploads.length ? <div className="library-file-uploads" aria-live="polite">
        <div><strong>上传记录</strong></div><div className="library-file-button-row">{uploading ? <NativeButton data-file-action="cancel-upload" onClick={() => uploadRequest.current?.abort()}>取消上传</NativeButton> : <NativeButton onClick={() => setUploads((current) => current.filter((entry) => entry.status !== 'done'))}>清除完成记录</NativeButton>}</div>
        {uploadResult ? <p className={uploadResult.failed ? 'library-file-error' : 'library-file-summary'} role={uploadResult.failed ? 'alert' : 'status'}>{uploadResult.message}</p> : null}
        <div className="library-file-upload-table"><div className="library-file-upload-row library-file-upload-head"><span>文件</span><span>进度</span><span>状态</span></div>
        {uploads.map((entry) => <div className="library-file-upload-row" key={entry.id}><span title={entry.relativePath}>{entry.relativePath}</span><span>{Math.round(entry.progress)}%<progress className="visually-hidden" value={entry.progress} max={100} aria-label={`${entry.file.name} 上传进度`} /></span><small>{entry.status === 'done' ? '已保存' : entry.status === 'uploading' ? '上传中' : entry.status === 'waiting' ? '等待上传' : entry.error}</small>{entry.status === 'failed' && !(entry.role === 'resource' && !entry.parentFileId) ? <NativeButton disabled={uploading} onClick={() => { void transfer([{ ...entry, progress: 0, status: 'waiting' }]) }}>重试</NativeButton> : null}{!uploading ? <NativeButton title="移除上传记录" className="native-icon-action compact" onClick={() => setUploads((current) => current.filter((item) => item.id !== entry.id))}><X size={14} /></NativeButton> : null}</div>)}
      </div></div> : null}
      <div className="library-file-toolbar" hidden={!showFileTools && Boolean(bundle || uploads.length)}><label><span>搜索文件名称与路径</span><BufferedSearchField value={query} onValueChange={setQuery} aria-label="搜索文件" /></label><div className="library-file-button-row"><NativeButton data-file-action={status === 'active' ? 'trash' : 'file-back'} onClick={() => setStatus((value) => value === 'active' ? 'deleted' : 'active')}>{status === 'active' ? '回收站' : '返回文件'}</NativeButton><NativeButton data-file-action="refresh" title="刷新文件列表" onClick={() => { void refresh() }} disabled={loading}>刷新</NativeButton></div></div>
      <p className="library-file-summary" hidden={Boolean(bundle || uploads.length) || status === 'active'}>{status === 'deleted' ? '回收站' : '文件'} · {page.total} 个</p>
      {error ? <p className="library-file-error" role="alert">{error}<NativeButton onClick={() => { void refresh() }}>重试读取</NativeButton></p> : null}
      {!loading && !page.items.length && !error ? <div className="library-file-empty">{query ? '没有匹配的文件' : status === 'deleted' ? '回收站为空' : '选择或拖入文件，原件会保存在当前素材库。'}</div> : null}
      <div className="library-file-list" aria-busy={loading} hidden={Boolean(bundle)}>
        {page.items.map((file) => <article className="library-file-row" key={file.id}>
          <NativeButton className="library-file-open" data-library-file-id={file.id} onClick={() => setViewerId(file.id)}><strong>{file.fileName}</strong><small>{file.relativePath || file.fileName} · {formatFileSize(file.fileSize)} · {previewLabel(file)}</small></NativeButton>
          <div className={file.deletedAt ? 'library-file-button-row' : 'library-file-row-actions'}>
            {file.deletedAt ? <NativeButton variant="primary" disabled={actionId === file.id || disabled} onClick={() => perform(file, () => restoreLibraryFile(file.id))}>恢复</NativeButton> : <NativePopover data-dialog-escape="local" open={menuId === file.id} placement="bottom-end" role="menu" aria-label={`${file.fileName}文件操作`} anchor={<NativeIconButton icon={<NativeAssetIcon asset={moreAsset} size={18} />} label={`${file.fileName}更多操作`} data-dialog-escape={menuId === file.id ? 'local' : undefined} aria-expanded={menuId === file.id} onClick={() => setMenuId((value) => value === file.id ? null : file.id)} />}>
              {file.previewStatus === 'failed' || file.previewStatus === 'unsupported' ? <NativeButton role="menuitem" disabled={actionId === file.id || disabled} onClick={() => { setMenuId(null); return perform(file, () => retryLibraryFilePreview(file.id)) }}>重试预览</NativeButton> : null}
              {groups.some((group) => group.id !== groupId) ? <NativeButton role="menuitem" onClick={() => { setMenuId(null); setMovingId(file.id); setMoveTarget(String(groups.find((group) => group.id !== groupId)?.id ?? '')) }}>移动</NativeButton> : null}
              <NativeButton role="menuitem" title="移到回收站" disabled={actionId === file.id || disabled} onClick={() => { setMenuId(null); return perform(file, () => deleteLibraryFile(file.id)) }}>移到回收站</NativeButton>
            </NativePopover>}
          </div>
          {movingId === file.id ? <div className="library-file-move library-file-button-row"><NativeSelectField label="目标素材库" value={moveTarget} onChange={setMoveTarget} options={groups.filter((group) => group.id !== groupId).map((group) => ({ value: String(group.id), label: group.name }))} /><NativeButton disabled={!moveTarget || actionId === file.id} onClick={() => perform(file, () => moveLibraryFile(file.id, Number(moveTarget)))}>确认移动</NativeButton><NativeButton onClick={() => setMovingId(null)}>取消</NativeButton></div> : null}
        </article>)}
      </div>
      {loading ? <p role="status">正在读取文件…</p> : null}
      {page.hasMore ? <NativeButton disabled={loading} onClick={() => { void reload(true, page.items.length) }}>继续加载文件</NativeButton> : null}
      {viewerId !== null ? <Suspense fallback={<p role="status">正在打开文件查看器…</p>}><LibraryFileViewer key={viewerId} fileId={viewerId} onClose={() => setViewerId(null)} onNotice={onNotice} onChanged={() => { void refresh() }} onExtract={onExtract} maxExtractBytes={maxExtractBytes} capabilities={capabilities} maxTextBytes={capabilities.maxTextBytes} textEncoding={capabilities.textEncoding} onAttach={async (files, parentFileId, role, directories) => { if (files.length) { const failure = await transfer(entriesFor(files, parentFileId, role), false, directories); if (failure) throw new Error(failure) } else if (directories?.length) await updateLibraryFileDirectories(parentFileId, directories) }} /></Suspense> : null}
    </section>
  )
}

function previewLabel(file: LibraryFile) {
  if (file.previewStatus === 'pending' || file.previewStatus === 'processing') return '预览处理中'
  if (file.previewStatus === 'failed') return '预览失败，原件已保存'
  if (file.previewStatus === 'unsupported') return '原件已保存，可添加查看快照'
  return '可查看'
}