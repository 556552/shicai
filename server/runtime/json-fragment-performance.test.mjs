import assert from 'node:assert/strict'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { readJsonBody } from './http.mjs'

function fragmentedRequest(body, fragmentBytes, headers = {}) {
  return { headers, async *[Symbol.asyncIterator]() {
    for (let offset = 0; offset < body.length; offset += fragmentBytes) yield body.subarray(offset, offset + fragmentBytes)
  } }
}

test('fragmented JSON transfers a bounded number of owned buffers independent of network chunks', async (t) => {
  const input = { text: '中😀'.repeat(160_000) }
  const bytes = Buffer.from(JSON.stringify(input))
  const calls = []
  const original = Worker.prototype.postMessage
  t.mock.method(Worker.prototype, 'postMessage', function (message, transfers) {
    if (message.payload?.chunks) calls.push({ count: message.payload.chunks.length, transfers: transfers.length, unique: new Set(transfers).size })
    return original.call(this, message, transfers)
  })
  assert.deepEqual(await readJsonBody(fragmentedRequest(bytes, 64)), input)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].count <= 6 + Math.ceil(bytes.length / (256 * 1024)), `received ${calls[0].count} transfer buffers`)
  assert.equal(calls[0].transfers, calls[0].count)
  assert.equal(calls[0].unique, calls[0].count)
})

test('coalescing preserves UTF-8 and exact input lengths with known and unknown content length', async () => {
  for (let index = 0; index < 30; index++) {
    const value = { text: '中😀\\"\n'.repeat(index * 100 + 1), id: index }
    const bytes = Buffer.from(JSON.stringify(value))
    const headers = index % 2 ? { 'content-length': String(bytes.length) } : {}
    assert.deepEqual(await readJsonBody(fragmentedRequest(bytes, [1, 3, 64, 8192, 300000][index % 5], headers)), value)
  }
  await assert.rejects(readJsonBody(fragmentedRequest(Buffer.from([123, 34, 120, 34, 58, 34, 255, 34, 125]), 1)), { statusCode: 400 })
  await assert.rejects(readJsonBody(fragmentedRequest(Buffer.from('{"x":"too large"}'), 1), 8), { statusCode: 413 })
})