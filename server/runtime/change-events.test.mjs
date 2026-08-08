import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import {
  changeResourcesForCommand,
  createChangeEventBroker,
} from './change-events.mjs'

class MockResponse extends EventEmitter {
  constructor() {
    super()
    this.chunks = []
    this.destroyed = false
    this.headers = {}
    this.statusCode = 0
    this.writableEnded = false
  }

  writeHead(statusCode, headers) {
    this.statusCode = statusCode
    this.headers = headers
  }

  flushHeaders() {}

  write(chunk) {
    this.chunks.push(`${chunk}`)
    return true
  }

  end(chunk = '') {
    if (chunk) this.chunks.push(`${chunk}`)
    this.writableEnded = true
    this.emit('close')
  }

  destroy() {
    this.destroyed = true
    this.emit('close')
  }
}

function mockRequest(headers = {}) {
  const request = new EventEmitter()
  request.headers = headers
  request.socket = { setTimeout() {} }
  return request
}

test('changeResourcesForCommand maps writes to granular resources and group scope', () => {
  const changes = changeResourcesForCommand('update_item', { groupId: 8 })
  assert.deepEqual(changes.map((change) => change.name).sort(), ['analytics', 'materials', 'smart-views', 'tags'])
  assert.deepEqual(changes[0].scope, { groupIds: [8] })
  assert.deepEqual(changeResourcesForCommand('load_app_data', { groupId: 8 }), [])
})

test('changeResourcesForCommand includes cross-resource data dependencies', () => {
  assert.deepEqual(
    changeResourcesForCommand('save_generation_history', { groupId: 2 }).map((change) => change.name).sort(),
    ['analytics', 'history', 'memory', 'random-stats'],
  )
  assert.deepEqual(
    changeResourcesForCommand('update_quote', { materialGroupId: 2 }).map((change) => change.name).sort(),
    ['analytics', 'quotes', 'tags'],
  )
  assert.deepEqual(
    changeResourcesForCommand('rename_tag', { groupId: 2 }).map((change) => change.name).sort(),
    ['analytics', 'materials', 'quotes', 'smart-views', 'tags'],
  )
})

test('change event broker sends snapshot, versions and replayable invalidations', () => {
  const broker = createChangeEventBroker({ heartbeatMs: 60_000, replayLimit: 4 })
  const firstResponse = new MockResponse()
  assert.equal(broker.subscribe(mockRequest(), firstResponse), true)
  assert.equal(firstResponse.statusCode, 200)
  assert.match(firstResponse.headers['content-type'], /text\/event-stream/)
  assert.match(firstResponse.chunks.join(''), /event: snapshot/)

  const event = broker.publish({
    command: 'add_items',
    resources: [{ name: 'materials', scope: { groupIds: [3] } }],
    sourceClientId: 'client-one',
  })
  assert.equal(event.eventId, 1)
  assert.equal(event.resources[0].version, 1)
  assert.match(firstResponse.chunks.join(''), /event: invalidate/)
  broker.publish({ command: 'add_quotes', resources: ['quotes'] })

  const replayResponse = new MockResponse()
  broker.subscribe(mockRequest({ 'last-event-id': '1' }), replayResponse)
  assert.match(replayResponse.chunks.join(''), /"materials":1/)
  assert.match(replayResponse.chunks.join(''), /id: 2/)
  broker.close()
})
