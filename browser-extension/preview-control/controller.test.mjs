import test from 'node:test'
import assert from 'node:assert/strict'
import { PreviewController, STORAGE_KEY, validState } from './controller.mjs'

const initialState = { previewId: 'preview-1', connected: false, paused: true, markedCount: 0, totalCount: 100 }
const savedTarget = (paused = false) => ({ tabId: 7, documentId: 'doc-1', bridgeId: 'bridge-1', previewId: 'preview-1', origin: 'https://custom.example', state: { ...initialState, connected: true, paused } })
const tick = () => new Promise((resolve) => setImmediate(resolve))

function fixture({ saved, intercept, now = Date.now } = {}) {
  const memory = { [STORAGE_KEY]: saved }
  const calls = []
  const metrics = { writes: [], badgeText: [], badgeColor: [], shortcutReads: 0 }
  let state = { ...(saved?.target?.state || initialState) }
  let id = 0
  const browser = {
    runtime: { id: 'extension-1' },
    storage: { session: { get: async () => memory, set: async (value) => { const copy = structuredClone(value); metrics.writes.push(copy[STORAGE_KEY]); Object.assign(memory, copy) } } },
    action: { setBadgeText: async (value) => { metrics.badgeText.push(value.text) }, setBadgeBackgroundColor: async (value) => { metrics.badgeColor.push(value.color) } },
    commands: { getAll: async () => { metrics.shortcutReads += 1; return [{ name: 'next', shortcut: 'Ctrl+Shift+1' }, { name: 'undo', shortcut: '' }, { name: 'toggle-pause', shortcut: 'Ctrl+Shift+0' }] } },
    scripting: { executeScript: async (value) => { calls.push(['inject', value]); return [{ frameId: 0, documentId: 'doc-1', result: { bridgeId: 'bridge-1' } }] } },
    windows: { getLastFocused: async (value) => { calls.push(['window', value]); return { id: 3, type: 'normal' } } },
    tabs: {
      query: async (value) => { calls.push(['query', value]); return [{ id: 7, windowId: 3, url: 'https://custom.example/any/prefix' }] },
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
  return { controller, browser, memory, calls, metrics }
}

test('one click connects only the active top frame and enables it after acknowledgement', async () => {
  const { controller, calls, memory } = fixture()
  const result = await controller.handle('connect-current')
  assert.equal(result.ok, true)
  assert.equal(result.target.state.paused, false)
  assert.deepEqual(calls.map(([action]) => action), ['window', 'query', 'inject', 'status', 'connect', 'resume'])
  assert.deepEqual(calls[0][1], { windowTypes: ['normal'] })
  assert.deepEqual(calls[1][1], { active: true, windowId: 3 })
  assert.deepEqual(calls[2][1].target, { tabId: 7, frameIds: [0] })
  assert.equal(memory[STORAGE_KEY].target.origin, 'https://custom.example')
  assert.equal(memory[STORAGE_KEY].target.documentId, 'doc-1')
})

test('connection selects the active tab only within the last focused normal window', async () => {
  const { controller, browser, calls } = fixture()
  browser.windows.getLastFocused = async (query) => { assert.deepEqual(query, { windowTypes: ['normal'] }); return { id: 23, type: 'normal' } }
  const tabs = [{ id: 7, windowId: 3, url: 'https://other.example/' }, { id: 9, windowId: 23, url: 'https://chosen.example/' }]
  browser.tabs.query = async (query) => { assert.deepEqual(query, { active: true, windowId: 23 }); return tabs.filter(tab => tab.windowId === query.windowId) }
  const result = await controller.handle('connect-current')
  assert.equal(result.ok, true)
  assert.equal(result.target.tabId, 9)
  assert.equal(result.target.origin, 'https://chosen.example')
  assert.deepEqual(calls.find(([action]) => action === 'inject')[1].target, { tabId: 9, frameIds: [0] })
})

test('missing normal windows or a mismatched active tab never fall back to another window', async () => {
  for (const value of [null, { id: -1, type: 'normal' }, { id: 3, type: 'popup' }, { id: 23, type: 'normal' }]) {
    const { controller, browser, calls } = fixture()
    browser.windows.getLastFocused = async () => { if (!value) throw new Error('No window'); return value }
    assert.equal((await controller.handle('connect-current')).error, 'no_preview')
    assert.equal(controller.target, null)
    assert.equal(calls.some(([action]) => action === 'inject'), false)
  }
})

test('shortcuts never choose or focus a tab before a user connects', async () => {
  const { controller, calls } = fixture()
  assert.equal((await controller.handle('next')).error, 'not_connected')
  assert.equal(calls.length, 0)
})

test('one-click connection can immediately advance only the bound document', async () => {
  const { controller, calls } = fixture()
  await controller.handle('connect-current')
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
  assert.deepEqual(calls.slice(0, 3).map(([action]) => action), ['disconnect', 'window', 'query'])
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

test('one-click enable stays paused until its acknowledgement, including early page broadcasts', async () => {
  let release
  const { controller, memory } = fixture({ intercept: (packet, respond) => packet.action === 'resume'
    ? new Promise((resolve) => { release = () => resolve(respond({ state: savedTarget().state })) }) : undefined })
  const connection = controller.handle('connect-current')
  await tick()
  assert.equal(controller.target.state.paused, true)
  assert.equal(memory[STORAGE_KEY].inFlight.action, 'resume')
  await controller.pageEvent({ kind: 'state', bridgeId: 'bridge-1', previewId: 'preview-1', state: savedTarget().state },
    { id: 'extension-1', tab: { id: 7 }, frameId: 0, documentId: 'doc-1' })
  assert.equal(controller.target.state.paused, true)
  assert.equal((await controller.handle('next')).error, 'paused')
  release()
  const result = await connection
  assert.equal(result.ok, true)
  assert.equal(result.target.state.paused, false)
  assert.equal(memory[STORAGE_KEY].inFlight, null)
})

for (const error of ['timeout', 'expired', 'preview_mismatch']) {
  test(`one-click enable ${error} revokes the incomplete connection without retrying`, async () => {
    const { controller, calls, memory } = fixture({ intercept: (packet, respond) => packet.action === 'resume'
      ? respond({ ok: false, error }) : undefined })
    const result = await controller.handle('connect-current')
    assert.equal(result.ok, false)
    assert.equal(result.error, error)
    assert.equal(result.target, null)
    assert.equal(memory[STORAGE_KEY].target, null)
    assert.equal(calls.filter(([action]) => action === 'resume').length, 1)
    assert.ok(calls.some(([action]) => action === 'disconnect'))
  })
}

test('navigation during one-click enable cannot restore a stale connection', async () => {
  let release
  const { controller } = fixture({ intercept: (packet, respond) => packet.action === 'resume'
    ? new Promise((resolve) => { release = () => resolve(respond({ state: savedTarget().state })) }) : undefined })
  const connection = controller.handle('connect-current')
  await tick()
  await controller.tabChanged(7)
  release()
  const result = await connection
  assert.equal(result.ok, false)
  assert.equal(result.target, null)
})

test('page pause during one-click enable wins over an older successful acknowledgement', async () => {
  let release
  const { controller } = fixture({ intercept: (packet, respond) => packet.action === 'resume'
    ? new Promise((resolve) => { release = () => resolve(respond({ state: savedTarget().state })) }) : undefined })
  const connection = controller.handle('connect-current')
  await tick()
  await controller.pageEvent({ kind: 'state', bridgeId: 'bridge-1', previewId: 'preview-1', state: savedTarget(true).state },
    { id: 'extension-1', tab: { id: 7 }, frameId: 0, documentId: 'doc-1' })
  release()
  const result = await connection
  assert.equal(result.ok, false)
  assert.equal(result.error, 'paused')
  assert.equal(result.target, null)
})

test('real global command listener skips shortcut queries while preserving in-flight storage', async () => {
  const { browser, metrics } = fixture({ saved: { target: savedTarget() } })
  let commandListener
  browser.commands.onCommand = { addListener: (listener) => { commandListener = listener } }
  browser.runtime.onMessage = { addListener() {} }
  browser.tabs.onRemoved = { addListener() {} }
  browser.tabs.onUpdated = { addListener() {} }
  const previousChrome = globalThis.chrome
  let worker
  try {
    globalThis.chrome = browser
    worker = await import('./service-worker.js?command-performance-test')
    await worker.controller.ready
  } finally {
    if (previousChrome === undefined) delete globalThis.chrome
    else globalThis.chrome = previousChrome
  }
  metrics.writes.length = 0
  metrics.badgeText.length = 0
  metrics.badgeColor.length = 0
  for (let i = 0; i < 10; i += 1) { commandListener('next'); await tick() }
  assert.equal(worker.controller.target.state.markedCount, 10)
  assert.equal(metrics.shortcutReads, 0)
  assert.equal(metrics.badgeText.length, 0)
  assert.equal(metrics.badgeColor.length, 0)
  assert.equal(metrics.writes.length, 20)
  for (let i = 0; i < 10; i += 1) {
    assert.equal(metrics.writes[i * 2].inFlight.action, 'next')
    assert.equal(metrics.writes[i * 2 + 1].inFlight, null)
    assert.equal(metrics.writes[i * 2 + 1].target.state.markedCount, i + 1)
  }
})

test('popup snapshots still refresh actual shortcut bindings instead of using a stale cache', async () => {
  const { controller, browser, metrics } = fixture()
  assert.equal((await controller.handle('get-state')).shortcuts[0].shortcut, 'Ctrl+Shift+1')
  assert.equal(metrics.shortcutReads, 1)
  browser.commands.getAll = async () => { metrics.shortcutReads += 1; return [{ name: 'next', shortcut: 'Ctrl+Z' }] }
  assert.equal((await controller.handle('get-state')).shortcuts[0].shortcut, 'Ctrl+Z')
  assert.equal(metrics.shortcutReads, 2)
  assert.equal((await controller.handle('next', { includeShortcuts: false })).error, 'not_connected')
  assert.equal(metrics.shortcutReads, 2)
})

test('badge writes follow actual status changes and retry failed values', async () => {
  const { controller, browser, metrics } = fixture({ saved: { target: savedTarget() } })
  await controller.ready
  assert.deepEqual(metrics.badgeText, ['ON'])
  assert.deepEqual(metrics.badgeColor, ['#e75d83'])
  await controller.handle('pause', { includeShortcuts: false })
  await controller.handle('get-state', { includeShortcuts: false })
  await controller.handle('resume', { includeShortcuts: false })
  await controller.handle('next', { includeShortcuts: false })
  assert.deepEqual(metrics.badgeText, ['ON', '暂停', 'ON'])
  assert.deepEqual(metrics.badgeColor, ['#e75d83', '#666a76', '#e75d83'])
  let fail = true
  browser.action.setBadgeText = async ({ text }) => { metrics.badgeText.push(text); if (fail) { fail = false; throw new Error('temporary failure') } }
  await controller.handle('disconnect', { includeShortcuts: false })
  await tick()
  await controller.save()
  assert.deepEqual(metrics.badgeText.slice(-2), ['', ''])
  assert.equal(metrics.badgeColor.length, 3)
})