import { FilePlus2, FolderUp, RefreshCw, Trash2, Upload, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { deleteLibraryFile, listLibraryFiles, loadLibraryFileCapabilities, moveLibraryFile, restoreLibraryFile, retryLibraryFilePreview, uploadLibraryFile } from '../backend'
import type { LibraryFile, LibraryFileCapabilities, LibraryFileList, LibraryFileUploadResult } from '../libraryFileTypes'
import { BufferedSearchField } from '../ui/BufferedSearchField'
import { NativeButton } from '../ui/NativeButton'
import { NativeTextField } from '../ui/NativeTextField'
import { NativeSelectField } from '../ui/NativeSelectField'
import { formatFileSize } from './appSupport'
import { IMPORT_SESSION_POLL_MS } from './appRuntimeConstants'
import '../styles/apple-library-files.css'

const LibraryFileViewer = lazy(() => import('./libraryFileViewer').then((module) => ({ default: module.LibraryFileViewer })))
const FILE_PAGE_SIZE = 40
type UploadEntry = { id: string; file: File; relativePath: string; parentFileId?: number; role?: 'resource' | 'snapshot'; progress: number; status: 'waiting' | 'uploading' | 'done' | 'failed'; error?: string }
type BundleDraft = { files: File[]; mainPath: string }
const filePath = (file: File) => file.webkitRelativePath || file.name
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

export type LibraryFilesPanelProps = {
  groupId: number
  groups?: Array<{ id: number; name: string }>
  disabled?: boolean
  onNotice?: (message: string) => void
  onExtract?: (file: File) => Promise<void>
}

/** 文件保存独立于随机素材的写入和状态，上传不占用应用的全局 busy。 */
export function LibraryFilesPanel({ groupId, groups = [], disabled = false, onNotice, onExtract }: LibraryFilesPanelProps) {
  const [page, setPage] = useState<LibraryFileList>({ items: [], total: 0, hasMore: false, limit: FILE_PAGE_SIZE, offset: 0 })
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'active' | 'deleted'>('active')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [capabilities, setCapabilities] = useState<LibraryFileCapabilities>({})
  const [uploads, setUploads] = useState<UploadEntry[]>([])
  const [uploading, setUploading] = useState(false)
  const [bundle, setBundle] = useState<BundleDraft | null>(null)
  const [bundleRetry, setBundleRetry] = useState<UploadEntry[] | null>(null)
  const [viewerId, setViewerId] = useState<number | null>(null)
  const [movingId, setMovingId] = useState<number | null>(null)
  const [moveTarget, setMoveTarget] = useState('')
  const [actionId, setActionId] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const directoryInput = useRef<HTMLInputElement>(null)
  const loadRequest = useRef<AbortController | null>(null)
  const uploadRequest = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  const currentGroup = useRef(groupId)
  const notice = useRef(onNotice)

  useEffect(() => { currentGroup.current = groupId; notice.current = onNotice }, [groupId, onNotice])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; loadRequest.current?.abort(); uploadRequest.current?.abort() } }, [])
  useEffect(() => { void loadLibraryFileCapabilities().then(setCapabilities).catch(() => {}) }, [])

  const reload = useCallback(async (append = false, offset = 0) => {
    loadRequest.current?.abort()
    const controller = new AbortController()
    loadRequest.current = controller
    setLoading(true)
    setError('')
    try {
      const next = await listLibraryFiles({ groupId, query, status, limit: FILE_PAGE_SIZE, offset }, { signal: controller.signal })
      if (controller.signal.aborted || !mounted.current) return
      setPage((current) => append ? { ...next, items: [...current.items, ...next.items] } : next)
    } catch (reason) {
      if (!controller.signal.aborted && mounted.current) setError(messageOf(reason))
    } finally { if (!controller.signal.aborted && mounted.current) setLoading(false) }
  }, [groupId, query, status])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(() => { if (!cancelled) void reload() })
    return () => { cancelled = true; loadRequest.current?.abort() }
  }, [reload])
  const processing = page.items.some((file) => file.previewStatus === 'pending' || file.previewStatus === 'processing')
  useEffect(() => {
    if (!processing || uploading) return
    const timer = window.setTimeout(() => { void reload() }, IMPORT_SESSION_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [processing, page, uploading, reload])

  async function transfer(entries: UploadEntry[], bundleMode = false) {
    if (uploadRequest.current || uploading || disabled || !entries.length) return
    const uploadGroup = groupId
    const maxBytes = capabilities.maxFileBytes
    if (maxBytes && entries.some((entry) => entry.file.size > maxBytes)) { notice.current?.(`单文件超过当前保存上限 ${formatFileSize(maxBytes)}`); return }
    if (bundleMode && capabilities.maxResources && entries.length > capabilities.maxResources + 1) { notice.current?.('文件包资源数量超过当前配置上限'); return }
    const controller = new AbortController()
    uploadRequest.current = controller
    setUploading(true)
    const queued = entries.map((entry, index) => bundleMode && index > 0 ? { ...entry, role: 'resource' as const } : entry)
    setUploads((current) => [...current.filter((entry) => !entries.some((next) => next.id === entry.id)), ...queued])
    if (bundleMode) setBundleRetry(null)
    let parentFileId: number | undefined
    let saved = 0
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
        update({ status: 'done', progress: 100 })
        saved += 1
      } catch (reason) { update({ status: 'failed', error: controller.signal.aborted ? '上传已取消，可重试' : messageOf(reason) }) }
    }
    if (!mounted.current) return
    if (bundleMode && !parentFileId) setBundleRetry(entries.map((entry) => ({ ...entry, progress: 0, status: 'waiting' as const })))
    if (bundleMode && parentFileId) setUploads((current) => current.map((entry) => queued.some((item) => item.id === entry.id && item.role === 'resource') ? { ...entry, parentFileId } : entry))
    if (controller.signal.aborted) setUploads((current) => current.map((entry) => entries.some((next) => next.id === entry.id) && entry.status === 'waiting' ? { ...entry, status: 'failed', error: '尚未上传，可重试' } : entry))
    setUploading(false)
    uploadRequest.current = null
    if (currentGroup.current === uploadGroup) await reload()
    notice.current?.(`已保存 ${saved} 个文件${controller.signal.aborted ? '，其余可继续上传' : ''}`)
  }

  const entriesFor = (files: File[], parentFileId?: number, role?: 'resource' | 'snapshot'): UploadEntry[] => files.map((file) => ({ id: crypto.randomUUID(), file, relativePath: filePath(file), parentFileId, role, progress: 0, status: 'waiting' }))
  function stageBundle(files: File[]) {
    if (!files.length) return
    const candidates = [...files].sort((left, right) => /(?:^|\/)(?:readme|index)\.(?:md|markdown|html?)$/i.test(filePath(left)) ? -1 : /(?:^|\/)(?:readme|index)\.(?:md|markdown|html?)$/i.test(filePath(right)) ? 1 : 0)
    const main = candidates.find((file) => /\.(?:md|markdown|html?|docx?|pdf)$/i.test(file.name)) ?? candidates[0]
    setBundle({ files, mainPath: filePath(main) })
  }
  async function handleDrop(event: DragEvent) {
    event.preventDefault(); setDragging(false)
    if (uploading || disabled) return
    try {
      const files = await droppedLibraryFiles(event.dataTransfer)
      if (files.some((file) => file.webkitRelativePath)) stageBundle(files)
      else await transfer(entriesFor(files))
    } catch (reason) { notice.current?.(messageOf(reason)) }
  }
  async function perform(file: LibraryFile, action: () => Promise<unknown>) {
    setActionId(file.id)
    try { await action(); await reload(); setMovingId(null) }
    catch (reason) { notice.current?.(messageOf(reason)) }
    finally { setActionId(null) }
  }

  return (
    <section className="library-files-panel" aria-label="文件保存中转">
      <div className={dragging ? 'library-file-drop-zone dragging' : 'library-file-drop-zone'} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { void handleDrop(event) }}>
        <Upload size={23} aria-hidden="true" />
        <div><strong>保存原文件，随时查看与下载</strong><p>支持所有文件类型。Markdown 与图片资源可按原目录一起保存，ZIP 文件包保留原件与完整资源。</p></div>
        <div className="library-file-button-row">
          <NativeButton leadingIcon={<FilePlus2 size={16} />} onClick={() => fileInput.current?.click()} disabled={disabled || uploading}>选择文件</NativeButton>
          <NativeButton leadingIcon={<FolderUp size={16} />} onClick={() => directoryInput.current?.click()} disabled={disabled || uploading}>文档与资源目录</NativeButton>
        </div>
        <NativeTextField ref={fileInput} type="file" multiple hidden onChange={(event) => { void transfer(entriesFor(Array.from(event.target.files ?? []))); event.target.value = '' }} />
        <NativeTextField ref={directoryInput} type="file" multiple hidden {...{ webkitdirectory: '' }} onChange={(event) => { stageBundle(Array.from(event.target.files ?? [])); event.target.value = '' }} />
      </div>
      {bundle ? <div className="library-file-bundle"><NativeSelectField label="文件包主文档" value={bundle.mainPath} onChange={(value) => setBundle({ ...bundle, mainPath: value })} options={bundle.files.map((file) => ({ value: filePath(file), label: filePath(file) }))} /><small>{bundle.files.length} 个文件，主文档之外的文件按原路径作为关联资源保存。</small><NativeButton variant="primary" disabled={uploading || disabled} onClick={() => { const main = bundle.files.find((file) => filePath(file) === bundle.mainPath)!; void transfer(entriesFor([main, ...bundle.files.filter((file) => file !== main)]), true); setBundle(null) }}>保存完整文件包</NativeButton><NativeButton onClick={() => setBundle(null)}>取消</NativeButton></div> : null}
      {bundleRetry ? <div className="library-file-preview-warning">主文档尚未完成保存，关联资源保留在上传队列中。<NativeButton disabled={uploading} onClick={() => { void transfer(bundleRetry, true) }}>重试完整文件包</NativeButton></div> : null}
      {uploads.length ? <div className="library-file-uploads" aria-live="polite">
        <div className="library-file-button-row"><strong>上传记录</strong>{uploading ? <NativeButton onClick={() => uploadRequest.current?.abort()}>取消上传</NativeButton> : <NativeButton onClick={() => setUploads((current) => current.filter((entry) => entry.status !== 'done'))}>清除完成记录</NativeButton>}</div>
        {uploads.map((entry) => <div className="library-file-upload-row" key={entry.id}><span title={entry.relativePath}>{entry.relativePath}</span><progress value={entry.progress} max={100} aria-label={`${entry.file.name} 上传进度`} /><small>{entry.status === 'done' ? '已保存' : entry.status === 'uploading' ? `${Math.round(entry.progress)}%` : entry.status === 'waiting' ? '等待上传' : entry.error}</small>{entry.status === 'failed' && !(entry.role === 'resource' && !entry.parentFileId) ? <NativeButton disabled={uploading} onClick={() => { void transfer([{ ...entry, progress: 0, status: 'waiting' }]) }}>重试</NativeButton> : null}{!uploading ? <NativeButton title="移除上传记录" className="native-icon-action compact" onClick={() => setUploads((current) => current.filter((item) => item.id !== entry.id))}><X size={14} /></NativeButton> : null}</div>)}
      </div> : null}
      <div className="library-file-toolbar"><BufferedSearchField value={query} onValueChange={setQuery} placeholder="搜索文件名称、路径与文档内容" aria-label="搜索文件" /><NativeButton onClick={() => setStatus((value) => value === 'active' ? 'deleted' : 'active')}>{status === 'active' ? '回收站' : '返回文件'}</NativeButton><NativeButton title="刷新文件列表" onClick={() => { void reload() }} disabled={loading}><RefreshCw size={16} /></NativeButton></div>
      <p className="library-file-summary">{status === 'deleted' ? '回收站' : '文件'} · {page.total} 个{capabilities.maxFileBytes ? ` · 单文件上限 ${formatFileSize(capabilities.maxFileBytes)}` : ''}</p>
      {error ? <p className="library-file-error" role="alert">{error}<NativeButton onClick={() => { void reload() }}>重试读取</NativeButton></p> : null}
      {!loading && !page.items.length && !error ? <div className="library-file-empty">{query ? '没有匹配的文件' : status === 'deleted' ? '回收站为空' : '选择或拖入文件，原件会保存在当前素材库。'}</div> : null}
      <div className="library-file-list" aria-busy={loading}>
        {page.items.map((file) => <article className="library-file-row" key={file.id}>
          <NativeButton className="library-file-open" onClick={() => setViewerId(file.id)}><strong>{file.fileName}</strong><small>{file.relativePath || file.fileName} · {formatFileSize(file.fileSize)} · {previewLabel(file)}</small></NativeButton>
          <div className="library-file-button-row">
            {file.deletedAt ? <NativeButton disabled={actionId === file.id || disabled} onClick={() => perform(file, () => restoreLibraryFile(file.id))}>恢复</NativeButton> : <>
              {file.previewStatus === 'failed' || file.previewStatus === 'unsupported' ? <NativeButton disabled={actionId === file.id || disabled} onClick={() => perform(file, () => retryLibraryFilePreview(file.id))}>重试预览</NativeButton> : null}
              {groups.some((group) => group.id !== groupId) ? <NativeButton onClick={() => { setMovingId(file.id); setMoveTarget(String(groups.find((group) => group.id !== groupId)?.id ?? '')) }}>移动</NativeButton> : null}
              <NativeButton title="移到回收站" disabled={actionId === file.id || disabled} onClick={() => perform(file, () => deleteLibraryFile(file.id))}><Trash2 size={15} /></NativeButton>
            </>}
          </div>
          {movingId === file.id ? <div className="library-file-move"><NativeSelectField label="目标素材库" value={moveTarget} onChange={setMoveTarget} options={groups.filter((group) => group.id !== groupId).map((group) => ({ value: String(group.id), label: group.name }))} /><NativeButton disabled={!moveTarget || actionId === file.id} onClick={() => perform(file, () => moveLibraryFile(file.id, Number(moveTarget)))}>确认移动</NativeButton><NativeButton onClick={() => setMovingId(null)}>取消</NativeButton></div> : null}
        </article>)}
      </div>
      {loading ? <p role="status">正在读取文件…</p> : null}
      {page.hasMore ? <NativeButton disabled={loading} onClick={() => { void reload(true, page.items.length) }}>继续加载文件</NativeButton> : null}
      {viewerId !== null ? <Suspense fallback={<p role="status">正在打开文件查看器…</p>}><LibraryFileViewer key={viewerId} fileId={viewerId} onClose={() => setViewerId(null)} onNotice={onNotice} onChanged={() => { void reload() }} onExtract={onExtract} onAttach={(files, parentFileId, role) => transfer(entriesFor(files, parentFileId, role))} /></Suspense> : null}
    </section>
  )
}

function previewLabel(file: LibraryFile) {
  if (file.previewStatus === 'pending' || file.previewStatus === 'processing') return '预览处理中'
  if (file.previewStatus === 'failed') return '预览失败，原件已保存'
  if (file.previewStatus === 'unsupported') return '原件已保存，可添加查看快照'
  return '可查看'
}

/** 目录拖放按浏览器返回的原路径采集，循环读取目录页以保留全部子目录。 */
async function droppedLibraryFiles(data: DataTransfer): Promise<File[]> {
  const entries = Array.from(data.items).map((item) => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => Boolean(entry))
  if (!entries.some((entry) => entry.isDirectory)) return Array.from(data.files)
  const files: File[] = []
  async function visit(entry: FileSystemEntry, parent: string) {
    const path = parent ? `${parent}/${entry.name}` : entry.name
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
      Object.defineProperty(file, 'webkitRelativePath', { value: path })
      files.push(file)
      return
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    while (true) {
      const children = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
      if (!children.length) break
      for (const child of children) await visit(child, path)
    }
  }
  for (const entry of entries) await visit(entry, '')
  return files
}