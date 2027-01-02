import { describe, expect, it, vi } from 'vitest'
import { backendClientId } from './backend'
import { publishBackendInvalidation, subscribeBackendInvalidations } from './backendInvalidations'
import {
  applyServerInvalidation,
  createSseParser,
  createCheckpointFallback,
  nextReconnectAttempt,
  readEventStream,
  SSE_MAX_EVENT_CHARS,
  SSE_MAX_LINE_CHARS,
  subscribeServerChanges,
  type ParsedSseEvent,
} from './serverEvents'

describe('createSseParser', () => {
  it('skips redundant polls only with a fresh, matching checkpoint and a bounded reconciliation delay', async () => {
    vi.useFakeTimers()
    const abort = new AbortController()
    let enqueue!: (frame: string) => void
    const stream = new ReadableStream<Uint8Array>({ start(controller) {
      enqueue = (frame) => controller.enqueue(new TextEncoder().encode(frame))
    } })
    const reading = readEventStream(stream, abort.signal)
    const refresh = vi.fn()
    const tick = createCheckpointFallback(refresh, 30000)
    const send = async (frame: string) => { enqueue(frame); await vi.advanceTimersByTimeAsync(0) }
    try {
      await send('event: snapshot\ndata: {"instanceId":"test","versions":{},"eventId":1,"heartbeatMs":10000}\n\n')
      tick()
      tick()
      expect(refresh).toHaveBeenCalledTimes(2)
      await send('event: checkpoint\ndata: 1\n\n')
      tick()
      tick()
      expect(refresh).toHaveBeenCalledTimes(3)
      const failed = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
      const retry = createCheckpointFallback(failed, 30000)
      retry()
      await vi.advanceTimersByTimeAsync(0)
      retry()
      retry()
      expect(failed).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(15000)
      await send('event: checkpoint\ndata: 1\n\n')
      await vi.advanceTimersByTimeAsync(15000)
      tick()
      expect(refresh).toHaveBeenCalledTimes(4)
      await send('event: checkpoint\ndata: 2\n\n')
      tick()
      expect(refresh).toHaveBeenCalledTimes(5)
      await send('event: checkpoint\ndata: 1\n\n')
      tick()
      await vi.advanceTimersByTimeAsync(21000)
      tick()
      expect(refresh).toHaveBeenCalledTimes(7)
      abort.abort()
      await reading
      tick()
      expect(refresh).toHaveBeenCalledTimes(8)
    } finally {
      abort.abort()
      await reading
      vi.useRealTimers()
    }
  })

  it('keeps exponential retry state for short-lived connections', () => {
    expect(nextReconnectAttempt(0, 10)).toBe(1)
    expect(nextReconnectAttempt(3, 10)).toBe(4)
    expect(nextReconnectAttempt(3, 30_000)).toBe(1)
  })

  it('parses chunked CRLF frames and multiline data', () => {
    const events: ParsedSseEvent[] = []
    const parser = createSseParser((event) => events.push(event))
    parser.feed('id: 7\r\nevent: inval')
    parser.feed('idate\r\ndata: {"type":"invalidate",\r\n')
    parser.feed('data: "eventId":7}\r\nretry: 2500\r\n\r\n')
    parser.finish()
    expect(events).toEqual([{
      id: '7',
      event: 'invalidate',
      data: '{"type":"invalidate",\n"eventId":7}',
      retry: 2500,
    }])
  })

  it('honors standalone retry frames and cancels a blocked reader on abort', async () => {
    const events: ParsedSseEvent[] = []
    createSseParser((event) => events.push(event)).feed('retry: 2500\n\n')
    expect(events[0]?.retry).toBe(2500)
    const cancel = vi.fn()
    const controller = new AbortController()
    const body = new ReadableStream<Uint8Array>({ cancel })
    const read = readEventStream(body, controller.signal)
    controller.abort()
    await read
    expect(cancel).toHaveBeenCalledOnce()
    expect(body.locked).toBe(false)
  })

  it('ignores heartbeat comments and keeps the last event id', () => {
    const events: ParsedSseEvent[] = []
    const parser = createSseParser((event) => events.push(event))
    parser.feed('id: 9\ndata: first\n\n: heartbeat\n\ndata: second\n\n')
    parser.finish()
    expect(events.map((event) => [event.id, event.data])).toEqual([
      ['9', 'first'],
      ['9', 'second'],
    ])
  })

  it('rejects an incomplete line above the client buffer limit', () => {
    const parser = createSseParser(vi.fn())

    expect(() => parser.feed('x'.repeat(SSE_MAX_LINE_CHARS + 1))).toThrow('SSE line exceeds the client limit')
  })

  it('rejects multiline event data above the client event limit', () => {
    const parser = createSseParser(vi.fn())
    const value = 'x'.repeat(SSE_MAX_LINE_CHARS - 8)
    for (let index = 0; index < SSE_MAX_EVENT_CHARS / SSE_MAX_LINE_CHARS; index += 1) {
      parser.feed(`data: ${value}\n`)
    }

    expect(() => parser.feed(`data: ${value}\n`)).toThrow('SSE event exceeds the client limit')
  })

  it('cancels the response body when parser limits reject the stream', async () => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(SSE_MAX_LINE_CHARS + 1)))
      },
      cancel() {
        cancelled = true
      },
    })

    await expect(readEventStream(body, new AbortController().signal))
      .rejects.toThrow('SSE line exceeds the client limit')
    expect(cancelled).toBe(true)
  })
})

