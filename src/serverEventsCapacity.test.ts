import { describe, expect, it } from 'vitest'
import { readEventStream, subscribeServerChanges, type ServerInvalidation } from './serverEvents'
import { mergeAppResourceRefreshEvent, type AppResourceRefreshEntry } from './modules/useAppResourceRefresh'

function stream(frame: string) {
  return new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode(frame)); controller.close() } })
}

describe('bounded SSE replay recovery', () => {
  it('a snapshot without replay refreshes every changed resource and removes group restrictions', async () => {
    const events: ServerInvalidation[] = []
    const unsubscribe = subscribeServerChanges(['materials', 'memory'], (event) => events.push(event))
    const frame = (eventId: number, materials: number, memory: number) => `event: snapshot\ndata: ${JSON.stringify({ type: 'snapshot', instanceId: 'bounded-replay-fixture', eventId, versions: { materials, memory }, heartbeatMs: 20000 })}\n\n`
    try {
      await readEventStream(stream(frame(1, 1, 0)), new AbortController().signal)
      events.length = 0
      await readEventStream(stream(frame(201, 201, 2)), new AbortController().signal)
      expect(events).toHaveLength(1)
      expect(events[0].reason).toBe('snapshot')
      expect(events[0].resources).toEqual([{ name: 'materials', version: 201 }, { name: 'memory', version: 2 }])
      const pending = new Map<string, AppResourceRefreshEntry>()
      expect(mergeAppResourceRefreshEvent(pending, new Map<string, number>(), events[0])).toBe(true)
      expect([...pending.values()].map((resource) => resource.groupIds)).toEqual([null, null])
    } finally { unsubscribe() }
  })
})