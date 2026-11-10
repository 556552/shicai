import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createReliableRandomSchema } from './reliable-random-schema.mjs'
import { executeReliableDraw as drawV1, initialReliableState } from './reliable-random-engine.mjs'
import { createReliableRandomRepository, reliableRandomHash, verifyReliableRandomSnapshot } from '../domain/reliablerandom.repository.mjs'
import { loadBackupReliableRandom, prepareReliableRandomRestore, restoreBackupReliableRandom } from './reliable-random-backup.mjs'

async function fixture() {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createReliableRandomSchema(conn)
  return { conn, commands: createReliableRandomRepository({ withConfiguredConn: handler => handler(conn) }) }
}

test('v1 receipts remain immutable while future draws and cross-version backups use their recorded algorithms', async () => {
  const source = await fixture(), target = await fixture()
  try {
    const input = { name: '既有会话', candidates: [{ id: 'a', value: '甲' }, { id: 'b', value: '乙' }], maxWinsPerKey: 0 }
    const session = await source.commands.create_reliable_random_session({ requestId: 'legacy-session-request', input })
    const beforeState = initialReliableState(), seed = 'legacy-saved-seed'
    const result = drawV1(session.config, beforeState, seed)
    const snapshot = JSON.stringify({ version: 1, algorithm: 'reliable-v1', config: session.config, beforeState, seed, expectedResult: result })
    const [saved] = await source.conn.execute(`INSERT INTO reliable_random_draws
      (session_id, request_id, round_number, algorithm, snapshot_json, snapshot_hash, result_json, guaranteed, created_at_ms)
      VALUES (?, ?, 1, ?, ?, ?, ?, 0, ?)`, [session.id, 'legacy-draw-request', 'reliable-v1', snapshot, reliableRandomHash(snapshot), JSON.stringify(result), 1])
    await source.conn.execute('UPDATE reliable_random_sessions SET state_json = ?, round_number = 1 WHERE id = ?', [JSON.stringify(result.nextState), session.id])
    assert.equal((await source.commands.create_reliable_random_session({ requestId: 'legacy-session-request', input })).id, session.id)
    const replay = await source.commands.replay_reliable_random_draw({ id: saved.insertId })
    assert.deepEqual(replay.result, result)
    assert.equal((await source.commands.draw_reliable_random({ sessionId: session.id, requestId: 'legacy-draw-request' })).algorithm, 'reliable-v1')
    const next = await source.commands.draw_reliable_random({ sessionId: session.id, requestId: 'upgraded-draw-request' })
    assert.equal(next.algorithm, 'reliable-v2')
    assert.equal(next.round, 2)
    assert.deepEqual((await source.commands.replay_reliable_random_draw({ id: saved.insertId })).result, result)
    const backup = { reliableRandom: await loadBackupReliableRandom(source.conn) }
    const prepared = prepareReliableRandomRestore(backup)
    await target.conn.beginTransaction()
    await restoreBackupReliableRandom(target.conn, prepared)
    await target.conn.commit()
    const restored = (await target.commands.list_reliable_random_sessions()).items[0]
    const history = await target.commands.list_reliable_random_draws({ sessionId: restored.id })
    assert.deepEqual(history.items.map(item => item.algorithm), ['reliable-v2', 'reliable-v1'])
    for (const row of history.items) assert.equal((await target.commands.replay_reliable_random_draw({ id: row.id })).verified, true)
    for (const algorithm of [undefined, 'reliable-v3', '__proto__']) {
      const invalid = JSON.stringify({ ...JSON.parse(snapshot), algorithm })
      assert.throws(() => verifyReliableRandomSnapshot(invalid, reliableRandomHash(invalid)), /版本/)
    }
  } finally { await source.conn.end(); await target.conn.end() }
})