export type TimerStatus = 'running' | 'paused' | 'completed' | 'cancelled'
export type TimerMode = 'countdown' | 'countup' | 'open_ended'

export type TimerSession = {
  accumulatedMs: number
  clientSessionId: string
  contextLabel: string
  contextModule: string
  createdAtMs: number
  endedAtMs: number | null
  id: number
  mode: TimerMode
  name: string
  note: string
  pausedSinceMs: number | null
  revision: number
  runningSinceMs: number | null
  startedAtMs: number
  status: TimerStatus
  targetDurationMs: number | null
  updatedAtMs: number
}

export type TimerState = {
  activeSession: TimerSession | null
  preferences: { notificationsEnabled: boolean }
  recentRecords: TimerSession[]
  serverNowMs: number
}

export type TimerRecordPage = {
  hasMore: boolean
  items: TimerSession[]
  limit: number
  offset: number
  total: number
}
