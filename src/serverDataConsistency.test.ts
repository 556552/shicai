import { describe, expect, it } from 'vitest'
import { mutationRequestAlreadyApplied, normalizeClientRequestId } from '../server/runtime/idempotency.mjs'
import materialsRepositorySource from '../server/domain/materials.repository.mjs?raw'
import accessRepositorySource from '../server/domain/access.repository.mjs?raw'
import backupCoreSource from '../server/runtime/core.mjs?raw'
import migrationsSource from '../server/db/migrations.mjs?raw'
import composeSource from '../docker-compose.yml?raw'
import tauriSettingsSource from '../src-tauri/src/system_commands.rs?raw'

describe('browser data consistency guards', () => {
  it('keeps group invariants and deduplication checks behind row locks', () => {
    expect(materialsRepositorySource).toContain('ORDER BY id FOR UPDATE')
    expect(materialsRepositorySource).toContain('deleted_at IS NULL FOR UPDATE')
  })

  it('creates backups inside a consistent snapshot', () => {
    expect(backupCoreSource).toContain('START TRANSACTION WITH CONSISTENT SNAPSHOT')
  })

  it('saves settings and derived memory parameters atomically on both backends', () => {
    const browserSave = accessRepositorySource.slice(
      accessRepositorySource.indexOf('async save_app_settings'),
      accessRepositorySource.indexOf('\\n    },', accessRepositorySource.indexOf('async save_app_settings')),
    )
    expect(browserSave).toContain('await conn.beginTransaction()')
    expect(browserSave).toContain('await conn.commit()')
    expect(browserSave).toContain('await conn.rollback()')
    expect(tauriSettingsSource).toMatch(
      /save_app_settings_data[\s\S]{0,3000}begin_transaction\(&mut conn[\s\S]{0,3000}commit_transaction\(&mut conn[\s\S]{0,3000}rollback_transaction\(&mut conn\)/,
    )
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
