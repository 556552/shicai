import { describe, expect, it } from 'vitest'
import { mutationRequestAlreadyApplied, normalizeClientRequestId } from '../server/runtime/idempotency.mjs'
import materialHierarchyCommandsSource from '../server/runtime/material-group-hierarchy-commands.mjs?raw'
import materialsRepositorySource from '../server/domain/materials.repository.mjs?raw'
import historyRepositorySource from '../server/domain/history.repository.mjs?raw'
import accessRepositorySource from '../server/domain/access.repository.mjs?raw'
import backupCreateSource from '../server/runtime/backup-create.mjs?raw'
import backupPopulateSource from '../server/runtime/backup-populate.mjs?raw'
import backupCreateHistorySource from '../server/runtime/backup-create-history.mjs?raw'
import backupCreateLearningFeedbackSource from '../server/runtime/backup-create-learning-feedback.mjs?raw'
import backupCreateMaterialsSource from '../server/runtime/backup-create-materials.mjs?raw'
import backupCreateSettingsSource from '../server/runtime/backup-create-settings.mjs?raw'
import backupRestoreSource from '../server/runtime/backup-restore.mjs?raw'
import coreRuntimeSource from '../server/runtime/core.mjs?raw'
import randomCommandRuntimeSource from '../server/runtime/random-command-runtime.mjs?raw'
import requestAuditContextSource from '../server/runtime/request-audit-context.mjs?raw'
import migrationsSource from '../server/db/migrations.mjs?raw'
import composeSource from '../docker-compose.yml?raw'

// 只声明本用例使用的连接和快照接口，不向 Web 类型环境暴露 Node 依赖。
const backupSnapshotSpecifier = '../server/runtime/backup-snapshot.mjs'
const { withConsistentBackupSnapshot } = await import(/* @vite-ignore */ backupSnapshotSpecifier) as unknown as {
  withConsistentBackupSnapshot: <Snapshot>(
    conn: {
      query: (sql: string) => Promise<void>
      commit: () => Promise<void>
      rollback: () => Promise<void>
    },
    collect: () => Promise<Snapshot>,
  ) => Promise<Snapshot>
}

