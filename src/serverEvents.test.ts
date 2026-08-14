import { describe, expect, it } from 'vitest'
import { backendClientId } from './backend'
import { publishBackendInvalidation } from './backendInvalidations'
import {
  applyServerInvalidation,
  createSseParser,
  subscribeServerChanges,
  type ParsedSseEvent,
} from './serverEvents'

describe('createSseParser', () => {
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
})
