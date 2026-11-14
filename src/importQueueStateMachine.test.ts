import { describe, expect, it } from 'vitest'
import { completeImportSessionIfIdle, failRunningImportSession, importBatchClientIds, importQueueFailurePolicy, recoverKnownImportFailures, shouldRecoverImportWorker } from '../server/runtime/import-queue.mjs'
import completedImportSyncSource from './modules/useCompletedImportSync.ts?raw'
import importTaskCreationSource from './modules/useImportTaskCreation.ts?raw'
import browserImportsRepository from '../server/domain/imports.repository.mjs?raw'
import importQueueSource from '../server/runtime/import-queue.mjs?raw'
import importStagingSource from '../server/runtime/import-staging.mjs?raw'
import importStagingCleanupSource from '../server/runtime/import-staging-cleanup.mjs?raw'
import commandMetadata from '../shared/commandMetadata.mjs?raw'

describe('import queue state machine', () => {
  it('completes a claimed session only when no unfinished item remains', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const conn = {
      execute(sql: string, params: unknown[]) {
        calls.push({ sql, params })
        return Promise.resolve([{ affectedRows: 1 }])
      },
    }

    await expect(completeImportSessionIfIdle(conn, 12)).resolves.toBe(true)
    expect(calls[0]?.sql).toContain("THEN 'failed'")
    expect(calls[0]?.sql).toContain("ELSE 'completed'")
    expect(calls[0]?.sql).toContain("status = 'running'")
    expect(calls[0]?.sql).toContain('NOT EXISTS')
    expect(calls[0]?.sql).toContain("status IN ('draft', 'rendered', 'compressed', 'uploaded')")
    expect(calls[0]?.params).toEqual([12])
  })

  it('requeues transient queue failures with bounded backoff', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const conn = {
      execute(sql: string, params: unknown[]) {
        calls.push({ sql, params })
        if (sql.includes('SELECT retry_count')) return Promise.resolve([[{ retry_count: 0 }]])
        return Promise.resolve([{ affectedRows: 1 }])
      },
    }

    const result = await failRunningImportSession(conn, 15, Object.assign(new Error('数据库连接中断'), { code: 'ECONNRESET' }))
    expect(result).toMatchObject({ retryable: true, nextRetryCount: 1 })
    expect(calls[1]?.sql).toContain('SET status = ?')
    expect(calls[1]?.sql).toContain("status = 'running'")
    expect(calls[1]?.params[0]).toBe('queued')
    expect(calls[1]?.params[1]).toBe('数据库连接中断')
    expect(calls[1]?.params[2]).toEqual(expect.any(String))
  })

  it('stops retrying deterministic code failures', () => {
    expect(importQueueFailurePolicy(new TypeError('normalizeClientRequestId is not a function'), 0)).toMatchObject({
      retryable: false,
      nextRetryCount: 1,
      delayMs: 0,
    })
  })

  it('limits a commit batch by all resident bytes and rejects one oversized item', () => {
    const rows = [
      { client_item_id: 'first', payload_bytes: 30, compressed_size: 20, asset_bytes: 10 },
      { client_item_id: 'second', payload_bytes: 10, compressed_size: 30, asset_bytes: 90 },
      { client_item_id: 'third', payload_bytes: 10, compressed_size: 10, asset_bytes: 10 },
    ]
    expect(importBatchClientIds(rows, 150)).toEqual(['first'])
    expect(() => importBatchClientIds([rows[1]], 99)).toThrow('超过单批字节预算')
    expect(() => importBatchClientIds([
      { client_item_id: 'both', payload_bytes: 10, compressed_size: 40, asset_bytes: 40 },
    ], 89)).toThrow('超过单批字节预算')
    expect(importBatchClientIds([
      { client_item_id: 'both', payload_bytes: 10, compressed_size: 40, asset_bytes: 40 },
    ], 90)).toEqual(['both'])
  })

  it('automatically requeues the known old dependency failure only through an audited repair', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const conn = {
      beginTransaction: () => Promise.resolve(),
      commit: () => Promise.resolve(),
      rollback: () => Promise.resolve(),
      execute(sql: string, params: unknown[]) {
        calls.push({ sql, params })
        if (sql.includes('FROM import_sessions s')) return Promise.resolve([[{ id: 42 }]])
        return Promise.resolve([{ affectedRows: 1 }])
      },
    }

    await expect(recoverKnownImportFailures(conn)).resolves.toBe(1)
    expect(calls[0]?.sql).toContain("al.action = 'auto_recover_known_failure'")
    expect(calls[1]?.sql).toContain("status = 'queued'")
    expect(calls[2]?.sql).toContain("'auto_recover_known_failure'")
  })

  it('keeps queued counts separate and guards the Node implementation', () => {
    expect(importTaskCreationSource).toContain('queuedCount = drafts.length')
    expect(importTaskCreationSource).not.toContain('savedCount = drafts.length')
    expect(importTaskCreationSource).not.toContain('safeUpdateImportSession(activeImportSession')
    expect(importTaskCreationSource).not.toContain("safeUpdateImportSession(importTask.session, {\n          status: 'running'")
    expect(browserImportsRepository).toContain("['pending', 'preparing', 'paused', 'failed', 'cancelled'].includes(current.status)")
    expect(browserImportsRepository).toContain('导入图片暂存不完整')
    expect(browserImportsRepository).toContain("WHERE id = ? AND status = ?")
    expect(browserImportsRepository).toContain('GREATEST(uploaded_count, ?)')
  })

  it('retries only idempotent import preparation commands after network failures', () => {
    expect(commandMetadata).toContain("'create_import_session'")
    expect(commandMetadata).toContain("'upsert_import_items'")
    expect(commandMetadata).toContain("'stage_import_item_asset'")
    expect(commandMetadata).toContain("'enqueue_import_session'")
    expect(browserImportsRepository).toContain("['queued', 'running', 'completed'].includes(current.status)")
  })

  it('validates staged files before queueing and never expires active task assets', () => {
    expect(browserImportsRepository).toContain('assertImportStagingFiles(assetRows)')
    expect(browserImportsRepository).toContain("status = 'running' AND locked_by = ?")
    expect(importStagingSource).toContain("status NOT IN ('completed', 'rolled_back')")
    expect(importStagingSource).toContain('await cleanupStagingDirectories({')
    expect(importStagingCleanupSource).toContain('if (protectedSessionDirs.has(entry.name)) await cleanupPending')
    expect(importStagingCleanupSource).toContain('else if (!await hasRecentPath')
    expect(importStagingSource).toContain("const status = processableCount > 0 ? 'queued'")
  })

  it('marks completed imports synchronized only after a successful resource refresh', () => {
    const refreshIndex = completedImportSyncSource.indexOf('appBackend.loadAppResources({')
    const successIndex = completedImportSyncSource.indexOf('if (!materials) {', refreshIndex)
    const synchronizedIndex = completedImportSyncSource.indexOf(
      'pendingSyncKeys.forEach((syncKey) => synchronizedImports.current.add(syncKey))',
      successIndex,
    )

    expect(refreshIndex).toBeGreaterThan(-1)
    expect(successIndex).toBeGreaterThan(refreshIndex)
    expect(synchronizedIndex).toBeGreaterThan(successIndex)
    expect(completedImportSyncSource).not.toContain('recentResourceEventAt')
    expect(completedImportSyncSource).toContain('window.setTimeout(() => void syncCompletedImports(), IMPORT_SESSION_POLL_MS)')
    const fallbackRulesIndex = completedImportSyncSource.indexOf('await runPostImportRules()', successIndex)
    expect(fallbackRulesIndex).toBeGreaterThan(synchronizedIndex)
  })

  it('binds queue heartbeats and commits to the current worker lease', () => {
    expect(importQueueSource).toContain("status = 'running' AND locked_by = ?")
    expect(browserImportsRepository).toContain('IMPORT_QUEUE_LEASE_LOST')
    expect(browserImportsRepository).toContain("AND status = 'running' AND locked_by = ?")

    const leaseCheckIndex = browserImportsRepository.indexOf('started_at = COALESCE(started_at, CURRENT_TIMESTAMP)')
    const transactionIndex = browserImportsRepository.indexOf('await conn.beginTransaction()', leaseCheckIndex)
    expect(leaseCheckIndex).toBeGreaterThan(-1)
    expect(transactionIndex).toBeGreaterThan(leaseCheckIndex)
  })

  it('keeps session creation idempotent and validates staged files before enqueue', () => {
    const createSection = browserImportsRepository.slice(
      browserImportsRepository.indexOf('async create_import_session'),
      browserImportsRepository.indexOf('async stage_import_item_asset'),
    )
    const enqueueSection = browserImportsRepository.slice(
      browserImportsRepository.indexOf('async enqueue_import_session'),
      browserImportsRepository.indexOf('async update_import_session_priority'),
    )

    expect(createSection).toContain('INSERT IGNORE INTO import_sessions')
    expect(createSection).not.toContain('ON DUPLICATE KEY UPDATE')
    expect(createSection).not.toContain('DELETE FROM import_items')
    expect(createSection).toContain('导入任务编号已被不同内容使用')
    expect(enqueueSection).toContain("['queued', 'running', 'completed'].includes(current.status)")
    expect(enqueueSection).toContain('await assertPreparedReadiness(conn, current, prepared)')
    expect(enqueueSection.indexOf('await prepareImportReadiness(')).toBeLessThan(enqueueSection.indexOf('return withConfiguredConn('))
    expect(browserImportsRepository).toContain('assertImportStagingFiles')
    expect(browserImportsRepository).toContain('导入图片暂存不完整')
  })

  it('wraps asset staging in a transaction and preserves retry-safe files', () => {
    const stageSection = browserImportsRepository.slice(
      browserImportsRepository.indexOf('async stage_import_item_asset'),
      browserImportsRepository.indexOf('async get_import_item_asset'),
    )
    expect(stageSection).toContain('await conn.beginTransaction()')
    expect(stageSection).toContain('await conn.rollback()')
    expect(stageSection).toContain('await conn.commit()')
    expect(stageSection).toContain('if (transaction && !commitAttempted)')
    expect(stageSection).toContain('linked.map((file) => unlink(file))')
    expect(stageSection).toContain('files.map((file) => unlink(file.pending))')
    expect(stageSection).toContain('FOR UPDATE')
    expect(stageSection).toContain('导入任务已经进入保存阶段')
  })

  it('locks preparation state before retrying item or asset writes', () => {
    expect(browserImportsRepository.match(/SELECT status(?:, (?:deleted_at|session_key))? FROM import_sessions WHERE id = \? FOR UPDATE/g)?.length).toBeGreaterThanOrEqual(5)
    expect(browserImportsRepository).toContain('导入任务已经进入队列')
  })

  it('batches browser item upserts below the SQLite variable limit', () => {
    expect(browserImportsRepository).toContain('const IMPORT_ITEM_UPSERT_BATCH_SIZE = 40')
    expect(browserImportsRepository).toContain('start += IMPORT_ITEM_UPSERT_BATCH_SIZE')
    expect(browserImportsRepository).toContain('values.slice(start, start + IMPORT_ITEM_UPSERT_BATCH_SIZE)')
  })

  it('keeps failed items out of automatic batches until the user explicitly retries them', () => {
    expect(importQueueSource).toContain("ii.status IN ('draft', 'rendered', 'compressed', 'uploaded')")
    expect(browserImportsRepository).toContain("AND status IN ('draft', 'rendered', 'compressed', 'uploaded')")
    expect(browserImportsRepository).toContain("['failed', 'paused', 'cancelled'].includes(current.status)")
  })

  it('gives each Node process a unique lease and retries only transient executor failures', () => {
    expect(importQueueSource).toContain('`lan-${importQueueWorkerHost}-${process.pid}`')
    expect(importQueueSource).toContain('transientImportErrorCodes')
    expect(importQueueSource).toContain('IMPORT_QUEUE_MAX_RETRIES')
    expect(importQueueSource).toContain('locked_by = ?')
  })

  it('recovers a lease abandoned by the current queue cycle without waiting for the stale timeout', () => {
    expect(shouldRecoverImportWorker('worker-current', 'worker-current')).toBe(true)
    expect(shouldRecoverImportWorker('worker-other', 'worker-current')).toBe(false)
    expect(importQueueSource).toContain('shouldRecoverImportWorker(row.locked_by)')
  })

  it('claims terminal cleanup before deleting retryable staging files', () => {
    const cleanupSection = browserImportsRepository.slice(
      browserImportsRepository.indexOf('async cleanup_import_sessions'),
      browserImportsRepository.indexOf('async enqueue_import_session'),
    )
    expect(cleanupSection).toContain('FOR UPDATE')
    expect(cleanupSection).toContain('deletedSessionIds.push(...deletedRows')
    expect(cleanupSection).toContain('DELETE FROM import_item_assets')
    expect(cleanupSection.indexOf('await removeImportStagingFiles(batchResult.stagingPaths)')).toBeGreaterThan(
      cleanupSection.indexOf('await conn.commit()'),
    )
  })
})
