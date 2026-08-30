import { useEffect, useState } from 'react'
import { overlayExitDurationMs } from './useDismissTransition'

export type OverlayPresence = { closing: boolean; open: boolean }

export function overlayPresenceForOpen(current: OverlayPresence, open: boolean): OverlayPresence {
  return current.open === open ? current : { open, closing: !open }
}

export function settleOverlayPresence(current: OverlayPresence): OverlayPresence {
  return current.open || !current.closing ? current : { ...current, closing: false }
}

/** 保留关闭中的节点直至退场结束；重新打开会同步取消旧的关闭状态。 */
export function useOverlayPresence(open: boolean) {
  const [presence, setPresence] = useState<OverlayPresence>({ open, closing: false })
  const current = overlayPresenceForOpen(presence, open)
  if (current !== presence) setPresence(current)

  useEffect(() => {
    if (!current.closing || open) return
    const timer = window.setTimeout(() => {
      setPresence(settleOverlayPresence)
    }, overlayExitDurationMs())
    return () => window.clearTimeout(timer)
  }, [current.closing, open])

  return {
    closing: current.closing,
    rendered: open || current.closing,
  }
}
