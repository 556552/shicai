import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createPreviewControlService } from './preview-control.mjs'
import { sendJson } from './http.mjs'

async function endpoint(action, options = {}) {
  const service = createPreviewControlService(options)
  const server = http.createServer((req, res) => {
    service.serve(req, res, new URL(req.url, 'http://localhost'), (request, response, scope) => {
      assert.equal(scope, 'load_app_data')
      if (request.headers['x-test-auth'] === 'allowed') return true
      sendJson(response, 401, { error: 'authentication required' }); return false
    }).then((handled) => { if (!handled) { res.writeHead(404); res.end() } }).catch((error) => res.destroy(error))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}/api/preview-control/`
  const request = (route, body, authorized = true, signal) => fetch(`${base}${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(authorized ? { 'x-test-auth': 'allowed' } : {}) },
    body: JSON.stringify(body), signal,
  })
  const post = async (...args) => {
    const response = await request(...args)
    return { status: response.status, body: await response.json() }
  }
  try { await action({ post, request, base }) } finally {
    service.close()
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections() })
  }
}

async function stream(request, session) {
  const controller = new AbortController()
  const response = await request('events', session, true, controller.signal)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-accel-buffering'), 'no')
  assert.equal(response.headers.get('cache-control'), 'no-store, no-transform')
  const events = []
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffered = ''
  const reading = (async () => {
    while (true) {
      const { value, done } = await reader.read()
      if (done) return
      buffered += decoder.decode(value, { stream: true })
      let boundary
      while ((boundary = buffered.indexOf('\n\n')) >= 0) {
        const message = buffered.slice(0, boundary)
        buffered = buffered.slice(boundary + 2)
        const type = /^event: (.+)$/m.exec(message)?.[1]
        const data = /^data: (.+)$/m.exec(message)?.[1]
        if (type && data) events.push({ type, data: JSON.parse(data) })
      }
    }
  })().catch((error) => { if (error.name !== 'AbortError') throw error })
  return { events, async next(type) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const index = events.findIndex((event) => event.type === type)
      if (index >= 0) return events.splice(index, 1)[0].data
      await delay(5)
    }
    throw new Error(`missing ${type} event`)
  }, async close() { controller.abort(); await reading } }
}

async function connected(api) {
  const created = await api.post('create', { previewId: 'preview-test', count: 100 })
  assert.equal(created.status, 200)
  const owner = { sessionId: created.body.sessionId, ownerToken: created.body.ownerToken }
  const events = await stream(api.request, owner)
  const ready = await events.next('ready')
  assert.equal(ready.paused, true)
  assert.equal(ready.serverTime > 0, true)
  const paired = await api.post('pair', { sessionId: owner.sessionId, pairingCode: created.body.pairingCode })
  assert.equal(paired.status, 200)
  const device = { sessionId: owner.sessionId, deviceToken: paired.body.deviceToken }
  return { owner, device, events, created: created.body }
}

const state = (markedCount = 0, paused = false) => ({ paused, markedCount, totalCount: 100 })

test('creation uses app access, secrets are distinct, pairing is online and single-use', async () => endpoint(async (api) => {
  assert.equal((await api.post('create', { previewId: 'p', count: 100 }, false)).status, 401)
  assert.equal((await api.post('create', { previewId: 'p', count: -1 })).status, 400)
  const { body: created } = await api.post('create', { previewId: 'p', count: 100 })
  assert.equal(new Set([created.sessionId, created.ownerToken, created.pairingCode]).size, 3)
  assert.equal(created.pairingExpiresAt < created.expiresAt, true)
  const pairing = { sessionId: created.sessionId, pairingCode: created.pairingCode }
  assert.equal((await api.post('pair', pairing)).status, 409)
  assert.equal((await api.post('events', { sessionId: created.sessionId, ownerToken: 'wrong' })).status, 401)
  const owner = { sessionId: created.sessionId, ownerToken: created.ownerToken }
  const events = await stream(api.request, owner)
  await events.next('ready')
  assert.equal((await api.post('events', owner)).status, 409)
  assert.equal((await api.post('pair', { ...pairing, pairingCode: 'wrong' })).status, 401)
  const paired = await api.post('pair', pairing)
  assert.equal(paired.status, 200)
  assert.notEqual(paired.body.deviceToken, created.ownerToken)
  assert.equal((await api.post('pair', pairing)).status, 409)
  assert.equal((await api.post('status', { sessionId: created.sessionId, deviceToken: created.ownerToken })).status, 401)
  assert.equal((await api.post('status?deviceToken=wrong', {})).status, 400)
  await events.close()
}))

