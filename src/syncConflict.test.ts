import { describe, expect, it } from 'vitest'
import type { OfflineEditQueueEntry } from './modules/offlineEditQueue'
import {
  defaultSyncConflictChoices,
  mergedSyncConflictPayload,
  syncConflictAssetSummary,
  syncConflictFields,
  syncConflictLocalSnapshot,
} from './modules/syncConflict'

function conflictEntry(overrides: Partial<OfflineEditQueueEntry> = {}): OfflineEditQueueEntry {
  return {
    id: 'conflict-1',
    scope: 'current-scope',
    compactKey: 'update_item:material:7',
    target: 'material',
    command: 'update_item',
    payload: { id: 7, value: '本机内容', enabled: true, weight: 1 },
    description: '素材编辑',
    entityKey: 'material:7',
    expectedRevision: 3,
    itemCount: 1,
    ancestor: {
      id: 7,
      revision: 3,
      value: '共同内容',
      enabled: true,
      weight: 1,
      assetCount: 1,
    },
    status: 'conflict',
    createdAt: '2026-07-30T00:00:00.000Z',
    updatedAt: '2026-07-30T00:01:00.000Z',
    attemptCount: 1,
    lastAttemptAt: '2026-07-30T00:01:00.000Z',
    errorMessage: '素材已在其他设备更新',
    serverRevision: 4,
    ...overrides,
  }
}

describe('sync conflict merge', () => {
  it('builds local, server, and common-ancestor fields with safe defaults', () => {
    const entry = conflictEntry()
    const server = {
      id: 7,
      revision: 4,
      value: '服务器内容',
      enabled: false,
      weight: 1,
      assets: [{ contentHash: 'server-image', fileName: 'server.png', fileSize: 200 }],
    }
    const fields = syncConflictFields(entry, server)

    expect(syncConflictLocalSnapshot(entry)).toMatchObject({
      value: '本机内容',
      enabled: true,
      weight: 1,
    })
    expect(fields.find((field) => field.key === 'value')).toMatchObject({
      ancestor: '共同内容',
      local: '本机内容',
      server: '服务器内容',
      conflicting: true,
    })
    expect(defaultSyncConflictChoices(fields)).toMatchObject({
      value: 'server',
      enabled: 'server',
      weight: 'local',
    })
  })

  it('creates a field-level merged payload and flags image asset differences', () => {
    const entry = conflictEntry()
    const server = {
      revision: 4,
      value: '服务器内容',
      enabled: false,
      weight: 2,
      assets: [
        { contentHash: 'server-image-1', fileName: 'server-1.png', fileSize: 200 },
        { contentHash: 'server-image-2', fileName: 'server-2.png', fileSize: 300 },
      ],
    }
    const fields = syncConflictFields(entry, server)
    expect(mergedSyncConflictPayload(entry, fields, {
      value: 'local',
      enabled: 'server',
      weight: 'ancestor',
    })).toMatchObject({
      id: 7,
      value: '本机内容',
      enabled: false,
      weight: 1,
    })
    expect(syncConflictAssetSummary(entry, server)).toMatchObject({
      ancestorCount: 1,
      localCount: 1,
      serverCount: 2,
      changed: true,
    })
  })
})