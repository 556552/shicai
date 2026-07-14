import { Database, X } from 'lucide-react'
import { liveRegionRole } from './a11yStatus'
import { useAnchoredOverlay } from './useAnchoredOverlay'
import { DialogPortal, NativeButton } from '../ui/native'

type SystemStatusNoticeProps = {
  notice: string
  onClose: () => void
  statusMessage: string
  statusOk: boolean
}

export function SystemStatusNotice({ notice, onClose, statusMessage, statusOk }: SystemStatusNoticeProps) {
  const { anchorRef, overlayStyle } = useAnchoredOverlay()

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
            role={liveRegionRole(notice)}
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
