import { describe, expect, it, vi } from 'vitest'
import type { ServerInvalidation } from '../serverEvents'
import refreshSource from './useAppResourceRefresh.ts?raw'
import {
  useAppResourceRefresh,
  createVisibleFallbackCoordinator,
  isAppResourceRefreshCurrent,
  mergeAppResourceRefreshEvent,
  type AppResourceRefreshEntry,
} from './useAppResourceRefresh'

const harness = vi.hoisted(() => ({
  emit: vi.fn<(event: ServerInvalidation) => void>(),
  dispose: () => {},
}))
vi.mock('react', () => ({
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect()
    if (cleanup) harness.dispose = cleanup
  },
}))
vi.mock('../serverEvents', () => ({
  createCheckpointFallback: (refresh: () => void) => refresh,
  subscribeServerChanges: (_names: string[], callback: (event: ServerInvalidation) => void) => {
    harness.emit.mockImplementation(callback)
    return () => {}
  },
}))

function invalidation(resources: ServerInvalidation['resources'], reason: ServerInvalidation['reason'] = 'event'): ServerInvalidation {
  return {
    command: 'test',
    eventId: 1,
    occurredAt: '2026-08-08T00:00:00.000Z',
    reason,
    resources,
  }
}

describe('application resource refresh coordination', () => {
  it('batches resources, merges group scopes and keeps the newest version', () => {
    const pending = new Map<string, AppResourceRefreshEntry>()
    const latestVersions = new Map<string, number>()

    expect(mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([
      { name: 'materials', scope: { groupIds: [2] }, version: 4 },
      { name: 'tags', version: 3 },
    ]))).toBe(true)
    mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([
      { name: 'materials', scope: { groupIds: [3, 2] }, version: 6 },
    ]))

    expect([...pending.values()]).toEqual([
      { groupIds: [2, 3], name: 'materials', version: 6 },
      { groupIds: null, name: 'tags', version: 3 },
    ])
    expect(isAppResourceRefreshCurrent(latestVersions, false, 'materials', 4)).toBe(false)
    expect(isAppResourceRefreshCurrent(latestVersions, false, 'materials', 6)).toBe(true)
    expect(isAppResourceRefreshCurrent(latestVersions, true, 'materials', 6)).toBe(false)
  })

  it('upgrades a scoped change to global and requests a full refresh after restart', () => {
    const pending = new Map<string, AppResourceRefreshEntry>()
    const latestVersions = new Map<string, number>()
    mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([
      { name: 'materials', scope: { groupIds: [2] }, version: 4 },
    ]))
    mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([
      { name: 'materials', version: 5 },
    ]))

    expect(pending.get('materials')?.groupIds).toBe(null)
    expect(mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([], 'restart'))).toBe(false)
    expect(mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([
      { name: '*', version: 9 },
    ]))).toBe(false)
  })

  it('carries superseded scopes and clicks forward and accepts a restarted instance', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout, clearTimeout, clearInterval })
    vi.stubGlobal('document', new EventTarget())
    const change = (version: number, id: number) => invalidation([
      { name: 'materials', version, scope: { groupIds: [id] } },
      { name: 'quote-usage', version, patch: { quoteClick: { id, clickCount: 1, lastClickedAt: null } } },
    ])
    const batches: AppResourceRefreshEntry[][] = []
    const current: boolean[] = []
    const full = vi.fn(() => Promise.resolve(true))
    try {
      useAppResourceRefresh({
        enabled: true, debounceMs: 1, fallbackMs: 0, onFullRefresh: full,
        onResourceRefresh: (resources, isCurrent) => {
          batches.push(resources)
          if (batches.length === 1) harness.emit(change(8, 2))
          if (batches.length === 3) harness.emit(invalidation([], 'restart'))
          current.push(isCurrent('materials', resources[0].version))
          return Promise.resolve()
        },
      })
      for (const event of [change(7, 1), change(9, 3), change(1, 4)]) {
        harness.emit(event)
        await vi.advanceTimersByTimeAsync(5)
      }
      expect(batches[1][0].groupIds).toEqual([1, 2])
      expect(batches[1][1].patches?.map((patch) => patch.quoteClick?.id)).toEqual([1, 2])
      expect(batches[3][0].groupIds).toEqual([4])
      expect(current).toEqual([false, true, false, true])
      expect(full).toHaveBeenCalledOnce()
    } finally {
      harness.dispose()
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })

  it('keeps entity patches while batching resource versions', () => {
    const pending = new Map<string, AppResourceRefreshEntry>()
    const latestVersions = new Map<string, number>()
    mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([{
      name: 'quote-usage',
      patch: { quoteClick: { id: 7, clickCount: 3, lastClickedAt: '2026-08-09 12:00:00' } },
      version: 2,
    }]))
    mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([{
      name: 'quote-usage',
      patch: { quoteClick: { id: 8, clickCount: 5, lastClickedAt: null } },
      version: 3,
    }]))

    expect(pending.get('quote-usage')?.patches).toHaveLength(2)
    expect(pending.get('quote-usage')?.version).toBe(3)
  })

  it.each([false, true])('keeps a full invalidation when mixed with patches (snapshot first: %s)', (snapshotFirst) => {
    const pending = new Map<string, AppResourceRefreshEntry>()
    const latestVersions = new Map<string, number>()
    const patch = invalidation([{
      name: 'quote-usage', version: snapshotFirst ? 8 : 7,
      patch: { quoteClick: { id: 7, clickCount: 3, lastClickedAt: null } },
    }])
    const snapshot = invalidation([
      { name: 'quote-usage', version: snapshotFirst ? 7 : 8 },
      { name: 'materials', version: 2, scope: { groupIds: [3] } },
    ], 'snapshot')
    for (const event of snapshotFirst ? [snapshot, patch] : [patch, snapshot]) {
      mergeAppResourceRefreshEvent(pending, latestVersions, event)
    }
    // 重连快照可能还包含其他语录的变化，不能被单条计数补丁缩窄。
    expect(pending.get('quote-usage')).toEqual({ name: 'quote-usage', version: 8, groupIds: null })
    expect(pending.get('materials')).toEqual({ name: 'materials', version: 2, groupIds: [3] })
    expect(latestVersions.get('quote-usage')).toBe(8)
    mergeAppResourceRefreshEvent(pending, latestVersions, invalidation([{
      name: 'quote-usage', version: 9,
      patch: { quoteClick: { id: 8, clickCount: 5, lastClickedAt: null } },
    }]))
    expect(pending.get('quote-usage')?.patches).toBeUndefined()
    expect(pending.get('quote-usage')?.version).toBe(9)
  })

  it('retains a failed full refresh and schedules a bounded retry', () => {
    expect(refreshSource).toContain('fullPending = true\n              break')
    expect(refreshSource).toContain('Math.max(1000, debounceMs)')
    expect(refreshSource).toContain('window.clearTimeout(retryTimer)')
  })

  it('does not run the full consistency fallback while the page is hidden', () => {
    let visible = true
    let refreshCount = 0
    const coordinator = createVisibleFallbackCoordinator(() => visible, () => { refreshCount += 1 })

    visible = false
    coordinator.onVisibilityChange()
    visible = true
    coordinator.onVisibilityChange()
    expect(refreshCount).toBe(0)

    coordinator.onTick()
    expect(refreshCount).toBe(1)
    visible = false
    coordinator.onTick()
    coordinator.onTick()
    expect(refreshCount).toBe(1)
    visible = true
    coordinator.onVisibilityChange()
    coordinator.onVisibilityChange()
    expect(refreshCount).toBe(2)

    expect(refreshSource).toContain('window.setInterval(fallbackCoordinator.onTick, fallbackMs)')
    expect(refreshSource).toContain("document.addEventListener('visibilitychange', fallbackCoordinator.onVisibilityChange)")
    expect(refreshSource).toContain("document.removeEventListener('visibilitychange', fallbackCoordinator.onVisibilityChange)")
    expect(refreshSource).not.toContain('window.setInterval(queueFullRefresh, fallbackMs)')
  })
})
