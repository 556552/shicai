import { describe, expect, it, vi } from 'vitest'
import * as offlineDatabase from './modules/offlineDatabase'
import { offlineQueueScope } from './modules/offlineQueueScope'
import serviceWorkerSource from '../public/sw.js?raw'
import accessGateSource from './AccessGate.tsx?raw'
import offlineQueueHookSource from './modules/useOfflineEditQueue.ts?raw'
import {
  appendOfflineEditQueue,
  OfflineEditQueueCapacityError,
  OfflineEditQueueScopeChangedError,
  assertOfflineEditQueueScope,
  classifyOfflineEditQueueRecords,
  isOfflineConflictError,
  isOfflineQueueableError,
  offlineConflictRevision,
  offlineEditQueueScopeForRequest,
  offlineEditQueueStats,
  quarantineLegacyOfflineEditQueueRecords,
  runIfOfflineEditScopeCurrent,
  runScopedOfflineFallback,
  type OfflineEditQueueEntry,
} from './modules/offlineEditQueue'
import {
  configureOfflineQueueIdentity,
  configureOfflineQueueDatasetIdentity,
  createOfflineQueueScope,
  isOfflineDatasetReplacementCommand,
} from './modules/offlineQueueScope'
import {
  compactOfflineQueueRecord,
  isOfflineSnapshotCommand,
  offlineSnapshotKey,
  prepareOfflineQueueRecordForSync,
  resetOfflineSnapshotScope,
} from './modules/offlineDatabase'

