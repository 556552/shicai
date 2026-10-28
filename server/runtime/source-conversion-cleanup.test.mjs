import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'

async function harness(platform = 'darwin') {
  const source = process.env.PERF_TEST_BASELINE
    ? execFileSync('git', ['show', 'HEAD:server/runtime/source-conversion-service.mjs'], { encoding: 'utf8' })
    : await readFile(new URL('./source-conversion-service.mjs', import.meta.url), 'utf8')
  const start = source.indexOf('async function runCodeRepositoryWorker(') >= 0 ? source.indexOf('async function runCodeRepositoryWorker(') : source.indexOf('function runCodeRepositoryWorker(')
  const body = source.slice(start, source.indexOf('function conversionError(')).replaceAll('import.meta.url', JSON.stringify(import.meta.url))
  const workers = [], removed = [], killed = [], killedTrees = []
  let deadline, releaseExit
  class FakeWorker extends EventEmitter {
    constructor(_url, options) { super(); this.input = options.workerData; workers.push(this) }
    terminate() { return new Promise((resolve) => { releaseExit = resolve }) }
  }
  const run = new Function('deps', `const { Worker, mkdir, mkdtemp, rm, path, snapshotRoot, allowedLocalRoots,
    allowedRemoteHosts, conversionTimeoutMs, conversionError, process, execFile, os, setTimeout, clearTimeout } = deps;
    ${body}; return runCodeRepositoryWorker`)({
    Worker: FakeWorker, mkdir: async () => {}, mkdtemp: async (prefix) => `${prefix}fixture`, rm: async (directory) => removed.push(directory),
    path, snapshotRoot: '/fake/snapshots', allowedLocalRoots: [], allowedRemoteHosts: [], conversionTimeoutMs: 10,
    conversionError: (value) => new Error(value?.message || 'failed'), process: { platform, kill: (pid) => killed.push(pid) },
    execFile(command, args, options, done) { killedTrees.push({ command, args, options }); done(null) },
    os: { tmpdir: () => '/fake/tmp' }, setTimeout: (callback) => { deadline = callback; return 1 }, clearTimeout() {},
  })
  return { run, workers, removed, killed, killedTrees, timeout: () => deadline(), exit: () => releaseExit?.() }
}

test('hard timeout reaps child processes and removes only its directory after the worker exits', async () => {
  const h = await harness()
  let completed = false
  const pending = h.run({ source: '/fixture' }).catch((error) => { completed = true; return error.message })
  await new Promise((resolve) => setImmediate(resolve))
  const worker = h.workers[0]
  if (worker.input.snapshotStagingRoot) worker.emit('message', { type: 'child', pid: 12345, active: true })
  h.timeout()
  await new Promise((resolve) => setImmediate(resolve))
  const before = { completed, removed: h.removed.length }
  h.exit()
  const error = await pending
  assert.equal(before.completed, false)
  assert.equal(before.removed, 0)
  assert.match(error, /超时/)
  assert.deepEqual(h.killed, [-12345])
  assert.deepEqual(h.removed, ['/fake/snapshots/code-repositories/.work-fixture'])
  assert.equal(worker.input.snapshotStagingRoot, worker.input.temporaryRoot)
})

test('successful conversion preserves the published result while clearing temporary state', async () => {
  const h = await harness()
  const pending = h.run({ source: '/fixture' })
  await new Promise((resolve) => setImmediate(resolve))
  h.workers[0].emit('message', { ok: true, result: { snapshot: { id: 'published' } } })
  await new Promise((resolve) => setImmediate(resolve)); h.exit()
  assert.deepEqual(await pending, { snapshot: { id: 'published' } })
  assert.deepEqual(h.removed, ['/fake/snapshots/code-repositories/.work-fixture'])
})

test('Windows hard timeout terminates the tracked Git process tree before cleanup', async () => {
  const h = await harness('win32')
  const pending = h.run({ source: '/fixture' }).catch((error) => error.message)
  await new Promise((resolve) => setImmediate(resolve))
  if (h.workers[0].input.snapshotStagingRoot) h.workers[0].emit('message', { type: 'child', pid: 12345, active: true })
  h.timeout()
  await new Promise((resolve) => setImmediate(resolve)); h.exit()
  assert.match(await pending, /超时/)
  assert.deepEqual(h.killed, [])
  assert.deepEqual(h.killedTrees, [{ command: 'taskkill', args: ['/PID', '12345', '/T', '/F'], options: { windowsHide: true, timeout: 5000 } }])
  assert.deepEqual(h.removed, ['/fake/snapshots/code-repositories/.work-fixture'])
})