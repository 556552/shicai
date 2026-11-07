import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { unzipSync } from 'fflate'
import { createPreviewExtensionDownloadService } from './preview-extension-download.mjs'
import { packagePreviewExtension, PREVIEW_EXTENSION_FILES } from './preview-extension-package.mjs'
import { sendJson } from './http.mjs'

const manifest = JSON.stringify({ manifest_version: 3, version: '1.0.0', name: 'test extension' })
async function fixture(action) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'preview-extension-'))
  await Promise.all(PREVIEW_EXTENSION_FILES.map((name) => writeFile(path.join(directory, name), name === 'manifest.json' ? manifest : `/* ${name} */`)))
  try { await action(directory) } finally { await rm(directory, { recursive: true, force: true }) }
}

async function endpoint(directory, action) {
  const service = createPreviewExtensionDownloadService({ directory })
  const server = http.createServer((req, res) => {
    void service.serve(req, res, new URL(req.url, 'http://localhost'), (request, response, scope) => {
      assert.equal(scope, 'load_app_data')
      if (request.headers['x-test-auth'] === 'allowed') return true
      sendJson(response, 401, { error: 'authentication required' }); return false
    }).then((handled) => { if (!handled) sendJson(res, 404, { error: 'not found' }) })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try { await action(`http://127.0.0.1:${server.address().port}/api/preview-extension/download`) }
  finally { await new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }) }
}
const authenticated = { headers: { 'x-test-auth': 'allowed' } }

test('extension package includes only fixed distributable files and is reproducible', async () => fixture(async (directory) => {
  await writeFile(path.join(directory, '.env'), 'ACCESS_TOKEN=not-distributable')
  await writeFile(path.join(directory, 'README.md'), 'private development instructions')
  await writeFile(path.join(directory, 'controller.test.mjs'), 'test only')
  const first = await packagePreviewExtension(directory)
  const second = await packagePreviewExtension(directory)
  assert.equal(first.fileName, 'ShicaiPreviewExtension-1.0.0.zip')
  assert.deepEqual(first.archive, second.archive)
  const files = unzipSync(first.archive)
  assert.deepEqual(Object.keys(files).sort(), [...PREVIEW_EXTENSION_FILES].sort())
  assert.equal(Buffer.from(files['manifest.json']).toString(), manifest)
}))

test('download requires app access and caches a shared ZIP for GET and HEAD', async () => fixture(async (directory) => endpoint(directory, async (url) => {
  assert.equal((await fetch(url)).status, 401)
  assert.equal((await fetch(url, { ...authenticated, method: 'POST' })).status, 405)
  const response = await fetch(url, authenticated)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'application/zip')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.match(response.headers.get('content-disposition'), /ShicaiPreviewExtension-1\.0\.0\.zip/)
  const archive = Buffer.from(await response.arrayBuffer())
  assert.deepEqual(Object.keys(unzipSync(archive)).sort(), [...PREVIEW_EXTENSION_FILES].sort())
  await rm(path.join(directory, 'manifest.json'))
  const head = await fetch(url, { ...authenticated, method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(Number(head.headers.get('content-length')), archive.length)
  assert.equal((await head.arrayBuffer()).byteLength, 0)
  assert.deepEqual(Buffer.from(await (await fetch(url, authenticated)).arrayBuffer()), archive)
})))

test('missing sources return a safe error and a later repaired package can retry', async () => fixture(async (directory) => endpoint(directory, async (url) => {
  await rm(path.join(directory, 'manifest.json'))
  const missing = await fetch(url, authenticated)
  assert.equal(missing.status, 503)
  assert.equal(JSON.stringify(await missing.json()).includes(directory), false)
  await writeFile(path.join(directory, 'manifest.json'), JSON.stringify({ manifest_version: 2, version: '1.0.0' }))
  assert.equal((await fetch(url, authenticated)).status, 503)
  await writeFile(path.join(directory, 'manifest.json'), manifest)
  assert.equal((await fetch(url, authenticated)).status, 200)
})))