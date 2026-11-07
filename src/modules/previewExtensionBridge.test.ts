import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachPreviewExtensionBridge, createPreviewExtensionBridge, PREVIEW_EXTENSION_CHANNEL, type PreviewExtensionMessage } from './previewExtensionBridge'
import { createResultMarkStore } from './resultFullscreenMarking'

function setup(previewId = 'preview-a') {
  const store = createResultMarkStore()
  const bridge = createPreviewExtensionBridge({ store, count: 3, previewId, now: () => 1000 })
  const post = vi.fn<(message: PreviewExtensionMessage) => void>()
  const release = bridge.mount(post)
  let sequence = 0
  const request = (action: string, patch: Record<string, unknown> = {}) => ({
    channel: PREVIEW_EXTENSION_CHANNEL, source: 'extension', kind: 'request', bridgeId: 'bridge-a',
    requestId: `request-${sequence++}`, action, previewId, expiresAt: 3500, ...patch,
  })
  const run = (action: string, patch: Record<string, unknown> = {}) => bridge.request(request(action, patch))
  return { store, bridge, post, release, request, run }
}

afterEach(() => vi.unstubAllGlobals())

describe('preview extension bridge', () => {
  it('reports a mounted preview without connecting, then binds paused and requires explicit resume', () => {
    const fixture = setup()
    try {
      expect(fixture.run('status', { previewId: undefined })).toMatchObject({ ok: true, state: { connected: false, paused: true, previewId: 'preview-a' } })
      expect(fixture.run('next')).toMatchObject({ ok: false, error: 'not_connected' })
      expect(fixture.run('connect')).toMatchObject({ ok: true, state: { connected: true, paused: true } })
      expect(fixture.run('next')).toMatchObject({ ok: false, error: 'paused' })
      fixture.run('resume')
      expect(fixture.run('next')).toMatchObject({ ok: true, state: { markedCount: 1 } })
      expect(fixture.run('connect')).toMatchObject({ state: { paused: false } })
    } finally { fixture.release() }
  })

  it('deduplicates commands and rejects changed actions or deadlines under the same request ID', () => {
    const fixture = setup()
    try {
      fixture.run('connect'); fixture.run('resume')
      const next = fixture.request('next')
      fixture.bridge.request(next)
      expect(fixture.bridge.request(next)).toMatchObject({ ok: true, state: { markedCount: 1 } })
      expect(fixture.bridge.request({ ...next, action: 'undo' })).toMatchObject({ error: 'request_conflict' })
      expect(fixture.bridge.request({ ...next, expiresAt: 3600 })).toMatchObject({ error: 'request_conflict' })
      expect(fixture.store.getSnapshot().markedCount).toBe(1)
    } finally { fixture.release() }
  })

  it('refuses other documents, stale previews, expired and overlong requests', () => {
    const fixture = setup()
    try {
      fixture.run('connect'); fixture.run('resume')
      expect(fixture.run('connect', { bridgeId: 'bridge-b' })).toMatchObject({ error: 'already_connected' })
      expect(fixture.run('next', { bridgeId: 'bridge-b' })).toMatchObject({ error: 'not_connected' })
      expect(fixture.run('next', { previewId: 'previous-preview' })).toMatchObject({ error: 'preview_mismatch' })
      for (const expiresAt of [1000, 4001, Number.NaN, undefined]) expect(fixture.run('next', { expiresAt })).toMatchObject({ error: 'expired' })
      expect(fixture.run('next', { requestId: 'x'.repeat(129) })).toBeNull()
      expect(fixture.run('next', { source: 'page' })).toBeNull()
      expect(fixture.store.getSnapshot().markedCount).toBe(0)
    } finally { fixture.release() }
  })

  it('synchronizes local markings and local pause, and undoes manual unchecks', () => {
    const fixture = setup()
    try {
      fixture.run('connect')
      fixture.bridge.resume()
      fixture.store.toggle(0)
      fixture.store.toggle(0)
      expect(fixture.run('undo')).toMatchObject({ ok: true, state: { markedCount: 1 } })
      expect(fixture.store.isMarked(0)).toBe(true)
      fixture.bridge.pause()
      expect(fixture.run('next')).toMatchObject({ error: 'paused' })
      expect(fixture.post.mock.lastCall?.[0]).toMatchObject({ kind: 'state', bridgeId: 'bridge-a', state: { markedCount: 1, paused: true } })
    } finally { fixture.release() }
  })

  it('allows undo after completion, disconnects explicitly and ignores commands after unmount', () => {
    const fixture = setup()
    fixture.run('connect'); fixture.run('resume')
    for (let index = 0; index < 3; index += 1) fixture.run('next')
    expect(fixture.run('next')).toMatchObject({ error: 'complete' })
    expect(fixture.run('undo')).toMatchObject({ ok: true, state: { markedCount: 2 } })
    fixture.bridge.disconnect()
    expect(fixture.post.mock.lastCall?.[0]).toMatchObject({ kind: 'closed', state: { connected: false, paused: true } })
    expect(fixture.run('resume')).toMatchObject({ error: 'not_connected' })
    fixture.release()
    expect(fixture.run('connect')).toBeNull()
    const replacement = setup('preview-b')
    try { expect(replacement.bridge.request(fixture.request('next'))).toMatchObject({ error: 'preview_mismatch' }) }
    finally { replacement.release() }
  })

  it('keeps snapshots stable between changes and creates distinct IDs on HTTP without randomUUID', () => {
    let value = 0
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => { bytes.fill(++value); return bytes } })
    const first = createPreviewExtensionBridge({ store: createResultMarkStore(), count: 1 })
    const second = createPreviewExtensionBridge({ store: createResultMarkStore(), count: 1 })
    expect(first.getSnapshot()).toBe(first.getSnapshot())
    expect(first.getSnapshot().previewId).not.toBe(second.getSnapshot().previewId)
  })
})

describe('preview extension window lifecycle', () => {
  it('checks source and origin, releases listeners and disconnects when entering the page cache', () => {
    const fixture = setup()
    fixture.release()
    let receive!: (event: MessageEvent<unknown>) => void
    let pagehide!: () => void
    const postMessage = vi.fn()
    const removeEventListener = vi.fn()
    const target = {
      location: { origin: 'https://studio.example.test' }, postMessage, removeEventListener,
      addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void) {
        if (type === 'message') receive = listener
        else pagehide = listener as () => void
      },
    } as unknown as Window
    const release = attachPreviewExtensionBridge(fixture.bridge, target)
    const event = (patch: Record<string, unknown> = {}) => ({ source: target, origin: target.location.origin, data: fixture.request('connect'), ...patch }) as MessageEvent<unknown>
    receive(event({ origin: 'https://external.example.test' }))
    receive(event({ source: null }))
    expect(postMessage).not.toHaveBeenCalled()
    receive(event())
    expect(fixture.bridge.getSnapshot().connected).toBe(true)
    expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'response', ok: true }), target.location.origin)
    pagehide()
    expect(fixture.bridge.getSnapshot()).toMatchObject({ connected: false, paused: true })
    expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'closed' }), target.location.origin)
    expect(fixture.run('next')).toMatchObject({ error: 'not_connected' })
    release()
    expect(removeEventListener).toHaveBeenCalledTimes(2)
    receive(event())
    expect(fixture.bridge.getSnapshot().connected).toBe(false)
  })
})