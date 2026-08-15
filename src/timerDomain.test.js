import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSqliteConnection } from '../server/db/sqlite.mjs'
import { createTimersRepository } from '../server/domain/timers.repository.mjs'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'
import { loadBackupTimers, restoreBackupTimers } from '../server/runtime/backup-timers.mjs'

const temporaryDirectories = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('timer domain', () => {
  it('persists one recoverable timer and keeps completed history', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'shicai-timer-'))
    temporaryDirectories.push(directory)
    const connection = await createSqliteConnection({ path: path.join(directory, 'timer.sqlite') })
    try {
      await SCHEMA_MIGRATIONS.find((migration) => migration.version === 26).up(connection)
      await SCHEMA_MIGRATIONS.find((migration) => migration.version === 65).up(connection)
      await SCHEMA_MIGRATIONS.find((migration) => migration.version === 67).up(connection)
      const repository = createTimersRepository({
        withConfiguredConn: (handler) => handler(connection),
        withConfiguredReadConn: (handler) => handler(connection),
      })
      const started = await repository.start_timer({
        clientSessionId: 'timer-session:domain-test',
        contextLabel: '工作',
        contextModule: 'materials',
        mode: 'countup',
        name: '整理素材',
        requestId: 'timer-start:domain-test',
        startedAtMs: Date.now() - 2_000,
        targetDurationMs: 60_000,
      })
      expect(started.activeSession).toMatchObject({ mode: 'countup', name: '整理素材', status: 'running', revision: 1 })

      const paused = await repository.pause_timer({
        id: started.activeSession.id,
        expectedRevision: 1,
        requestId: 'timer-pause:domain-test',
      })
      expect(paused.activeSession.status).toBe('paused')
      expect(paused.activeSession.accumulatedMs).toBeGreaterThanOrEqual(1_500)

      const resumed = await repository.resume_timer({
        id: paused.activeSession.id,
        expectedRevision: 2,
        requestId: 'timer-resume:domain-test',
      })
      expect(resumed.activeSession.status).toBe('running')

      const completed = await repository.finish_timer({
        id: resumed.activeSession.id,
        expectedRevision: 3,
        name: '整理素材',
        note: '已完成分类',
        requestId: 'timer-finish:domain-test',
      })
      expect(completed.activeSession).toBeNull()
      expect(completed.recentRecords[0]).toMatchObject({ status: 'completed', note: '已完成分类' })

      const page = await repository.list_timer_records({ limit: 50, offset: 0, search: '整理', status: 'completed' })
      expect(page).toMatchObject({ total: 1, hasMore: false })
      expect(page.items).toHaveLength(1)

      const countdown = await repository.start_timer({
        clientSessionId: 'timer-session:countdown-test',
        contextLabel: '工作',
        contextModule: 'materials',
        mode: 'countdown',
        name: '倒计时测试',
        requestId: 'timer-start:countdown-test',
        startedAtMs: Date.now(),
        targetDurationMs: 60_000,
      })
      expect(countdown.activeSession).toMatchObject({ mode: 'countdown', targetDurationMs: 60_000 })
      await repository.discard_timer({
        id: countdown.activeSession.id,
        expectedRevision: 1,
        requestId: 'timer-discard:countdown-test',
      })

      await repository.start_timer({
        clientSessionId: 'timer-session:backup-test',
        contextLabel: '工作',
        contextModule: 'materials',
        mode: 'open_ended',
        name: '备份中的计时',
        requestId: 'timer-start:backup-test',
        startedAtMs: Date.now() - 1_000,
        targetDurationMs: null,
      })
      const backup = await loadBackupTimers(connection)
      await restoreBackupTimers(connection, backup)
      const restored = await repository.load_timer_state()
      expect(restored.activeSession).toMatchObject({ mode: 'open_ended', name: '备份中的计时', status: 'paused' })
      expect(restored.activeSession.runningSinceMs).toBeNull()
    } finally {
      connection.close()
    }
  })

  it('uses bounded numeric pagination without MySQL LIMIT statement parameters', async () => {
    const statements = []
    const repository = createTimersRepository({
      withConfiguredConn: (handler) => handler({
        execute: async (sql, params) => {
          statements.push({ sql, params })
          return sql.includes('COUNT(*)') ? [[{ total: 0 }]] : [[]]
        },
      }),
    })

    await repository.list_timer_records({ limit: 1_000, offset: -10, search: '', status: 'all' })
    expect(statements[1].sql).toContain('LIMIT 100 OFFSET 0')
    expect(statements[1].sql).not.toContain('LIMIT ?')
    expect(statements[1].params).toEqual([])
  })
})
