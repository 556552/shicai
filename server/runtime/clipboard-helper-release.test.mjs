import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { appendFileSync, renameSync, writeFileSync } from 'node:fs'
import fsPromises from 'node:fs/promises'
import http from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { Transform } from 'node:stream'
import test from 'node:test'
import { zipSync, strToU8 } from 'fflate'
import { createClipboardHelperReleaseService, loadClipboardHelperRelease } from './clipboard-helper-release.mjs'
import { sendJson } from './http.mjs'

async function fixture(action, content = strToU8('fixture application')) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'clipboard-helper-release-'))
  const archive = Buffer.from(zipSync({ 'ShicaiClipboardHelper.app/Contents/Info.plist': content }))
  const metadata = { protocolVersion: 1, version: '0.1.0', fileName: 'ShicaiClipboardHelper-0.1.0-universal.zip', byteLength: archive.length,
    sha256: createHash('sha256').update(archive).digest('hex'), serverURL: 'https://example.test', minimumMacOS: '13.0', architectures: ['arm64', 'x86_64'], distribution: 'development' }
  const manifest = path.join(directory, 'release-metadata.json')
  const archivePath = path.join(directory, metadata.fileName)
  await writeFile(archivePath, archive)
  await writeFile(manifest, JSON.stringify(metadata))
  try { await action({ directory, archive, metadata, manifest, archivePath }) } finally { await rm(directory, { recursive: true, force: true }) }
}
async function endpoint(directory, action, beforeHeaders, responseFields, options = {}) {
  const service = createClipboardHelperReleaseService({ directory, serverURL: 'https://example.test', ...options })
  const server = http.createServer((req, res) => {
    Object.assign(res, responseFields)
    if (beforeHeaders) {
      const writeHead = res.writeHead.bind(res)
      res.writeHead = (status, headers) => { beforeHeaders(status, headers); return writeHead(status, headers) }
    }
    service.serve(req, res, new URL(req.url, 'http://localhost'), (request, response, scope) => {
      assert.equal(scope, options.accessCommand || 'list_clipboard_collector_devices')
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
    { serverURL: 'https://example.test?query=1' }, { serverURL: 'https://example.test?' }, { serverURL: 'https://example.test#' },
    { sha256: '0'.repeat(64) }, { byteLength: 129 * 1024 * 1024 },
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

test('authenticated cross-origin downloads and metadata HEAD preserve configured CORS and security headers', async () => fixture(async ({ directory }) => {
  const origin = 'https://web.example.test'
  await endpoint(directory, async (base) => {
    for (const [resource, method] of [['release', 'GET'], ['release', 'HEAD'], ['download', 'GET'], ['download', 'HEAD']]) {
      const response = await fetch(`${base}/api/clipboard-helper/${resource}`, { ...authenticated, method })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('access-control-allow-origin'), origin)
      assert.equal(response.headers.get('access-control-allow-credentials'), 'true')
      if (resource === 'download' || method === 'HEAD') assert.match(response.headers.get('access-control-expose-headers'), /(?:^|,\s*)content-encoding(?:,|$)/)
      assert.equal(response.headers.get('x-request-id'), 'helper-request')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
      await response.arrayBuffer()
    }
  }, undefined, { corsOrigin: origin, requestId: 'helper-request' })
}))

test('a disconnected request stops waiting without cancelling verification needed by another request', async () => fixture(async ({ directory, archivePath }) => {
  const originalOpen = fsPromises.open
  const targetArchivePath = await fsPromises.realpath(archivePath)
  let resumeVerification
  const verificationGate = new Promise((resolve) => { resumeVerification = resolve })
  let started
  const verificationStarted = new Promise((resolve) => { started = resolve })
  let intercepted = false
  fsPromises.open = async (...args) => {
    const handle = await originalOpen(...args)
    if (args[0] === targetArchivePath && !intercepted) {
      intercepted = true
      const createReadStream = handle.createReadStream.bind(handle)
      handle.createReadStream = (options) => (async function* () {
        started()
        await verificationGate
        yield* createReadStream(options)
      })()
    }
    return handle
  }
  syncBuiltinESMExports()
  const req = Object.assign(new EventEmitter(), { method: 'HEAD', aborted: false })
  const res = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false,
    writeHead: () => assert.fail('a disconnected request must not write headers'), end: () => assert.fail('a disconnected request must not write a body') })
  const service = createClipboardHelperReleaseService({ directory, serverURL: 'https://example.test' })
  let serving
  let sharedStatus
  let timer
  try {
    serving = service.serve(req, res, new URL('https://example.test/api/clipboard-helper/release'), () => true)
    void serving.catch(() => undefined)
    await verificationStarted
    sharedStatus = loadClipboardHelperRelease(directory)
    res.destroyed = true; res.emit('close')
    const outcome = await Promise.race([serving.then(() => 'closed'), new Promise((resolve) => { timer = setTimeout(() => resolve('pending'), 100) })])
    assert.equal(outcome, 'closed', 'closed clients must not stay queued behind archive hashing')
    resumeVerification()
    assert.equal((await sharedStatus).available, true)
  } finally {
    clearTimeout(timer)
    resumeVerification()
    await serving?.catch(() => undefined)
    await sharedStatus
    fsPromises.open = originalOpen; syncBuiltinESMExports()
  }
}))

test('regular files replaced by FIFOs between stat and open cannot block release requests', { skip: process.platform === 'win32' }, async () => {
  for (const target of ['manifest', 'archivePath']) await fixture(async (files) => {
    // 子进程只注入真实 stat/open 竞态；超时终止避免未修复的 FIFO 占住测试进程的 FS worker。
    const script = `
      import fs from 'node:fs/promises'
      import { execFileSync } from 'node:child_process'
      import { syncBuiltinESMExports } from 'node:module'
      const originalOpen = fs.open
      const targetPath = await fs.realpath(process.argv[2])
      let replaced = false
      fs.open = async (...args) => {
        if (args[0] === targetPath && !replaced) {
          replaced = true
          await fs.unlink(args[0])
          execFileSync('mkfifo', [args[0]])
        }
        return originalOpen(...args)
      }
      syncBuiltinESMExports()
      const { loadClipboardHelperRelease } = await import(process.argv[3])
      console.log(JSON.stringify(await loadClipboardHelperRelease(process.argv[1], { serverURL: 'https://example.test' })))
    `
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, files.directory, files[target], new URL('./clipboard-helper-release.mjs', import.meta.url).href], { encoding: 'utf8', timeout: 2000 })
    assert.equal(child.error?.code, undefined, `${target} replacement must return promptly: ${child.error?.code}`)
    assert.equal(child.status, 0, child.stderr)
    assert.equal(JSON.parse(child.stdout).available, false)
  })
})

