import { describe, expect, it } from 'vitest'
import type { ServerInvalidation } from '../serverEvents'
import refreshSource from './useAppResourceRefresh.ts?raw'
import {
  createVisibleFallbackCoordinator,
  isAppResourceRefreshCurrent,
  mergeAppResourceRefreshEvent,
  type AppResourceRefreshEntry,
} from './useAppResourceRefresh'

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
