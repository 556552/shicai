import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Writable } from 'node:stream'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'media-cache-lease-'))
process.env.APP_DATA_DIR = directory
const { serveMediaAsset } = await import('../media/assets.mjs')
const { clearMediaRuntimeCaches } = await import('../media/cache.mjs')
after(() => rm(directory, { recursive: true, force: true }))
await writeFile(path.join(directory, 'image.png'), Buffer.from('image'))

function response() {
  const res = new Writable({ write(_chunk, _encoding, callback) { callback() } })
  res.writeHead = (status, headers) => { res.status = status; res.headers = headers; return res }
  return res
}

const url = new URL('http://localhost/api/media/material/1/original')
const row = { id: 1, file_path: 'image.png', mime_type: 'image/png' }
const serve = (res, withConfiguredConn) => serveMediaAsset({ method: 'HEAD', headers: {} }, res, url, {
  withConfiguredConn, sendJson() { assert.fail('existing image must remain available') },
})

test('warm media requests bypass a database pool that cannot provide a connection', async () => {
  clearMediaRuntimeCaches()
  const first = response()
  await serve(first, (handler) => handler({ execute: async () => [[row]] }))
  assert.equal(first.status, 200)
  let acquired = 0
  const next = response()
  await serve(next, () => { acquired++; throw new Error('database pool is busy') })
  assert.equal(acquired, 0)
  assert.equal(next.status, 200)
  assert.deepEqual(next.headers, first.headers)
})

test('concurrent cold media requests share one metadata lease and preserve HTTP headers', async () => {
  clearMediaRuntimeCaches()
  let acquisitions = 0, queries = 0
  const withConnection = async (handler) => {
    acquisitions++
    return handler({ execute: async () => {
      queries++
      await new Promise((resolve) => setImmediate(resolve))
      return [[row]]
    } })
  }
  const responses = Array.from({ length: 32 }, response)
  await Promise.all(responses.map((res) => serve(res, withConnection)))
  assert.equal(queries, 1)
  assert.equal(acquisitions, 1)
  for (const res of responses) {
    assert.equal(res.status, 200)
    assert.deepEqual(res.headers, responses[0].headers)
  }
})

test('a missing response from before invalidation cannot hide a newly created image', async () => {
  clearMediaRuntimeCaches()
  let completeOld
  const gate = new Promise((resolve) => { completeOld = resolve })
  const oldResponse = response()
  const old = serveMediaAsset({ method: 'HEAD', headers: {} }, oldResponse, url, {
    withConfiguredConn: (handler) => handler({ execute: () => gate }),
    sendJson(res, status) { res.writeHead(status); res.end() },
  })
  await Promise.resolve()
  clearMediaRuntimeCaches('material')
  const created = response()
  await serve(created, (handler) => handler({ execute: async () => [[row]] }))
  assert.equal(created.status, 200)
  completeOld([[]])
  await old
  assert.equal(oldResponse.status, 404)
  const current = response()
  await serve(current, () => { throw new Error('fresh image metadata is already cached') })
  assert.equal(current.status, 200)
})