test('a client cancelling a streamed download closes its FD and a subsequent download still succeeds', async () => fixture(async ({ directory, archive, archivePath }) => {
  assert.equal((await loadClipboardHelperRelease(directory)).available, true)
  const targetPath = await fsPromises.realpath(archivePath)
  const originalOpen = fsPromises.open
  let releaseRead
  const readGate = new Promise((resolve) => { releaseRead = resolve })
  let reading
  const pausedRead = new Promise((resolve) => { reading = resolve })
  let closed
  const handleClosed = new Promise((resolve) => { closed = resolve })
  let intercepted = false
  fsPromises.open = async (...args) => {
    const handle = await originalOpen(...args)
    if (args[0] === targetPath && !intercepted) {
      intercepted = true
      const close = handle.close.bind(handle)
      handle.close = async () => { try { return await close() } finally { closed() } }
      const createReadStream = handle.createReadStream.bind(handle)
      handle.createReadStream = (options) => {
        const source = createReadStream(options)
        let first = true
        const stream = new Transform({ transform(chunk, encoding, callback) {
          if (first) { first = false; callback(null, chunk) }
          else { reading(); void readGate.then(() => callback(null, chunk)) }
        } })
        stream.once('close', () => source.destroy())
        source.pipe(stream)
        return stream
      }
    }
    return handle
  }
  syncBuiltinESMExports()
  let timer
  try {
    await endpoint(directory, async (base) => {
      const response = await fetch(`${base}/api/clipboard-helper/download`, authenticated)
      await pausedRead
      await response.body.cancel()
      await Promise.race([handleClosed, new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('cancelled download did not close its FD')), 1000) })])
      const retry = await fetch(`${base}/api/clipboard-helper/download`, authenticated)
      assert.equal(retry.status, 200)
      assert.deepEqual(Buffer.from(await retry.arrayBuffer()), archive)
    })
  } finally {
    clearTimeout(timer); releaseRead()
    fsPromises.open = originalOpen; syncBuiltinESMExports()
  }
}, randomBytes(256 * 1024)))