describe('browser data consistency guards', () => {
  it('inserts complex materials in one VALUES batch instead of per-row SQL', () => {
    const start = materialsRepositorySource.indexOf('async add_complex_items')
    const end = materialsRepositorySource.indexOf('async get_material_detail')
    const body = materialsRepositorySource.slice(start, end)
    expect(start).toBeGreaterThan(-1)
    expect(end).toBeGreaterThan(start)
    expect(body).toContain('INSERT INTO material_items')
    expect(body).toContain('VALUES ?')
    expect(body).toContain('insertInitialMaterialSourceArtifacts')
    expect(body).toContain('insertedIds')
    expect(body).toContain('insertedValues')
    expect(body).not.toMatch(/for \(const entry of normalizedEntries\) \{\s*const \[result\] = await conn.execute\(\s*`INSERT INTO material_items/)
  })

  it('loads clear_history snapshots by primary-key cursor and wraps the response', () => {
    const start = historyRepositorySource.indexOf('async clear_history')
    const body = historyRepositorySource.slice(start)
    expect(start).toBeGreaterThan(-1)
    expect(body).toContain('AND h.id > ?')
    expect(body).toContain('LIMIT 500')
    expect(body).toContain('before: { historyIds, history: before }')
    expect(body).toContain('return { message: `已清空 ${historyIds.length} 条历史`, data: await appData(payload.groupId ?? null) }')
  })

  it('keeps group invariants and deduplication checks behind row locks', () => {
    expect(materialHierarchyCommandsSource).toContain('ORDER BY id FOR UPDATE')
    expect(materialsRepositorySource).toContain("usableMaterialGroupSql('g', true)} FOR UPDATE")
    expect(materialsRepositorySource).toContain('const hierarchyCommands = createMaterialGroupHierarchyCommands(ctx)')
    expect(materialsRepositorySource).toContain('hierarchyCommands.delete_group(payload, req)')
  })

  it('creates backups inside a consistent snapshot and releases it before media assembly', async () => {
    const calls: string[] = []
    const snapshot = { collected: true }
    const result = await withConsistentBackupSnapshot({
      query: (sql: string) => { calls.push(sql); return Promise.resolve() },
      commit: () => { calls.push('commit'); return Promise.resolve() },
      rollback: () => { calls.push('rollback'); return Promise.resolve() },
    }, () => { calls.push('collect'); return Promise.resolve(snapshot) })
    expect(result).toBe(snapshot)
    expect(calls).toEqual(['SET TRANSACTION ISOLATION LEVEL REPEATABLE READ', 'START TRANSACTION WITH CONSISTENT SNAPSHOT', 'collect', 'commit'])
    expect(backupCreateSource).toContain('withConsistentBackupSnapshot(conn, () => collectBackupSnapshot(conn, options))')
    expect(backupCreateSource).toMatch(/const snapshot = await[\s\S]*return populateBackupData\(snapshot, options\)/)
    const materialIndex = backupCreateSource.indexOf('await loadBackupMaterialRows')
    const historyIndex = backupCreateSource.indexOf('await loadBackupHistoryRows')
    const backgroundIndex = backupCreateSource.indexOf('await loadBackupBackgroundRows')
    const quoteMemoryIndex = backupCreateSource.indexOf('await loadBackupQuoteMemoryRows')
    const learningIndex = backupCreateSource.indexOf('await loadBackupLearningFeedbackRows')
    const settingsIndex = backupCreateSource.indexOf('await loadBackupSettingsRows')
    const prepareIndex = backupCreateSource.indexOf('await prepareBackupMaterials')
    const backgroundAssetIndex = backupPopulateSource.indexOf('await createBackupBackgroundAssets')
    const populateMaterialIndex = backupPopulateSource.indexOf('await populateBackupMaterials')
    const historyMemoryIndex = backupPopulateSource.indexOf('await createBackupHistoryQuoteMemory')
    expect(materialIndex).toBeGreaterThan(-1)
    expect(historyIndex).toBeGreaterThan(materialIndex)
    expect(backgroundIndex).toBeGreaterThan(historyIndex)
    expect(quoteMemoryIndex).toBeGreaterThan(backgroundIndex)
    expect(learningIndex).toBeGreaterThan(quoteMemoryIndex)
    expect(settingsIndex).toBeGreaterThan(learningIndex)
    expect(prepareIndex).toBeGreaterThan(settingsIndex)
    expect(backgroundAssetIndex).toBeGreaterThan(-1)
    expect(populateMaterialIndex).toBeGreaterThan(backgroundAssetIndex)
    expect(historyMemoryIndex).toBeGreaterThan(populateMaterialIndex)
    expect(backupCreateSource).not.toContain('FROM material_categories')
    expect(backupCreateMaterialsSource).toContain('FROM material_categories')
    expect(backupCreateHistorySource).toContain('FROM generation_history h')
    expect(backupCreateSettingsSource).toContain('FROM background_assets')
    expect(backupCreateLearningFeedbackSource).toContain('FROM learning_sessions')
  })

  it('keeps backup restore writes and media cleanup in their original order', () => {
    const transactionIndex = backupRestoreSource.indexOf('await conn.beginTransaction()')
    const materialsIndex = backupRestoreSource.indexOf('await restoreBackupMaterials')
    const settingsIndex = backupRestoreSource.indexOf('await restoreBackupSettings')
    const historyIndex = backupRestoreSource.indexOf('await restoreBackupHistory')
    const learningIndex = backupRestoreSource.indexOf('await restoreBackupLearningAndFeedback')
    const tagIndex = backupRestoreSource.indexOf('await rebuildTagIndex')
    const afterRestoreHookIndex = backupRestoreSource.indexOf('await options.afterRestore?.')
    const commitIndex = backupRestoreSource.indexOf('await conn.commit()')
    const cacheCleanupIndex = backupRestoreSource.indexOf('clearMediaRuntimeCaches()')
    const fileCleanupIndex = backupRestoreSource.indexOf('await removeUnreferencedMaterialFiles')
    expect(transactionIndex).toBeGreaterThan(-1)
    expect(materialsIndex).toBeGreaterThan(transactionIndex)
    expect(settingsIndex).toBeGreaterThan(materialsIndex)
    expect(historyIndex).toBeGreaterThan(settingsIndex)
    expect(learningIndex).toBeGreaterThan(historyIndex)
    expect(tagIndex).toBeGreaterThan(learningIndex)
    expect(afterRestoreHookIndex).toBeGreaterThan(tagIndex)
    expect(commitIndex).toBeGreaterThan(afterRestoreHookIndex)
    expect(cacheCleanupIndex).toBeGreaterThan(commitIndex)
    expect(fileCleanupIndex).toBeGreaterThan(cacheCleanupIndex)
    expect(backupRestoreSource).toContain('await conn.rollback()')
  })

  it('keeps the server command context as a composition entry', () => {
    expect(coreRuntimeSource).toContain("from './random-command-runtime.mjs'")
    expect(coreRuntimeSource).toContain("from './request-audit-context.mjs'")
    expect(coreRuntimeSource).not.toContain('function materialRandomCandidates(')
    expect(coreRuntimeSource).not.toContain('function actorLabel(')
    expect(randomCommandRuntimeSource).toContain('export function normalizeRandomRulePayload(')
    expect(requestAuditContextSource).toContain('export function sourceDeviceLabel(')
  })

  it('saves settings and derived memory parameters atomically', () => {
    const browserSave = accessRepositorySource.slice(
      accessRepositorySource.indexOf('async save_app_settings'),
      accessRepositorySource.indexOf('\\n    },', accessRepositorySource.indexOf('async save_app_settings')),
    )
    expect(browserSave).toContain('await conn.beginTransaction()')
    expect(browserSave).toContain('await conn.commit()')
    expect(browserSave).toContain('await conn.rollback()')
    expect(browserSave).toContain('mutationRequestAlreadyApplied')
    expect(browserSave).toContain("commandName: 'save_app_settings'")
  })

  it('reuses nested database leases and keeps root credentials out of the app service', () => {
    expect(migrationsSource).toContain("new AsyncLocalStorage()")
    expect(migrationsSource).toContain('connectionScope.run(scope')
    const appService = composeSource.slice(composeSource.indexOf('\n  app:'), composeSource.indexOf('\n  caddy:'))
    expect(composeSource).toContain('server/db/provision-docker-database.mjs')
    expect(appService).not.toContain('MYSQL_ROOT_PASSWORD')
  })

  it('accepts stable offline request ids and recognizes replays', async () => {
    const conn = {
      execute: (sql: string) => Promise.resolve(sql.startsWith('INSERT IGNORE')
        ? [{ affectedRows: 0 }]
        : [[{ command_name: 'add_items', request_hash: 'hash' }]]),
      query: () => Promise.resolve([{ affectedRows: 0 }]),
    }
    expect(normalizeClientRequestId('offline-material-1')).toBe('offline-material-1')
    await expect(mutationRequestAlreadyApplied(conn, {
      requestId: 'offline-material-1',
      commandName: 'add_items',
      requestHash: 'hash',
    })).resolves.toBe(true)
  })
})
