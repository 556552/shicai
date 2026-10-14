import { lazy, Suspense, useEffect, useState, type RefObject } from 'react'
import { ListPlus } from 'lucide-react'
import { NativeButton } from '../ui/native'
import type { MaterialTextSaveResult } from './materialSaveResult'

// 生成器及整数格式化算法仅在打开时加载，避免占用工作台首屏预算。
const MaterialSeriesDialog = lazy(() => import('./MaterialSeriesDialog').then((module) => ({ default: module.MaterialSeriesDialog })))

type MaterialSeriesLauncherProps = {
  groupId: number | null
  groupName: string
  autoDeduplicate: boolean
  busy: boolean
  canUndo: boolean
  draft: string
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onFill: (value: string) => void
  onSave: (values: string[], groupId: number) => Promise<MaterialTextSaveResult>
  onUndo: () => Promise<boolean>
}

/** 素材录入入口独立承接弹窗状态，生成保存不会绕过现有写入控制器。 */
export function MaterialSeriesLauncher({ groupId, groupName, autoDeduplicate, busy, canUndo, draft, textareaRef, onFill, onSave, onUndo }: MaterialSeriesLauncherProps) {
  const [open, setOpen] = useState(false)
  // 录入界面打开后预热写入模块，随后断网也能把手工或生成内容存入离线队列。
  useEffect(() => { void import('./materialTextWriter').catch(() => undefined) }, [])

  function fill(text: string, mode: 'append' | 'replace') {
    // 缓冲输入框可能尚未提交 React 状态，追加以用户眼前的真实文本为准。
    const current = textareaRef.current?.value ?? draft
    onFill(mode === 'replace' ? text : `${current}${current && !/[\r\n]$/.test(current) ? '\n' : ''}${text}`)
  }

  return <>
    <NativeButton className="native-action-button" leadingIcon={<ListPlus size={17} />} disabled={busy || groupId === null} onClick={() => setOpen(true)}>生成序列…</NativeButton>
    {open && groupId !== null ? <Suspense fallback={<span role="status">正在加载序列生成…</span>}>
      <MaterialSeriesDialog
        key={groupId}
        targetGroupId={groupId}
        targetGroupName={groupName}
        autoDeduplicate={autoDeduplicate}
        busy={busy}
        onClose={() => setOpen(false)}
        onFill={fill}
        onSave={onSave}
        onUndo={onUndo}
        canUndo={canUndo}
      />
    </Suspense> : null}
  </>
}