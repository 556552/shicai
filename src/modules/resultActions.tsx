import { Check, Copy, Lock, Maximize2, MoreHorizontal, RefreshCw, Search, Shuffle, Unlock } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeMenu, NativeTextArea, NativeTextField } from '../ui/native'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import closeAsset from '../assets/generator/close.svg'
import chevronAsset from '../assets/generator/chevron-right.svg'
import '../styles/apple-generator-actions.css'
import type { ResultSaveFailure, ResultSaveOptions } from './useResultWorkflowActions'
import type { ResultDraftRow } from './appStateHelpers'
import { VirtualFixedList } from './VirtualFixedList'

type ResultExportAction = () => boolean | void | Promise<boolean | void>

type ResultActionsProps = {
  canPersist: boolean
  canEdit?: boolean
  resultCount: number
  /** 复制带排版的正文；标签按实际写出的格式回显。浏览器不支持富文本时会退回纯文本。 */
  copyRich?: { label: string; onCopy: () => void | Promise<void> } | null
  /** 除纯文本以外的导出格式。onExport 仍负责文本导出（桌面端走系统保存对话框）。 */
  exportAs?: { onHtml: ResultExportAction; onMarkdown: ResultExportAction; onPdf: ResultExportAction } | null
  /** 正文内查找。能力不可用时传 null，按钮整个不出现。 */
  find?: { active: boolean; onToggle: () => void } | null
  onCopy: () => boolean | Promise<boolean>
  onCreateLibrary: () => void | Promise<void>
  onEdit: () => void
  onExport: ResultExportAction
  onExportCsv?: ResultExportAction
  onFullscreen: () => void
  onManageMemory: () => void | Promise<void>
  onSave: (options?: ResultSaveOptions) => boolean | void | Promise<boolean | void>
  onShare: () => void | Promise<void>
}

