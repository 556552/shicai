import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'

const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const schemaUrl = dataUrl(`let writer;
export const setWriter = (value) => { writer = value };
export const withConfiguredConn = (handler) => writer(handler);
export const withConfiguredReadConn = withConfiguredConn;`)
const { setWriter } = await import(schemaUrl)
const sourceUrl = new URL('./automation-scheduler.mjs', import.meta.url)
// 只替换连接边界；实际 ready 探测、事件排队、领取和执行仍使用完整调度器代码。
const source = (await readFile(sourceUrl, 'utf8')).replace(/from '(\.\.?\/[^']+)'/g, (_match, relative) =>
  `from '${relative === './schema.mjs' ? schemaUrl : new URL(relative, sourceUrl).href}'`)
const { runAutomationSchedulerOnce } = await import(dataUrl(source))

function fixture() {
  const database = new DatabaseSync(':memory:')
  database.exec(`
    CREATE TABLE automation_tasks (
      kind TEXT PRIMARY KEY, enabled INTEGER DEFAULT 1, interval_minutes INTEGER DEFAULT 15,
      max_retries INTEGER DEFAULT 3, retry_count INTEGER DEFAULT 0, next_run_at TEXT,
      next_retry_at TEXT, last_run_at TEXT, last_status TEXT DEFAULT 'idle', last_message TEXT,
      locked_by TEXT, locked_at TEXT, pending_event INTEGER DEFAULT 0, last_event_id INTEGER DEFAULT 1,
      queued_trigger TEXT, config_json TEXT DEFAULT '{}', updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE import_sessions (id INTEGER PRIMARY KEY, status TEXT, saved_count INTEGER, deleted_at TEXT);
    CREATE TABLE automation_run_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, task_kind TEXT, trigger_source TEXT, attempt INTEGER,
      status TEXT, started_at TEXT DEFAULT CURRENT_TIMESTAMP, completed_at TEXT, message TEXT, details_json TEXT
    );
    INSERT INTO automation_tasks (kind) VALUES ('post_import_rules');
    INSERT INTO import_sessions VALUES (1, 'completed', 2, NULL);
  `)
  const connection = new SqliteConnection(database, ':memory:')
  const counts = { reads: 0, writes: 0, actions: 0 }
  setWriter(async (handler) => { counts.writes += 1; return handler(connection) })
  return {
    database,
    counts,
    poll: () => runAutomationSchedulerOnce({
      apply_auto_tag_rules: async () => { counts.actions += 1; return { message: '已应用规则' } },
      clear_history: async () => { counts.actions += 1; return { message: '已清理历史' } },
    }, {
      withConfiguredReadConn: async (handler) => { counts.reads += 1; return handler(connection) },
    }),
  }
}

for (const [name, status, savedCount, deletedAt] of [
  ['zero saved items', 'completed', 0, null],
  ['deleted completed session', 'completed', 4, '2026-01-01 00:00:00'],
  ['failed session', 'failed', 4, null],
  ['cancelled session', 'cancelled', 4, null],
]) {
  test(`automation stays read-only across repeated polls with a newer ${name}`, async () => {
    const current = fixture()
    try {
      current.database.prepare('INSERT INTO import_sessions VALUES (2, ?, ?, ?)').run(status, savedCount, deletedAt)
      for (let poll = 0; poll < 3; poll += 1) assert.equal(await current.poll(), false)
      assert.deepEqual(current.counts, { reads: 3, writes: 0, actions: 0 })
      assert.equal(current.database.prepare('SELECT last_event_id FROM automation_tasks').get().last_event_id, 1)
    } finally { current.database.close() }
  })
}

test('a valid completed import still runs once when a newer deleted or empty import exists', async () => {
  const current = fixture()
  try {
    current.database.exec(`INSERT INTO import_sessions VALUES
      (2, 'completed', 1, NULL), (3, 'completed', 0, NULL), (4, 'completed', 5, '2026-01-01 00:00:00')`)
    assert.equal(await current.poll(), true)
    assert.equal(current.counts.actions, 1)
    const task = current.database.prepare('SELECT last_event_id, last_status, pending_event FROM automation_tasks').get()
    assert.deepEqual({ ...task }, { last_event_id: 2, last_status: 'success', pending_event: 0 })
    const writeCount = current.counts.writes
    assert.equal(await current.poll(), false)
    assert.equal(current.counts.writes, writeCount, 'handled imports must not reopen write transactions')
    assert.equal(current.counts.actions, 1)
  } finally { current.database.close() }
})

test('pending import events and due scheduled tasks retain their executable paths', async () => {
  for (const pendingEvent of [true, false]) {
    const current = fixture()
    try {
      if (pendingEvent) current.database.exec('UPDATE automation_tasks SET pending_event = 1')
      else current.database.exec(`UPDATE automation_tasks SET enabled = 0;
        INSERT INTO automation_tasks (kind, next_run_at) VALUES ('history_cleanup', '2026-01-01 00:00:00')`)
      assert.equal(await current.poll(), true)
      assert.equal(current.counts.actions, 1)
      assert.equal(current.database.prepare("SELECT COUNT(*) AS total FROM automation_run_logs WHERE status = 'success'").get().total, 1)
    } finally { current.database.close() }
  }
})