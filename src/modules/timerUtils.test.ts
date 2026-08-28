import { describe, expect, it } from 'vitest'
import type { TimerSession } from './timerTypes'
import timerWidgetSource from './TimerWidget.tsx?raw'
import backendHooksSource from './backendHooks.ts?raw'
import { formatTimerDuration, timerClockText, timerElapsedMs, timerMode, timerLoadRetryDelayMs } from './timerUtils'

function session(overrides: Partial<TimerSession> = {}): TimerSession {
  return {
    accumulatedMs: 12_000,
    clientSessionId: 'timer-session:test',
    completionPolicy: 'manual',
    contextLabel: '工作',
    contextModule: 'materials',
    createdAtMs: 1_000,
    endedAtMs: null,
    id: 1,
    mode: 'open_ended',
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

  it('backs off timer reconnects instead of declaring the service dead after one timeout', () => {
    expect(timerLoadRetryDelayMs(1)).toBe(800)
    expect(timerLoadRetryDelayMs(2)).toBe(1_600)
    expect(timerLoadRetryDelayMs(5)).toBe(12_800)
    expect(timerLoadRetryDelayMs(8)).toBe(20_000)
    expect(backendHooksSource).toContain('18_000')
    expect(backendHooksSource).toContain('25_000')
    expect(timerWidgetSource).toContain('TIMER_LOAD_RETRY_LIMIT')
    expect(timerWidgetSource).toContain('重新连接')
    expect(timerWidgetSource).toContain('requestIdleCallback')
  })

  it('renders countdown, target count-up and open-ended clocks from one elapsed value', () => {
    expect(timerClockText(session({ mode: 'countdown', targetDurationMs: 60_000 }), 25_000)).toBe('00:35')
    expect(timerClockText(session({ mode: 'countdown', targetDurationMs: 60_000 }), 65_000)).toBe('+00:05')
    expect(timerClockText(session({ mode: 'countup', targetDurationMs: 60_000 }), 65_000)).toBe('01:05')
    expect(timerClockText(session({ mode: 'open_ended' }), 65_000)).toBe('01:05')
  })

  it('infers legacy cached modes without changing their former meaning', () => {
    expect(timerMode({ targetDurationMs: 60_000 })).toBe('countup')
    expect(timerMode({ targetDurationMs: null })).toBe('open_ended')
  })
})