/** 次要结果管理按需展开，避免工具长期抢占阅读注意力。 */
export function ResultActions({ canPersist, canEdit = true, resultCount, copyRich, exportAs, find, onCopy, onCreateLibrary, onEdit, onExport, onExportCsv, onFullscreen, onManageMemory, onSave, onShare }: ResultActionsProps) {
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [secondary, setSecondary] = useState(false)
  const [copied, setCopied] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState('text')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const [saveFailure, setSaveFailure] = useState<ResultSaveFailure | null>(null)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null)
  const copyResetTimerRef = useRef<number | null>(null)
  const copyAttemptRef = useRef(0)

  useEffect(() => () => {
    copyAttemptRef.current += 1
    if (copyResetTimerRef.current) window.clearTimeout(copyResetTimerRef.current)
  }, [])

  function run(action: () => void | Promise<void>) {
    // 菜单项即将卸载，弹窗需记录仍在 DOM 的入口以恢复焦点。
    moreTriggerRef.current?.focus({ preventScroll: true })
    setOpen(false)
    return action()
  }

  async function copyPlain() {
    const attempt = ++copyAttemptRef.current
    if (copyResetTimerRef.current) window.clearTimeout(copyResetTimerRef.current)
    setCopied(false)
    // 只回显最新一次实际复制成功；失败或晚到的旧请求不能沿用成功状态。
    if (!await onCopy() || attempt !== copyAttemptRef.current) return
    setCopied(true)
    setFeedback({ title: '已复制', message: `已复制本次生成的 ${resultCount} 条结果。` })
    copyResetTimerRef.current = window.setTimeout(() => setCopied(false), 1200)
  }

  function openExport() {
    moreTriggerRef.current?.focus({ preventScroll: true })
    setOpen(false)
    setExportOpen(true)
  }

  async function saveResult() {
    if (saving) return
    setSaving(true)
    let failure: ResultSaveFailure | null = null
    try {
      const saved = await onSave({ onFailure: (next) => { failure = next } })
      setSaveFailure(saved === false ? failure ?? { message: '保存未完成，请重试。', network: false } : null)
      if (saved === true) setFeedback({ title: '已保存', message: '更改已保存，可以继续操作。' })
    } catch (error) {
      setSaveFailure({ message: error instanceof Error ? error.message : '保存未完成，请重试。', network: false })
    } finally { setSaving(false) }
  }

  async function confirmExport() {
    if (!resultCount || exporting) return
    setExporting(true)
    setExportError('')
    try {
      const action: ResultExportAction | undefined = exportFormat === 'csv' ? onExportCsv : exportFormat === 'markdown' ? exportAs?.onMarkdown : exportFormat === 'html' ? exportAs?.onHtml : exportFormat === 'pdf' ? exportAs?.onPdf : onExport
      const exported = await Promise.resolve(action?.())
      if (exported === false) return
      setExportOpen(false)
      const formatLabel = exportFormat === 'csv' ? 'CSV' : exportFormat === 'markdown' ? 'Markdown' : exportFormat === 'html' ? 'HTML' : '纯文本'
      if (exportFormat !== 'pdf') setFeedback({ title: '导出完成', message: `已将 ${resultCount} 条结果导出为 ${formatLabel}。` })
    } catch (error) {
      setExportError(error instanceof Error ? error.message : '导出失败，请重试。')
    } finally { setExporting(false) }
  }

  return (
    <div className="button-row result-actions">
      {find ? (
        <NativeButton
          className={find.active ? 'native-icon-action active' : 'native-icon-action'}
          type="button"
          title="在结果中查找（⌘F）"
          aria-label="在结果中查找"
          aria-pressed={find.active}
          onClick={find.onToggle}
        >
          <Search size={18} />
        </NativeButton>
      ) : null}
      <NativeButton className="native-icon-action" data-testid="generation-fullscreen" title="全屏预览" onClick={onFullscreen}>
        <Maximize2 size={18} />
      </NativeButton>
      <NativeButton className="native-icon-action" title={copied ? '已复制' : '复制'} aria-label={copied ? '已复制' : '复制'} onClick={copyPlain}>
        {copied ? <Check size={18} /> : <Copy size={18} />}
      </NativeButton>
      <NativeButton ref={moreTriggerRef} data-result-actions-trigger className="native-icon-action" type="button" title="更多结果操作" aria-label="更多结果操作" aria-expanded={open} aria-haspopup="dialog" onClick={() => { setSecondary(false); setOpen(true) }}>
        <MoreHorizontal size={18} />
      </NativeButton>
      {open ? <DialogPortal><NativeDialog className="generator-core-dialog result-actions-dialog" label="结果操作" title={secondary ? '查看原文与诊断' : '结果操作'} closeIcon={<NativeAssetIcon asset={closeAsset} size={18} />} onClose={() => setOpen(false)}>
        <div className="result-actions-menu">
          {secondary ? <>
            <NativeButton onClick={() => setSecondary(false)}>返回结果操作</NativeButton>
            {copyRich ? <NativeButton onClick={() => run(copyRich.onCopy)}>{copyRich.label}</NativeButton> : null}
            <NativeButton disabled={!canEdit} onClick={() => run(onEdit)}>编辑结果</NativeButton>
            <NativeButton onClick={() => run(onFullscreen)}>查看原文与诊断</NativeButton>
            <NativeButton onClick={() => run(onShare)}>分享</NativeButton>
            <NativeButton onClick={() => run(saveResult)} disabled={!canPersist || saving}>保存结果集</NativeButton>
            <NativeButton onClick={() => run(onCreateLibrary)} disabled={!canPersist}>创建素材库</NativeButton>
          </> : <>
            <ResultOperationRow title="复制结果" description="复制当前展示的全部结果" onClick={() => { void copyPlain(); setOpen(false) }} />
            <ResultOperationRow title="导出结果" description={onExportCsv ? '选择TXT、CSV或其他可用格式' : '选择TXT、Markdown或其他可用格式'} onClick={openExport} />
            <ResultOperationRow title="展示方式与密度" description="卡片、清单、表格和原文" onClick={() => run(onFullscreen)} />
            <ResultOperationRow title="管理复习卡片" description="挑选条目，编辑正面与答案" disabled={!canPersist} onClick={() => run(onManageMemory)} />
            <ResultOperationRow title="查看原文与诊断" description="展示异常时可回到原始内容" onClick={() => setSecondary(true)} />
          </>}
        </div>
      </NativeDialog></DialogPortal> : null}
      {feedback ? <DialogPortal><NativeDialog className="result-action-feedback" label={feedback.title} onClose={() => setFeedback(null)}>
        <strong>{feedback.title}</strong>
        <p>{feedback.message}</p>
        <NativeButton variant="secondary" onClick={() => setFeedback(null)}>关闭</NativeButton>
      </NativeDialog></DialogPortal> : null}
      {saveFailure ? <DialogPortal><NativeDialog className="generator-core-dialog result-save-failure-dialog" label={saveFailure.network ? '连接已中断' : '保存未完成'} title={saveFailure.network ? '连接已中断' : '保存未完成'} closeIcon={<NativeAssetIcon asset={closeAsset} size={18} />} onClose={saving ? undefined : () => setSaveFailure(null)} aria-busy={saving}>
        <section className="result-save-failure-content">
          <strong>内容已保留，暂未同步</strong>
          <p>{saveFailure.network ? '你可以继续编辑；连接恢复后再重试保存。' : saveFailure.message}</p>
          <div className="button-row"><NativeButton variant="primary" busy={saving} onClick={saveResult}>重试</NativeButton><NativeButton disabled={saving} onClick={() => setSaveFailure(null)}>继续编辑</NativeButton></div>
        </section>
      </NativeDialog></DialogPortal> : null}
      {exportOpen ? <DialogPortal><NativeDialog className="generator-core-dialog result-export-dialog" label="导出" title="导出" closeIcon={<NativeAssetIcon asset={closeAsset} size={18} />} aria-busy={exporting} data-dialog-busy={exporting ? 'true' : undefined} onClose={exporting ? undefined : () => setExportOpen(false)}>
        <div className="dialog-form-fields">
          <label><span>导出格式</span><NativeMenu aria-label="导出格式" value={exportFormat} disabled={exporting} onChange={(event) => setExportFormat(event.target.value)}>
            <option value="text">纯文本</option>
            {onExportCsv ? <option value="csv">CSV</option> : null}
            {exportAs ? <><option value="markdown">Markdown</option><option value="html">HTML</option><option value="pdf">打印 / 存为 PDF</option></> : null}
          </NativeMenu><small aria-hidden="true"> </small></label>
          <label><span>导出范围</span><NativeTextField value={`当前结果 · ${resultCount}条`} readOnly /><small aria-hidden="true"> </small></label>
          {exportError ? <p role="alert">{exportError}</p> : null}
          <div className="button-row"><NativeButton variant="primary" busy={exporting} disabled={!resultCount} onClick={confirmExport}>导出文件</NativeButton><NativeButton onClick={() => setExportOpen(false)} disabled={exporting}>取消</NativeButton></div>
        </div>
      </NativeDialog></DialogPortal> : null}
    </div>
  )
}


