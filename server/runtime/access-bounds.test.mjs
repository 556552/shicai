import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHmac } from 'node:crypto'
import test, { after } from 'node:test'
import webPush from 'web-push'

const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-access-bounds-'))
process.env.APP_DATA_DIR = directory
process.env.ACCESS_FAILURE_SOURCE_LIMIT = '3'
process.env.ACCESS_FAILURE_WINDOW_MS = '1000'
process.env.LOCAL_DESKTOP = '1'
process.env.DESKTOP_ACCESS_PASSWORD = 'a'.repeat(64)
const vapid = webPush.generateVAPIDKeys()
process.env.WEB_PUSH_VAPID_PUBLIC_KEY = vapid.publicKey
process.env.WEB_PUSH_VAPID_PRIVATE_KEY = vapid.privateKey
after(() => rm(directory, { recursive: true, force: true }))
const access = await import('./access.mjs')
const { applyMemoryNotificationAction } = await import('./memory-notifications.mjs')
const request = (ip) => ({ headers: {}, socket: { remoteAddress: ip } })

test('failed-login sources stay bounded and expire without changing the active failure window', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 })
  for (let index = 1; index <= 3; index++) access.recordAccessFailure(request(`10.0.0.${index}`))
  const sources = access.summarizeAccessFailures(100)
  assert.deepEqual(sources.map((row) => row.key), ['10.0.0.1', '10.0.0.2', '10.0.0.3'])
  for (let count = 0; count < 10; count++) access.recordAccessFailure(request('10.0.0.3'))
  assert.throws(() => access.assertAccessNotLocked(request('10.0.0.3')), { statusCode: 429 })
  assert.throws(() => access.recordAccessFailure(request('10.0.0.4')), { statusCode: 429 })
  assert.throws(() => access.assertAccessNotLocked(request('10.0.0.4')), { statusCode: 429 })
  assert.throws(() => access.assertAccessNotLocked(request('10.0.0.3')), { statusCode: 429 })
  assert.equal(access.summarizeAccessFailures(100).length, 3)
  t.mock.timers.tick(1001)
  assert.deepEqual(access.summarizeAccessFailures(100), [])
  access.recordAccessFailure(request('10.0.0.3'))
  assert.equal(access.summarizeAccessFailures()[0].count, 1)
  assert.doesNotThrow(() => access.assertAccessNotLocked(request('10.0.0.3')))
})

test('read-only mode allows workspace queries while keeping related mutations blocked', async () => {
  await access.initializeAccessConfig()
  const req = request('127.0.0.1')
  const token = access.issueAccessToken(req, { writable: true })
  req.headers['x-access-token'] = token
  await access.saveAccessMode({ readOnly: true })
  try {
    assert.equal(access.verifyAccessToken(token, req), true)
    for (const command of [
      'list_library_files', 'get_library_file', 'load_library_file_capabilities',
      'load_quote_page', 'load_automation_state', 'load_local_automation_state',
    ]) assert.doesNotThrow(() => access.assertCommandWritable(command, req, token), command)
    for (const command of [
      'upload_library_file', 'delete_library_file', 'update_library_file_directories',
      'update_quote', 'save_automation_state', 'run_automation_task', 'create_local_automation_recipe',
    ]) assert.throws(() => access.assertCommandWritable(command, req, token), { statusCode: 403 }, command)
  } finally { await access.saveAccessMode({ readOnly: false }) }
})

test('signed notification snoozes respect read-only mode and still work after it is disabled', async () => {
  await access.initializeAccessConfig()
  const claim = { version: 1, action: 'snooze', subscription: 'a'.repeat(64), minutes: 120, expiresAt: Date.now() + 60_000 }
  const encoded = Buffer.from(JSON.stringify(claim)).toString('base64url')
  const token = `${encoded}.${createHmac('sha256', vapid.privateKey).update(encoded).digest('base64url')}`
  let writes = 0
  const conn = { execute: async (sql) => {
    if (sql.startsWith('SELECT')) return [[{ endpoint_hash: claim.subscription }]]
    writes += 1
    return [{ affectedRows: 1 }]
  } }
  await access.saveAccessMode({ readOnly: true })
  await assert.rejects(applyMemoryNotificationAction(conn, { token }), { statusCode: 403 })
  assert.equal(writes, 0)
  await access.saveAccessMode({ readOnly: false })
  assert.match((await applyMemoryNotificationAction(conn, { token })).message, /120/)
  assert.equal(writes, 1)
  await assert.rejects(applyMemoryNotificationAction(conn, { token: `${token}invalid` }), { statusCode: 403 })
  assert.equal(writes, 1)
})