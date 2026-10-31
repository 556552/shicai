import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { SqliteConnection } from '../db/sqlite.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { createMysqlConnection } from '../db/connection.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createLearningRepository } from '../domain/learning.repository.mjs'

// 显式启用本机测试库；从不读取产品连接配置，结束后删除独立数据库。
test('concurrent submissions cannot record the same learning step twice', {
  skip: !process.env.MYSQL_TEST_PORT, timeout: 20_000,
}, async () => {
  const database = `shicai_learning_test_${process.pid}_${Date.now()}`
  const config = { driver: 'mysql', host: '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database }
  const admin = await createMysqlConnection(config, false)
  const connections = []
  try {
    await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    const first = await createMysqlConnection(config)
    connections.push(first)
    for (const name of ['learning_workspace', 'adaptive_learning_review_schedule']) {
      await SCHEMA_MIGRATIONS.find((migration) => migration.name === name).up(first)
    }
    const second = await createMysqlConnection(config)
    connections.push(second)
    const repository = (conn) => createLearningRepository({ withConfiguredConn: (handler) => handler(conn) })
    const started = await repository(first).start_learning_session({ methodId: 'reflection', methodVersion: 1,
      sourceType: 'manual', sourceId: null, sourceTitle: '并发练习', goal: 'understand', durationMinutes: 15,
      steps: [{ key: 'first', action: 'reflect', title: '第一步', prompt: '' },
        { key: 'second', action: 'reflect', title: '第二步', prompt: '' }] })
    const payload = { sessionId: started.session.id, stepKey: 'first', actionType: 'reflect', response: '答案',
      score: 1, confidence: 4, usedHint: false, errorType: '', durationMs: 1000, feedback: {}, nextStep: 1, completed: false }
    let signalFirstRead
    const firstRead = new Promise((resolve) => { signalFirstRead = resolve })
    let signalSecondRead
    const secondRead = new Promise((resolve) => { signalSecondRead = resolve })
    let signalFirstFinished
    const firstFinished = new Promise((resolve) => { signalFirstFinished = resolve })
    for (const [index, conn] of connections.entries()) {
      const execute = conn.execute.bind(conn)
      let initialRead = true
      conn.execute = async (sql, values) => {
        const sessionRead = initialRead && /FROM learning_sessions\s+WHERE id = \?/.test(sql)
        if (sessionRead) {
          initialRead = false
          if (index === 1) signalSecondRead()
        }
        const result = await execute(sql, values)
        if (sessionRead && index === 0) {
          signalFirstRead()
          await secondRead
          // 两个请求都抵达步骤校验；旧普通读取会获得旧步骤，锁定读取则等待首次提交。
          await delay(80)
        }
        if (sessionRead && index === 1) await firstFinished
        return result
      }
    }
    const firstAdvance = repository(first).advance_learning_session(payload).finally(signalFirstFinished)
    await firstRead
    const results = await Promise.allSettled([firstAdvance, repository(second).advance_learning_session(payload)])
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    const failure = results.find((result) => result.status === 'rejected')
    assert.match(failure.reason.message, /学习步骤已经变化/)
    const [[count]] = await first.query('SELECT COUNT(*) AS value FROM learning_attempts WHERE session_id = ?', [started.session.id])
    assert.equal(Number(count.value), 1)
    const completed = await repository(second).advance_learning_session({ ...payload, stepKey: 'second', nextStep: 2, completed: true })
    assert.equal(completed.session.status, 'completed')
    assert.equal(completed.overview.stats.attemptCount, 2)
  } finally {
    await Promise.allSettled(connections.map((conn) => conn.end()))
    await admin.query(`DROP DATABASE IF EXISTS ${database}`)
    await admin.end()
  }
})

test('stale submissions are rejected even when a method reuses a step key', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    for (const name of ['learning_workspace', 'adaptive_learning_review_schedule']) {
      await SCHEMA_MIGRATIONS.find((migration) => migration.name === name).up(conn)
    }
    const repository = createLearningRepository({ withConfiguredConn: (handler) => handler(conn) })
    const started = await repository.start_learning_session({ methodId: 'reflection', methodVersion: 1,
      sourceType: 'manual', sourceId: null, sourceTitle: '重复练习', goal: 'understand', durationMinutes: 15,
      steps: [{ key: 'reflect', action: 'reflect', title: '第一次反思', prompt: '' },
        { key: 'reflect', action: 'reflect', title: '第二次反思', prompt: '' }] })
    const payload = { sessionId: started.session.id, stepKey: 'reflect', actionType: 'reflect', response: '答案',
      score: 1, confidence: 4, usedHint: false, errorType: '', durationMs: 1000, feedback: {}, nextStep: 1, completed: false }
    await repository.advance_learning_session(payload)
    await assert.rejects(repository.advance_learning_session(payload), /学习步骤已经变化/)
    const completed = await repository.advance_learning_session({ ...payload, nextStep: 2, completed: true })
    assert.equal(completed.session.currentStep, 2)
    assert.equal(completed.overview.stats.attemptCount, 2)
  } finally { await conn.end() }
})