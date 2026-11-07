import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./content-script.js', import.meta.url), 'utf8')
const state = { previewId: 'preview-1', connected: true, paused: true, markedCount: 0, totalCount: 100 }

function harness({ insecure = false } = {}) {
  const listeners = new Map()
  const runtimeListeners = new Set()
  const posted = []
  const notifications = []
  let id = 0
  const window = {
    location: { protocol: 'https:', origin: 'https://example.com' },
    addEventListener: (name, handler, options) => {
      const values = listeners.get(name) || new Set()
      values.add({ handler, once: options?.once })
      listeners.set(name, values)
    },
    removeEventListener: (name, handler) => {
      for (const entry of listeners.get(name) || []) if (entry.handler === handler) listeners.get(name).delete(entry)
    },
    postMessage: (message, origin) => posted.push({ message, origin }),
  }
  window.top = window
  const chrome = { runtime: { id: 'extension-1',
    onMessage: { addListener: (value) => runtimeListeners.add(value), removeListener: (value) => runtimeListeners.delete(value) },
    sendMessage: async (value) => { notifications.push(value); return { ok: true } },
  } }
  const context = vm.createContext({ window, chrome, setTimeout, clearTimeout, Date, Uint8Array,
    crypto: { randomUUID: insecure ? undefined : () => `bridge-${++id}`, getRandomValues: (bytes) => bytes.fill(++id) } })
  const emit = (name, event) => {
    for (const entry of [...(listeners.get(name) || [])]) {
      entry.handler(event)
      if (entry.once) listeners.get(name).delete(entry)
    }
  }
  const inject = () => vm.runInContext(source, context)
  const send = (bridgeId, action = 'status', overrides = {}) => {
    let result
    const packet = { type: 'bridge-command', channel: 'shicai.preview-control.v1', bridgeId, requestId: `request-${++id}`, action,
      expiresAt: Date.now() + 2000, ...(action === 'status' ? {} : { previewId: 'preview-1' }), ...overrides }
    const retained = [...runtimeListeners][0](packet, { id: 'extension-1' }, (value) => { result = value })
    return { packet, retained, get result() { return result } }
  }
  const reply = (request, overrides = {}, eventOverrides = {}) => emit('message', {
    source: window, origin: window.location.origin,
    data: { channel: 'shicai.preview-control.v1', source: 'page', kind: 'response', bridgeId: request.packet.bridgeId,
      requestId: request.packet.requestId, ok: true, state, ...overrides }, ...eventOverrides,
  })
  return { window, listeners, runtimeListeners, posted, notifications, emit, inject, send, reply }
}

test('manifest requests only the three scoped permissions and declares supported global combinations', () => {
  const manifest = JSON.parse(readFileSync(new URL('./manifest.json', import.meta.url), 'utf8'))
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage'])
  assert.equal(manifest.host_permissions, undefined)
  assert.equal(manifest.optional_host_permissions, undefined)
  assert.equal(manifest.content_scripts, undefined)
  assert.equal(manifest.manifest_version, 3)
  for (const command of Object.values(manifest.commands)) {
    assert.equal(command.global, true)
    assert.match(command.suggested_key.default, /^Ctrl\+Shift\+[012]$/)
  }
})

test('content injection is idempotent and works without randomUUID on an HTTP origin', () => {
  const app = harness({ insecure: true })
  app.window.location.protocol = 'http:'
  app.window.location.origin = 'http://localhost:3000'
  const first = app.inject()
  assert.match(first.bridgeId, /^[a-f0-9]{32}$/)
  assert.equal(app.inject().bridgeId, first.bridgeId)
  assert.equal(app.runtimeListeners.size, 1)
  app.emit('pagehide', {})
})

test('responses require the same window, origin and request and never expose preview text', () => {
  const app = harness()
  const { bridgeId } = app.inject()
  const request = app.send(bridgeId)
  assert.equal(request.retained, true)
  assert.equal(app.posted[0].origin, 'https://example.com')
  app.reply(request, {}, { origin: 'https://other.example' })
  assert.equal(request.result, undefined)
  app.reply(request, {}, { source: {} })
  assert.equal(request.result, undefined)
  app.reply(request, { requestId: 'wrong-request' })
  assert.equal(request.result, undefined)
  app.reply(request, { text: 'not forwarded' })
  assert.equal(request.result.ok, true)
  assert.equal(request.result.text, undefined)
  app.emit('pagehide', {})
})

test('invalid expiry and mismatched preview identity do not execute or complete successfully', () => {
  const app = harness()
  const { bridgeId } = app.inject()
  const expired = app.send(bridgeId, 'next', { expiresAt: Date.now() - 1 })
  assert.equal(expired.result.error, 'expired')
  assert.equal(app.posted.length, 0)
  const request = app.send(bridgeId, 'connect')
  app.reply(request, { state: { ...state, previewId: 'other-preview' } })
  assert.equal(request.result.error, 'preview_mismatch')
  app.emit('pagehide', {})
})

test('page hide revokes the binding and removes listeners so back navigation can explicitly reconnect', () => {
  const app = harness()
  const first = app.inject()
  const request = app.send(first.bridgeId, 'connect')
  app.reply(request)
  app.emit('message', { source: app.window, origin: app.window.location.origin,
    data: { channel: 'shicai.preview-control.v1', source: 'page', kind: 'state', bridgeId: first.bridgeId, previewId: 'preview-1', state } })
  assert.equal(app.notifications[0].kind, 'state')
  app.emit('pagehide', {})
  assert.equal(app.notifications[1].kind, 'closed')
  assert.equal(app.runtimeListeners.size, 0)
  assert.equal(app.listeners.get('message').size, 0)
  assert.notEqual(app.inject().bridgeId, first.bridgeId)
  assert.equal(app.runtimeListeners.size, 1)
  app.emit('pagehide', {})
})