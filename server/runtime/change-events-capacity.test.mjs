import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createServer, get } from 'node:http'
import { setImmediate as nextTurn } from 'node:timers/promises'
import test from 'node:test'
import { createChangeEventBroker } from './change-events.mjs'

class Response extends EventEmitter {
  frames = []
  destroyed = false
  writableEnded = false
  writeHead() {}
  write(frame) { this.frames.push(frame); return true }
  end() { this.writableEnded = true; this.emit('close') }
  destroy() { this.destroyed = true; this.emit('close') }
}
function request(last = 0) {
  const req = new EventEmitter()
  req.headers = { 'last-event-id': String(last) }
  req.socket = { setTimeout() {} }
  return req
}
const groups = (count) => Array.from({ length: count }, (_, index) => 1_000_000_000_000_000 + index)
const changes = (count) => [{ name: 'materials', scope: { groupIds: groups(count) } }, { name: 'memory', scope: { groupIds: groups(count) } }]

test('oversized scopes become complete resource invalidations within the wire budget', () => {
  const broker = createChangeEventBroker({ maxFrameBytes: 4096 })
  const res = new Response()
  try {
    broker.subscribe(request(), res)
    const small = broker.publish({ command: 'save_generation_history', sourceClientId: 'client-abcdefgh', resources: changes(2) })
    assert.deepEqual(small.resources[0].scope.groupIds, groups(2))
    const large = broker.publish({ command: 'save_generation_history', sourceClientId: 'client-abcdefgh', resources: changes(5000) })
    assert.deepEqual(large.resources.map(({ name, version }) => ({ name, version })), [{ name: 'materials', version: 2 }, { name: 'memory', version: 2 }])
    assert.ok(large.resources.every((entry) => !entry.scope && !entry.patch), 'omit scope means every group, never a truncated ID list')
    assert.equal(large.command, 'save_generation_history')
    assert.equal(large.sourceClientId, 'client-abcdefgh')
    assert.ok(res.frames.every((frame) => Buffer.byteLength(frame) <= 4096))
  } finally { broker.close() }
})

test('replay history observes a total byte budget and retains current snapshot versions', () => {
  const broker = createChangeEventBroker({ maxFrameBytes: 4096, maxReplayBytes: 8192, replayLimit: 200 })
  try {
    for (let index = 0; index < 200; index++) broker.publish({ resources: changes(40) })
    const res = new Response()
    broker.subscribe(request(1), res)
    assert.ok(Buffer.byteLength(res.frames.join('')) <= 8192, 'byte-evicted history must use snapshot recovery')
    assert.equal(broker.snapshot().versions.materials, 200)
    assert.ok(broker.snapshot().replayBytes <= 8192)
    assert.ok(broker.snapshot().replayCount < 200)
    const last = new Response()
    broker.subscribe(request(199), last)
    assert.ok(last.frames.some((frame) => frame.includes('event: invalidate')), 'small replay windows remain available')
  } finally { broker.close() }
})

test('a healthy reconnect does not hit backpressure while synchronously replaying history', async () => {
  const broker = createChangeEventBroker()
  for (let index = 0; index < 200; index++) broker.publish({ resources: changes(100) })
  let response
  const server = createServer((req, res) => { response = res; broker.subscribe(req, res) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  let client
  try {
    const received = await new Promise((resolve) => {
      client = get({ host: '127.0.0.1', port: server.address().port, headers: { 'Last-Event-ID': '1' } }, (res) => {
        res.on('data', () => {}); res.on('error', () => {}); resolve(true)
      })
      client.on('error', () => resolve(false))
    })
    await nextTurn()
    assert.equal(received, true, 'normal reconnect must receive the current snapshot')
    assert.equal(response.destroyed, false, 'eager history replay must not disconnect a reader before it can drain')
    assert.equal(broker.snapshot().clientCount, 1)
  } finally {
    client?.destroy()
    broker.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('unscoped invalidations dominate duplicate scoped changes for the same resource', () => {
  const broker = createChangeEventBroker()
  try {
    for (const resources of [[{ name: 'materials' }, ...changes(2).slice(0, 1)], [...changes(2).slice(0, 1), { name: 'materials' }]]) {
      assert.equal(broker.publish({ resources }).resources[0].scope, undefined)
    }
  } finally { broker.close() }
})

test('UTF-8 patch size is bounded and failed extension resources do not partially advance versions', () => {
  const persisted = []
  const broker = createChangeEventBroker({ maxFrameBytes: 4096, onPersist: (event) => persisted.push(event) })
  try {
    const patch = { actionCounter: { scopeType: 'global', scopeKey: 'all', clickCount: 1,
      configRevision: 1, counterEpoch: 1, actionWords: ['done'], note: '中'.repeat(2000) } }
    const event = broker.publish({ resources: [{ name: 'action-counter', patch }] })
    assert.equal(event.resources[0].patch, undefined)
    assert.deepEqual(persisted[0].resources, [{ name: 'action-counter' }])
    const before = broker.snapshot()
    assert.throws(() => broker.publish({ resources: Array.from({ length: 500 }, (_, index) => `extension-${index}`) }), /容量/)
    assert.deepEqual(broker.snapshot(), before)
    assert.equal(broker.publish({ resources: ['action-counter'] }).resources[0].version, 2)
  } finally { broker.close() }
})