test('next waits for webpage ack, duplicates never execute again, semantic failures retain status', async () => endpoint(async (api) => {
  const { owner, device, events } = await connected(api)
  assert.equal((await api.post('command', { ...device, commandId: 'paused', action: 'next' })).body.code, 'CONTROL_PAUSED')
  const resumed = api.post('command', { ...device, commandId: 'resume', action: 'resume' })
  await events.next('command')
  await api.post('ack', { ...owner, commandId: 'resume', ok: true, status: state() })
  assert.equal((await resumed).body.status.paused, false)
  const command = { ...device, commandId: 'next-1', action: 'next' }
  const result = api.post('command', command)
  const delivered = await events.next('command')
  assert.equal(delivered.commandId, 'next-1')
  assert.equal(delivered.expiresAt - delivered.issuedAt, 3000)
  const duplicate = api.post('command', command)
  assert.equal((await api.post('command', { ...device, commandId: 'another', action: 'next' })).body.code, 'COMMAND_BUSY')
  assert.equal((await api.post('ack', { ...owner, commandId: 'next-1', ok: true, status: { ...state(1), totalCount: 50 } })).status, 400)
  assert.equal((await api.post('ack', { ...owner, commandId: 'next-1', ok: true, status: state(1) })).status, 200)
  const first = await result
  assert.equal(first.body.status.markedCount, 1)
  assert.deepEqual(await duplicate, first)
  assert.deepEqual(await api.post('command', command), first)
  assert.equal(events.events.filter((event) => event.type === 'command').length, 0)
  assert.equal((await api.post('command', { ...command, action: 'undo' })).status, 409)
  const complete = api.post('command', { ...device, commandId: 'complete', action: 'next' })
  await events.next('command')
  await api.post('ack', { ...owner, commandId: 'complete', ok: false, error: 'complete', status: state(100) })
  assert.equal((await complete).body.error, 'complete')
  assert.equal((await api.post('update', { ...owner, status: state(99) })).body.status.markedCount, 99)
  await events.close()
}))

test('disconnect and timeout settle pending commands and never replay on reconnection', async () => endpoint(async (api) => {
  const { owner, device, events } = await connected(api)
  await api.post('update', { ...owner, status: state() })
  const command = { ...device, commandId: 'disconnect', action: 'next' }
  const pending = api.post('command', command)
  await events.next('command')
  await events.close()
  assert.equal((await pending).body.code, 'PREVIEW_DISCONNECTED')
  assert.equal((await api.post('command', { ...command, commandId: 'offline' })).body.code, 'PREVIEW_DISCONNECTED')
  const reopened = await stream(api.request, owner)
  assert.equal((await reopened.next('ready')).paused, true)
  assert.equal((await api.post('command', command)).body.code, 'PREVIEW_DISCONNECTED')
  await api.post('update', { ...owner, status: state() })
  assert.equal((await api.post('command', { ...command, commandId: 'offline' })).body.code, 'PREVIEW_DISCONNECTED')
  assert.equal(reopened.events.filter((event) => event.type === 'command').length, 0)
  const timedCommand = { ...device, commandId: 'timeout', action: 'next' }
  const timed = api.post('command', timedCommand)
  await reopened.next('command')
  const timeout = await timed
  assert.equal(timeout.status, 504)
  assert.equal(timeout.body.status.paused, true)
  assert.equal((await api.post('ack', { ...owner, commandId: 'timeout', ok: true, status: state(1) })).body.code, 'COMMAND_EXPIRED')
  assert.deepEqual(await api.post('command', timedCommand), timeout)
  assert.equal(reopened.events.filter((event) => event.type === 'command').length, 0)
  await reopened.close()
}, { commandMs: 150 }))

test('expired pairing, expired sessions and close revoke access and settle pending responses', async () => {
  let now = Date.now()
  await endpoint(async (api) => {
    const { body: created } = await api.post('create', { previewId: 'p', count: 100 })
    const owner = { sessionId: created.sessionId, ownerToken: created.ownerToken }
    const events = await stream(api.request, owner)
    now += 300001
    assert.equal((await api.post('pair', { sessionId: created.sessionId, pairingCode: created.pairingCode })).status, 409)
    now += 7200000
    assert.equal((await api.post('update', { ...owner, status: state() })).status, 410)
    await events.close()
  }, { clock: () => now })
  await endpoint(async (api) => {
    const { owner, device, events } = await connected(api)
    await api.post('update', { ...owner, status: state() })
    const pending = api.post('command', { ...device, commandId: 'close', action: 'next' })
    await events.next('command')
    assert.equal((await api.post('close', owner)).status, 200)
    assert.equal((await pending).body.code, 'PREVIEW_DISCONNECTED')
    assert.equal((await api.post('status', device)).status, 404)
    assert.equal((await api.post('events', owner)).status, 404)
    await events.close()
  })
})

test('session, command ledger and pairing attempt limits are bounded', async () => endpoint(async (api) => {
  const { owner, device, events } = await connected(api)
  assert.equal((await api.post('create', { previewId: 'another', count: 1 })).body.code, 'SESSION_LIMIT')
  assert.equal((await api.post('pair', { sessionId: owner.sessionId, pairingCode: 'wrong' })).body.code, 'RATE_LIMITED')
  await api.post('update', { ...owner, status: state() })
  const pending = api.post('command', { ...device, commandId: 'last', action: 'next' })
  await events.next('command')
  await api.post('ack', { ...owner, commandId: 'last', ok: true, status: state(1) })
  assert.equal((await pending).status, 200)
  assert.equal((await api.post('command', { ...device, commandId: 'over-limit', action: 'next' })).body.code, 'COMMAND_LIMIT')
  assert.equal((await api.post('command', { ...device, commandId: 'last', action: 'next' })).body.status.markedCount, 1)
  await events.close()
}, { maxSessions: 1, maxCommands: 1, rateLimits: { pair: 1 } }))