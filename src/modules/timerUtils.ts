import type { TimerSession } from './timerTypes'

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
