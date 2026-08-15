export type TimerStatus = 'running' | 'paused' | 'completed' | 'cancelled'
export type TimerMode = 'countdown' | 'countup' | 'open_ended'
export type TimerCompletionPolicy = 'manual' | 'auto_finish'
export type TimerModeFilter = 'all' | TimerMode
export type TimerPreferences = {
  hapticsEnabled: boolean
  notificationsEnabled: boolean
  soundEnabled: boolean
}

export type TimerSession = {
  accumulatedMs: number
  clientSessionId: string
  completionPolicy: TimerCompletionPolicy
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
  preferences: TimerPreferences
  recentRecords: TimerSession[]
  serverNowMs: number
}

export type TimerRecordPage = {
  hasMore: boolean
  items: TimerSession[]
  limit: number
  offset: number
  summary: {
    cancelledCount: number
    completedCount: number
    countdownCount: number
    countupCount: number
    openEndedCount: number
    totalDurationMs: number
  }
  total: number
}
