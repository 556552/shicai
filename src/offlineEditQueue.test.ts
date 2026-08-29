import { describe, expect, it } from 'vitest'
import serviceWorkerSource from '../public/sw.js?raw'
import accessGateSource from './AccessGate.tsx?raw'
import {
  OfflineEditQueueCapacityError,
  isOfflineConflictError,
  isOfflineQueueableError,
  offlineConflictRevision,
  offlineEditQueueStats,
  type OfflineEditQueueEntry,
} from './modules/offlineEditQueue'
import {
  compactOfflineQueueRecord,
  isOfflineSnapshotCommand,
  offlineSnapshotKey,
  resetOfflineSnapshotScope,
} from './modules/offlineDatabase'

function queueEntry(
  overrides: Partial<OfflineEditQueueEntry> = {},
): OfflineEditQueueEntry {
  return {
    id: 'request-0001',
    compactKey: 'update_item:material:1',
    target: 'material',
    command: 'update_item',
    payload: { id: 1, value: '保留内容', enabled: true, weight: 1 },
    description: '素材编辑',
    entityKey: 'material:1',
    expectedRevision: 2,
    itemCount: 1,
    status: 'pending',
    createdAt: '2026-07-30T00:00:00.000Z',
    updatedAt: '2026-07-30T00:00:00.000Z',
    attemptCount: 0,
    lastAttemptAt: null,
    errorMessage: null,
    serverRevision: null,
    ...overrides,
  }
}

describe('offline edit queue', () => {
  it('counts pending, failed, and revision conflicts separately', () => {
    const stats = offlineEditQueueStats([
      queueEntry(),
      queueEntry({ id: 'request-0002', target: 'quote', status: 'failed' }),
      queueEntry({ id: 'request-0003', target: 'history', status: 'conflict' }),
    ])

    expect(stats).toEqual({
      total: 3,
      pending: 1,
      failed: 1,
      conflict: 1,
      material: 1,
      quote: 1,
      history: 1,
    })
  })

  it('recognizes structured revision conflicts and their server revision', () => {
    const error = {
      status: 409,
      code: 'REVISION_CONFLICT',
      details: { currentRevision: 8 },
    }
    expect(isOfflineConflictError(error)).toBe(true)
    expect(offlineConflictRevision(error)).toBe(8)
  })

  it('keeps network failures queueable without accepting arbitrary objects', () => {
    expect(isOfflineQueueableError('NetworkError')).toBe(true)
    expect(isOfflineQueueableError(Symbol('offline'))).toBe(false)
    expect(isOfflineQueueableError({ message: 'offline' })).toBe(false)
    expect(new OfflineEditQueueCapacityError(20).message).toContain('20')
  })

  it('keeps the original common ancestor while compacting repeated edits', () => {
    const first = queueEntry({
      ancestor: { revision: 2, value: '共同祖先' },
      payload: { id: 1, value: '第一次修改', enabled: true, weight: 1 },
    })
    const repeated = queueEntry({
      id: 'request-0002',
      createdAt: '2026-07-30T01:00:00.000Z',
      expectedRevision: 3,
      ancestor: { revision: 3, value: '本机乐观值' },
      payload: { id: 1, value: '第二次修改', enabled: true, weight: 1 },
    })

    expect(compactOfflineQueueRecord(first, repeated)).toMatchObject({
      id: first.id,
      createdAt: first.createdAt,
      expectedRevision: 2,
      ancestor: { revision: 2, value: '共同祖先' },
      payload: repeated.payload,
    })
  })

  it('merges partial fields while compacting metadata edits', () => {
    const first = queueEntry({
      command: 'update_item_meta',
      payload: { id: 1, favorite: true },
    })
    const repeated = queueEntry({
      id: 'request-0002',
      command: 'update_item_meta',
      payload: { id: 1, pinned: true },
    })

    expect(compactOfflineQueueRecord(first, repeated).payload).toEqual({
      id: 1,
      favorite: true,
      pinned: true,
    })
  })
})

describe('offline snapshots', () => {
  it('uses stable IndexedDB keys for material, history, and config reads', () => {
    expect(isOfflineSnapshotCommand('load_app_data')).toBe(true)
    expect(isOfflineSnapshotCommand('load_history_page')).toBe(true)
    expect(isOfflineSnapshotCommand('load_config_templates')).toBe(true)
    expect(isOfflineSnapshotCommand('generate_random_selection')).toBe(false)
    const key = offlineSnapshotKey('load_app_data', { groupId: 2 })
    expect(key).toMatch(/^[^:]+:load_app_data:\{"groupId":2\}$/)
    expect(offlineSnapshotKey('load_app_data', { groupId: 2 })).toBe(key)
    expect(resetOfflineSnapshotScope()).not.toBe(key.split(':')[0])
    expect(offlineSnapshotKey('load_app_data', { groupId: 2 }, 'request-scope'))
      .toBe('request-scope:load_app_data:{"groupId":2}')
  })

  it('lets the Service Worker handle whitelisted API reads through IndexedDB', () => {
    expect(serviceWorkerSource).toContain("const OFFLINE_DATABASE_NAME = 'random-token-studio-offline-v2'")
    expect(serviceWorkerSource).toContain('const OFFLINE_DATABASE_VERSION = 4')
    expect(serviceWorkerSource).toContain("queue.createIndex('entityKey', 'entityKey')")
    expect(serviceWorkerSource).toContain("queue.createIndex('compactKey', 'compactKey')")
    expect(serviceWorkerSource).toContain("request.method === 'POST' && API_SNAPSHOT_COMMANDS.has(command)")
    expect(serviceWorkerSource).toContain('networkFirstApiSnapshot(request, command)')
    expect(serviceWorkerSource).toContain("'load_config_templates'")
    expect(serviceWorkerSource).toContain("request.headers.get('x-offline-scope')")
    expect(serviceWorkerSource).toContain('db.close()')
    expect(serviceWorkerSource).toContain('cache.delete(request).then(() => cache.put(request, lruCopy))')
    expect(serviceWorkerSource).not.toContain('response.status < 500')
  })

  it('keeps a cold start locked when access status cannot be verified', () => {
    expect(accessGateSource).toContain("setState('locked')")
    expect(accessGateSource).not.toContain('hasOfflineAppDataSnapshot')
    expect(accessGateSource).toContain('ACCESS_REQUEST_TIMEOUT_MS')
    expect(accessGateSource).toContain('signal: controller.signal')
    expect(accessGateSource).toContain('controller.abort()')
    expect(accessGateSource).toContain('AccessGateCompliance')
    expect(accessGateSource).not.toContain('siteCompliance')
    // 公共云与自托管都会走这扇门，文案不能假定用户面前还有一台「电脑端」。
    expect(accessGateSource).toContain('配对码只在首次启动时显示一次。忘记时请重新生成后再试。')
    expect(accessGateSource).not.toContain('电脑端')
  })
})
