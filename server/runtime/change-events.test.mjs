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

test('save_app_settings skips memory invalidation when only the login library changed', () => {
  assert.deepEqual(
    changeResourcesForCommand('save_app_settings', { settings: { defaultGroupId: 8 } }).map((change) => change.name).sort(),
    ['analytics', 'memory', 'settings'],
  )
  assert.deepEqual(
    changeResourcesForCommand('save_app_settings', { settings: { defaultGroupId: 8 } }, { memorySettingsChanged: false })
      .map((change) => change.name)
      .sort(),
    ['analytics', 'settings'],
  )
  assert.ok(
    changeResourcesForCommand('save_app_settings', { settings: { memoryEnabled: false } }, { memorySettingsChanged: true })
      .map((change) => change.name)
      .includes('memory'),
  )
})

test('changeResourcesForCommand maps writes to granular resources and group scope', () => {
  const changes = changeResourcesForCommand('update_item', { groupId: 8 })
  assert.deepEqual(changes.map((change) => change.name).sort(), ['analytics', 'materials', 'smart-views', 'tags'])
  assert.deepEqual(changes[0].scope, { groupIds: [8] })
  assert.deepEqual(changeResourcesForCommand('load_app_data', { groupId: 8 }), [])
})

test('changeResourcesForCommand includes cross-resource data dependencies', () => {
  assert.deepEqual(
    changeResourcesForCommand('save_generation_history', { groupId: 2 }).map((change) => change.name).sort(),
    ['analytics', 'history', 'memory', 'random-stats', 'smart-views'],
  )
  assert.deepEqual(
    changeResourcesForCommand('update_quote', { materialGroupId: 2 }).map((change) => change.name).sort(),
    ['analytics', 'quotes', 'tags'],
  )
  assert.deepEqual(
    changeResourcesForCommand('rename_tag', { groupId: 2 }).map((change) => change.name).sort(),
    ['analytics', 'materials', 'quotes', 'smart-views', 'tags'],
  )
  assert.deepEqual(
    changeResourcesForCommand('archive_group', { id: 2 }).map((change) => change.name).sort(),
    ['analytics', 'materials', 'settings', 'smart-views'],
  )
  assert.deepEqual(
    changeResourcesForCommand('delete_group', { id: 2 }).map((change) => change.name).sort(),
    ['analytics', 'materials', 'settings', 'smart-views', 'tags'],
  )
  const workflowChanges = changeResourcesForCommand('install_workflow', {}, { instance: { groupId: 12 } })
  assert.deepEqual(
    workflowChanges.map((change) => change.name).sort(),
    ['analytics', 'materials', 'operations', 'settings', 'tags', 'workflows'],
  )
  assert.deepEqual(workflowChanges.find((change) => change.name === 'materials')?.scope, { groupIds: [12] })
})

test('changeResourcesForCommand does not infer unrelated resources from command substrings', () => {
  assert.deepEqual(
    changeResourcesForCommand('stage_import_item_asset').map((change) => change.name).sort(),
    ['analytics', 'imports'],
  )
  assert.deepEqual(
    changeResourcesForCommand('create_quote_group').map((change) => change.name).sort(),
    ['analytics', 'quotes'],
  )
  assert.deepEqual(
    changeResourcesForCommand('save_quote_spotlight_preference').map((change) => change.name).sort(),
    ['analytics', 'settings'],
  )
  assert.deepEqual(
    changeResourcesForCommand('save_material_relation').map((change) => change.name).sort(),
    ['analytics', 'material-graph'],
  )
})

test('changeResourcesForCommand keeps read-only commands silent', () => {
  assert.deepEqual(changeResourcesForCommand('generate_random_selection', { groupId: 9 }), [])
  assert.deepEqual(changeResourcesForCommand('load_app_data', { groupId: 9 }), [])
})

test('quote clicks publish an entity patch without reloading quote collections', () => {
  const changes = changeResourcesForCommand('record_quote_click', { id: 5 }, {
    id: 5,
    clickCount: 9,
    lastClickedAt: '2026-08-09 12:00:00',
  })
  assert.deepEqual(changes.map((change) => change.name).sort(), ['analytics', 'quote-usage'])
  assert.deepEqual(changes.find((change) => change.name === 'quote-usage')?.patch, {
    quoteClick: { id: 5, clickCount: 9, lastClickedAt: '2026-08-09 12:00:00' },
  })
})

test('action counter mutations publish their independent state patch', () => {
  const state = {
    scopeType: 'global', scopeKey: 'topbar', note: '整理素材', actionWords: ['点击', '踩'],
    effectPreset: 'float', animationEnabled: true, hapticEnabled: false, clickCount: 12,
    lastClickedAtMs: 100, configRevision: 1, counterEpoch: 1, createdAtMs: 1, updatedAtMs: 100,
  }
  const changes = changeResourcesForCommand('increment_action_counter', {}, state)
  assert.deepEqual(changes.map((change) => change.name).sort(), ['action-counter', 'analytics'])
  assert.deepEqual(changes.find((change) => change.name === 'action-counter')?.patch, { actionCounter: state })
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

test('external change events are rebroadcast without being persisted again', async () => {
  const persisted = []
  const broker = createChangeEventBroker({
    heartbeatMs: 60_000,
    onPersist: (event) => persisted.push(event),
  })
  broker.publish({ command: 'local', resources: ['materials'] })
  broker.publishExternal({ command: 'remote', resources: ['quotes'] })
  await Promise.resolve()
  assert.deepEqual(persisted.map((event) => event.command), ['local'])
  assert.deepEqual(broker.snapshot().versions, { materials: 1, quotes: 1 })
  broker.close()
})
