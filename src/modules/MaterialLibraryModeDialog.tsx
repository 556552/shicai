import { BackendResponseError } from '../backend'
import { offlineQueueScope, OFFLINE_QUEUE_SCOPE_CHANGED_EVENT } from './offlineQueueScope'
import { useEffect, useId, useRef, useState } from 'react'
import { DialogPortal, NativeButton, NativeDialog } from '../ui/native'
import { randomId, type MaterialGroup } from './appSupport'
import { MaterialLibraryModeField } from './MaterialLibraryModeField'
import type { MaterialLibraryMode, MaterialLibraryModeChange } from './materialLibraryModes'

/** 模式调整只变更能力；服务端负责校验现有素材、子库和待提交任务，不自动搬移内容。 */
export function MaterialLibraryModeDialog({ group, onChange, onClose, initialMode, disabled }: {
  group: MaterialGroup; onChange: MaterialLibraryModeChange; onClose: () => void; initialMode?: MaterialLibraryMode; disabled?: boolean
}) {
  const descriptionId = useId()
  const [scope] = useState(offlineQueueScope)
  const [mode, setMode] = useState<MaterialLibraryMode>(initialMode ?? group.contentMode ?? 'direct')
  const [request, setRequest] = useState<{ id: string; mode: MaterialLibraryMode; expected: MaterialLibraryMode } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  useEffect(() => {
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onClose)
    return () => window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onClose)
  }, [onClose])
  async function save() {
    if (pending.current || disabled || scope !== offlineQueueScope()) return
    const current = request ?? { id: randomId(), mode, expected: group.contentMode ?? 'direct' }
    setRequest(current); pending.current = true; setBusy(true); setError('')
    try {
      if (await onChange(group.id, current.mode, current.expected, current.id)) onClose()
      else if (scope === offlineQueueScope()) setError('修改未完成，请重试确认原请求；已有素材和子库不会被自动搬移。')
    } catch (reason) {
      if (scope !== offlineQueueScope()) return
      // 明确拒绝才允许修改参数；断网或回执丢失继续使用原请求。
      if (reason instanceof BackendResponseError && [400, 403, 404, 409, 413, 422].includes(reason.status)) setRequest(null)
      setError(reason instanceof Error ? reason.message : '修改失败，请重试')
    }
    finally { pending.current = false; setBusy(false) }
  }
  return <DialogPortal><NativeDialog className="workspace-form-dialog" label="素材库形式" title="素材库形式" aria-describedby={descriptionId} onClose={onClose} data-dialog-busy={busy} footer={<>
    <NativeButton onClick={onClose} disabled={busy}>取消</NativeButton><NativeButton variant="primary" busy={busy} disabled={disabled || !request && mode === (group.contentMode ?? 'direct')} onClick={() => void save()}>{request ? '重试保存' : '保存形式'}</NativeButton>
  </>}><div className="dialog-form-fields">
    <MaterialLibraryModeField value={mode} onChange={setMode} disabled={disabled || busy || request !== null} />
    {/* 长名称随正文滚动，固定头尾为操作保留空间。 */}
    <p className="helper-text" id={descriptionId} style={{ overflowWrap: 'anywhere' }}>{group.name}</p>
    <p className="helper-text">启用更多能力会保留原有内容。关闭素材或子库能力前，需要先处理对应内容；系统不会自动删除或搬移。</p>
    {error ? <p role="alert">{error}</p> : null}
  </div></NativeDialog></DialogPortal>
}