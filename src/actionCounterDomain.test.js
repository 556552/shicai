import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSqliteConnection } from '../server/db/sqlite.mjs'
import { createActionCountersRepository } from '../server/domain/actioncounters.repository.mjs'
import { loadBackupActionCounters, restoreBackupActionCounters } from '../server/runtime/backup-action-counters.mjs'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'

const temporaryDirectories = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('action counter domain', () => {
  it('separates configuration, idempotent increments, reset epochs, and backup', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'shicai-action-counter-'))
    temporaryDirectories.push(directory)
    const connection = await createSqliteConnection({ path: path.join(directory, 'counter.sqlite') })
    try {
      await SCHEMA_MIGRATIONS.find((migration) => migration.version === 26).up(connection)
      await SCHEMA_MIGRATIONS.find((migration) => migration.version === 66).up(connection)
      await SCHEMA_MIGRATIONS.find((migration) => migration.version === 82).up(connection)
      const repository = createActionCountersRepository({
        withConfiguredConn: (handler) => handler(connection),
        withConfiguredReadConn: (handler) => handler(connection),
      })
      const scope = { scopeType: 'global', scopeKey: 'topbar' }
      expect(await repository.load_action_counter(scope)).toMatchObject({
        ...scope,
        clickCount: 0,
        configRevision: 0,
        counterEpoch: 1,
      })
      expect(await repository.increment_action_counter({
        scopeType: 'module', scopeKey: 'materials', delta: 2, expectedCounterEpoch: 1,
        requestId: 'action-increment:new-scope',
      })).toMatchObject({ scopeType: 'module', scopeKey: 'materials', clickCount: 2 })

      const configPayload = {
        ...scope,
        actionWords: ['点击', '踩'],
        animationEnabled: true,
        effectPreset: 'float',
        expectedConfigRevision: 0,
        hapticEnabled: false,
        note: '整理素材',
        requestId: 'action-config:domain-test',
      }
      const configured = await repository.save_action_counter_config(configPayload)
      expect(configured).toMatchObject({ note: '整理素材', actionWords: ['点击', '踩'], configRevision: 1 })
      expect((await repository.save_action_counter_config(configPayload)).configRevision).toBe(1)

      const incrementPayload = {
        ...scope,
        delta: 5,
        expectedCounterEpoch: 1,
        requestId: 'action-increment:domain-test',
      }
      expect((await repository.increment_action_counter(incrementPayload)).clickCount).toBe(5)
      expect((await repository.increment_action_counter(incrementPayload)).clickCount).toBe(5)
      expect((await repository.increment_action_counter({
        ...incrementPayload,
        delta: 3,
        requestId: 'action-increment:second-test',
      })).clickCount).toBe(8)

      const resetPayload = { ...scope, expectedCounterEpoch: 1, requestId: 'action-reset:domain-test' }
      expect(await repository.reset_action_counter(resetPayload)).toMatchObject({ clickCount: 0, counterEpoch: 2 })
      expect(await repository.reset_action_counter(resetPayload)).toMatchObject({ clickCount: 0, counterEpoch: 2 })
      await expect(repository.increment_action_counter({
        ...incrementPayload,
        expectedCounterEpoch: 1,
        requestId: 'action-increment:stale-test',
      })).rejects.toMatchObject({ code: 'REVISION_CONFLICT' })

      const actionCounters = await loadBackupActionCounters(connection)
      await repository.increment_action_counter({
        ...incrementPayload,
        delta: 2,
        expectedCounterEpoch: 2,
        requestId: 'action-increment:after-backup',
      })
      await restoreBackupActionCounters(connection, { actionCounters })
      expect(await repository.load_action_counter(scope)).toMatchObject({ clickCount: 0, counterEpoch: 2, note: '整理素材' })
    } finally {
      connection.close()
    }
  })
})
