import test from 'node:test'
import assert from 'node:assert/strict'
import { PreviewController, STORAGE_KEY, validState } from './controller.mjs'

const initialState = { previewId: 'preview-1', connected: false, paused: true, markedCount: 0, totalCount: 100 }
const savedTarget = (paused = false) => ({ tabId: 7, documentId: 'doc-1', bridgeId: 'bridge-1', previewId: 'preview-1', origin: 'https://custom.example', state: { ...initialState, connected: true, paused } })
const tick = () => new Promise((resolve) => setImmediate(resolve))

function fixture({ saved, intercept, now = Date.now } = {}) {
  const memory = { [STORAGE_KEY]: saved }
  const calls = []
  let state = { ...(saved?.target?.state || initialState) }
  let id = 0
  const browser = {
    runtime: { id: 'extension-1' },
    storage: { session: { get: async () => memory, set: async (value) => Object.assign(memory, structuredClone(value)) } },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    commands: { getAll: async () => [{ name: 'next', shortcut: 'Ctrl+Shift+1' }, { name: 'undo', shortcut: '' }, { name: 'toggle-pause', shortcut: 'Ctrl+Shift+0' }] },
    scripting: { executeScript: async (value) => { calls.push(['inject', value]); return [{ frameId: 0, documentId: 'doc-1', result: { bridgeId: 'bridge-1' } }] } },
    tabs: {
      query: async (value) => { calls.push(['query', value]); return [{ id: 7, url: 'https://custom.example/any/prefix' }] },
      sendMessage: async (tabId, packet, options) => {
        calls.push([packet.action, packet, { tabId, ...options }])
        const respond = (overrides = {}) => ({ bridgeId: packet.bridgeId, requestId: packet.requestId, ok: true, state: { ...state }, ...overrides })
        const special = await intercept?.(packet, respond)
        if (special) return special
        if (packet.action === 'connect') state = { ...state, connected: true, paused: true }
        if (packet.action === 'disconnect') state = { ...state, connected: false, paused: true }
        if (packet.action === 'resume') state = { ...state, paused: false }
        if (packet.action === 'pause') state = { ...state, paused: true }
        if (packet.action === 'next') state = { ...state, markedCount: state.markedCount + 1 }
        if (packet.action === 'undo') state = { ...state, markedCount: Math.max(0, state.markedCount - 1) }
        return respond()
      },
    },
  }
  const controller = new PreviewController(browser, { now, uuid: () => `request-${++id}` })
  return { controller, browser, memory, calls }
}

test('explicit active tab connection injects only the top frame and starts paused', async () => {
  const { controller, calls, memory } = fixture()
  const result = await controller.handle('connect-current')
  assert.equal(result.ok, true)
  assert.equal(result.target.state.paused, true)
  assert.deepEqual(calls.map(([action]) => action), ['query', 'inject', 'status', 'connect'])
  assert.deepEqual(calls[1][1].target, { tabId: 7, frameIds: [0] })
  assert.equal(memory[STORAGE_KEY].target.origin, 'https://custom.example')
  assert.equal(memory[STORAGE_KEY].target.documentId, 'doc-1')
})

test('shortcuts never choose or focus a tab before a user connects', async () => {
  const { controller, calls } = fixture()
  assert.equal((await controller.handle('next')).error, 'not_connected')
  assert.equal(calls.length, 0)
})

test('connection requires explicit resume and uses the bound document', async () => {
  const { controller, calls } = fixture()
  await controller.handle('connect-current')
  assert.equal((await controller.handle('next')).error, 'paused')
  await controller.handle('resume')
  const result = await controller.handle('next')
  assert.equal(result.target.state.markedCount, 1)
  const next = calls.find(([action]) => action === 'next')
  assert.deepEqual(next[2], { tabId: 7, documentId: 'doc-1', frameId: 0 })
  assert.equal(next[1].previewId, 'preview-1')
})

test('worker restart restores the session target without injection or reselection', async () => {
  const { controller, calls } = fixture({ saved: { target: savedTarget() } })
  assert.equal((await controller.handle('next')).target.state.markedCount, 1)
  assert.deepEqual(calls.map(([action]) => action), ['next'])
})

test('an interrupted in-flight command is invalidated, never replayed on worker restart', async () => {
  const { controller, calls } = fixture({ saved: { target: savedTarget(), inFlight: { action: 'next', expiresAt: Date.now() + 1000 } } })
  const result = await controller.handle('get-state')
  assert.equal(result.target, null)
  assert.equal(calls.some(([action]) => action === 'next'), false)
  assert.equal((await controller.handle('next')).error, 'not_connected')
})

