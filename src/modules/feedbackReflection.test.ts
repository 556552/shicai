import { describe, expect, it } from 'vitest'
import { feedbackLoops, type FeedbackEvent } from './feedbackSystem'

function reflectionEvent(
  id: string,
  phase: FeedbackEvent['phase'],
  value: string,
  createdAt: string,
  note?: string,
): FeedbackEvent {
  return {
    context: 'generation',
    createdAt,
    id,
    label: id,
    loopId: 'loop:reflection',
    note,
    phase,
    source: phase === 'outcome' ? 'system' : 'explicit',
    value,
  }
}

describe('feedback reflection archive', () => {
  it('keeps an optional note on the closed generation loop', () => {
    const events = [
      reflectionEvent('intent', 'intent', 'decide', '2026-07-30T08:00:00.000Z'),
      reflectionEvent('outcome', 'outcome', 'generated', '2026-07-30T08:01:00.000Z'),
      reflectionEvent('assessment', 'assessment', 'adopted', '2026-07-30T08:02:00.000Z'),
      reflectionEvent('reflection', 'reflection', 'partial', '2026-08-02T08:00:00.000Z', '范围有效，下次减少数量。'),
    ]

    const loop = feedbackLoops(events)[0]
    expect(loop.closedAt).toBe('2026-08-02T08:00:00.000Z')
    expect(loop.reflection?.note).toBe('范围有效，下次减少数量。')
  })
})