function queueEntry(
  overrides: Partial<OfflineEditQueueEntry> = {},
): OfflineEditQueueEntry {
  return {
    id: 'request-0001',
    scope: 'current-scope',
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
      isolated: 0,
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

  it('marks an online fallback as already sent so later edits cannot compact into its request id', async () => {
    const append = vi.spyOn(offlineDatabase, 'appendOfflineQueueRecord').mockImplementation((entry) => Promise.resolve({ entry, compacted: false }))
    try {
      const scope = offlineQueueScope()
      const stored = await runScopedOfflineFallback('sent-request', scope,
        () => appendOfflineEditQueue(queueEntry(), 'sent-request'), undefined, undefined, true)
      expect(stored.result.entry).toMatchObject({ id: 'sent-request', compactKey: null, attemptCount: 1 })
      const next = await appendOfflineEditQueue(queueEntry(), 'unsent-request')
      expect(next.entry.compactKey).not.toBeNull()
      expect(next.entry.attemptCount).toBe(0)
    } finally {
      append.mockRestore()
    }
  })

  it('preserves the exact request after a response is lost, including conflict resolution payloads', () => {
    const sent = queueEntry({ attemptCount: 1, compactKey: null })
    const replay = prepareOfflineQueueRecordForSync(sent, (entry) => ({
      ...entry,
      expectedRevision: 9,
      payload: { id: 1, value: '后续修改' },
      attemptCount: entry.attemptCount + 1,
    }))
    expect(replay.expectedRevision).toBe(sent.expectedRevision)
    expect(replay.payload).toEqual(sent.payload)
    expect(replay.compactKey).toBeNull()
    expect(replay.attemptCount).toBe(2)

    const conflict: OfflineEditQueueEntry = { ...sent, status: 'conflict' }
    const resolved = prepareOfflineQueueRecordForSync(conflict, (entry) => ({
      ...entry,
      status: 'pending' as const,
      expectedRevision: 9,
      payload: { id: 1, value: '用户合并后的内容' },
    }))
    expect(resolved.expectedRevision).toBe(9)
    const retried = prepareOfflineQueueRecordForSync(resolved, () => sent)
    expect(retried.payload).toEqual(resolved.payload)
    expect(retried.expectedRevision).toBe(9)
  })

  it('isolates records from another token, backend, or dataset', () => {
    const currentScope = createOfflineQueueScope({
      apiBase: 'https://example.test/api',
      authenticationId: 'auth-a',
      datasetIdentity: 'mysql:primary',
      datasetGeneration: 'dataset-a',
    })
    const authenticationScope = createOfflineQueueScope({
      apiBase: 'https://example.test/api',
      authenticationId: 'auth-b',
      datasetIdentity: 'mysql:primary',
      datasetGeneration: 'dataset-a',
    })
    const backendScope = createOfflineQueueScope({
      apiBase: 'https://other.test/api',
      authenticationId: 'auth-a',
      datasetIdentity: 'mysql:primary',
      datasetGeneration: 'dataset-a',
    })
    const datasetScope = createOfflineQueueScope({
      apiBase: 'https://example.test/api',
      authenticationId: 'auth-a',
      datasetIdentity: 'mysql:primary',
      datasetGeneration: 'dataset-b',
    })

    expect(createOfflineQueueScope({
      apiBase: 'https://example.test/api/',
      authenticationId: 'auth-a',
      datasetIdentity: 'mysql:primary',
      datasetGeneration: 'dataset-a',
    })).toBe(currentScope)
    expect(new Set([currentScope, authenticationScope, backendScope, datasetScope]).size).toBe(4)
    const firstTokenScope = configureOfflineQueueIdentity('https://example.test/api', 'token-a')
    const rotatedTokenScope = configureOfflineQueueIdentity('https://example.test/api', 'token-b')
    expect(rotatedTokenScope).not.toBe(firstTokenScope)
    expect(rotatedTokenScope).not.toContain('token-b')
    const firstDatabaseScope = configureOfflineQueueDatasetIdentity({
      driver: 'mysql', host: 'db-a', port: 3306, database: 'materials', password: 'secret-a',
    })
    const rotatedDatabaseScope = configureOfflineQueueDatasetIdentity({
      driver: 'mysql', host: 'db-b', port: 3306, database: 'materials', password: 'secret-b',
    })
    expect(rotatedDatabaseScope).not.toBe(firstDatabaseScope)
    expect(rotatedDatabaseScope).not.toContain('secret-b')

    const state = classifyOfflineEditQueueRecords([
      queueEntry({ id: 'current', scope: currentScope }),
      queueEntry({ id: 'other-token', scope: authenticationScope }),
      queueEntry({ id: 'other-backend', scope: backendScope }),
      queueEntry({ id: 'other-dataset', scope: datasetScope }),
    ], currentScope)
    expect(state.entries.map((entry) => entry.id)).toEqual(['current'])
    expect(state.isolatedCount).toBe(3)
  })

  it('quarantines legacy records without deleting their mutation payload', () => {
    const legacy = { ...queueEntry(), scope: undefined, compactKey: 'update_item:material:1' }
    const [quarantined] = quarantineLegacyOfflineEditQueueRecords([legacy])

    expect(quarantined).toMatchObject({
      id: legacy.id,
      payload: legacy.payload,
      scope: 'offline-queue-legacy-unscoped-v1',
      status: 'pending',
    })
    expect(classifyOfflineEditQueueRecords([legacy], 'current-scope')).toMatchObject({
      entries: [],
      isolatedCount: 1,
    })
  })

  it('treats local and remote database replacement commands as scope boundaries', () => {
    expect(isOfflineDatasetReplacementCommand('initialize_database')).toBe(true)
    expect(isOfflineDatasetReplacementCommand('restore_backup')).toBe(true)
    expect(isOfflineDatasetReplacementCommand('restore_backup_zip')).toBe(true)
    expect(isOfflineDatasetReplacementCommand('restore_managed_backup')).toBe(true)
    expect(isOfflineDatasetReplacementCommand('restore_recycle_entry')).toBe(false)
    expect(offlineQueueHookSource).not.toContain("event.reason !== 'restart'")
    expect(offlineQueueHookSource).toContain('if (!isOfflineDatasetReplacementCommand(event.command)) return')
  })

  it('rejects a completed append when its original scope is no longer current', () => {
    expect(() => assertOfflineEditQueueScope('old-scope', 'new-scope'))
      .toThrow(OfflineEditQueueScopeChangedError)
    expect(() => assertOfflineEditQueueScope('same-scope', 'same-scope')).not.toThrow()
  })

  it('keeps the request scope fixed while a delayed fallback crosses a scope change', async () => {
    let currentScope = 'scope-a'
    let releasePersist: () => void = () => undefined
    let optimisticApplications = 0
    let persistedScope = ''
    const persistGate = new Promise<void>((resolve) => { releasePersist = resolve })
    const pending = runScopedOfflineFallback(
      'request-delayed-fallback',
      'scope-a',
      async () => {
        await persistGate
        persistedScope = offlineEditQueueScopeForRequest('request-delayed-fallback', currentScope)
        return 'stored'
      },
      () => { optimisticApplications += 1 },
      () => currentScope,
    )

    currentScope = 'scope-b'
    releasePersist()
    await expect(pending).resolves.toEqual({ current: false, result: 'stored' })
    expect(persistedScope).toBe('scope-a')
    expect(optimisticApplications).toBe(0)
    expect(offlineEditQueueScopeForRequest('request-delayed-fallback', currentScope)).toBe('scope-b')
  })

  it('does not mark a newer scope offline for an older request failure', () => {
    let offlineUpdates = 0
    expect(runIfOfflineEditScopeCurrent('scope-a', () => { offlineUpdates += 1 }, 'scope-b')).toBe(false)
    expect(offlineUpdates).toBe(0)
    expect(runIfOfflineEditScopeCurrent('scope-a', () => { offlineUpdates += 1 }, 'scope-a')).toBe(true)
    expect(offlineUpdates).toBe(1)
  })

  it('keeps a newer compact-key edit after the older in-flight response succeeds', async () => {
    const original = queueEntry({ compactKey: 'scope-a|update_item:material:1', scope: 'scope-a' })
    let records = [original]
    let releaseResponse: () => void = () => undefined
    const responseGate = new Promise<void>((resolve) => { releaseResponse = resolve })
    const syncing = (async () => {
      const claimed = prepareOfflineQueueRecordForSync(records[0], (entry) => ({
        ...entry,
        attemptCount: entry.attemptCount + 1,
      }))
      records = [claimed]
      await responseGate
      records = records.filter((entry) => entry.id !== claimed.id)
    })()

    await Promise.resolve()
    const newer = queueEntry({
      id: 'request-0002',
      scope: 'scope-a',
      compactKey: original.compactKey,
      payload: { id: 1, value: '响应期间的新编辑', enabled: true, weight: 1 },
    })
    expect(records.find((entry) => entry.compactKey === newer.compactKey)).toBeUndefined()
    records.push(newer)
    releaseResponse()
    await syncing

    expect(records).toEqual([newer])
    expect(records[0]?.id).not.toBe(original.id)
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
    expect(serviceWorkerSource).toContain('const OFFLINE_DATABASE_VERSION = 6')
    expect(serviceWorkerSource).toContain("queue.createIndex('entityKey', 'entityKey')")
    expect(serviceWorkerSource).toContain("queue.createIndex('compactKey', 'compactKey')")
    expect(serviceWorkerSource).toContain("queue.createIndex('scope', 'scope')")
    expect(serviceWorkerSource).toContain("request.method === 'POST' && API_SNAPSHOT_COMMANDS.has(command)")
    expect(serviceWorkerSource).toContain('networkFirstApiSnapshot(request, command)')
    expect(serviceWorkerSource).toContain("'load_config_templates'")
    expect(serviceWorkerSource).toContain("request.headers.get('x-offline-scope')")
    expect(serviceWorkerSource).toContain('db.close()')
    expect(serviceWorkerSource).toContain('cache.put(request, lruCopy)')
    expect(serviceWorkerSource).not.toContain('cache.delete(request).then(')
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
    expect(accessGateSource).toContain('配对码只在首次启动时显示一次。')
    expect(accessGateSource).toContain('忘记时，请在主设备重新生成后再试。')
    expect(accessGateSource).not.toContain('电脑端')
  })
})