test('concurrent archive verification stays awaited beyond the cache capacity and transient failures can retry', async () => {
  const originalOpen = fsPromises.open
  let releaseVerification
  const verificationGate = new Promise((resolve) => { releaseVerification = resolve })
  let started
  const allStarted = new Promise((resolve) => { started = resolve })
  let count = 0
  let settled = 0
  fsPromises.open = async (...args) => {
    const handle = await originalOpen(...args)
    if (args[0].endsWith('.zip')) {
      const createReadStream = handle.createReadStream.bind(handle)
      handle.createReadStream = (options) => (async function* () {
        if (++count === 24) started()
        await verificationGate
        yield* createReadStream(options)
      })()
    }
    return handle
  }
  syncBuiltinESMExports()
  let batch
  try {
    batch = Promise.all(Array.from({ length: 24 }, () => fixture(async ({ directory }) => {
      const status = await loadClipboardHelperRelease(directory)
      settled += 1
      assert.equal(status.available, true)
    })))
    await allStarted
    assert.equal(settled, 0, 'evicted verification promises must remain awaited by their callers')
    releaseVerification()
    await batch
  } finally {
    releaseVerification(); await batch
    fsPromises.open = originalOpen; syncBuiltinESMExports()
  }
  await fixture(async ({ directory, archivePath }) => {
    const targetPath = await fsPromises.realpath(archivePath)
    let failed = false
    fsPromises.open = async (...args) => {
      if (args[0] === targetPath && !failed) { failed = true; throw Object.assign(new Error('injected read failure'), { code: 'EIO' }) }
      return originalOpen(...args)
    }
    syncBuiltinESMExports()
    try {
      assert.equal((await loadClipboardHelperRelease(directory)).available, false)
      assert.equal((await loadClipboardHelperRelease(directory)).available, true)
    } finally { fsPromises.open = originalOpen; syncBuiltinESMExports() }
  })
})

test('an archive growing after response headers cannot send bytes beyond its verified content-length', async () => fixture(async ({ directory, archive, archivePath }) => {
  let appended = false
  await endpoint(directory, async (base) => {
    const url = new URL(base)
    const raw = await new Promise((resolve, reject) => {
      const socket = net.createConnection(Number(url.port), url.hostname)
      const chunks = []
      socket.on('data', (chunk) => chunks.push(chunk))
      socket.once('error', reject)
      socket.once('end', () => resolve(Buffer.concat(chunks)))
      socket.once('connect', () => socket.write(`GET /api/clipboard-helper/download HTTP/1.1\r\nHost: ${url.host}\r\nx-test-auth: read-only\r\nConnection: close\r\n\r\n`))
    })
    const bodyStart = raw.indexOf('\r\n\r\n') + 4
    assert.ok(bodyStart >= 4)
    assert.deepEqual(raw.subarray(bodyStart), archive)
    assert.equal(appended, true)
    assert.equal((await loadClipboardHelperRelease(directory)).available, false)
  }, (status, headers) => {
    if (status === 200 && headers['content-type'] === 'application/zip' && !appended) {
      appended = true
      appendFileSync(archivePath, 'extra bytes after the verified archive')
    }
  })
}))

test('keyboard helper downloads use their own configured route and preview access scope', async () => fixture(async ({ directory, metadata, archive }) => {
  await endpoint(directory, async (base) => {
    assert.equal((await fetch(`${base}/api/clipboard-helper/release`, authenticated)).status, 404)
    assert.equal((await fetch(`${base}/api/keyboard-helper/release`)).status, 401)
    assert.deepEqual(await (await fetch(`${base}/api/keyboard-helper/release`, authenticated)).json(), { available: true, release: metadata })
    const response = await fetch(`${base}/api/keyboard-helper/download`, authenticated)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), archive)
  }, undefined, undefined, { apiPrefix: '/api/keyboard-helper', accessCommand: 'load_app_data' })
}))