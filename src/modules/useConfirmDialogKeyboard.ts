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
      if (busy || event.isComposing || event.repeat) return
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        void confirm()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [active, busy, cancel, confirm])
}
