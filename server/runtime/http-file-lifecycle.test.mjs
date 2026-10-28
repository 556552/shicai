import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createReadStream, close, open, read } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Writable } from 'node:stream'
import test from 'node:test'

// 固定提交前版本，仅供复现旧实现；修复提交后仍可重复运行基线回归。
const code = process.env.PERF_TEST_BASELINE
  ? execFileSync('git', ['show', 'a8cedc2e:server/runtime/http.mjs'], { encoding: 'utf8' })
  : await readFile(new URL('./http.mjs', import.meta.url), 'utf8')
const body = code.slice(code.indexOf('async function sendFile('), code.indexOf('function pipeFileResponse('))
const tick = () => new Promise((resolve) => setImmediate(resolve))
const gate = () => { let resolve; const promise = new Promise((done) => { resolve = done }); return { promise, resolve } }

async function fixture(t, overrides = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-download-lifecycle-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'backup.zip'), content = Buffer.from('真实文件流，保留原始字节。'.repeat(64))
  await writeFile(file, content)
  let source, headers
  const chunks = []
  const response = new Writable({ write(chunk, _encoding, done) { chunks.push(Buffer.from(chunk)); done() } })
  response.writeHead = (status, values) => { headers = { status, values }; return response }
  // 只注入文件系统时序；数据传输、错误传播与 close 均使用真实 Node ReadStream。
  const send = new Function('stat', 'createReadStream', 'SECURITY_HEADERS', `${body}; return sendFile`)(
    async () => ({ isFile: () => true, size: content.length }),
    (filePath) => { source = createReadStream(filePath, { fs: { open, read, close, ...overrides } }); return source }, {},
  )
  let settled = false
  const pending = send(response, 200, file).then(
    () => { settled = true; return null },
    (error) => { settled = true; return error },
  )
  return { response, pending, content, chunks, source: () => source, settled: () => settled, headers: () => headers }
}

test('successful file delivery waits for the source descriptor to close and preserves bytes', async (t) => {
  const closing = gate(), release = gate()
  const transfer = await fixture(t, { close(fd, callback) { closing.resolve(); void release.promise.then(() => close(fd, callback)) } })
  try {
    await closing.promise
    await tick()
    assert.equal(transfer.response.writableFinished, true)
    assert.equal(transfer.settled(), false, 'temporary files must remain until the source descriptor is closed')
    release.resolve()
    assert.equal(await transfer.pending, null)
    assert.equal(transfer.source().closed, true)
    assert.deepEqual(Buffer.concat(transfer.chunks), transfer.content)
    assert.equal(transfer.headers().status, 200)
    assert.equal(Number(transfer.headers().values['content-length']), transfer.content.length)
  } finally { release.resolve(); await transfer.pending; if (!transfer.source().closed) await once(transfer.source(), 'close') }
})

for (const responseError of [null, new Error('response transport failed')]) {
  test(`cancelled download observes a late open error before settling${responseError ? ' after response error' : ''}`, async (t) => {
    const opening = gate(), release = gate()
    const openError = Object.assign(new Error('cancelled file open failed'), { code: 'ENOENT' })
    const transfer = await fixture(t, { open(_file, _flags, _mode, callback) {
      opening.resolve(); void release.promise.then(() => callback(openError))
    } })
    try {
      await opening.promise
      transfer.response.destroy(responseError)
      await tick()
      assert.equal(transfer.settled(), false, 'cancellation must await pending source cleanup')
      assert.ok(transfer.source().listenerCount('error') > 0, 'late filesystem errors must remain observed')
      release.resolve()
      assert.equal(await transfer.pending, responseError || openError)
      assert.equal(transfer.source().closed, true)
      assert.equal(transfer.source().listenerCount('error'), 0)
    } finally {
      // 旧实现故意失败时也安全收尾，避免其未监听错误干扰其他回归。
      if (!transfer.source().closed) transfer.source().once('error', () => {})
      release.resolve()
      await transfer.pending
      if (!transfer.source().closed) await new Promise((resolve) => transfer.source().once('close', resolve))
    }
  })
}

test('source read errors reject only after the real descriptor has closed', async (t) => {
  const readError = Object.assign(new Error('file read failed'), { code: 'EIO' })
  const transfer = await fixture(t, { read(_fd, _buffer, _offset, _length, _position, callback) { callback(readError) } })
  assert.equal(await transfer.pending, readError)
  assert.equal(transfer.source().closed, true)
  transfer.response.destroy()
})