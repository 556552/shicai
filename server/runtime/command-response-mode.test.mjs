import assert from 'node:assert/strict'
import test from 'node:test'
import { appData } from './app-data.mjs'
import {
  invalidationResponse,
  invalidationResponseRequested,
  requestedCommandResponseMode,
  withCommandResponseMode,
} from './command-response-mode.mjs'

test('command response mode is request scoped across asynchronous work', async () => {
  assert.equal(requestedCommandResponseMode({ headers: { 'x-response-mode': 'invalidation' } }), 'invalidation')
  assert.equal(requestedCommandResponseMode({ headers: { 'x-response-mode': 'unknown' } }), 'full')
  assert.equal(invalidationResponseRequested(), false)

  await withCommandResponseMode('invalidation', async () => {
    await Promise.resolve()
    assert.equal(invalidationResponseRequested(), true)
  })
  assert.equal(invalidationResponseRequested(), false)
})

test('invalidation responses omit AppData and preserve the refresh event', async () => {
  const change = { eventId: 4, resources: [{ name: 'materials', version: 2 }] }
  const result = await withCommandResponseMode('invalidation', async () => {
    // appData 必须在读取配置或数据库前短路，否则 V2 仍会承担旧全量响应成本。
    assert.equal(await appData(1), undefined)
    return invalidationResponse({ message: '已更新', data: { large: true } }, change)
  })

  assert.deepEqual(result, {
    message: '已更新',
    data: undefined,
    response: { mode: 'invalidation', change },
  })
})

test('full responses remain backward compatible', () => {
  const result = { message: '已更新', data: { activeGroupId: 1 } }
  assert.equal(invalidationResponse(result, { eventId: 1 }), result)
})