/** 设计中的说明行复用按钮语义，鼠标、键盘与忙态均走同一事件边界。 */
function ResultOperationRow({ title, description, onClick, disabled }: { title: string; description: string; onClick: () => unknown; disabled?: boolean }) {
  return <NativeButton className="result-operation-row" aria-label={title} onClick={onClick} disabled={disabled}><span><strong>{title}</strong><NativeAssetIcon asset={chevronAsset} size={12} /></span><small>{description}</small></NativeButton>
}

type ResultDraftEditorProps = {
  busy: boolean
  /** 结果区是否处于编辑模式；关闭时整块不渲染。 */
  editMode: boolean
  resultText: string
  rows: ResultDraftRow[]
  statusOk: boolean
  onEditRowValue: (index: number, value: string) => void
  onRefillUnlocked: () => void
  onRerollRow: (index: number) => void | Promise<unknown>
  onResultTextChange: (nextText: string) => void
  onSetAllRowLocks: (locked: boolean) => void
  onToggleRowLock: (index: number) => void
}

/**
 * 中文注释：结果编辑模式下的文本编辑器与逐行锁定/重抽编辑器。
 * 自 App.tsx 纯结构抽离（棘轮下调），DOM、类名与交互保持不变；
 * 文本变更后的数量联动仍由 App 通过 onResultTextChange 维护。
 */
