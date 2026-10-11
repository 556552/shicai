import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { renameSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { zipSync, strToU8 } from 'fflate'
import { createClipboardHelperReleaseService, loadClipboardHelperRelease } from './clipboard-helper-release.mjs'
import { sendJson } from './http.mjs'

async function fixture(action) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'clipboard-helper-release-'))
  const archive = Buffer.from(zipSync({ 'ShicaiClipboardHelper.app/Contents/Info.plist': strToU8('fixture application') }))
  const metadata = { protocolVersion: 1, version: '0.1.0', fileName: 'ShicaiClipboardHelper-0.1.0-universal.zip', byteLength: archive.length,
    sha256: createHash('sha256').update(archive).digest('hex'), serverURL: 'https://example.test', minimumMacOS: '13.0', architectures: ['arm64', 'x86_64'], distribution: 'development' }
  const manifest = path.join(directory, 'release-metadata.json')
  const archivePath = path.join(directory, metadata.fileName)
  await writeFile(archivePath, archive)
  await writeFile(manifest, JSON.stringify(metadata))
  try { await action({ directory, archive, metadata, manifest, archivePath }) } finally { await rm(directory, { recursive: true, force: true }) }
}
async function endpoint(directory, action, beforeHeaders) {
  const service = createClipboardHelperReleaseService({ directory, serverURL: 'https://example.test' })
  const server = http.createServer((req, res) => {
    if (beforeHeaders) {
      const writeHead = res.writeHead.bind(res)
      res.writeHead = (status, headers) => { beforeHeaders(status, headers); return writeHead(status, headers) }
    }
    service.serve(req, res, new URL(req.url, 'http://localhost'), (request, response, scope) => {
      assert.equal(scope, 'list_clipboard_collector_devices')
      if (request.headers['x-test-auth'] === 'read-only') return true
      sendJson(response, 401, { error: 'authentication required' }); return false
    }).then((handled) => { if (!handled) { res.writeHead(404); res.end() } }).catch((error) => res.destroy(error))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try { await action(`http://127.0.0.1:${server.address().port}`) } finally { await new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }) }
}
const authenticated = { headers: { 'x-test-auth': 'read-only' } }

