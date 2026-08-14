import { describe, expect, it } from 'vitest'
import type { ActionCounterState } from './actionCounterTypes'
import { mergeActionCounterState } from './actionCounterUtils'

function state(overrides: Partial<ActionCounterState> = {}): ActionCounterState {
  return {
    actionWords: ['点击'],
    animationEnabled: true,
    clickCount: 3,
    configRevision: 1,
    counterEpoch: 1,
    createdAtMs: 1,
    effectPreset: 'float',
    hapticEnabled: false,
    lastClickedAtMs: 10,
    note: '第一轮',
    scopeKey: 'topbar',
    scopeType: 'global',
    updatedAtMs: 10,
    ...overrides,
  }
}

describe('action counter reconciliation', () => {
  it('keeps monotonic counts and the latest independent configuration', () => {
    expect(mergeActionCounterState(state(), state({ clickCount: 8, configRevision: 0, note: '旧配置' })))
      .toMatchObject({ clickCount: 8, configRevision: 1, note: '第一轮' })
    expect(mergeActionCounterState(state(), state({ configRevision: 2, note: '新配置' })))
      .toMatchObject({ clickCount: 3, configRevision: 2, note: '新配置' })
  })

  it('accepts reset only through a newer counter epoch', () => {
    expect(mergeActionCounterState(state({ clickCount: 30 }), state({ clickCount: 0, counterEpoch: 2 })))
      .toMatchObject({ clickCount: 0, counterEpoch: 2 })
    expect(mergeActionCounterState(state({ clickCount: 0, counterEpoch: 2 }), state({ clickCount: 30, counterEpoch: 1 })))
      .toMatchObject({ clickCount: 0, counterEpoch: 2 })
  })
})
