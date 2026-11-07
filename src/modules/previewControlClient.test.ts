import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createResultMarkStore } from './resultFullscreenMarking'
import { createPreviewControlController, createPreviewControlParser, createPreviewControlTransport, type PreviewControlEvent, type PreviewControlSession, type PreviewControlTransport } from './previewControlClient'

const guard = vi.hoisted(() => ({ assertActive: vi.fn(), rejectAccess: vi.fn() }))
vi.mock('../backend', () => ({ libraryFileRequestContext: () => Promise.resolve({ apiBase: 'https://example.test/work', headers: { 'x-access-token': 'test-account' }, assertActive: guard.assertActive, rejectAccess: guard.rejectAccess }) }))
const session: PreviewControlSession = { protocolVersion: 1, sessionId: 'session-a', ownerToken: 'owner-a', pairingCode: '12345678', serverURL: 'https://example.test/work', expiresAt: 7_200_000, pairingExpiresAt: 300_000 }
const flush = async () => { for (let index = 0; index < 40; index += 1) await Promise.resolve() }

function setup() {
  const store = createResultMarkStore()
  let emit!: (event: PreviewControlEvent) => void
  let disconnect!: () => void
  const transport: PreviewControlTransport = {
    create: vi.fn().mockResolvedValue(session),
    events: vi.fn<PreviewControlTransport['events']>((_session, signal, onEvent) => new Promise<void>((resolve) => {
      emit = onEvent; disconnect = resolve
      signal.addEventListener('abort', () => resolve(), { once: true })
      onEvent({ event: 'ready', data: { paired: false, connected: true, serverTime: 1000 } })
    })),
    send: vi.fn().mockResolvedValue(undefined),
  }
  const controller = createPreviewControlController({ store, count: 3, previewId: 'preview-a', transport, now: () => 1000 })
  const unsubscribe = controller.subscribe(() => {})
  const command = (action: string, commandId = action, expiresAt = 4000) => emit({ event: 'command', data: { commandId, action, issuedAt: 1000, expiresAt } })
  const cleanup = () => { controller.stop(); unsubscribe() }
  return { store, transport, controller, command, cleanup, emit: (event: PreviewControlEvent) => emit(event), disconnect: () => disconnect() }
}

describe('preview keyboard controller', () => {
  it('starts paused, uses one-use pairing expiry and handles commands idempotently', async () => {
    const run = setup()
    try {
      await run.controller.start()
      expect(run.controller.getSnapshot()).toMatchObject({ phase: 'waiting', paused: true, pairing: { expiresAt: session.pairingExpiresAt } })
      run.command('next', 'paused-next')
      expect(run.store.isMarked(0)).toBe(false)
      run.command('resume')
      run.command('next', 'first')
      run.command('next', 'first')
      expect(run.store.getSnapshot().markedCount).toBe(1)
      run.command('undo')
      expect(run.store.getSnapshot().markedCount).toBe(0)
      await flush()
      const acknowledgments = vi.mocked(run.transport.send).mock.calls.filter(([, action]) => action === 'ack')
      expect(acknowledgments[0][2]).toMatchObject({ ok: false, error: 'paused' })
      expect(acknowledgments.filter(([, , body]) => body.commandId === 'first')).toHaveLength(2)
    } finally { run.cleanup() }
  })

  it('rejects expired and unknown commands, pauses on server timeout and keeps local changes synchronized', async () => {
    const run = setup()
    try {
      await run.controller.start()
      await flush()
      run.command('resume')
      run.command('next', 'old', 999)
      run.command('invalid', 'invalid')
      expect(run.store.getSnapshot().markedCount).toBe(0)
      run.store.toggle(2)
      await flush()
      expect(run.transport.send).toHaveBeenCalledWith(session, 'update', { status: { paused: false, markedCount: 1, totalCount: 3 } }, expect.any(AbortSignal))
      run.command('undo', 'undo-click')
      expect(run.store.isMarked(2)).toBe(false)
      run.emit({ event: 'status', data: { paired: true, code: 'COMMAND_TIMEOUT' } })
      run.command('next', 'after-timeout')
      expect(run.controller.getSnapshot()).toMatchObject({ phase: 'connected', paused: true, markedCount: 0 })
      await flush()
      expect(vi.mocked(run.transport.send).mock.calls.some(([, action, body]) => action === 'ack' && body.commandId === 'old' && body.error === 'expired')).toBe(true)
    } finally { run.cleanup() }
  })

  it('does not reconnect or execute old stream events after stop or replacement', async () => {
    const run = setup()
    try {
      await run.controller.start()
      const oldEmit = vi.mocked(run.transport.events).mock.calls[0][2]
      run.controller.stop()
      oldEmit({ event: 'command', data: { commandId: 'old', action: 'resume', issuedAt: 1000, expiresAt: 4000 } })
      expect(run.controller.getSnapshot().phase).toBe('idle')
      await run.controller.start()
      oldEmit({ event: 'command', data: { commandId: 'old-next', action: 'next', issuedAt: 1000, expiresAt: 4000 } })
      expect(run.store.getSnapshot().markedCount).toBe(0)
      run.disconnect()
      await flush()
      expect(run.controller.getSnapshot()).toMatchObject({ phase: 'disconnected', paused: true, pairing: null })
      expect(run.transport.create).toHaveBeenCalledTimes(2)
      expect(run.transport.send).toHaveBeenCalledWith(session, 'close', {})
    } finally { run.cleanup() }
  })

  it('coalesces bursts of local changes and sends the latest progress', async () => {
    const run = setup()
    try {
      await run.controller.start()
      await flush()
      vi.mocked(run.transport.send).mockClear()
      for (let index = 0; index < 1001; index += 1) run.store.toggle(0)
      await flush()
      const updates = vi.mocked(run.transport.send).mock.calls.filter(([, action]) => action === 'update')
      expect(updates).toHaveLength(1)
      expect(updates[0][2]).toMatchObject({ status: { markedCount: 1 } })
    } finally { run.cleanup() }
  })

  it('fails closed on a lost acknowledgment without repeating the mark', async () => {
    const run = setup()
    try {
      await run.controller.start()
      await flush()
      run.controller.resume()
      await flush()
      vi.mocked(run.transport.send).mockRejectedValueOnce(new Error('network lost'))
      run.command('next')
      await flush()
      expect(run.store.getSnapshot().markedCount).toBe(1)
      expect(run.controller.getSnapshot()).toMatchObject({ phase: 'disconnected', paused: true, error: 'network lost' })
      run.command('next', 'late')
      expect(run.store.getSnapshot().markedCount).toBe(1)
    } finally { run.cleanup() }
  })

  it('closes a creation response arriving after the preview has already stopped', async () => {
    const run = setup()
    let finish!: (value: PreviewControlSession) => void
    vi.mocked(run.transport.create).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    try {
      const pending = run.controller.start()
      run.controller.stop()
      finish(session)
      await pending
      expect(run.controller.getSnapshot().phase).toBe('idle')
      expect(run.transport.events).not.toHaveBeenCalled()
      expect(run.transport.send).toHaveBeenCalledWith(session, 'close', {})
    } finally { run.cleanup() }
  })
})

