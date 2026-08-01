import { describe, expect, it } from 'vitest'
import { publishBackendInvalidation } from './backendInvalidations'
import { createSseParser, subscribeServerChanges, type ParsedSseEvent } from './serverEvents'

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
})
