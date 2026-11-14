import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadGroups, loadMaterialCategories } from './app-data.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { publicHttpError } from '../utils/errors.mjs'

async function harness() {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const state = { failRefresh: false, failWrite: false, writes: 0 }
  const record = async () => {
    if (state.failWrite) { state.failWrite = false; throw new Error('写入失败') }
    state.writes += 1
  }
  const commands = createMaterialsRepository({
    actorLabel: () => 'test', sourceDeviceLabel: () => 'test',
    nonEmptyName: (name) => name.trim(),
    withConfiguredConn: (handler) => handler(conn),
    writeDataVersion: record, writeOperationJournal: record,
    appData: async () => {
      if (state.failRefresh) { state.failRefresh = false; throw new Error('目录刷新失败') }
      return { groups: await loadGroups(conn, { includeDisplayFeedback: false }), categories: await loadMaterialCategories(conn) }
    },
  })
  return { conn, commands, state }
}

const cases = [
  { command: 'create_group', idKey: 'groupId', table: 'material_groups', contentMode: 'direct' },
  { command: 'create_group', idKey: 'groupId', table: 'material_groups', contentMode: 'modules' },
  { command: 'create_material_category', idKey: 'createdCategoryId', table: 'material_categories' },
]

for (const entry of cases) {
  test(`${entry.command} ${entry.contentMode ?? ''} replays its committed ID after a lost creation response`, async () => {
    const { conn, commands, state } = await harness()
    try {
      const payload = validateCommandPayload(entry.command, { name: '临时收藏', contentMode: entry.contentMode, requestId: 'creation-receipt-0001' })
      state.failRefresh = true
      await assert.rejects(commands[entry.command](payload, {}), (error) => {
        assert.equal(publicHttpError(error).statusCode, 503)
        assert.match(error.cause.message, /目录刷新失败/)
        return true
      })
      const [[created]] = await conn.execute(`SELECT id FROM ${entry.table} WHERE name = ?`, [payload.name])
      assert.ok(created.id > 0)
      const result = await commands[entry.command](payload, {})
      assert.equal(result[entry.idKey], Number(created.id))
      assert.equal(state.writes, 1)
      await assert.rejects(commands[entry.command]({ ...payload, name: '不同内容' }, {}), /不同内容使用/)
      const other = entry.command === 'create_group' ? 'create_material_category' : 'create_group'
      await assert.rejects(commands[other]({ name: payload.name, requestId: payload.requestId }, {}), /不同内容使用/)
      // 旧目标删除后也只回放原 ID，不能新建同名替代品。
      await conn.execute(`DELETE FROM ${entry.table} WHERE id = ?`, [created.id])
      const missing = await commands[entry.command](payload, {})
      assert.equal(missing[entry.idKey], Number(created.id))
      const [remaining] = await conn.execute(`SELECT id FROM ${entry.table} WHERE name = ?`, [payload.name])
      assert.equal(remaining.length, 0)
      assert.equal(state.writes, 1)
    } finally { await conn.end() }
  })
}

for (const entry of [cases[0], cases[2]]) {
  test(`${entry.command} rolls back its request receipt with the creation transaction`, async () => {
    const { conn, commands, state } = await harness()
    try {
      const payload = { name: '事务回滚', requestId: 'creation-rollback-0001' }
      state.failWrite = true
      await assert.rejects(commands[entry.command](payload, {}), /写入失败/)
      const [failed] = await conn.execute(`SELECT id FROM ${entry.table} WHERE name = ?`, [payload.name])
      const [requests] = await conn.execute('SELECT request_id FROM mutation_requests WHERE request_id = ?', [payload.requestId])
      const [receipts] = await conn.execute('SELECT request_id FROM material_batch_receipts WHERE request_id = ?', [payload.requestId])
      assert.equal(failed.length + requests.length + receipts.length, 0)
      assert.ok((await commands[entry.command](payload, {}))[entry.idKey] > 0)
      // 未传请求 ID 的调用继续按旧规则创建，并保持原来的同名约束。
      const legacy = await commands[entry.command]({ name: '兼容创建' }, {})
      assert.ok(legacy[entry.idKey] > 0)
      await assert.rejects(commands[entry.command]({ name: '兼容创建' }, {}), /名称已存在/)
    } finally { await conn.end() }
  })

  test(`${entry.command} validates its optional creation request ID`, () => {
    assert.equal(validateCommandPayload(entry.command, { name: '校验', requestId: 'creation-valid-0001' }).requestId, 'creation-valid-0001')
    assert.throws(() => validateCommandPayload(entry.command, { name: '校验', requestId: 'bad id' }), /请求编号/)
    assert.throws(() => validateCommandPayload(entry.command, { name: '校验', requestId: 'x'.repeat(81) }), /请求编号/)
    assert.equal(validateCommandPayload(entry.command, { name: '校验' }).requestId, undefined)
  })
}

for (const entry of [cases[0], cases[2]]) {
  test(`${entry.command} recovers before validating a parent deleted after creation`, async () => {
    const { conn, commands, state } = await harness()
    try {
      const parent = await commands[entry.command]({ name: '原父位置', contentMode: 'modules' }, {})
      const parentId = parent[entry.idKey]
      const payload = { name: '待确认位置', requestId: 'creation-parent-0001', ...(entry.command === 'create_group' ? { parentGroupId: parentId } : { parentId }) }
      state.failRefresh = true
      await assert.rejects(commands[entry.command](payload, {}), { statusCode: 503 })
      const [[created]] = await conn.execute(`SELECT id FROM ${entry.table} WHERE name = ?`, [payload.name])
      // 分类删除会先提升子目录；模拟另一客户端完成该删除。
      if (entry.command === 'create_material_category') await conn.execute('UPDATE material_categories SET parent_id = NULL WHERE parent_id = ?', [parentId])
      await conn.execute(`DELETE FROM ${entry.table} WHERE id = ?`, [parentId])
      assert.equal((await commands[entry.command](payload, {}))[entry.idKey], Number(created.id))
      assert.equal(state.writes, 2)
      // 已处理但缺回执时不允许重复创建，也不能向客户端宣称请求未受理。
      await conn.execute('DELETE FROM material_batch_receipts WHERE request_id = ?', [payload.requestId])
      await assert.rejects(commands[entry.command](payload, {}), { statusCode: 503 })
      assert.equal(state.writes, 2)
    } finally { await conn.end() }
  })
}