describe('HTTP mutation invalidations', () => {
  it('refreshes resource subscribers without waiting for SSE', () => {
    const events: number[] = []
    const unsubscribe = subscribeServerChanges(['materials'], (event) => events.push(event.eventId))
    publishBackendInvalidation({
      command: 'update_item',
      eventId: 9001,
      occurredAt: '2026-08-01T00:00:00.000Z',
      sourceClientId: 'same-client',
      resources: [{ name: 'materials', version: 9001 }],
    })
    unsubscribe()
    expect(events).toEqual([9001])
  })

  it('keeps validated quote usage patches', () => {
    const patches: unknown[] = []
    const unsubscribe = subscribeServerChanges(['quote-usage'], (event) => patches.push(event.resources[0]?.patch))
    publishBackendInvalidation({
      command: 'record_quote_click',
      eventId: 9002,
      resources: [{
        name: 'quote-usage',
        patch: { quoteClick: { id: 7, clickCount: 4, lastClickedAt: '2026-08-09 12:00:00' } },
        version: 1,
      }],
    })
    unsubscribe()
    expect(patches).toEqual([{ quoteClick: { id: 7, clickCount: 4, lastClickedAt: '2026-08-09 12:00:00' } }])
  })

  it('keeps action counter patches separate from quote usage', () => {
    const patches: unknown[] = []
    const state = {
      scopeType: 'global', scopeKey: 'topbar', note: '整理素材', actionWords: ['点击', '踩'],
      effectPreset: 'float', animationEnabled: true, hapticEnabled: false, clickCount: 12,
      lastClickedAtMs: 100, configRevision: 1, counterEpoch: 1, createdAtMs: 1, updatedAtMs: 100,
    }
    const unsubscribe = subscribeServerChanges(['action-counter'], (event) => patches.push(event.resources[0]?.patch))
    publishBackendInvalidation({
      command: 'increment_action_counter',
      eventId: 9003,
      resources: [{ name: 'action-counter', patch: { actionCounter: state }, version: 1 }],
    })
    unsubscribe()
    expect(patches).toEqual([{ actionCounter: state }])
  })

  it('dispatches an invalidation response once when its own SSE arrives before HTTP', () => {
    const events: number[] = []
    const payload = {
      command: 'update_item',
      eventId: 9101,
      occurredAt: '2026-08-09T00:00:00.000Z',
      sourceClientId: backendClientId(),
      resources: [{ name: 'race-materials', version: 1 }],
    }
    const unsubscribe = subscribeServerChanges(['race-materials'], (event) => events.push(event.eventId))

    applyServerInvalidation(payload)
    publishBackendInvalidation(payload)
    unsubscribe()

    expect(events).toEqual([9101])
  })

  it('isolates failing stream and HTTP invalidation listeners', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const streamEvents: number[] = []
    const httpEvents: number[] = []
    const unsubscribeThrowingStream = subscribeServerChanges(['listener-isolation'], () => { throw new Error('stream listener failed') })
    const unsubscribeStream = subscribeServerChanges(['listener-isolation'], (event) => streamEvents.push(event.eventId))
    const unsubscribeThrowingHttp = subscribeBackendInvalidations(() => { throw new Error('http listener failed') })
    const unsubscribeHttp = subscribeBackendInvalidations((payload) => httpEvents.push(Number(payload.eventId)))

    try {
      applyServerInvalidation({
        eventId: 9201,
        resources: [{ name: 'listener-isolation', version: 1 }],
      })
      publishBackendInvalidation({ eventId: 9202 })
    } finally {
      unsubscribeThrowingStream()
      unsubscribeStream()
      unsubscribeThrowingHttp()
      unsubscribeHttp()
      consoleError.mockRestore()
    }

    expect(streamEvents).toEqual([9201])
    expect(httpEvents).toEqual([9202])
  })

  it('refreshes file metadata once whether same-client SSE or the HTTP response arrives first', () => {
    const events: number[] = []
    const expected: number[] = []
    const unsubscribe = subscribeServerChanges(['materials'], (event) => events.push(event.eventId))
    let version = 12_000
    try {
      for (const command of ['upload_library_file', 'delete_library_file', 'restore_library_file', 'move_library_file', 'clear_library_files', 'retry_library_file_preview', 'archive_library_file_resources']) {
        for (const httpFirst of [false, true]) {
          version += 1
          const payload = { command, eventId: version, sourceClientId: backendClientId(), resources: [{ name: 'materials', version }] }
          if (httpFirst) publishBackendInvalidation(payload)
          applyServerInvalidation(payload)
          if (!httpFirst) publishBackendInvalidation(payload)
          expected.push(version)
        }
      }
    } finally { unsubscribe() }
    expect(events).toEqual(expected)
  })
})
