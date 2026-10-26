import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createSqliteConnection } from '../server/db/sqlite.mjs'
import { createActionCountersRepository } from '../server/domain/actioncounters.repository.mjs'
import { loadBackupActionCounters, restoreBackupActionCounters } from '../server/runtime/backup-action-counters.mjs'
import { changeResourcesForCommand } from '../server/runtime/change-events.mjs'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'
import { validateCommandPayload } from '../shared/commandSchemas.mjs'
import { validateCommandResponse } from './responseContracts'
import { applyServerInvalidation, subscribeServerChanges } from './serverEvents'

const scope = { scopeType: 'global', scopeKey: 'topbar' }
const config = { ...scope, actionWords: ['开始', '继续'], animationEnabled: true, hapticEnabled: false, effectPreset: 'float', expectedConfigRevision: 0, note: '独立备注', requestId: 'metadata-config:first' }

describe('action counter names', () => {
  it('keeps omitted names distinct from an explicit clear and bounds input', () => {
    expect(validateCommandPayload('save_action_counter_config', config).name).toBeUndefined()
    expect(validateCommandPayload('save_action_counter_config', { ...config, name: '  复习练习  ' }).name).toBe('复习练习')
    expect(validateCommandPayload('save_action_counter_config', { ...config, name: '' }).name).toBe('')
    expect(() => validateCommandPayload('save_action_counter_config', { ...config, name: '名'.repeat(121) })).toThrow(/计数器名称/)
  })

  it('migrates existing rows and preserves names across legacy saves, increments, resets and backups', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'shicai-counter-name-'))
    const conn = await createSqliteConnection({ path: path.join(directory, 'counter.sqlite') })
    try {
      await SCHEMA_MIGRATIONS.find(({ version }) => version === 26).up(conn)
      await SCHEMA_MIGRATIONS.find(({ version }) => version === 66).up(conn)
      await conn.execute("INSERT INTO action_counters (scope_type, scope_key, note, action_words_json, created_at_ms, updated_at_ms) VALUES (?, ?, ?, ?, ?, ?)", ['global', 'legacy', '原有备注', '["点击"]', 1, 1])
      const migration = SCHEMA_MIGRATIONS.find(({ version }) => version === 82)
      await migration.up(conn)
      await migration.up(conn)
      const repo = createActionCountersRepository({ withConfiguredConn: (run) => run(conn) })
      expect(await repo.load_action_counter({ scopeType: 'global', scopeKey: 'legacy' })).toMatchObject({ name: '', note: '原有备注' })
      expect(await repo.save_action_counter_config({ ...config, name: '复习练习' })).toMatchObject({ name: '复习练习', note: '独立备注' })
      const saved = await repo.save_action_counter_config({ ...config, expectedConfigRevision: 1, note: '老客户端更新备注', requestId: 'metadata-config:legacy' })
      expect(saved).toMatchObject({ name: '复习练习', note: '老客户端更新备注', configRevision: 2 })
      expect(await repo.increment_action_counter({ ...scope, delta: 3, expectedCounterEpoch: 1, requestId: 'metadata-increment:first' })).toMatchObject({ name: '复习练习', clickCount: 3 })
      expect(await repo.reset_action_counter({ ...scope, expectedCounterEpoch: 1, requestId: 'metadata-reset:first' })).toMatchObject({ name: '复习练习', clickCount: 0, counterEpoch: 2 })
      const backup = await loadBackupActionCounters(conn)
      expect(backup.find((row) => row.scopeKey === 'topbar')).toMatchObject({ name: '复习练习', note: '老客户端更新备注' })
      await repo.save_action_counter_config({ ...config, name: '', expectedConfigRevision: 2, requestId: 'metadata-config:clear' })
      expect(await repo.load_action_counter(scope)).toMatchObject({ name: '', note: '独立备注' })
      await restoreBackupActionCounters(conn, { actionCounters: backup })
      expect(await repo.load_action_counter(scope)).toMatchObject({ name: '复习练习', note: '老客户端更新备注' })
      await restoreBackupActionCounters(conn, { actionCounters: backup.map(({ name, ...row }) => row) })
      expect(await repo.load_action_counter(scope)).toMatchObject({ name: '', note: '老客户端更新备注' })
    } finally {
      conn.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('carries independent names through server patches, client normalization and response checks', () => {
    const state = { ...scope, actionWords: ['点击'], animationEnabled: true, hapticEnabled: false, effectPreset: 'float', clickCount: 2, configRevision: 1, counterEpoch: 1, createdAtMs: 1, updatedAtMs: 2, lastClickedAtMs: 2, name: '练习次数', note: '每完成一题点击一次' }
    expect(validateCommandResponse('load_action_counter', state)).toBe(state)
    const { name, ...legacy } = state
    expect(validateCommandResponse('load_action_counter', legacy)).toBe(legacy)
    expect(() => validateCommandResponse('load_action_counter', { ...state, name: 12 })).toThrow(/name/)
    const changes = changeResourcesForCommand('save_action_counter_config', {}, state)
    const patch = changes.find(({ name }) => name === 'action-counter').patch
    expect(patch.actionCounter).toMatchObject({ name: '练习次数', note: '每完成一题点击一次' })
    const received = []
    const unsubscribe = subscribeServerChanges(['action-counter'], (event) => received.push(event))
    try {
      applyServerInvalidation({ type: 'invalidate', command: 'save_action_counter_config', eventId: 98001, resources: [{ name: 'action-counter', version: 98001, patch }] })
      expect(received[0].resources[0].patch.actionCounter).toMatchObject({ name: '练习次数', note: '每完成一题点击一次' })
    } finally { unsubscribe() }
  })
})