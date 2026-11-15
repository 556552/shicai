import { Copy, Database } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { writeCodeBlockClipboardText } from '../codeBlockUtils'
import { liveRegionRole, shouldAutoDismissNotice, type NoticeTone } from './a11yStatus'
import { requestDiagnostic } from './requestDiagnostics'
import { DialogPortal, NativeButton, NativeToast } from '../ui/native'
import { scrollableKeyDown } from '../ui/scrollableKeyboard'

type SystemStatusNoticeProps = {
  autoDismissMs?: number
  notice: string
  noticeTone?: NoticeTone
  noticeId?: number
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
    <div className="technical-notice-content" tabIndex={0} onKeyDown={scrollableKeyDown}>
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
  noticeTone,
  noticeId,
  onClose,
  statusMessage,
  statusOk,
}: SystemStatusNoticeProps) {
  const onCloseRef = useRef(onClose)
  const noticeRole = liveRegionRole(notice, noticeTone)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!shouldAutoDismissNotice(notice, noticeTone) || !Number.isFinite(autoDismissMs) || autoDismissMs <= 0) return
    const timer = window.setTimeout(() => onCloseRef.current(), autoDismissMs)
    return () => window.clearTimeout(timer)
  }, [autoDismissMs, notice, noticeTone, noticeId])

  return (
    <div className="system-status-slot">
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
      {notice ? (
        <DialogPortal>
          <div className="native-toast-host">
            <NativeToast
              key={noticeId}
              className="notice system-status-notice"
              onClose={onClose}
              tone={noticeRole === 'alert' ? 'alert' : 'status'}
            >
              <TechnicalNoticeContent key={notice} message={notice} />
            </NativeToast>
          </div>
        </DialogPortal>
      ) : null}
    </div>
  )
}