export function ResultDraftEditor({
  busy,
  editMode,
  resultText,
  rows,
  statusOk,
  onEditRowValue,
  onRefillUnlocked,
  onRerollRow,
  onResultTextChange,
  onSetAllRowLocks,
  onToggleRowLock,
}: ResultDraftEditorProps) {
  const [draftText, setDraftText] = useState(resultText)
  const committedTextRef = useRef(resultText)
  const draftTextRef = useRef(resultText)
  const commitTimerRef = useRef<number | null>(null)
  const composingRef = useRef(false)
  const commitText = (value: string) => {
    if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current)
    commitTimerRef.current = null
    if (value === committedTextRef.current) return
    committedTextRef.current = value
    onResultTextChange(value)
  }
  const updateDraftText = (value: string) => {
    draftTextRef.current = value
    setDraftText(value)
    if (composingRef.current) return
    if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current)
    // 结果长文本就地响应输入，短防抖后再同步 App，避免每键触发全树渲染与全文解析。
    commitTimerRef.current = window.setTimeout(() => commitText(value), 180)
  }

  useEffect(() => {
    if (resultText === committedTextRef.current) return
    committedTextRef.current = resultText
    draftTextRef.current = resultText
    const timer = window.setTimeout(() => setDraftText(resultText), 0)
    return () => window.clearTimeout(timer)
  }, [resultText])
  useEffect(() => () => {
    if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current)
  }, [])

  return (
    <>
      {editMode ? (
        <NativeTextArea
          className="result-text-editor"
          value={draftText}
          onBlur={() => commitText(draftTextRef.current)}
          onChange={(event) => updateDraftText(event.target.value)}
          onCompositionStart={() => {
            composingRef.current = true
            if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current)
          }}
          onCompositionEnd={(event) => {
            composingRef.current = false
            updateDraftText(event.currentTarget.value)
            commitText(event.currentTarget.value)
          }}
        />
      ) : null}
      {editMode && rows.length ? (
        <div className="result-row-editor">
          <div className="result-row-editor-actions">
            <NativeButton className="native-action-button" type="button" onClick={
              () => onSetAllRowLocks(true)}>
              <Lock size={16} />
              <span>全锁</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={
              () => onSetAllRowLocks(false)}>
              <Unlock size={16} />
              <span>全解</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={onRefillUnlocked} disabled={!statusOk || busy}>
              <Shuffle size={16} />
              <span>补抽</span>
            </NativeButton>
          </div>
          <VirtualFixedList
            items={rows}
            threshold={100}
            rowHeight={52}
            overscan={8}
            className="result-row-editor-list"
            renderRow={(row, index) => (
              <ResultDraftRowEditor
                key={row.key}
                busy={busy}
                index={index}
                row={row}
                statusOk={statusOk}
                onEdit={onEditRowValue}
                onReroll={onRerollRow}
                onToggleLock={onToggleRowLock}
              />
            )}
          />
        </div>
      ) : null}
    </>
  )
}

const ResultDraftRowEditor = memo(function ResultDraftRowEditor({
  busy,
  index,
  row,
  statusOk,
  onEdit,
  onReroll,
  onToggleLock,
}: {
  busy: boolean
  index: number
  row: ResultDraftRow
  statusOk: boolean
  onEdit: (index: number, value: string) => void
  onReroll: (index: number) => void | Promise<unknown>
  onToggleLock: (index: number) => void
}) {
  const [syncedValue, setSyncedValue] = useState(row.value)
  const [value, setValue] = useState(row.value)
  if (row.value !== syncedValue) {
    setSyncedValue(row.value)
    setValue(row.value)
  }
  const editRef = useRef({ index, onEdit, source: row.value, value })
  useEffect(() => {
    editRef.current.index = index
    editRef.current.onEdit = onEdit
    editRef.current.source = row.value
    editRef.current.value = value
  }, [index, onEdit, row.value, value])
  useEffect(() => () => {
    const pending = editRef.current
    if (pending.value !== pending.source) pending.onEdit(pending.index, pending.value)
  }, [])
  const commit = () => {
    const pending = editRef.current
    if (pending.value === pending.source) return
    pending.source = pending.value
    pending.onEdit(pending.index, pending.value)
  }
  return (
    <div className={row.locked ? 'result-draft-row locked' : 'result-draft-row'}>
      <NativeButton className="native-icon-action" type="button" title={row.locked ? '解锁' : '锁定'} onClick={() => onToggleLock(index)}>
        {row.locked ? <Lock size={16} /> : <Unlock size={16} />}
      </NativeButton>
      <span>{index + 1}</span>
      <NativeTextField
        value={value}
        onBlur={commit}
        onChange={(event) => {
          editRef.current.value = event.target.value
          setValue(event.target.value)
        }}
      />
      <NativeButton className="native-icon-action" type="button" title="重抽这一条" onClick={() => void onReroll(index)} disabled={!statusOk || busy || row.locked}>
        <RefreshCw size={16} />
      </NativeButton>
    </div>
  )
})