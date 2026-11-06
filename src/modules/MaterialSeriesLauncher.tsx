import { useEffect, useState, type RefObject } from 'react'
import { ListPlus } from 'lucide-react'
import { NativeButton } from '../ui/native'
import { DeferredComponent } from '../ui/DeferredComponent'
import type { MaterialTextSaveResult } from './materialSaveResult'
import { loadMaterialTextWriter } from './materialTextWriterLoader'
import { MAX_GENERATION_COUNT } from './appSupport'
import { TEMPORARY_TEXT_LIMIT } from './simpleGeneration'

// 生成器及整数格式化算法仅在打开时加载，避免占用工作台首屏预算。
const loadMaterialSeriesDialog = (retry: boolean) => retry
  ? import('./MaterialSeriesDialog?retry').then((module) => module.MaterialSeriesDialog)
  : import('./MaterialSeriesDialog').then((module) => module.MaterialSeriesDialog)

// 临时池按整次录入容量生成；普通素材库仍沿用既有分批保存上限。
const TEMPORARY_SERIES_LIMITS = { maxItems: MAX_GENERATION_COUNT, maxTextLength: TEMPORARY_TEXT_LIMIT, maxBytes: TEMPORARY_TEXT_LIMIT }

type MaterialSeriesLauncherProps = {
  groupId?: number | null
  groupName?: string
  autoDeduplicate: boolean
  busy: boolean
  canUndo?: boolean
  temporary?: boolean
  draft: string
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onFill: (value: string) => void
  onSave?: (values: string[], groupId: number) => Promise<MaterialTextSaveResult>
  onUndo?: () => Promise<boolean>
}

/** 素材录入入口独立承接弹窗状态，生成保存不会绕过现有写入控制器。 */
export function MaterialSeriesLauncher({ groupId = null, groupName = '', autoDeduplicate, busy, canUndo, temporary = false, draft, textareaRef, onFill, onSave, onUndo }: MaterialSeriesLauncherProps) {
  const [open, setOpen] = useState(false)
  // 录入界面打开后预热写入模块，随后断网也能把手工或生成内容存入离线队列。
  useEffect(() => { if (!temporary) void loadMaterialTextWriter().catch(() => undefined) }, [temporary])

  function fill(text: string, mode: 'append' | 'replace') {
    // 缓冲输入框可能尚未提交 React 状态，追加以用户眼前的真实文本为准。
    const current = textareaRef.current?.value ?? draft
    onFill(mode === 'replace' ? text : `${current}${current && !/[\r\n]$/.test(current) ? '\n' : ''}${text}`)
  }

  return <>
    <NativeButton className="native-action-button" leadingIcon={<ListPlus size={17} />} disabled={busy || !temporary && groupId === null} onClick={() => setOpen(true)}>生成序列…</NativeButton>
    {open && (temporary || groupId !== null) ? <DeferredComponent
      key={temporary ? 'temporary' : groupId} load={loadMaterialSeriesDialog} label="序列生成" onCancel={() => setOpen(false)}
      componentProps={{ targetGroupId: groupId ?? undefined, targetGroupName: groupName, autoDeduplicate, busy,
        onClose: () => setOpen(false), onFill: fill, onSave, onUndo, canUndo, fillOnly: temporary, limits: temporary ? TEMPORARY_SERIES_LIMITS : undefined }}
    /> : null}
  </>
}