test('commands are serial and a queued expired press is discarded', async () => {
  let timestamp = 1000
  let release
  const { controller, calls } = fixture({ saved: { target: savedTarget() }, now: () => timestamp,
    intercept: (packet, respond) => packet.action === 'next' ? new Promise((resolve) => { release = () => resolve(respond({ state: { ...savedTarget().state, markedCount: 1 } })) }) : undefined })
  const first = controller.handle('next')
  await tick()
  const second = controller.handle('next')
  await tick()
  assert.equal(calls.filter(([action]) => action === 'next').length, 1)
  timestamp = 4000
  release()
  await first
  assert.equal((await second).error, 'expired')
  assert.equal(calls.filter(([action]) => action === 'next').length, 1)
})

test('pause clears queued presses and follows the one already delivered', async () => {
  let release
  const { controller, calls } = fixture({ saved: { target: savedTarget() },
    intercept: (packet, respond) => packet.action === 'next' ? new Promise((resolve) => { release = () => resolve(respond()) }) : undefined })
  const first = controller.handle('next')
  await tick()
  const discarded = controller.handle('next')
  const pause = controller.handle('pause')
  await tick()
  release()
  await first
  assert.equal((await discarded).error, 'paused')
  assert.equal((await pause).target.state.paused, true)
  assert.deepEqual(calls.map(([action]) => action), ['next', 'pause'])
})

test('unacknowledged commands disconnect and never retry', async () => {
  const { controller, calls } = fixture({ saved: { target: savedTarget() },
    intercept: (packet, respond) => packet.action === 'next' ? respond({ ok: false, error: 'timeout' }) : undefined })
  assert.equal((await controller.handle('next')).target, null)
  assert.equal((await controller.handle('next')).error, 'not_connected')
  assert.equal(calls.filter(([action]) => action === 'next').length, 1)
})

test('complete and nothing_to_undo keep the connected target', async () => {
  const { controller } = fixture({ saved: { target: savedTarget() },
    intercept: (packet, respond) => ['next', 'undo'].includes(packet.action) ? respond({ ok: false, error: packet.action === 'next' ? 'complete' : 'nothing_to_undo' }) : undefined })
  assert.equal((await controller.handle('next')).error, 'complete')
  assert.ok(controller.target)
  assert.equal((await controller.handle('undo')).error, 'nothing_to_undo')
  assert.ok(controller.target)
})

test('only the bound tab, document and bridge may update state', async () => {
  const { controller } = fixture({ saved: { target: savedTarget() } })
  await controller.ready
  const event = { kind: 'state', bridgeId: 'bridge-1', previewId: 'preview-1', state: { ...savedTarget().state, markedCount: 20 } }
  const sender = { id: 'extension-1', tab: { id: 7 }, frameId: 0, documentId: 'doc-1' }
  for (const patch of [{ id: 'other' }, { tab: { id: 8 } }, { frameId: 1 }, { documentId: 'doc-2' }]) {
    await controller.pageEvent(event, { ...sender, ...patch })
    assert.equal(controller.target.state.markedCount, 0)
  }
  await controller.pageEvent(event, sender)
  assert.equal(controller.target.state.markedCount, 20)
  await controller.pageEvent({ ...event, kind: 'closed' }, sender)
  assert.equal(controller.target, null)
})

test('navigation revokes the bound target and switching disconnects the old preview first', async () => {
  const { controller, calls } = fixture({ saved: { target: savedTarget() } })
  await controller.ready
  await controller.tabChanged(8)
  assert.ok(controller.target)
  await controller.handle('connect-current')
  assert.deepEqual(calls.slice(0, 2).map(([action]) => action), ['disconnect', 'query'])
  await controller.tabChanged(7)
  assert.equal(controller.target, null)
})

test('actual empty shortcut bindings are returned and malformed progress is rejected', async () => {
  const { controller } = fixture()
  const result = await controller.handle('get-state')
  assert.equal(result.shortcuts.find((item) => item.name === 'undo').shortcut, '')
  assert.equal(validState({ ...initialState, markedCount: 101 }), false)
  assert.equal(validState({ ...initialState, markedCount: -1 }), false)
})

test('a page pause received while a command is pending wins over its older acknowledgement', async () => {
  let release
  const { controller } = fixture({ saved: { target: savedTarget() },
    intercept: (packet, respond) => packet.action === 'next' ? new Promise((resolve) => { release = () => resolve(respond()) }) : undefined })
  const command = controller.handle('next')
  await tick()
  await controller.pageEvent({ kind: 'state', bridgeId: 'bridge-1', previewId: 'preview-1', state: savedTarget(true).state },
    { id: 'extension-1', tab: { id: 7 }, frameId: 0, documentId: 'doc-1' })
  release()
  assert.equal((await command).target.state.paused, true)
})