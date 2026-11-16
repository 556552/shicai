import assert from 'node:assert/strict'
import test from 'node:test'
import { createImportsRepository } from '../domain/imports.repository.mjs'

function repositoryContext(conn, overrides = {}) {
  return {
    actorLabel: () => 'test',
    appData: async (groupId) => ({ activeGroupId: groupId }),
    errorMessage: (error) => error?.message ?? `${error}`,
    loadImportSession: async () => ({
      id: 1,
      sessionKey: 'session-0001',
      status: 'completed',
      targetGroupId: 9,
    }),
    loadMaterialSnapshots: async () => [{ id: 71 }],
    normalizeImportCleanupStatuses: (statuses) => statuses,
    numberOrZero: (value) => Number(value) || 0,
    removeImportStagingFiles: async () => undefined,
    softDeleteRows: async () => 1,
    withConfiguredConn: async (handler) => handler(conn),
    writeImportAudit: async () => undefined,
    writeOperationJournal: async () => undefined,
    ...overrides,
  }
}

for (const command of ['retry_failed_import_items', 'retry_import_item']) {
  for (const missingFile of [false, true]) test(`${command} preserves failure when ${missingFile ? 'staging files are missing' : 'page uploads are incomplete'}`, async () => {
    const queries = []
    const conn = {
      execute: async (sql) => {
        queries.push(sql)
        if (/SELECT status, deleted_at/.test(sql)) return [[{ status: 'failed', deleted_at: null }], []]
        if (/FROM import_items ii/.test(sql)) return [[{ asset_count: missingFile ? 1 : 2 }], []]
        if (/FROM import_item_assets/.test(sql)) return [[{ staging_file_path: 'missing.png', file_name: 'page.png', file_size: 1 }], []]
        throw new Error(`unexpected query: ${sql}`)
      },
    }
    let audits = 0
    const repository = createImportsRepository(repositoryContext(conn, {
      loadImportSession: async () => ({ id: 1, status: 'failed', totalCount: 1 }),
      importItemFromRow: () => ({ itemType: 'image', clientItemId: 'item-a', sourceMeta: { imageCount: missingFile ? 1 : 3 } }),
      resolveImportStagingPath: (value) => value,
      stat: async () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }) },
      writeImportAudit: async () => { audits += 1 },
    }))
    await assert.rejects(repository[command]({ sessionId: 1, itemId: 1 }), missingFile ? /导入暂存文件缺失/ : /应有 3 张，当前 2 张/)
    assert.ok(queries.every((query) => /^SELECT/.test(query.trim())))
    assert.equal(audits, 0)
  })
}

