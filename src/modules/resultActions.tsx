import { Brain, Check, Copy, Download, ListPlus, Lock, Maximize2, MoreHorizontal, Pencil, RefreshCw, Save, Search, Share2, Shuffle, Unlock } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeMenu, NativePopover, NativeTextArea, NativeTextField } from '../ui/native'
import type { ResultDraftRow } from './appStateHelpers'
import { VirtualFixedList } from './VirtualFixedList'

type ResultActionsProps = {
  canPersist: boolean
  resultCount: number
  /** 复制带排版的正文；标签按实际写出的格式回显。浏览器不支持富文本时会退回纯文本。 */
  copyRich?: { label: string; onCopy: () => void | Promise<void> } | null
  /** 除纯文本以外的导出格式。onExport 仍负责文本导出（桌面端走系统保存对话框）。 */
  exportAs?: { onHtml: () => void; onMarkdown: () => void; onPdf: () => void } | null
  /** 正文内查找。能力不可用时传 null，按钮整个不出现。 */
  find?: { active: boolean; onToggle: () => void } | null
  onCopy: () => boolean | Promise<boolean>
  onCreateLibrary: () => void | Promise<void>
  onEdit: () => void
  onExport: () => void | Promise<void>
  onFullscreen: () => void
  onManageMemory: () => void | Promise<void>
  onSave: () => void | Promise<void>
  onShare: () => void | Promise<void>
}

/** 次要结果管理按需展开，避免工具长期抢占阅读注意力。 */
export function ResultActions({ canPersist, resultCount, copyRich, exportAs, find, onCopy, onCreateLibrary, onEdit, onExport, onFullscreen, onManageMemory, onSave, onShare }: ResultActionsProps) {
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState('text')
  const [exporting, setExporting] = useState(false)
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
    void action()
  }

  async function copyPlain() {
    const attempt = ++copyAttemptRef.current
    if (copyResetTimerRef.current) window.clearTimeout(copyResetTimerRef.current)
    setCopied(false)
    // 只回显最新一次实际复制成功；失败或晚到的旧请求不能沿用成功状态。
    if (!await onCopy() || attempt !== copyAttemptRef.current) return
    setCopied(true)
    copyResetTimerRef.current = window.setTimeout(() => setCopied(false), 1200)
  }

  async function confirmExport() {
    if (!resultCount || exporting) return
    setExporting(true)
    try {
      const action = exportFormat === 'markdown' ? exportAs?.onMarkdown : exportFormat === 'html' ? exportAs?.onHtml : exportFormat === 'pdf' ? exportAs?.onPdf : onExport
      await Promise.resolve(action?.())
      setExportOpen(false)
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
      <span
        className="result-more-anchor"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
        }}
      >
        <NativePopover
          open={open}
          placement="bottom-end"
          aria-label="更多结果操作"
          anchor={(
            <NativeButton ref={moreTriggerRef} data-result-actions-trigger className="native-icon-action" type="button" title="更多结果操作" aria-label="更多结果操作" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              <MoreHorizontal size={18} />
            </NativeButton>
          )}
        >
          <div className="result-actions-menu">
            {copyRich ? (
              <NativeButton type="button" onClick={() => run(copyRich.onCopy)} title="连排版一起复制，粘到文档或邮件里保留标题、列表和表格">
                <Copy size={16} /><span>{copyRich.label}</span>
              </NativeButton>
            ) : null}
            <NativeButton type="button" onClick={() => run(onEdit)}><Pencil size={16} /><span>编辑结果</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onShare)}><Share2 size={16} /><span>分享</span></NativeButton>
            <NativeButton type="button" onClick={() => { moreTriggerRef.current?.focus({ preventScroll: true }); setOpen(false); setExportOpen(true) }}><Download size={16} /><span>导出</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onSave)} disabled={!canPersist}><Save size={16} /><span>保存结果集</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onCreateLibrary)} disabled={!canPersist}><ListPlus size={16} /><span>创建素材库</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onManageMemory)} disabled={!canPersist}><Brain size={16} /><span>加入学习与复习</span></NativeButton>
          </div>
        </NativePopover>
      </span>
      {exportOpen ? <DialogPortal><NativeDialog className="workspace-form-dialog result-export-dialog" overlayClassName="workspace-form-dialog-overlay" label="导出" title="导出" onClose={exporting ? undefined : () => setExportOpen(false)} footer={<>
        <NativeButton variant="primary" busy={exporting} disabled={!resultCount} onClick={confirmExport}>导出文件</NativeButton>
        <NativeButton onClick={() => setExportOpen(false)} disabled={exporting}>取消</NativeButton>
      </>}>
        <div className="dialog-form-fields">
          <label><span>导出格式</span><NativeMenu aria-label="导出格式" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}>
            <option value="text">纯文本</option>
            {exportAs ? <><option value="markdown">Markdown</option><option value="html">HTML</option><option value="pdf">打印 / 存为 PDF</option></> : null}
          </NativeMenu></label>
          <label><span>导出范围</span><NativeTextField value={`当前结果 · ${resultCount} 条`} readOnly /></label>
        </div>
      </NativeDialog></DialogPortal> : null}
    </div>
  )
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
                key={`${row.key}:${row.value}`}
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
  const [value, setValue] = useState(row.value)
  const editRef = useRef({ index, onEdit, source: row.value, value })
  useEffect(() => {
    editRef.current.index = index
    editRef.current.onEdit = onEdit
  }, [index, onEdit])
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