test('validated helper metadata and exact-byte streaming downloads work for readonly GET/HEAD sessions', async () => fixture(async ({ directory, metadata, archive }) => {
  assert.deepEqual(await loadClipboardHelperRelease(directory, { serverURL: 'https://example.test/' }), { available: true, release: metadata })
  await endpoint(directory, async (base) => {
    const status = await fetch(`${base}/api/clipboard-helper/release`, authenticated)
    assert.deepEqual(await status.json(), { available: true, release: metadata })
    const response = await fetch(`${base}/api/clipboard-helper/download`, authenticated)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/zip')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.match(response.headers.get('content-disposition'), /attachment/)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), archive)
    const head = await fetch(`${base}/api/clipboard-helper/download`, { ...authenticated, method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(Number(head.headers.get('content-length')), archive.length)
    assert.equal((await head.arrayBuffer()).byteLength, 0)
    const metadataHead = await fetch(`${base}/api/clipboard-helper/release`, { ...authenticated, method: 'HEAD' })
    assert.equal(metadataHead.status, 200); assert.equal((await metadataHead.arrayBuffer()).byteLength, 0)
    assert.equal((await fetch(`${base}/api/clipboard-helper/release`)).status, 401)
    assert.equal((await fetch(`${base}/api/clipboard-helper/download`)).status, 401)
  })
}))

test('missing release is unavailable with a safe reason and authenticated download returns 404', async () => fixture(async ({ directory, manifest }) => {
  await rm(manifest)
  const status = await loadClipboardHelperRelease(directory)
  assert.equal(status.available, false); assert.equal(JSON.stringify(status).includes(directory), false)
  await endpoint(directory, async (base) => {
    const response = await fetch(`${base}/api/clipboard-helper/download`, authenticated)
    assert.equal(response.status, 404)
    assert.equal(JSON.stringify(await response.json()).includes(directory), false)
  })
}))

test('changed archive invalidates the stat cache and corrupt hashes or lengths never become available', async () => fixture(async ({ directory, metadata, archive, archivePath, manifest }) => {
  assert.equal((await loadClipboardHelperRelease(directory)).available, true)
  const changed = Buffer.from(archive); changed[changed.length - 1] ^= 1
  await writeFile(archivePath, changed)
  assert.equal((await loadClipboardHelperRelease(directory)).available, false)
  metadata.sha256 = createHash('sha256').update(changed).digest('hex')
  await writeFile(manifest, JSON.stringify(metadata))
  assert.equal((await loadClipboardHelperRelease(directory)).available, true)
  metadata.byteLength += 1; await writeFile(manifest, JSON.stringify(metadata))
  assert.equal((await loadClipboardHelperRelease(directory)).available, false)
}))

test('manifest rejects traversal, missing or wrong service address, unsupported fields and excessive sizes', async () => fixture(async ({ directory, metadata, manifest }) => {
  for (const patch of [
    { fileName: '../private.zip' }, { fileName: '/private.zip' }, { fileName: 'private\\file.zip' }, { fileName: 'private\r\nheader.zip' },
    { serverURL: null }, { serverURL: 'http://remote.example.test' }, { serverURL: 'https://user:password@example.test' },
    { serverURL: 'https://example.test?query=1' }, { sha256: '0'.repeat(64) }, { byteLength: 129 * 1024 * 1024 },
    { architectures: ['arm64', 'arm64'] }, { architectures: ['riscv'] }, { protocolVersion: 2 }, { distribution: 'signed-maybe' },
  ]) {
    await writeFile(manifest, JSON.stringify({ ...metadata, ...patch }))
    assert.equal((await loadClipboardHelperRelease(directory)).available, false, JSON.stringify(patch))
  }
  await writeFile(manifest, JSON.stringify({ ...metadata, extra: 'x'.repeat(33 * 1024) }))
  assert.equal((await loadClipboardHelperRelease(directory)).available, false)
  await writeFile(manifest, JSON.stringify(metadata))
  assert.equal((await loadClipboardHelperRelease(directory, { serverURL: 'https://other.example.test' })).available, false)
  await writeFile(manifest, JSON.stringify({ ...metadata, serverURL: 'http://[::1]:4174/' }))
  assert.equal((await loadClipboardHelperRelease(directory, { serverURL: 'http://[::1]:4174' })).available, true)
}))

test('published metadata and archive cannot be symlinks to files outside the release directory', async () => fixture(async ({ directory, manifest, archivePath }) => {
  const external = await mkdtemp(path.join(os.tmpdir(), 'clipboard-helper-private-'))
  try {
    const privateArchive = path.join(external, 'private.zip')
    await writeFile(privateArchive, await readFile(archivePath)); await rm(archivePath); await symlink(privateArchive, archivePath)
    assert.equal((await loadClipboardHelperRelease(directory)).available, false)
    const privateManifest = path.join(external, 'private.json')
    await writeFile(privateManifest, await readFile(manifest)); await rm(manifest); await symlink(privateManifest, manifest)
    assert.equal((await loadClipboardHelperRelease(directory)).available, false)
  } finally { await rm(external, { recursive: true, force: true }) }
}))

test('archive path replacement after validation streams the original verified file descriptor', async () => fixture(async ({ directory, archive, archivePath }) => {
  let replaced = false
  await endpoint(directory, async (base) => {
    const response = await fetch(`${base}/api/clipboard-helper/download`, authenticated)
    assert.equal(response.status, 200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), archive)
    assert.equal(replaced, true)
    assert.equal((await loadClipboardHelperRelease(directory)).available, false)
  }, (status, headers) => {
    if (status === 200 && headers['content-type'] === 'application/zip' && !replaced) {
      replaced = true
      renameSync(archivePath, path.join(directory, 'old-verified.zip'))
      writeFileSync(archivePath, 'unverified replacement')
    }
  })
}))