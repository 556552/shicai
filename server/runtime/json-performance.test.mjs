import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { Readable, Writable } from 'node:stream'
import test from 'node:test'
process.env.HTTP_JSON_MAX_INFLIGHT_BYTES = String(1024 * 1024 * 4)
const { sendJson, readJsonBody } = await import('./http.mjs')
const serialize = process.env.PERF_TEST_BASELINE
  ? async (value, options) => Buffer.from(JSON.stringify(value, null, options?.space))
  : (await import('./json-stream.mjs')).serializeJsonBuffer

const request = (content) => {
  const req = Readable.from([content])
  req.headers = { 'content-length': String(content.length) }
  return req
}

test('large JSON output yields and remains byte-equivalent to native stringify', async () => {
  const value = { text: '中文😀\\"\n'.repeat(200_000), rows: Array.from({ length: 5000 }, (_, id) => ({ id, name: String(id) })) }
  const expected = JSON.stringify(value)
  let yielded = false
  setImmediate(() => { yielded = true })
  const chunks = []
  const response = new Writable({ write(chunk, _encoding, callback) { chunks.push(chunk); callback() } })
  response.writeHead = () => response
  const finished = once(response, 'finish')
  sendJson(response, 200, value)
  await finished
  assert.equal(yielded, true)
  assert.equal(Buffer.concat(chunks).toString(), expected)
})

test('large JSON input yields before completing and preserves decoder validation', async () => {
  let yielded = false
  setImmediate(() => { yielded = true })
  const value = { text: '中文😀\\"\n'.repeat(200_000), rows: Array.from({ length: 5000 }, (_, id) => ({ id, name: String(id) })) }
  assert.deepEqual(await readJsonBody(request(Buffer.from(JSON.stringify(value)))), value)
  assert.equal(yielded, true)
  await assert.rejects(readJsonBody(request(Buffer.from([0x7b, 0xff, 0x7d]))), { statusCode: 400 })
  await assert.rejects(readJsonBody(request(Buffer.from('{'))), { statusCode: 400 })
})

test('JSON capacity remains reserved while parsed requests wait for business completion', async () => {
  const responses = [new EventEmitter(), new EventEmitter()]
  const text = Buffer.from(JSON.stringify({ text: 'a'.repeat(1_500_000) }))
  try {
    await readJsonBody(request(text), undefined, responses[0])
    await readJsonBody(request(text), undefined, responses[1])
    await assert.rejects(readJsonBody(request(text)), { statusCode: 503 })
    responses[0].emit('finish')
    assert.equal((await readJsonBody(request(text))).text.length, 1_500_000)
  } finally { for (const response of responses) response.emit('close') }
})

test('cooperative JSON serializer preserves values, omission, dates, ordering and pretty output', async () => {
  const values = [null, true, false, NaN, Infinity, -0, 5, new Number(3), new String('x'), new Boolean(false),
    '\ud800x\udfff', 'a' + '😀'.repeat(40_000) + '\ud800', ['a', undefined, () => 1, Symbol('x')], { a: undefined, b: 4 },
    new Date('2025-01-01T00:00:00Z'), { toJSON(key) { return { key, preserved: true } } }, Buffer.from('binary')]
  for (let index = 0; index < 1000; index++) values.push({ [String(index)]: values[index % 10], text: `正文${index}`, array: [index, null, false] })
  for (const space of [0, 2, '\t', null, true, new Number(2), new String('--')]) {
    for (const value of values) assert.equal((await serialize(value, { space })).toString(), JSON.stringify(value, null, space))
  }
  for (const value of [1n, Object(1n), undefined, { a: 1n }]) await assert.rejects(serialize(value))
  const cycle = {}; cycle.self = cycle
  await assert.rejects(serialize(cycle))
  let reads = 0
  assert.equal((await serialize({ get a() { reads++; return 1 } })).toString(), '{"a":1}')
  assert.equal(reads, 1)
})

test('aborted JSON input releases admission and stops subsequent body preparation', async () => {
  const body = Buffer.from(JSON.stringify({ text: 'a'.repeat(2_000_000) }))
  const req = request(body)
  const result = readJsonBody(req)
  setImmediate(() => req.emit('aborted'))
  await assert.rejects(result)
  assert.equal((await readJsonBody(request(body))).text.length, 2_000_000)
})

test('uncompressed streamed JSON stops producing after the response is closed', async () => {
  let source, received = 0
  const response = new Writable({ write(chunk, _encoding, callback) { received += chunk.length; callback(); this.destroy() } })
  response.writeHead = () => response
  response.on('pipe', (stream) => { source = stream })
  const closed = once(response, 'close')
  sendJson(response, 200, { text: 'x'.repeat(2_000_000) })
  await closed
  assert.ok(received > 0 && received < 2_000_000)
  assert.equal(source.destroyed, true)
})

test('serializer reads a toJSON accessor once with the original receiver', async () => {
  let reads = 0
  const value = { get toJSON() { reads++; return function (key) { assert.equal(this, value); return { reads, key } } } }
  const expected = JSON.stringify(value)
  reads = 0
  assert.equal((await serialize(value)).toString(), expected)
  assert.equal(reads, 1)
})