describe('preview control SSE parser', () => {
  it('accepts chunk boundaries and CRLF, ignores heartbeats and incomplete frames', () => {
    const receive = vi.fn()
    const parser = createPreviewControlParser(receive)
    parser.feed(': heartbeat\r\nevent: com')
    parser.feed('mand\r\ndata: {"action":\r\ndata: "next"}\r\n\r\n')
    parser.feed('event: command\ndata: {"action":"undo"}')
    expect(receive).toHaveBeenCalledExactlyOnceWith({ event: 'command', data: { action: 'next' } })
  })

  it('bounds both individual lines and aggregate multi-line events', () => {
    expect(() => createPreviewControlParser(() => {}).feed('x'.repeat(16_385))).toThrow(/超过限制/)
    expect(() => createPreviewControlParser(() => {}).feed(`data: ${'x'.repeat(9000)}\ndata: ${'x'.repeat(9000)}\n`)).toThrow(/超过限制/)
  })
})

describe('preview control authenticated transport', () => {
  beforeEach(() => {
    guard.assertActive.mockReset(); guard.rejectAccess.mockReset()
    vi.stubGlobal('window', { location: { href: 'https://app.example.test/' } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(session)))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('preserves the API prefix, authentication and credentials without putting tokens in URLs', async () => {
    const transport = createPreviewControlTransport()
    const created = await transport.create('preview-id', 40, new AbortController().signal)
    expect(created.serverURL).toBe('https://example.test/work')
    expect(fetch).toHaveBeenCalledWith('https://example.test/work/api/preview-control/create', expect.objectContaining({
      method: 'POST', credentials: 'include', redirect: 'error', headers: { 'x-access-token': 'test-account', 'Content-Type': 'application/json' }, body: JSON.stringify({ previewId: 'preview-id', count: 40 }),
    }))
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ok: true }))
    await transport.send(created, 'close', {})
    expect(fetch).toHaveBeenLastCalledWith('https://example.test/work/api/preview-control/close', expect.objectContaining({ body: JSON.stringify({ sessionId: session.sessionId, ownerToken: session.ownerToken }) }))
  })

  it('rejects changed account leases before commands reach the marking store', async () => {
    const transport = createPreviewControlTransport()
    const created = await transport.create('preview-id', 40, new AbortController().signal)
    guard.assertActive.mockImplementation(() => { throw new DOMException('账户已切换', 'AbortError') })
    const receive = vi.fn()
    await expect(transport.events(created, new AbortController().signal, receive)).rejects.toMatchObject({ name: 'AbortError' })
    expect(receive).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('invalidates login only on authenticated creation failures', async () => {
    const transport = createPreviewControlTransport()
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 401 }))
    await expect(transport.create('preview-id', 40, new AbortController().signal)).rejects.toThrow(/401/)
    expect(guard.rejectAccess).toHaveBeenCalledOnce()
  })

  it('cancels a stalled event stream immediately when the preview closes', async () => {
    const transport = createPreviewControlTransport()
    const created = await transport.create('preview-id', 40, new AbortController().signal)
    const cancel = vi.fn()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ cancel }), { headers: { 'Content-Type': 'text/event-stream' } }))
    const abort = new AbortController()
    const pending = transport.events(created, abort.signal, () => {})
    await flush()
    abort.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancel).toHaveBeenCalledOnce()
  })
})