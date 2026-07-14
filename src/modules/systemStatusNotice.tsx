import { Database, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { liveRegionRole, shouldAutoDismissNotice } from './a11yStatus'
import { useAnchoredOverlay } from './useAnchoredOverlay'
import { DialogPortal, NativeButton } from '../ui/native'

type SystemStatusNoticeProps = {
  autoDismissMs?: number
  notice: string
  onClose: () => void
  statusMessage: string
  statusOk: boolean
}

export function SystemStatusNotice({
  autoDismissMs = 3000,
  notice,
  onClose,
  statusMessage,
  statusOk,
}: SystemStatusNoticeProps) {
  const { anchorRef, overlayStyle } = useAnchoredOverlay()
  const onCloseRef = useRef(onClose)
  const noticeRole = liveRegionRole(notice)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!shouldAutoDismissNotice(notice) || !Number.isFinite(autoDismissMs) || autoDismissMs <= 0) return
    const timer = window.setTimeout(() => onCloseRef.current(), autoDismissMs)
    return () => window.clearTimeout(timer)
  }, [autoDismissMs, notice])

  return (
    <div className="system-status-slot" ref={anchorRef}>
      <div
        className={statusOk ? 'status status-ok' : 'status status-bad'}
        role={statusOk ? 'status' : liveRegionRole(statusMessage)}
        aria-live="polite"
        aria-hidden={notice ? true : undefined}
      >
        <Database size={15} />
        <span>{statusMessage}</span>
      </div>
      {notice && overlayStyle ? (
        <DialogPortal>
          <div
            className="notice system-status-notice"
            role={noticeRole}
            aria-live="polite"
            style={overlayStyle}
          >
            <span>{notice}</span>
            <NativeButton className="native-icon-action quiet" title="关闭" onClick={onClose}>
              <X size={16} />
            </NativeButton>
          </div>
        </DialogPortal>
      ) : null}
    </div>
  )
}
