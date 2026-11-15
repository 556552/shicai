import { useState } from 'react'
import { ConfirmDialog } from './dialogs'
import { useStableEvent } from './useAppEnvironment'

type UnsavedChangesGuardOptions = {
  blocked?: boolean
  description?: string
  isDirty: () => boolean
  onClose: () => void
}

/** 关闭时才检查草稿，避免长正文或附件在每次输入时被复制；成功保存直接使用原关闭动作。 */
export function useUnsavedChangesGuard({
  blocked = false,
  description = '尚未保存的修改会丢失。可以继续编辑，或放弃修改并关闭。',
  isDirty,
  onClose,
}: UnsavedChangesGuardOptions) {
  const [confirming, setConfirming] = useState(false)
  const requestClose = useStableEvent(() => {
    if (blocked || confirming) return
    if (isDirty()) setConfirming(true)
    else onClose()
  })
  const discard = useStableEvent(() => {
    if (blocked) return
    setConfirming(false)
    onClose()
  })
  const confirmation = confirming ? <ConfirmDialog
    eyebrow="放弃未保存的修改？"
    title="放弃未保存的修改？"
    description={description}
    cancelText="继续编辑"
    confirmText="放弃修改"
    danger
    busy={blocked}
    onCancel={() => setConfirming(false)}
    onConfirm={discard}
  /> : null
  return { requestClose, confirmation }
}