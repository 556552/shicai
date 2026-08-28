import type { TimerMode, TimerSession } from './timerTypes'

export function timerMode(session: { mode?: TimerMode; targetDurationMs: number | null }): TimerMode {
  if (session.mode === 'countdown' || session.mode === 'countup' || session.mode === 'open_ended') return session.mode
  // 兼容升级前写入本地缓存、尚未携带 mode 的计时快照。
  return session.targetDurationMs === null ? 'open_ended' : 'countup'
}

export function timerElapsedMs(session: TimerSession | null, canonicalNowMs: number) {
  if (!session) return 0
  return Math.max(0, session.accumulatedMs)
    + (session.status === 'running' && session.runningSinceMs !== null
      ? Math.max(0, canonicalNowMs - session.runningSinceMs)
      : 0)
}

export function formatTimerDuration(value: number) {
  const seconds = Math.max(0, Math.floor(value / 1_000))
  const hours = Math.floor(seconds / 3_600)
  const minutes = Math.floor(seconds % 3_600 / 60)
  const remainder = seconds % 60
  return `${hours > 0 ? `${hours}:` : ''}${`${minutes}`.padStart(2, '0')}:${`${remainder}`.padStart(2, '0')}`
}

export function timerClockText(session: TimerSession | null, elapsedMs: number) {
  if (!session || timerMode(session) !== 'countdown' || session.targetDurationMs === null) {
    return formatTimerDuration(elapsedMs)
  }
  const remainingMs = session.targetDurationMs - elapsedMs
  return remainingMs >= 0 ? formatTimerDuration(remainingMs) : `+${formatTimerDuration(-remainingMs)}`
}

export function timerModeLabel(mode: TimerMode) {
  if (mode === 'countdown') return '倒计时'
  if (mode === 'countup') return '正向计时'
  return '无限计时'
}

export const TIMER_LOAD_RETRY_LIMIT = 5
export const TIMER_LOAD_RETRY_BASE_MS = 800

export function timerLoadRetryDelayMs(attempt: number) {
  const step = Math.max(1, Math.trunc(Number(attempt) || 1))
  return Math.min(20_000, TIMER_LOAD_RETRY_BASE_MS * (2 ** (step - 1)))
}
