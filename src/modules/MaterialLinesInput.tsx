import { ListPlus } from 'lucide-react'
import type { ClipboardEvent, ReactNode, RefObject } from 'react'
import { BufferedTextArea, NativeButton, NativeCheckbox } from '../ui/native'
import { DeferredComponent } from '../ui/DeferredComponent'
import type { MaterialTextSaveResult } from './materialSaveResult'

const loadMaterialSeriesLauncher = (retry: boolean) => retry
  ? import('./MaterialSeriesLauncher?retry').then((module) => module.MaterialSeriesLauncher)
  : import('./MaterialSeriesLauncher').then((module) => module.MaterialSeriesLauncher)

type MaterialLinesInputProps = {
  value: string
  onValueChange: (value: string) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  autoDeduplicate: boolean
  onAutoDeduplicateChange: (value: boolean) => unknown
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => unknown
  disabled?: boolean
  busy?: boolean
  temporary?: boolean
  groupId?: number | null
  groupName?: string
  onSaveSeries?: (values: string[], groupId: number) => Promise<MaterialTextSaveResult>
  onUndoLastSave?: () => Promise<boolean>
  canUndo?: boolean
  children?: ReactNode
}

/** 按行输入、去重与序列入口共用界面，写库或临时添加由调用方决定。 */
export function MaterialLinesInput({ value, onValueChange, textareaRef, autoDeduplicate, onAutoDeduplicateChange, onPaste, disabled = false, busy = false, temporary = false, groupId, groupName, onSaveSeries, onUndoLastSave, canUndo = false, children }: MaterialLinesInputProps) {
  return <>
    <BufferedTextArea
      ref={textareaRef}
      value={value}
      onPaste={onPaste ? (event) => { void onPaste(event) } : undefined}
      onValueChange={onValueChange}
      aria-label="按行添加素材，每行一条"
      placeholder="每行输入一条素材"
      spellCheck={false}
      disabled={disabled || busy}
    />
    <div className="toolbar split">
      <div className="button-row">
        <NativeCheckbox
          rootClassName="native-toggle"
          label="自动去重"
          checked={autoDeduplicate}
          onChange={(event) => { void onAutoDeduplicateChange(event.target.checked) }}
        />
        <DeferredComponent
          load={loadMaterialSeriesLauncher} label="序列入口"
          fallback={<NativeButton className="native-action-button" leadingIcon={<ListPlus size={17} />} disabled>生成序列…</NativeButton>}
          componentProps={{ groupId, groupName, autoDeduplicate, busy: busy || disabled, temporary,
            draft: value, textareaRef, onFill: onValueChange, onSave: onSaveSeries, onUndo: onUndoLastSave, canUndo }}
        />
      </div>
      {children ? <div className="button-row">{children}</div> : null}
    </div>
  </>
}