import { Copy, Database, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { writeCodeBlockClipboardText } from '../codeBlockUtils'
import { liveRegionRole, shouldAutoDismissNotice } from './a11yStatus'
import { requestDiagnostic } from './requestDiagnostics'
import { useAnchoredOverlay } from './useAnchoredOverlay'
import { DialogPortal, NativeButton } from '../ui/native'

type SystemStatusNoticeProps = {
  autoDismissMs?: number
  notice: string
  onClose: () => void
  statusMessage: string
  statusOk: boolean
}

export function TechnicalNoticeContent({ message }: { message: string }) {
  const diagnostic = requestDiagnostic(message)
  const [copied, setCopied] = useState(false)

  async function copyRequestId() {
    if (!diagnostic.requestId) return
    try {
      await writeCodeBlockClipboardText(diagnostic.requestId)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="technical-notice-content">
      <span>{diagnostic.message}</span>
      {diagnostic.requestId ? (
        <details className="technical-notice-details">
          <summary>技术详情</summary>
          <div>
            <code>请求 ID：{diagnostic.requestId}</code>
            <NativeButton className="native-action-button compact" type="button" onClick={copyRequestId}>
              <Copy size={14} />
              <span>{copied ? '已复制' : '复制请求 ID'}</span>
            </NativeButton>
          </div>
        </details>
      ) : null}
    </div>
  )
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
      {statusOk ? (
        <span className="visually-hidden" role="status" aria-live="polite">{statusMessage}</span>
      ) : (
        <div
          className="status status-bad"
          role={liveRegionRole(statusMessage)}
          aria-live="polite"
          aria-hidden={notice ? true : undefined}
        >
          <Database size={15} />
          <span>{statusMessage}</span>
        </div>
      )}
      {notice && overlayStyle ? (
        <DialogPortal>
          <div
            className="notice system-status-notice"
            role={noticeRole}
            aria-live="polite"
            style={overlayStyle}
          >
            <TechnicalNoticeContent key={notice} message={notice} />
            <NativeButton className="native-icon-action quiet" title="关闭" onClick={onClose}>
              <X size={16} />
            </NativeButton>
          </div>
        </DialogPortal>
      ) : null}
    </div>
  )
}
