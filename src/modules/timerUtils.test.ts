import { describe, expect, it } from 'vitest'
import type { TimerSession } from './timerTypes'
import { formatTimerDuration, timerElapsedMs } from './timerUtils'

function session(overrides: Partial<TimerSession> = {}): TimerSession {
  return {
    accumulatedMs: 12_000,
    clientSessionId: 'timer-session:test',
    contextLabel: '工作',
    contextModule: 'materials',
    createdAtMs: 1_000,
    endedAtMs: null,
    id: 1,
    name: '整理素材',
    note: '',
    pausedSinceMs: null,
    revision: 1,
    runningSinceMs: 20_000,
    startedAtMs: 1_000,
    status: 'running',
    targetDurationMs: null,
    updatedAtMs: 20_000,
    ...overrides,
  }
}

describe('timer utilities', () => {
  it('derives running time without writing on every tick', () => {
    expect(timerElapsedMs(session(), 25_500)).toBe(17_500)
    expect(timerElapsedMs(session({ status: 'paused', runningSinceMs: null }), 99_000)).toBe(12_000)
  })

  it('guards clock rollback and formats long sessions', () => {
    expect(timerElapsedMs(session(), 10_000)).toBe(12_000)
    expect(formatTimerDuration(3_661_999)).toBe('1:01:01')
    expect(formatTimerDuration(0)).toBe('00:00')
  })
})
