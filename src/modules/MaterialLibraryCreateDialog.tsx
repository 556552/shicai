import { type ReactNode, useId, useRef, useState } from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeTextField } from '../ui/native'

export type MaterialLibraryCreateDialogProps = {
  title?: string
  name: string
  onNameChange: (name: string) => void
  onCreate: (name: string) => Promise<boolean>
  onClose: () => void
  busy?: boolean
  disabled?: boolean
  nameReadOnly?: boolean
  submitLabel?: string
  description?: ReactNode
  nameHint?: ReactNode
  beforeName?: (disabled: boolean) => ReactNode
  children?: (disabled: boolean) => ReactNode
}

/** 各入口只提供创建后的业务操作，桌面与手机共用表单、关闭保护和失败重试。 */
export function MaterialLibraryCreateDialog({
  title = '创建素材库', name, onNameChange, onCreate, onClose, busy = false, disabled = false, nameReadOnly = false,
  submitLabel = '创建并打开', description, nameHint = '名称可以稍后修改', beforeName, children,
}: MaterialLibraryCreateDialogProps) {
  const nameHelpId = useId()
  const submitting = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = busy || saving
  const fieldsDisabled = pending || disabled

  async function create() {
    const trimmedName = name.trim()
    if (!trimmedName || fieldsDisabled || submitting.current) return
    // 同步锁覆盖父级 busy 回传前的连续点击和 Enter，失败保留调用方的草稿。
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      if (await onCreate(trimmedName)) onClose()
      else setError('创建未完成，请检查提示后重试，已填写的内容会保留。')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '创建未完成，请重试。')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return <DialogPortal><NativeDialog
    className="material-library-create-dialog workspace-form-dialog"
    overlayClassName="workspace-form-dialog-overlay"
    label={title}
    title={title}
    aria-describedby={description ? `${nameHelpId}-description` : undefined}
    aria-busy={pending}
    data-dialog-busy={pending}
    onClose={onClose}
    footer={(requestClose) => <>
      <NativeButton variant="primary" onClick={create} busy={pending} disabled={!name.trim() || fieldsDisabled}>{submitLabel}</NativeButton>
      <NativeButton onClick={requestClose} disabled={pending}>取消</NativeButton>
    </>}
  >
    <div className="dialog-form-fields">
      {beforeName?.(fieldsDisabled)}
      <label className="workspace-field-with-hint">
        <span>素材库名称</span>
        <NativeTextField
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          onKeyDown={(event) => {
            // Safari 确认中文候选可能仅有 229，不能触发创建。
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat) return
            if (event.key === 'Enter') { event.preventDefault(); void create() }
          }}
          aria-label="新素材库名称"
          aria-describedby={nameHint ? nameHelpId : undefined}
          placeholder="新素材库"
          maxLength={80}
          disabled={fieldsDisabled}
          readOnly={nameReadOnly}
          autoFocus
        />
        {nameHint ? <small className="helper-text" id={nameHelpId}>{nameHint}</small> : null}
      </label>
      {/* 路径或说明可任意增长，随表单滚动，不占用固定标题栏。 */}
      {description ? <div id={`${nameHelpId}-description`} className="helper-text" style={{ overflowWrap: 'anywhere' }}>{description}</div> : null}
      {children?.(fieldsDisabled)}
      {error ? <p className="helper-text" role="alert">{error}</p> : null}
    </div>
  </NativeDialog></DialogPortal>
}