import { Brain, Copy, Download, ListPlus, Lock, Maximize2, MoreHorizontal, Pencil, RefreshCw, Save, Share2, Shuffle, Unlock } from 'lucide-react'
import { useState } from 'react'
import { NativeButton, NativePopover, NativeTextArea, NativeTextField } from '../ui/native'
import type { ResultDraftRow } from './appStateHelpers'

type ResultActionsProps = {
  canPersist: boolean
  onCopy: () => void | Promise<void>
  onCreateLibrary: () => void | Promise<void>
  onEdit: () => void
  onExport: () => void | Promise<void>
  onFullscreen: () => void
  onManageMemory: () => void | Promise<void>
  onSave: () => void | Promise<void>
  onShare: () => void | Promise<void>
}

/** 次要结果管理按需展开，避免工具长期抢占阅读注意力。 */
export function ResultActions({ canPersist, onCopy, onCreateLibrary, onEdit, onExport, onFullscreen, onManageMemory, onSave, onShare }: ResultActionsProps) {
  const [open, setOpen] = useState(false)

  function run(action: () => void | Promise<void>) {
    setOpen(false)
    void action()
  }

  return (
    <div className="button-row result-actions">
      <NativeButton className="native-icon-action" data-testid="generation-fullscreen" title="全屏预览" onClick={onFullscreen}>
        <Maximize2 size={18} />
      </NativeButton>
      <NativeButton className="native-icon-action" title="复制" onClick={() => void onCopy()}>
        <Copy size={18} />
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
            <NativeButton className="native-icon-action" type="button" title="更多结果操作" aria-label="更多结果操作" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              <MoreHorizontal size={18} />
            </NativeButton>
          )}
        >
          <div className="result-actions-menu">
            <NativeButton type="button" onClick={() => run(onEdit)}><Pencil size={16} /><span>编辑结果</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onShare)}><Share2 size={16} /><span>分享</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onExport)}><Download size={16} /><span>导出</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onSave)} disabled={!canPersist}><Save size={16} /><span>保存结果集</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onCreateLibrary)} disabled={!canPersist}><ListPlus size={16} /><span>创建素材库</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onManageMemory)} disabled={!canPersist}><Brain size={16} /><span>加入学习与复习</span></NativeButton>
          </div>
        </NativePopover>
      </span>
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
  return (
    <>
      {editMode ? (
        <NativeTextArea
          className="result-text-editor"
          value={resultText}
          onChange={
            (event) => onResultTextChange(event.target.value)}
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
          {rows.map((row, index) => (
            <div className={row.locked ? 'result-draft-row locked' : 'result-draft-row'} key={row.key}>
              <NativeButton className="native-icon-action" type="button" title={row.locked ? '解锁' : '锁定'} onClick={
                () => onToggleRowLock(index)}>
                {row.locked ? <Lock size={16} /> : <Unlock size={16} />}
              </NativeButton>
              <span>{index + 1}</span>
              <NativeTextField
                value={row.value}
                onChange={
                  (event) => onEditRowValue(index, event.target.value)}
              />
              <NativeButton className="native-icon-action" type="button" title="重抽这一条" onClick={
                () => void onRerollRow(index)} disabled={!statusOk || busy || row.locked}>
                <RefreshCw size={16} />
              </NativeButton>
            </div>
          ))}
        </div>
      ) : null}
    </>
  )
}
