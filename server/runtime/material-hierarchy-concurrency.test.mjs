import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'material-hierarchy-concurrency-'))
process.env.APP_DATA_DIR = directory
after(() => rm(directory, { recursive: true, force: true }))
const { createMysqlConnection } = await import('../db/connection.mjs')
const { runSchemaMigrations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createServerCommandContext } = await import('./core.mjs')
const { createMaterialsRepository } = await import('../domain/materials.repository.mjs')
const { createImportsRepository } = await import('../domain/imports.repository.mjs')
const { createLibraryFilesRepository } = await import('../domain/libraryfiles.repository.mjs')
const { createMaterialGroupHierarchyCommands } = await import('./material-group-hierarchy-commands.mjs')

/** 在实际写 SQL 前暂停：此时入口必须已持有目标库锁，模式修改不能抢先完成。 */
function pausedConnection(conn, pattern) {
  let entered, release
  const reached = new Promise((resolve) => { entered = resolve })
  const gate = new Promise((resolve) => { release = resolve })
  let paused = false
  const proxy = new Proxy(conn, { get(target, key) {
    const value = Reflect.get(target, key)
    if (key === 'query' || key === 'execute') return async (sql, args) => {
      if (!paused && pattern.test(typeof sql === 'string' ? sql : sql.sql)) { paused = true; entered(); await gate }
      return value.call(target, sql, args)
    }
    return typeof value === 'function' ? value.bind(target) : value
  } })
  return { conn: proxy, reached, release }
}

for (const kind of ['items', 'files', 'imports']) {
  test(`MySQL ${kind} write and restrictive mode change serialize on the same library lock`, { skip: !process.env.MYSQL_TEST_PORT }, async (t) => {
    const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
      user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_mode_${kind}_${process.pid}_${Date.now()}` }
    const admin = await createMysqlConnection(config, false)
    let writer, modifier, paused
    const pending = []
    try {
      await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
      writer = await createMysqlConnection(config)
      await runSchemaMigrations(writer, SCHEMA_MIGRATIONS)
      modifier = await createMysqlConnection(config)
      const [created] = await writer.execute("INSERT INTO material_groups (name, content_mode) VALUES ('并发目标', 'mixed')")
      const id = Number(created.insertId)
      const pattern = { items: /INSERT INTO material_items/, files: /UPDATE library_files SET group_id/, imports: /INSERT IGNORE INTO import_sessions/ }[kind]
      paused = pausedConnection(writer, pattern)
      const context = { ...createServerCommandContext(), actorLabel: () => 'test', sourceDeviceLabel: () => 'test', withConfiguredConn: (run) => run(paused.conn), appData: async () => ({}), writeOperationJournal: async () => {} }
      let write
      if (kind === 'items') write = () => createMaterialsRepository(context).add_items({ groupId: id, rawText: '并发素材', autoDeduplicate: false, requestId: 'mode-write-items' }, {})
      if (kind === 'imports') write = () => createImportsRepository(context).create_import_session({ targetGroupId: id, sessionKey: 'mode-write-imports', sourceType: 'text', totalCount: 1 })
      if (kind === 'files') {
        // 锁测试只用单次写入，隔离预览轮询，防止用例结束后继续访问已关闭的连接。
        t.mock.timers.enable({ apis: ['setInterval'] })
        const [file] = await writer.execute(`INSERT INTO library_files (group_id, file_name, relative_path, mime_type, file_size, content_hash, file_path, preview_kind, preview_status)
          VALUES (1, 'existing.bin', 'existing.bin', 'application/octet-stream', 1, 'test-hash', 'uploads/library-files/test/existing.bin', 'unsupported', 'ready')`)
        write = () => createLibraryFilesRepository(context).move_library_file({ id: Number(file.insertId), groupId: id }, {})
      }
      const writeResult = write().then((value) => ({ value }), (error) => ({ error }))
      pending.push(writeResult)
      await Promise.race([paused.reached, writeResult.then((result) => { if (result.error) throw result.error; throw new Error('write did not acquire the expected target lock') })])
      const modeCommands = createMaterialGroupHierarchyCommands({ ...context, withConfiguredConn: (run) => run(modifier), writeDataVersion: async () => {} })
      let finished = false
      const change = modeCommands.set_group_content_mode({ id, contentMode: 'modules', requestId: `mode-change-${kind}` }, {})
        .then((value) => ({ value }), (error) => ({ error })).finally(() => { finished = true })
      pending.push(change)
      await new Promise((resolve) => setTimeout(resolve, 30))
      assert.equal(finished, false, 'mode change must wait until the ongoing writer commits')
      paused.release()
      const written = await writeResult
      if (written.error) throw written.error
      const changed = await change
      assert.ok(changed.error, 'a committed writer must prevent removing the storage capability')
      assert.match(changed.error.message, kind === 'imports' ? /未结束的导入/ : /素材或原文件/)
      assert.equal((await writer.execute('SELECT content_mode FROM material_groups WHERE id = ?', [id]))[0][0].content_mode, 'mixed')
      const [[receipt]] = await writer.execute('SELECT COUNT(*) AS count FROM mutation_requests WHERE request_id = ?', [`mode-change-${kind}`])
      assert.equal(Number(receipt.count), 0, 'failed conversion rolls back its idempotency marker')
    } finally {
      paused?.release()
      await Promise.allSettled(pending)
      await writer?.rollback().catch(() => {})
      await modifier?.rollback().catch(() => {})
      await writer?.end(); await modifier?.end()
      await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``)
      await admin.end()
    }
  })
}