test('bulk import cleanup only removes staging for rows actually soft-deleted under lock', async () => {
  const events = []
  const auditedSessionIds = []
  const conn = {
    beginTransaction: async () => { events.push('begin') },
    commit: async () => { events.push('commit') },
    rollback: async () => { events.push('rollback') },
    query: async (sql) => {
      if (/SELECT COALESCE\(MAX\(id\)/.test(sql)) return [[{ max_id: 2 }], []]
      if (/SELECT id FROM import_sessions[\s\S]*FOR UPDATE/.test(sql)) {
        assert.equal(events.at(-1), 'begin')
        return [[{ id: 1 }, { id: 2 }], []]
      }
      if (/UPDATE import_sessions/.test(sql)) return [{ affectedRows: 1 }, []]
      if (/SELECT id FROM import_sessions[\s\S]*deleted_at IS NOT NULL/.test(sql)) return [[{ id: 1 }], []]
      if (/SELECT staging_file_path/.test(sql)) {
        return [[{ staging_file_path: 'session-1.png', thumbnail_staging_file_path: 'session-1-thumb.png' }], []]
      }
      if (/DELETE FROM import_item_assets/.test(sql)) {
        events.push('delete-assets')
        return [{ affectedRows: 1 }, []]
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }
  const repository = createImportsRepository(repositoryContext(conn, {
    removeImportStagingFiles: async (paths) => {
      events.push('remove-files')
      assert.deepEqual(paths, ['session-1.png', 'session-1-thumb.png'])
      assert.equal(events.includes('commit'), true)
    },
    writeImportAudit: async (_conn, sessionId) => { auditedSessionIds.push(sessionId) },
  }))

  const result = await repository.cleanup_import_sessions({
    statuses: ['completed'],
    olderThanDays: 0,
    includeStaging: true,
  })

  assert.equal(result.deletedCount, 1)
  assert.deepEqual(auditedSessionIds, [1])
  assert.deepEqual(events, ['begin', 'delete-assets', 'commit', 'remove-files'])
})

test('bulk import cleanup uses bounded independent transactions and deletes each batch from disk after commit', async () => {
  const events = []
  const auditedSessionIds = []
  const removedPathBatches = []
  const sessions = Array.from({ length: 5 }, (_item, index) => ({ id: index + 1, deleted: false }))
  let activeBatch = []
  let transactionCount = 0
  let maxLockedRows = 0
  const conn = {
    beginTransaction: async () => {
      transactionCount += 1
      events.push(`begin-${transactionCount}`)
    },
    commit: async () => { events.push(`commit-${transactionCount}`) },
    rollback: async () => { events.push(`rollback-${transactionCount}`) },
    query: async (sql, params = []) => {
      if (/SELECT COALESCE\(MAX\(id\)/.test(sql)) return [[{ max_id: 5 }], []]
      if (/SELECT id FROM import_sessions[\s\S]*FOR UPDATE/.test(sql)) {
        assert.match(sql, /LIMIT 2/)
        const cursor = Number(params[0])
        const upperBound = Number(params[1])
        activeBatch = sessions.filter((session) => !session.deleted && session.id > cursor && session.id <= upperBound).slice(0, 2)
        maxLockedRows = Math.max(maxLockedRows, activeBatch.length)
        events.push(`lock-${activeBatch.map((session) => session.id).join(',')}`)
        return [activeBatch.map((session) => ({ id: session.id })), []]
      }
      if (/UPDATE import_sessions/.test(sql)) {
        activeBatch.forEach((session) => { session.deleted = true })
        return [{ affectedRows: activeBatch.length }, []]
      }
      if (/SELECT id FROM import_sessions[\s\S]*deleted_at IS NOT NULL/.test(sql)) {
        return [activeBatch.map((session) => ({ id: session.id })), []]
      }
      if (/SELECT staging_file_path/.test(sql)) {
        return [activeBatch.map((session) => ({
          staging_file_path: `session-${session.id}.png`,
          thumbnail_staging_file_path: `session-${session.id}-thumb.png`,
        })), []]
      }
      if (/DELETE FROM import_item_assets/.test(sql)) {
        events.push(`delete-assets-${activeBatch.map((session) => session.id).join(',')}`)
        return [{ affectedRows: activeBatch.length }, []]
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }
  const repository = createImportsRepository(repositoryContext(conn, {
    importCleanupBatchSize: 2,
    removeImportStagingFiles: async (paths) => {
      assert.match(events.at(-1), /^commit-/)
      removedPathBatches.push(paths)
      events.push(`remove-files-${removedPathBatches.length}`)
    },
    writeImportAudit: async (_conn, sessionId) => { auditedSessionIds.push(sessionId) },
  }))

  const result = await repository.cleanup_import_sessions({
    statuses: ['completed'],
    olderThanDays: 0,
    includeStaging: true,
  })

  assert.deepEqual(result, { deletedCount: 5, message: '已清理 5 个导入任务' })
  assert.equal(transactionCount, 3)
  assert.equal(maxLockedRows, 2)
  assert.deepEqual(auditedSessionIds, [1, 2, 3, 4, 5])
  assert.deepEqual(removedPathBatches.map((paths) => paths.length), [4, 4, 2])
  assert.deepEqual(events.filter((event) => event.startsWith('lock-')), ['lock-1,2', 'lock-3,4', 'lock-5'])
  assert.equal(events.some((event) => event.startsWith('rollback-')), false)
})

test('a soft-deleted import session cannot be re-enqueued', async () => {
  let loaded = false
  const conn = {
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
    execute: async (sql) => {
      if (/SELECT status, deleted_at/.test(sql)) return [[{ status: 'completed', deleted_at: '2026-08-30 10:00:00' }], []]
      throw new Error(`unexpected execute: ${sql}`)
    },
  }
  const repository = createImportsRepository(repositoryContext(conn, {
    loadImportSession: async () => { loaded = true },
  }))

  await assert.rejects(repository.enqueue_import_session({ sessionId: 1 }), /已清理/)
  assert.equal(loaded, false)
})

test('import rollback keeps physical staging files when the database transaction fails', async () => {
  const events = []
  const conn = rollbackConnection(events)
  const repository = createImportsRepository(repositoryContext(conn, {
    removeImportStagingFiles: async () => { events.push('remove-files') },
    writeOperationJournal: async () => { throw new Error('journal failed') },
  }))

  await assert.rejects(repository.rollback_import_session({ sessionId: 1 }, {}), /journal failed/)
  assert.equal(events.includes('rollback'), true)
  assert.equal(events.includes('commit'), false)
  assert.equal(events.includes('remove-files'), false)
})

test('import rollback commits all database writes before deleting physical staging files', async () => {
  const events = []
  const conn = rollbackConnection(events)
  const repository = createImportsRepository(repositoryContext(conn, {
    removeImportStagingFiles: async (paths) => {
      events.push('remove-files')
      assert.deepEqual(paths, ['asset.png', 'asset-thumb.png'])
    },
    writeImportAudit: async () => { events.push('audit') },
    writeOperationJournal: async () => { events.push('journal') },
  }))

  const result = await repository.rollback_import_session({ sessionId: 1 }, {})

  assert.equal(result.message, '已撤回 1 条导入素材')
  assert.ok(events.indexOf('commit') > events.indexOf('audit'))
  assert.ok(events.indexOf('remove-files') > events.indexOf('commit'))
})

function rollbackConnection(events) {
  return {
    beginTransaction: async () => { events.push('begin') },
    commit: async () => { events.push('commit') },
    rollback: async () => { events.push('rollback') },
    execute: async (sql) => {
      if (/SELECT id, deleted_at/.test(sql)) return [[{ id: 1, deleted_at: null }], []]
      if (/SELECT material_item_id/.test(sql)) return [[{ material_item_id: 71 }], []]
      if (/SELECT staging_file_path/.test(sql)) {
        return [[{ staging_file_path: 'asset.png', thumbnail_staging_file_path: 'asset-thumb.png' }], []]
      }
      if (/UPDATE import_items/.test(sql)) {
        events.push('update-items')
        return [{ affectedRows: 1 }, []]
      }
      if (/UPDATE import_sessions/.test(sql)) {
        events.push('update-session')
        return [{ affectedRows: 1 }, []]
      }
      if (/DELETE FROM import_item_assets/.test(sql)) {
        events.push('delete-assets')
        return [{ affectedRows: 1 }, []]
      }
      throw new Error(`unexpected execute: ${sql}`)
    },
  }
}
