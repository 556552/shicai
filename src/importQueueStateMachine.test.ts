import { describe, expect, it } from 'vitest'
// @ts-expect-error Server runtime modules do not expose TypeScript declarations.
import { completeImportSessionIfIdle, failRunningImportSession, importBatchClientIds, importQueueFailurePolicy, recoverKnownImportFailures, shouldRecoverImportWorker } from '../server/runtime/import-queue.mjs'
import appSource from './App.tsx?raw'
import browserImportsRepository from '../server/domain/imports.repository.mjs?raw'
import importQueueSource from '../server/runtime/import-queue.mjs?raw'
import importStagingSource from '../server/runtime/import-staging.mjs?raw'
import tauriImportCommands from '../src-tauri/src/import_commands.rs?raw'
import commandMetadata from '../shared/commandMetadata.mjs?raw'

describe('import queue state machine', () => {
  it('completes a claimed session only when no unfinished item remains', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const conn = {
      async execute(sql: string, params: unknown[]) {
        calls.push({ sql, params })
        return [{ affectedRows: 1 }]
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
      async execute(sql: string, params: unknown[]) {
        calls.push({ sql, params })
        if (sql.includes('SELECT retry_count')) return [[{ retry_count: 0 }]]
        return [{ affectedRows: 1 }]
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

  it('limits a commit batch by staged bytes and always admits one oversized item', () => {
    const rows = [
      { client_item_id: 'first', compressed_size: 20, asset_bytes: 10 },
      { client_item_id: 'second', compressed_size: 30, asset_bytes: 90 },
      { client_item_id: 'third', compressed_size: 10, asset_bytes: 10 },
    ]
    expect(importBatchClientIds(rows, 100)).toEqual(['first'])
    expect(importBatchClientIds([rows[1]], 50)).toEqual(['second'])
  })

  it('automatically requeues the known old dependency failure only through an audited repair', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const conn = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      async execute(sql: string, params: unknown[]) {
        calls.push({ sql, params })
        if (sql.includes('FROM import_sessions s')) return [[{ id: 42 }]]
        return [{ affectedRows: 1 }]
      },
    }

    await expect(recoverKnownImportFailures(conn)).resolves.toBe(1)
    expect(calls[0]?.sql).toContain("al.action = 'auto_recover_known_failure'")
    expect(calls[1]?.sql).toContain("status = 'queued'")
    expect(calls[2]?.sql).toContain("'auto_recover_known_failure'")
  })

  it('keeps queued counts separate and guards both backend implementations', () => {
    expect(appSource).toContain('queuedCount = drafts.length')
    expect(appSource).not.toContain('savedCount = drafts.length')
    expect(appSource).not.toContain('safeUpdateImportSession(activeImportSession')
    expect(appSource).not.toContain("safeUpdateImportSession(importTask.session, {\n          status: 'running'")
    expect(browserImportsRepository).toContain("['pending', 'preparing', 'paused', 'failed', 'cancelled'].includes(current.status)")
    expect(browserImportsRepository).toContain('导入图片暂存不完整')
    expect(browserImportsRepository).toContain("WHERE id = ? AND status = ?")
    expect(browserImportsRepository).toContain('GREATEST(uploaded_count, ?)')
    expect(tauriImportCommands).toContain("status = 'failed'")
    expect(tauriImportCommands).toContain('无法完成空导入任务')
    expect(tauriImportCommands).toContain('GREATEST(uploaded_count, :uploaded_count)')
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
    expect(importStagingSource).toContain('!protectedSessionDirs.has(entry.name)')
    expect(importStagingSource).toContain("const status = processableCount > 0 ? 'queued'")
    expect(tauriImportCommands).toContain('cleanup_new_paths')
    expect(tauriImportCommands).toContain('不能继续追加图片')
  })

  it('marks completed imports as synchronized only after a successful refresh', () => {
    const refreshIndex = appSource.indexOf('const refreshed = await loadDataForGroup(selectedGroupId)')
    const synchronizedIndex = appSource.indexOf('pendingSyncKeys.forEach((syncKey) => syncedCompletedImportRef.current.add(syncKey))')

    expect(refreshIndex).toBeGreaterThan(-1)
    expect(synchronizedIndex).toBeGreaterThan(refreshIndex)
    expect(appSource).toContain('window.setTimeout(() => void syncCompletedImports(), IMPORT_SESSION_POLL_MS)')
  })

  it('binds queue heartbeats and commits to the current worker lease', () => {
    expect(importQueueSource).toContain("status = 'running' AND locked_by = ?")
    expect(browserImportsRepository).toContain('IMPORT_QUEUE_LEASE_LOST')
    expect(browserImportsRepository).toContain("AND status = 'running' AND locked_by = ?")

    const leaseCheckIndex = browserImportsRepository.indexOf('started_at = COALESCE(started_at, CURRENT_TIMESTAMP)')
    const transactionIndex = browserImportsRepository.indexOf('await conn.beginTransaction()', leaseCheckIndex)
    expect(leaseCheckIndex).toBeGreaterThan(-1)
    expect(transactionIndex).toBeGreaterThan(leaseCheckIndex)

    const nativeCommitSection = tauriImportCommands.slice(
      tauriImportCommands.indexOf('pub(crate) fn commit_import_session'),
      tauriImportCommands.indexOf('fn recover_stale_import_sessions'),
    )
    expect(nativeCommitSection).toContain('heartbeat_import_lease')
    expect(nativeCommitSection).toContain('locked_by = :lease_guard')
    expect(nativeCommitSection).toContain('导入保存只能由后台队列执行')
    expect(tauriImportCommands).toContain("status = 'running' AND locked_by = :worker_id")
    expect(tauriImportCommands).toContain('IMPORT_QUEUE_WORKER_ID')
    expect(tauriImportCommands).toContain('无法校验导入队列执行权')
  })

  it('keeps native session creation idempotent and validates staged files before enqueue', () => {
    const createSection = tauriImportCommands.slice(
      tauriImportCommands.indexOf('pub(crate) fn create_import_session'),
      tauriImportCommands.indexOf('pub(crate) fn get_import_item_asset'),
    )
    const enqueueSection = tauriImportCommands.slice(
      tauriImportCommands.indexOf('pub(crate) fn enqueue_import_session'),
      tauriImportCommands.indexOf('pub(crate) fn update_import_session_priority'),
    )

    expect(createSection).toContain('INSERT IGNORE INTO import_sessions')
    expect(createSection).not.toContain('ON DUPLICATE KEY UPDATE')
    expect(createSection).not.toContain('DELETE FROM import_items')
    expect(createSection).toContain('导入任务编号已被不同内容使用')
    expect(enqueueSection).toContain('"queued" | "running" | "completed"')
    expect(enqueueSection.match(/"queued" \| "running" \| "completed"/g)?.length).toBeGreaterThanOrEqual(2)
    expect(enqueueSection).toContain('assert_import_session_ready')
    expect(tauriImportCommands).toContain('fs::metadata')
    expect(tauriImportCommands).toContain('导入图片暂存不完整')
  })

  it('wraps native asset staging in a transaction and preserves retry-safe files', () => {
    const stageSection = tauriImportCommands.slice(0, tauriImportCommands.indexOf('pub(crate) fn check_import_capacity'))
    expect(stageSection).toContain('START TRANSACTION')
    expect(stageSection).toContain('ROLLBACK')
    expect(stageSection).toContain('COMMIT')
    expect(stageSection).toContain('cleanup_new_paths')
    expect(stageSection).toContain('FOR UPDATE')
    expect(stageSection).toContain('导入任务已经进入保存阶段')
  })

  it('locks preparation state before retrying item or asset writes', () => {
    const nativeUpsertStart = tauriImportCommands.indexOf('pub(crate) fn upsert_import_items')
    const nativeUpsertSection = tauriImportCommands.slice(
      nativeUpsertStart,
      tauriImportCommands.indexOf('pub(crate) fn update_import_session', nativeUpsertStart),
    )
    expect(browserImportsRepository.match(/SELECT status FROM import_sessions WHERE id = \? FOR UPDATE/g)?.length).toBeGreaterThanOrEqual(5)
    expect(nativeUpsertSection).toContain('SELECT status FROM import_sessions WHERE id = :id FOR UPDATE')
    expect(nativeUpsertSection).toContain('导入任务已经进入队列')
  })

  it('batches browser item upserts below the SQLite variable limit', () => {
    expect(browserImportsRepository).toContain('const IMPORT_ITEM_UPSERT_BATCH_SIZE = 40')
    expect(browserImportsRepository).toContain('start += IMPORT_ITEM_UPSERT_BATCH_SIZE')
    expect(browserImportsRepository).toContain('values.slice(start, start + IMPORT_ITEM_UPSERT_BATCH_SIZE)')
  })

  it('keeps failed items out of automatic batches until the user explicitly retries them', () => {
    expect(importQueueSource).toContain("ii.status IN ('draft', 'rendered', 'compressed', 'uploaded')")
    expect(browserImportsRepository).toContain("AND status IN ('draft', 'rendered', 'compressed', 'uploaded')")
    expect(tauriImportCommands).toContain("AND status IN ('draft', 'rendered', 'compressed', 'uploaded')")
    expect(browserImportsRepository).toContain("['failed', 'paused', 'cancelled'].includes(current.status)")
    expect(tauriImportCommands).toContain('"failed" | "paused" | "cancelled"')
  })

  it('gives each native process a unique lease and retries only transient executor failures', () => {
    expect(tauriImportCommands).toContain('format!("tauri-{}-{nonce:x}", std::process::id())')
    expect(tauriImportCommands).toContain('transient_import_queue_error(error)')
    expect(tauriImportCommands).toContain('next_retry_at = CASE')
    expect(tauriImportCommands).toContain('IMPORT_QUEUE_MAX_RETRIES')
    expect(tauriImportCommands).toContain('locked_by = :worker_id')
  })

  it('recovers a lease abandoned by the current queue cycle without waiting for the stale timeout', () => {
    expect(shouldRecoverImportWorker('worker-current', 'worker-current')).toBe(true)
    expect(shouldRecoverImportWorker('worker-other', 'worker-current')).toBe(false)
    expect(importQueueSource).toContain('shouldRecoverImportWorker(row.locked_by)')
    expect(tauriImportCommands).toContain('OR locked_by = :worker_id')
  })

  it('claims terminal cleanup before deleting retryable staging files', () => {
    expect(browserImportsRepository).toContain('AND deleted_at IS NULL')
    expect(browserImportsRepository).toContain("AND status IN (${statuses.map(() => '?').join(',')})")
    expect(tauriImportCommands).toContain('AND deleted_at IS NULL AND status IN ({status_placeholders})')
    expect(browserImportsRepository.indexOf('if (includeStaging) await removeImportSessionStaging')).toBeGreaterThan(
      browserImportsRepository.indexOf('deletedSessionIds = []'),
    )
  })
})
