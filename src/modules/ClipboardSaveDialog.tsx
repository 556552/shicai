import { Download, Trash2, X } from 'lucide-react'
import { lazy, memo, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { normalizeMaterialFieldSchema, type MaterialFieldSchema } from '../customFields'
import { MarkdownDisplay } from '../MarkdownDisplay'
import { richTextPreviewMarkdownConfig, type DisplayMarkdownConfig } from '../displayEngine'
import { sourceArtifactOriginalText } from '../sourceArtifact'
import { DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeEmptyState, NativeMenu, NativePopover, NativeSearchField, NativeTextArea, NativeTextField } from '../ui/native'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import fileGlyph from '../assets/states/file-text.svg'
import { CustomFieldValuesEditor } from './customFieldValuesEditor'
import type { ClipboardDraft, ClipboardRecord, ClipboardSaveDialogProps, ClipboardTab } from './clipboardTypes'
import type { ClipboardCollectorView } from './ClipboardCollectorPanel'
import { clipboardMissingFields, clipboardPreferenceNumber, clipboardProcessedRecordIds } from './clipboardState'
import { CLIPBOARD_NORMALIZATION_VERSION, CLIPBOARD_PREFERENCE_LIMITS, CLIPBOARD_TAG_LIMITS } from '../../shared/clipboardCommandSchemas.mjs'
import '../styles/apple-clipboard-save.css'

const ClipboardCollectorPanel = lazy(() => import('./ClipboardCollectorPanel').then((module) => ({ default: module.ClipboardCollectorPanel })))
const MarkdownImageViewer = lazy(() => import('./markdownImageViewer').then((module) => ({ default: module.MarkdownImageViewer })))
const SourceArtifactDownloads = lazy(() => import('./SourceArtifactDownloads').then((module) => ({ default: module.SourceArtifactDownloads })))

const TABS: Array<{ id: ClipboardTab; label: string }> = [
  { id: 'preview', label: '保存效果' },
  { id: 'original', label: '复制原文' },
  { id: 'edit', label: '编辑正文' },
]
const RECORD_STATUS = { pending: '待保存', saved: '已保存', duplicate: '已有相同素材', ignored: '已忽略提醒' }
const SAVE_STATUS = { draft: '', saving: '正在保存', saved: '已保存', duplicate: '已有相同素材', failed: '保存失败', queued: '已提交队列，等待保存' }
const MIB_BYTES = 1024 * 1024
const COLLECTOR_VIEW_LABELS: Record<ClipboardCollectorView, string> = { empty: 'Mac 采集助手', pairing: '助手配对', devices: '助手设备', error: '助手安装包异常', checking: '正在检查安装包', downloading: '正在下载助手', unavailable: '安装包暂不可用' }

function capturedTime(value: string) {
  const time = new Date(value)
  return Number.isNaN(time.getTime()) ? '复制时间未知' : time.toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function recordDraft(record: ClipboardRecord, drafts: ClipboardSaveDialogProps['state']['drafts']): ClipboardDraft {
  return drafts[record.id] ?? { title: record.title, text: record.text, tags: [], saveStatus: record.status === 'saved' || record.status === 'duplicate' ? record.status : undefined }
}

type ClipboardContentBlockProps = {
  record: ClipboardRecord
  draft: ClipboardDraft | undefined
  index: number
  tab: ClipboardTab
  previewConfig: DisplayMarkdownConfig
  schema: MaterialFieldSchema
  busy: boolean
  onDraftChange: ClipboardSaveDialogProps['onDraftChange']
  onRemove: ClipboardSaveDialogProps['onRemove']
}

/** 各块保持同一记录 key；输入直接更新草稿，切页/关闭不会遗失待提交的缓冲文字。 */
const ClipboardContentBlock = memo(function ClipboardContentBlock({ record, draft: providedDraft, index, tab, previewConfig, schema, busy, onDraftChange, onRemove }: ClipboardContentBlockProps) {
  const draft = providedDraft ?? recordDraft(record, {})
  const missingFields = clipboardMissingFields(schema, draft)
  const [previewImage, setPreviewImage] = useState<number | null>(null)
  const [imageError, setImageError] = useState('')
  const image = previewImage === null ? undefined : record.images[previewImage]

  async function downloadImage(index: number) {
    const attachment = record.images[index]
    const extensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
    try {
      if (!attachment || !extensions[attachment.mimeType]) throw new Error('此图片格式无法下载')
      const { downloadClipboardBlob } = await import('./sourceArtifactDownload')
      const bytes = Uint8Array.from(atob(attachment.dataBase64), (character) => character.charCodeAt(0))
      if (!bytes.length) throw new Error('图片内容为空，请重新读取')
      // 仅下载已收录的图片字节；清除路径与控制字符，并按实际 MIME 固定扩展名。
      const name = attachment.fileName.replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]/gu, '_').replace(/\.[^.]*$/, '').slice(0, 180) || `clipboard-${index + 1}`
      downloadClipboardBlob(new Blob([bytes], { type: attachment.mimeType }), `${name}.${extensions[attachment.mimeType]}`)
      setImageError('')
    } catch (failure) { setImageError(failure instanceof Error ? failure.message : '图片下载未完成，请重试') }
  }
  return (
    <section className="clipboard-content-block" data-clipboard-record={record.id} aria-label={`第 ${index + 1} 条内容块`}>
      <div className="clipboard-block-header clipboard-button-row">
      {tab === 'edit' ? <label className="clipboard-option-field"><span>第 {index + 1} 条素材标题</span><NativeTextField value={draft.title} maxLength={200} placeholder="素材标题，可不填" aria-label={`第 ${index + 1} 条素材标题`} disabled={busy} onChange={(event) => onDraftChange(record.id, { title: event.target.value })} /></label> : <>
        <span className="clipboard-block-number">{index + 1} ·</span>
        <NativeTextField value={draft.title} maxLength={200} placeholder="素材标题，可不填" aria-label={`第 ${index + 1} 条素材标题`} disabled={busy} onChange={(event) => onDraftChange(record.id, { title: event.target.value })} />
        </>}
        <NativeButton className="native-icon-action" title={`移除第 ${index + 1} 条，本次不保存，保留历史与草稿`} aria-label={`移除第 ${index + 1} 条内容`} disabled={busy} onClick={() => onRemove(record.id)}><X size={17} /></NativeButton>
      </div>
      <div className={`clipboard-block-meta${tab === 'edit' ? ' visually-hidden' : ''}`}>
        <span>{tab === 'original' ? '复制时原文' : `${record.sourceLabel || '来源未确认'} · ${capturedTime(record.capturedAt)}`}</span>
        {draft.saveStatus && SAVE_STATUS[draft.saveStatus] ? <span className={draft.saveStatus === 'failed' ? 'clipboard-warning' : ''}>{SAVE_STATUS[draft.saveStatus]}</span> : null}
      </div>
      <div className={`clipboard-block-body clipboard-block-${tab}`} role="region" aria-label={`第 ${index + 1} 条正文，独立滚动`} tabIndex={tab === 'edit' ? undefined : 0}>
        {tab === 'edit' ? (
          <label className="clipboard-option-field"><span>第 {index + 1} 条素材正文</span><NativeTextArea className="clipboard-block-editor" rows={1} value={draft.text} aria-label={`第 ${index + 1} 条素材正文`} spellCheck={false} disabled={busy} onChange={(event) => onDraftChange(record.id, { text: event.target.value })} /></label>
        ) : tab === 'original' ? (
          <pre className="clipboard-original-text">{record.plainText || sourceArtifactOriginalText(record.sourceArtifact) || sourceArtifactOriginalText(record.sourceArtifact, 'text/html') || record.html || '这条内容没有文本原文。'}</pre>
        ) : draft.text.trim() ? <MarkdownDisplay source={draft.text} config={previewConfig} /> : <p className="clipboard-help">{record.images.length ? '此条内容包含图片。' : '正文为空，请切换到“编辑正文”填写。'}</p>}
      </div>
      {tab === 'original' && record.sourceArtifact?.parts.length ? <Suspense fallback={<p className="clipboard-help">正在读取原始格式…</p>}><SourceArtifactDownloads artifact={record.sourceArtifact} /></Suspense> : null}
      {record.images.length ? (
        <div className="clipboard-block-images clipboard-button-row" aria-label={`第 ${index + 1} 条附带图片`}>
          {record.images.map((image, imageIndex) => (
            <figure key={`${imageIndex}:${image.fileName}`}>
              {/^image\/(png|jpeg|webp|gif|avif)$/i.test(image.mimeType) ? <img className="display-markdown-image" src={`data:${image.mimeType};base64,${image.dataBase64}`} alt={image.fileName} loading="lazy" role="button" tabIndex={0} aria-label={`放大图片：${image.fileName}`} onClick={() => setPreviewImage(imageIndex)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setPreviewImage(imageIndex) } }} /> : null}
              <figcaption>{image.fileName}</figcaption>
              <NativeButton className="native-action-button quiet" aria-label={`下载图片：${image.fileName}`} onClick={() => downloadImage(imageIndex)}><Download size={14} /><span>下载图片</span></NativeButton>
            </figure>
          ))}
        </div>
      ) : null}
      {image ? <Suspense fallback={<p className="clipboard-help" role="status">正在打开图片预览…</p>}><MarkdownImageViewer src={`data:${image.mimeType};base64,${image.dataBase64}`} alt={image.fileName} onClose={() => setPreviewImage(null)} /></Suspense> : null}
      {imageError ? <p className="clipboard-warning" role="alert">{imageError}</p> : null}
      {draft.error ? <p className="clipboard-warning" role="alert">{draft.error}。正文仍保留，可再次保存。</p> : null}
      {record.warnings?.length ? <p className="clipboard-help">{record.warnings.join('；')}</p> : null}
      {record.captureMode === 'native-clipboard' && record.status === 'pending' && (record.normalizationVersion ?? 0) < CLIPBOARD_NORMALIZATION_VERSION && !record.warnings?.length ? <p className="clipboard-help">阅读格式尚未整理，原文已保留；可清理部分历史后重新打开重试。</p> : null}
      {schema.fields.length ? (
        <details className="clipboard-block-fields" open={missingFields.length > 0}>
          <summary>素材字段{missingFields.length ? ` · 请填写 ${missingFields.join('、')}` : ''}</summary>
          <fieldset disabled={busy}>
            <CustomFieldValuesEditor schema={schema} item={{ id: 0, title: draft.title, value: draft.text, itemType: record.images.length ? draft.text.trim() ? 'mixed' : record.images.length > 1 ? 'gallery' : 'image' : 'text' }} values={draft.customFields ?? {}} onChange={(customFields) => onDraftChange(record.id, { customFields })} />
          </fieldset>
        </details>
      ) : null}
    </section>
  )
})

