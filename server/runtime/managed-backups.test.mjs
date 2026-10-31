import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createBackupZip, createBackupZipFile, inspectBackupZip, inspectBackupZipFile, restoreBackupZipFile } from './backup-zip.mjs'
import { backupCountDifferences, backupManifestCounts } from './managed-backups.mjs'

test('managed backup summary and diff use stable product-level counts', () => {
  const incoming = backupManifestCounts({
    groups: [{ items: [{ assets: [{}, {}] }, { assets: [] }] }],
    quoteGroups: [{ items: [{}, {}] }],
    history: [{}],
    backgroundAssets: [{}],
    memoryPlans: [{}, {}],
    personalKnowledge: [{ kind: 'ai', entries: [{}, {}] }],
  })
  assert.deepEqual(incoming, {
    materialGroups: 1,
    materialItems: 2,
    materialAssets: 2,
    quoteGroups: 1,
    quoteItems: 2,
    history: 1,
    backgroundAssets: 1,
    memoryPlans: 2,
    personalKnowledge: 2,
  })
  assert.deepEqual(
    backupCountDifferences({ materialGroups: 3 }, incoming)[0],
    { key: 'materialGroups', label: '素材库', current: 3, incoming: 1, delta: -2 },
  )
})

test('managed ZIP can omit media and still passes structural verification', async () => {
  let receivedOptions
  const created = await createBackupZip({}, {
    includeMedia: false,
    createBackupData: async (_conn, options) => {
      receivedOptions = options
      return {
        version: 8,
        exportedAt: '2026-07-30T00:00:00.000Z',
        includesMedia: false,
        groups: [],
        warnings: [],
      }
    },
  })
  const inspected = await inspectBackupZip(created.buffer)
  assert.equal(receivedOptions.assetMode, 'omit')
  assert.equal(inspected.backup.includesMedia, false)
  assert.equal(inspected.entryCount, 1)
})

test('managed ZIP streams entries to a file without changing the manifest contract', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-streaming-backup-'))
  const filePath = path.join(directory, 'backup.zip')
  try {
    const created = await createBackupZipFile({}, filePath, {
      createBackupData: async (_conn, options) => {
        await options.zipFiles.add('assets/example.txt', Buffer.from('asset'))
        return { version: 8, groups: [], warnings: [], assetBytes: 5 }
      },
    })
    const inspected = await inspectBackupZipFile(filePath)
    assert.equal(created.entryCount, 2)
    assert.equal(created.assetBytes, 5)
    assert.equal(inspected.entryCount, 2)
    assert.equal(inspected.backup.version, 8)
    let journaledVersion = 0
    const restored = await restoreBackupZipFile({}, filePath, {
      afterRestore: ({ backup }) => { journaledVersion = backup.version },
      restoreBackupData: async (_conn, backup, options) => {
        await options.afterRestore({ backup, defaultGroupId: backup.version })
        return backup.version
      },
    })
    assert.equal(restored.defaultGroupId, 8)
    assert.equal(journaledVersion, 8)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
