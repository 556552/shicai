import { useEffect } from 'react'
import { useStableEvent } from './useAppEnvironment'

export type ConfirmDialogKeyboardOptions = {
  active: boolean
  busy: boolean
  onCancel: () => void
  onConfirm: () => void | Promise<unknown>
}

/** 中文注释：确认弹层统一响应 Enter / Escape，输入法组合期和重复按键不触发操作。 */
export function useConfirmDialogKeyboard({
  active,
  busy,
  onCancel,
  onConfirm,
}: ConfirmDialogKeyboardOptions) {
  const cancel = useStableEvent(onCancel)
  const confirm = useStableEvent(onConfirm)

  useEffect(() => {
    if (!active) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (busy || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat) return
      const target = event.target instanceof Element ? event.target : null
      const dialog = target?.closest('[role="dialog"]')
      // 仅处理当前确认层；嵌套弹窗、已隔离的宿主和退场期间不执行后台操作。
      if (!dialog?.hasAttribute('data-confirm-dialog') || dialog.closest('[inert]') || dialog.classList.contains('closing')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
      if (event.key === 'Enter') {
        // 取消、确认及输入控件保留原生 Enter 行为，避免把取消变成删除或重复提交。
        if (target?.closest('button, a[href], input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
        event.preventDefault()
        void confirm()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [active, busy, cancel, confirm])
}