export function ClipboardSaveDialog(props: ClipboardSaveDialogProps) {
  const { state, groups, busy, reading, loading = false, notice, syncStatus, saveSummary, conflict, latestRecordId } = props
  const { session, preferences, records, drafts } = state
  const [historyOpen, setHistoryOpen] = useState(false)
  const historyTrigger = useRef<HTMLButtonElement>(null)
  const historyPicker = useRef<HTMLDivElement>(null)
  const [pickingIds, setPickingIds] = useState<string[]>(session.selectedIds)
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null)
  const [newGroupOpen, setNewGroupOpen] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [creatingGroup, setCreatingGroup] = useState(false)
  const groupCreationPending = useRef(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [collectorOpen, setCollectorOpen] = useState(false)
  const [collectorView, setCollectorView] = useState<ClipboardCollectorView>('empty')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tagsInput, setTagsInput] = useState(session.commonTags.join(', '))
  const [libraryQuery, setLibraryQuery] = useState('')
  const tagsFocused = useRef(false)
  const panelId = useId()
  const selectableGroups = useMemo(() => groups.filter((group) => !group.archived), [groups])
  const selectedGroup = selectableGroups.find((group) => group.id === session.targetGroupId)
  const libraryFilter = libraryQuery.trim().toLocaleLowerCase()
  const matchingGroups = useMemo(() => selectableGroups.filter((group) => group.name.toLocaleLowerCase().includes(libraryFilter)), [selectableGroups, libraryFilter])
  // 筛选只缩小候选列表；保留当前项，避免原生 select 在目标被过滤后显示其他素材库。
  const keepSelectedGroup = selectedGroup && !matchingGroups.some((group) => group.id === selectedGroup.id)
  const schema = useMemo(() => normalizeMaterialFieldSchema(selectedGroup?.fieldSchema), [selectedGroup?.fieldSchema])
  const previewConfig = useMemo(() => richTextPreviewMarkdownConfig(selectedGroup?.displayConfig.markdown), [selectedGroup?.displayConfig.markdown])
  const selectedRecords = useMemo(() => {
    const byId = new Map(records.map((record) => [record.id, record]))
    return session.selectedIds.flatMap((id) => byId.has(id) ? [byId.get(id)!] : [])
  }, [records, session.selectedIds])
  const selectedCount = selectedRecords.length
  const blocked = busy || loading || creatingGroup
  const emptyCount = selectedRecords.filter((record) => !recordDraft(record, drafts).text.trim() && !record.images.length).length
  const missingCount = selectedRecords.filter((record) => clipboardMissingFields(schema, recordDraft(record, drafts)).length).length
  const currentRecord = records.find((record) => record.id === props.currentRecordId)
  const hasCurrent = Boolean(currentRecord && !session.selectedIds.includes(currentRecord.id))
  const pickingCount = records.filter((record) => pickingIds.includes(record.id)).length
  const processedRecordIds = clipboardProcessedRecordIds(state)
  const processedRecords = records.filter((record) => processedRecordIds.includes(record.id))
  const pickingProcessed = processedRecords.some((record) => pickingIds.includes(record.id))

  useEffect(() => {
    // 标签分隔符输入期间保留原始输入；正文仍由领域状态即时持有。
    if (!tagsFocused.current) setTagsInput(session.commonTags.join(', '))
  }, [session.commonTags])

  const closeHistory = useCallback((restoreFocus = true) => {
    setHistoryOpen(false); setDeleteConfirmId(null)
    if (restoreFocus) window.requestAnimationFrame(() => historyTrigger.current?.focus({ preventScroll: true }))
  }, [])

  useEffect(() => {
    if (!historyOpen) return
    // 历史是主弹窗中的临时选择层；在主弹窗的 document 捕获前消费 Escape。
    const close = () => closeHistory(false)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault(); event.stopImmediatePropagation(); closeHistory()
    }
    const closeOutside = (event: Event) => {
      if (!historyTrigger.current?.closest('.native-popover-anchor')?.contains(event.target as Node)) close()
    }
    historyPicker.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus({ preventScroll: true })
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', closeOutside, true)
    document.addEventListener('focusin', closeOutside)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', closeOutside, true)
      document.removeEventListener('focusin', closeOutside)
      window.removeEventListener('blur', close)
    }
  }, [historyOpen, closeHistory])

  function togglePicking(id: string) {
    setPickingIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])
  }

  async function createGroup() {
    if (!newGroupName.trim() || groupCreationPending.current) return
    // Guard synchronously so repeated taps or Enter presses cannot create multiple libraries.
    groupCreationPending.current = true
    setCreatingGroup(true)
    try {
      const result = await props.onCreateGroup(newGroupName.trim())
      if (result === false) return
      setNewGroupOpen(false)
      setNewGroupName('')
    } finally {
      groupCreationPending.current = false
      setCreatingGroup(false)
    }
  }

  // 标题反映当前可操作状态，可访问名称保持稳定，便于辅助技术识别同一保存流程。
  function currentDialogTitle() {
    if (collectorOpen) return `剪贴板 · ${COLLECTOR_VIEW_LABELS[collectorView]}`
    let detail = ''
    if (conflict) detail = '草稿冲突'
    else if (props.cacheError || saveSummary?.failed) detail = '保存与同步失败'
    else if (saveSummary) detail = '保存结果'
    else if (loading || reading) detail = '读取中'
    else if (historyOpen) detail = records.length ? '历史多选' : '暂无历史'
    else if (!records.length) detail = '暂无历史'
    else if (settingsOpen) detail = '选项与偏好'
    else if (!currentRecord && notice && !reading) detail = '读取提示'
    else if (!selectedCount) detail = records.length ? '暂无选择' : '读取提示'
    else if (libraryFilter && !matchingGroups.length) detail = '素材库无匹配'
    else if (preferences.lockedGroupId !== null) detail = '已锁定素材库'
    else if (missingCount) detail = '补充必填'
    else if (selectedRecords.some((record) => drafts[record.id]?.saveStatus === 'queued')) detail = '等待同步'
    else if (pasteOpen) detail = '主动粘贴'
    else if (session.activeTab !== 'preview') detail = TABS.find((tab) => tab.id === session.activeTab)?.label ?? ''
    return `保存剪贴板内容${detail ? ` · ${detail}` : ''}`
  }

  return (
    <DialogPortal>
      <NativeDialog className="clipboard-save-dialog" overlayClassName="clipboard-save-overlay" label="保存剪贴板内容" aria-label="保存剪贴板内容" aria-labelledby={undefined} title={currentDialogTitle()} eyebrow={`已选 ${selectedCount} 条复制内容 · 每块保存为一条素材`} onClose={busy ? undefined : props.onClose} data-dialog-busy={busy ? 'true' : undefined} footer={(
        <div className="clipboard-save-footer clipboard-button-row">
          {!conflict && !saveSummary ? <NativeButton className="native-action-button quiet" disabled={blocked || !selectedCount} title="取消这些内容的提醒，保留剪贴板历史和编辑草稿" onClick={props.onIgnoreSelected}><span>忽略本次所选 {selectedCount} 条</span></NativeButton> : null}
          <div className="clipboard-footer-actions clipboard-button-row">
            <NativeButton className="native-action-button" disabled={busy} onClick={props.onClose}>稍后处理</NativeButton>
            <NativeButton className="native-action-button primary" busy={busy} disabled={blocked || reading || conflict || !selectedCount || !selectedGroup || Boolean(emptyCount || missingCount)} onClick={props.onSave}><span>{selectedRecords.some((record) => drafts[record.id]?.saveStatus === 'failed') ? '重试保存' : '保存'} {selectedCount} 条素材</span></NativeButton>
          </div>
        </div>
      )}>
        <div className="clipboard-view-tabs native-segmented" role="tablist" aria-label="内容视图">
                {TABS.map((tab, index) => <NativeButton key={tab.id} id={`${panelId}-${tab.id}`} role="tab" aria-controls={panelId} aria-selected={session.activeTab === tab.id} tabIndex={session.activeTab === tab.id ? 0 : -1} className={`native-segmented-option${session.activeTab === tab.id ? ' active' : ''}`} disabled={busy} onClick={() => props.onTabChange(tab.id)} onKeyDown={(event) => { if (event.nativeEvent.isComposing) return; const nextIndex = event.key === 'ArrowRight' ? (index + 1) % TABS.length : event.key === 'ArrowLeft' ? (index + TABS.length - 1) % TABS.length : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : null; if (nextIndex === null) return; event.preventDefault(); props.onTabChange(TABS[nextIndex].id); document.getElementById(`${panelId}-${TABS[nextIndex].id}`)?.focus() }}>{tab.label}</NativeButton>)}
              </div>
        {conflict ? (
          <div className="clipboard-conflict" role="alert">
            {props.datasetChanged ? <p className="clipboard-notice">当前数据集已更换。继续操作会将本机内容复制为独立记录，旧素材库锁定不会带入，请重新选择保存位置。</p> : null}
            <p className="clipboard-notice">另一个窗口更新了剪贴板草稿。请选择继续使用的版本；本机有差异的编辑会另存为待保存副本。</p>
            <div className="clipboard-button-row"><NativeButton className="native-action-button" disabled={busy} onClick={props.onRestoreConflict}>使用同步版本</NativeButton><NativeButton className="native-action-button" disabled={busy} onClick={props.onKeepCurrentDraft}>以当前草稿继续</NativeButton></div>
          </div>
        ) : null}
        {notice ? <p className={`clipboard-notice${props.noticeAttention === false ? ' visually-hidden' : ''}`} role="status" aria-label="本次采集与操作结果" aria-live="polite">{notice}</p> : null}
        {syncStatus ? <p className={`clipboard-notice${props.syncStatusAttention === false ? ' visually-hidden' : ''}`} role="status" aria-label="剪贴板草稿同步" aria-live="polite">草稿同步：{syncStatus}</p> : null}
        {props.cacheError ? <div className="clipboard-conflict" role="alert"><p className="clipboard-notice">{props.cacheError}。请保持页面打开，重试同步或下载草稿保存副本。</p><div className="clipboard-button-row"><NativeButton className="native-action-button" disabled={busy} onClick={props.onRetrySync}>重试同步与本机存储</NativeButton><NativeButton className="native-action-button" onClick={props.onExportDrafts}>下载剪贴板草稿</NativeButton></div></div> : null}
        {saveSummary ? <p className="clipboard-save-summary" role="status">{saveSummary.message || `已保存 ${saveSummary.saved} 条${saveSummary.libraryName ? `到「${saveSummary.libraryName}」` : ''}；已有相同素材 ${saveSummary.duplicate} 条；失败 ${saveSummary.failed} 条${saveSummary.queued ? `；等待保存 ${saveSummary.queued} 条` : ''}`}</p> : null}
            {emptyCount || missingCount ? <p className="clipboard-notice clipboard-warning" role="status">{emptyCount ? `${emptyCount} 条正文为空。` : ''}{missingCount ? `${missingCount} 条素材的必填字段尚未填写。` : ''}请在对应内容块中补充后保存。</p> : null}
        <div className="clipboard-save-layout">
          <div className="clipboard-save-main">

            <div className="clipboard-capture-actions">
              {/* 与设计稿的触发条保持间距，视口不足时仍由公共浮层翻转与约束。 */}
              <NativePopover className="clipboard-history-popover" open={historyOpen} placement="bottom-start" offset={13} aria-label="选择剪贴板记录" anchor={(
                <NativeButton ref={historyTrigger} className="native-action-button" aria-expanded={historyOpen} disabled={blocked} onClick={() => { if (historyOpen) closeHistory(); else { setPickingIds(session.selectedIds); setHistoryOpen(true) } }}><span>选择剪贴板内容</span></NativeButton>
              )}>
                <div className="clipboard-history-picker" ref={historyPicker}>
                  <div className="clipboard-history-heading clipboard-button-row"><strong>已记录 {records.length} 条 · 可多选</strong><NativeButton className="native-icon-action" title="取消本次选择" onClick={() => closeHistory()}><X size={16} /></NativeButton></div>
                  <p className="clipboard-help">这里显示本软件已收录的复制内容。浏览器无法读取系统完整的剪贴板历史。</p>
                  <div className="clipboard-history-list" role="region" aria-label="剪贴板历史记录" tabIndex={0}>
                    {records.length ? records.map((record) => <div className={`clipboard-history-row clipboard-button-row${pickingIds.includes(record.id) ? ' selected' : ''}`} key={record.id}>
                      <label className="clipboard-history-select">
                        <NativeCheckbox bare checked={pickingIds.includes(record.id)} aria-label={`选择 ${record.title || '未命名内容'}`} onChange={() => togglePicking(record.id)} />
                        <span><strong>{record.title || '未命名内容'}</strong><span className="clipboard-history-excerpt">{record.text.slice(0, 180).replace(/\s+/g, ' ') || `${record.images.length} 张图片`}</span><small>{record.sourceLabel ? `${record.sourceLabel} · ` : ''}{capturedTime(record.capturedAt)} · {RECORD_STATUS[record.status]}{record.id === latestRecordId ? ' · 历史最新' : ''}</small></span>
                      </label>
                      <NativeButton className="native-icon-action" title={`删除“${record.title || '未命名内容'}”的记录及草稿`} disabled={blocked} onClick={() => setDeleteConfirmId((id) => id === record.id ? null : record.id)}><Trash2 size={15} /></NativeButton>
                      {deleteConfirmId === record.id ? <div className="clipboard-history-delete clipboard-button-row"><span>删除这条复制记录及编辑草稿？已保存的素材不受影响。</span><NativeButton className="native-action-button" disabled={blocked} onClick={() => { props.onDeleteRecord(record.id); setPickingIds((ids) => ids.filter((id) => id !== record.id)); setDeleteConfirmId(null) }}>确认删除</NativeButton><NativeButton className="native-action-button quiet" onClick={() => setDeleteConfirmId(null)}>取消</NativeButton></div> : null}
                    </div>) : <p className="clipboard-help">暂无记录，可以读取当前剪贴板或主动粘贴。</p>}
                  </div>
                  <div className="clipboard-history-cleanup clipboard-button-row"><NativeButton className="native-action-button quiet" disabled={blocked || !processedRecords.length || pickingProcessed} title={pickingProcessed ? '请先应用勾选内容或取消勾选，再清理已处理记录' : '清理无待保存改稿的已处理记录；已保存素材不受影响'} onClick={props.onClearProcessed}>清理已处理记录</NativeButton><small>保留所选内容与待保存改稿</small></div>
                  <div className="clipboard-history-footer clipboard-button-row"><NativeButton className="native-action-button" disabled={!records.length} onClick={() => setPickingIds(pickingCount === records.length ? [] : records.map((record) => record.id))}>{pickingCount === records.length && records.length ? '取消全选' : '全选'}</NativeButton><NativeButton className="native-action-button primary" disabled={!pickingCount} onClick={() => { props.onApplySelection(records.filter((record) => pickingIds.includes(record.id)).map((record) => record.id)); closeHistory() }}>使用所选 {pickingCount} 条</NativeButton></div>
                </div>
              </NativePopover>
              <NativeButton className="native-action-button" disabled={blocked || reading} busy={reading} onClick={props.onReadCurrent}><span>读取当前剪贴板</span></NativeButton>
              <NativeButton className="native-action-button" aria-expanded={pasteOpen} disabled={blocked} onClick={() => setPasteOpen((open) => !open)}>主动粘贴</NativeButton>
              {hasCurrent ? <NativeButton className="native-action-button" disabled={blocked} onClick={props.onAddLatest}><span>添加本次识别内容</span></NativeButton> : null}
            </div>
            <p className="clipboard-help visually-hidden" role="status" aria-label="本浏览器当前识别内容">{reading ? '正在识别当前剪贴板，完成后再保存。' : currentRecord ? `本次识别：${currentRecord.title || '未命名内容'}（${hasCurrent ? '尚未加入本次保存' : '已在下方'}）` : '本次暂无可加入的识别内容；下方保留已选历史和编辑草稿。'}</p>

            {!loading && records.length ? <p className="clipboard-help">按保存后的阅读效果预览。内容块列表整体滚动，每块正文也可单独滚动。</p> : null}
            {pasteOpen ? <label className="clipboard-paste-entry clipboard-option-field"><span>在此粘贴内容，加入剪贴板记录</span><NativeTextArea className="clipboard-block-editor" rows={1} value="" placeholder="点击这里，然后按 ⌘V / Ctrl+V" aria-label="主动粘贴剪贴板内容" disabled={blocked} onChange={() => undefined} onPaste={(event) => { event.preventDefault(); if (!blocked) void props.onPaste(event.clipboardData) }} /></label> : null}
            <div className="clipboard-block-list" id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${session.activeTab}`} tabIndex={0} aria-label="所选内容块列表，整体滚动">
              {loading ? <NativeEmptyState className="clipboard-empty" role="status" icon={<NativeAssetIcon asset={fileGlyph} size={24} />} title="正在读取剪贴板记录…" /> : selectedRecords.length ? selectedRecords.map((record, index) => <ClipboardContentBlock key={record.id} record={record} draft={drafts[record.id]} index={index} tab={session.activeTab} previewConfig={previewConfig} schema={schema} busy={blocked} onDraftChange={props.onDraftChange} onRemove={props.onRemove} />) : <NativeEmptyState className="clipboard-empty" icon={<NativeAssetIcon asset={fileGlyph} size={24} />} title={records.length ? '请选择要保存的剪贴板内容，或读取当前剪贴板。' : '暂无剪贴板记录'} description={records.length ? '本次暂无可加入的识别内容；下方保留已选历史和编辑草稿。' : '读取当前剪贴板，或主动粘贴一段内容。'} action={<NativeButton className="native-action-button" aria-label="在空结果中读取当前剪贴板" disabled={blocked || reading} onClick={props.onReadCurrent}>读取当前剪贴板</NativeButton>} />}
              {selectedRecords.length && session.activeTab !== 'preview' ? <p className="clipboard-notice">{session.activeTab === 'original' ? '保留复制时的原文，编辑正文不会改动原文。' : '各块标题和正文分别编辑，可切回“保存效果”检查。'}</p> : null}
            </div>
          </div>
          <aside className={`clipboard-save-options${collectorOpen ? ' clipboard-helper-active' : ''}`} aria-label="保存选项">
            <div className="clipboard-library-heading"><strong>保存到素材库</strong><NativeButton className="native-action-button quiet" disabled={blocked} aria-expanded={newGroupOpen} onClick={() => setNewGroupOpen((open) => !open)}>新建素材库</NativeButton></div>
            <label className="clipboard-option-field"><span>筛选素材库</span><NativeSearchField value={libraryQuery} aria-label="筛选素材库" placeholder="输入素材库名称筛选" maxLength={200} disabled={blocked} onValueChange={setLibraryQuery} /></label>
            {libraryFilter ? <p className="clipboard-help" role="status">{matchingGroups.length ? `匹配 ${matchingGroups.length} 个素材库` : '没有匹配的素材库，请调整或清除筛选。'}{keepSelectedGroup ? ' 当前保存位置保持不变。' : ''}</p> : null}
            <label className="clipboard-option-field"><span>保存到素材库</span>
              <NativeMenu value={session.targetGroupId ?? ''} aria-label="保存到素材库" aria-invalid={session.targetGroupId !== null && !selectedGroup} disabled={blocked} onChange={(event) => props.onTargetGroupChange(event.target.value ? Number(event.target.value) : null)}>
                <option value="">请选择素材库</option>
                {session.targetGroupId !== null && !selectedGroup ? <option value={session.targetGroupId}>目标素材库已不可用</option> : null}
                {keepSelectedGroup ? <option value={selectedGroup.id}>{selectedGroup.name}（当前选择）</option> : null}
                {matchingGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </NativeMenu></label>
            <NativeButton className="native-action-button quiet" aria-pressed={preferences.lockedGroupId !== null} aria-label={preferences.lockedGroupId !== null ? '解除素材库锁定' : '锁定此素材库，下次打开继续使用'} disabled={blocked || !selectedGroup} title={preferences.lockedGroupId !== null ? '解除素材库锁定' : '锁定此素材库，下次打开继续使用'} onClick={props.onToggleLock}>{preferences.lockedGroupId !== null ? '解除素材库锁定' : '锁定此素材库'}</NativeButton>
            <p className="clipboard-help">{preferences.lockedGroupId !== null ? '已锁定，下次打开继续使用。切换素材库会同时更改锁定目标。' : '未锁定时，默认使用最近成功保存过的素材库。'}</p>
            {!loading && !selectedGroup ? <p className="clipboard-warning">{session.targetGroupId === null ? '请先选择素材库。' : '目标素材库不可用，请重新选择。内容仍保留。'}</p> : null}

            <label className="clipboard-common-tags clipboard-option-field"><span>统一添加标签（可选）</span><NativeTextField value={tagsInput} placeholder="多个标签用逗号分隔" aria-label="统一添加标签" disabled={blocked} onFocus={() => { tagsFocused.current = true }} onBlur={() => { tagsFocused.current = false; setTagsInput(session.commonTags.join(', ')) }} onChange={(event) => { setTagsInput(event.target.value); props.onCommonTagsChange(event.target.value) }} /></label>
            {newGroupOpen ? <form className="clipboard-new-library clipboard-option-field" onSubmit={(event) => { event.preventDefault(); void createGroup() }}><label className="clipboard-option-field"><span>素材库名称</span><NativeTextField value={newGroupName} placeholder="素材库名称" aria-label="新素材库名称" disabled={blocked || creatingGroup} onChange={(event) => setNewGroupName(event.target.value)} /></label><div className="clipboard-button-row"><NativeButton type="submit" className="native-action-button" busy={creatingGroup} disabled={blocked || creatingGroup || !newGroupName.trim()}>创建并选择</NativeButton></div></form> : null}
            {!newGroupOpen ? <p className="clipboard-help">素材库与统一标签应用于全部所选内容。每块保存为一条素材，标题、正文与素材字段分别编辑。标签最多 {CLIPBOARD_TAG_LIMITS.count} 个，每个保留前 {CLIPBOARD_TAG_LIMITS.length} 字。</p> : null}

            <details className="clipboard-preferences" onToggle={(event) => setSettingsOpen(event.currentTarget.open)}>
              <summary>剪贴板设置</summary>
              <NativeCheckbox label="自动检查新复制内容" checked={preferences.captureEnabled} disabled={blocked} onChange={(event) => props.onPreferencesChange({ captureEnabled: event.target.checked })} />
              {props.autoCaptureStatus ? <p className="clipboard-help" role="status" aria-label="本浏览器自动识别状态">{props.autoCaptureStatus}</p> : null}
              <p className="clipboard-help">仅浏览器支持且已授权时，在前台检查新复制内容。只提示铃铛，不主动弹窗，也可手动读取或粘贴。</p>
              <label className="clipboard-option-field"><span>历史保留条数</span><NativeTextField type="number" min={CLIPBOARD_PREFERENCE_LIMITS.maxRecords.min} max={CLIPBOARD_PREFERENCE_LIMITS.maxRecords.max} step={1} value={preferences.maxRecords} disabled={blocked} onChange={(event) => { const value = clipboardPreferenceNumber(event.target.value, CLIPBOARD_PREFERENCE_LIMITS.maxRecords); if (value !== undefined) props.onPreferencesChange({ maxRecords: value }) }} /></label>
              <label className="clipboard-option-field"><span>历史保留天数</span><NativeTextField type="number" min={CLIPBOARD_PREFERENCE_LIMITS.retentionDays.min} max={CLIPBOARD_PREFERENCE_LIMITS.retentionDays.max} step={1} value={preferences.retentionDays} disabled={blocked} onChange={(event) => { const value = clipboardPreferenceNumber(event.target.value, CLIPBOARD_PREFERENCE_LIMITS.retentionDays); if (value !== undefined) props.onPreferencesChange({ retentionDays: value }) }} /></label>
              <label className="clipboard-option-field"><span>历史容量（MB）</span><NativeTextField type="number" min={CLIPBOARD_PREFERENCE_LIMITS.maxBytes.min / MIB_BYTES} max={CLIPBOARD_PREFERENCE_LIMITS.maxBytes.max / MIB_BYTES} step="any" value={preferences.maxBytes / MIB_BYTES} disabled={blocked} onChange={(event) => { const value = clipboardPreferenceNumber(event.target.value, CLIPBOARD_PREFERENCE_LIMITS.maxBytes, MIB_BYTES); if (value !== undefined) props.onPreferencesChange({ maxBytes: value }) }} /></label>
              <p className="clipboard-help">编辑中的内容保留为草稿；历史按保留策略清理。超出输入范围会调整到边界，实际保留上限受当前工作区配置约束。</p>
            </details>
            <details className="clipboard-preferences clipboard-collector-options" onToggle={(event) => { setCollectorOpen(event.currentTarget.open); if (!event.currentTarget.open) setCollectorView('empty') }}><summary>Mac 采集助手（可选）</summary>{collectorOpen ? <Suspense fallback={<p className="clipboard-help">正在打开助手管理…</p>}><ClipboardCollectorPanel onViewChange={setCollectorView} /></Suspense> : null}</details>
            <NativeButton className="native-action-button quiet" onClick={props.onExportDrafts}>下载剪贴板草稿</NativeButton>

          </aside>
        </div>
      </NativeDialog>
    </DialogPortal>
  )
}