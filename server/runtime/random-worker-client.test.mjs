import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createWorkerTaskRunner } from '../utils/worker-task-runner.mjs'
import { generateRandomSelection } from '../random-engine.mjs'
import { generateRandomSelectionAsync } from './random-worker-client.mjs'

async function workerHarness() {
  const workers = []
  const timers = new Set()
  class FakeWorker extends EventEmitter {
    constructor() { super(); this.messages = []; workers.push(this) }
    ref() {}
    unref() {}
    postMessage(message) { this.messages.push(message) }
    async terminate() { this.terminated = true }
  }
  // 注入线程与时钟，确定性重放旧线程晚退出、正常退出和超时重启的事件顺序。
  const source = process.env.PERF_TEST_BASELINE
    ? execFileSync('git', ['show', 'HEAD:server/runtime/random-worker-client.mjs'], { encoding: 'utf8' })
    : await readFile(new URL('./random-worker-client.mjs', import.meta.url), 'utf8')
  const body = source.slice(source.indexOf('const WORKER_THRESHOLD'))
    .replace('export function ', 'function ')
    .replaceAll('import.meta.url', JSON.stringify(import.meta.url))
  const setTimer = (callback) => { const timer = { callback, unref() {} }; timers.add(timer); return timer }
  const clearTimer = (timer) => timers.delete(timer)
  const generate = new Function('Worker', 'setTimeout', 'clearTimeout', 'createWorkerTaskRunner', 'generateRandomSelection', 'readNumberEnv',
    `${body}\nreturn generateRandomSelectionAsync`)(
    FakeWorker, setTimer, clearTimer,
    (url, options) => createWorkerTaskRunner(url, { ...options,
      createWorker: () => new FakeWorker(),
      setTimer, clearTimer,
    }), () => 'inline', (_name, fallback) => fallback,
  )
  return { workers, timers, generate: () => generate({}, Array(2000).fill('candidate'), []) }
}

test('a retired random worker cannot reject requests owned by its replacement', async () => {
  const { workers, generate } = await workerHarness()
  const first = generate().catch((error) => error.message)
  workers[0].emit('error', new Error('worker failure'))
  assert.equal(await first, 'worker failure')
  const second = generate().catch((error) => error.message)
  await new Promise((resolve) => setImmediate(resolve))
  workers[0].emit('exit', 1)
  workers[1].emit('message', { id: workers[1].messages[0].id, result: 'replacement result' })
  assert.equal(await second, 'replacement result')
})

test('a random worker exiting with code zero still settles its unfinished requests', async () => {
  const { workers, timers, generate } = await workerHarness()
  let outcome = 'pending'
  const pending = generate().then(() => { outcome = 'resolved' }, () => { outcome = 'rejected' })
  workers[0].emit('exit', 0)
  await Promise.resolve()
  assert.equal(outcome, 'rejected')
  assert.equal(timers.size, 0)
  await pending
})

test('timeout retirement cannot cancel work queued on a fresh random worker', async () => {
  const { workers, timers, generate } = await workerHarness()
  const first = generate().catch((error) => error.message)
  timers.values().next().value.callback()
  assert.match(await first, /超时/)
  const second = generate().catch((error) => error.message)
  await new Promise((resolve) => setImmediate(resolve))
  workers[0].emit('exit', 1)
  workers[1].emit('message', { id: workers[1].messages[0].id, result: 'after timeout' })
  assert.equal(await second, 'after timeout')
})

test('random queue retains the configured bound and sends only the active task to its worker', async () => {
  const { workers, timers, generate } = await workerHarness()
  const pending = Array.from({ length: 16 }, () => generate().catch((error) => error.message))
  await assert.rejects(Promise.resolve().then(generate), /队列已满/)
  assert.equal(workers[0].messages.length, 1)
  assert.equal(timers.size, 1)
  for (let index = 0; index < pending.length; index++) {
    const message = workers[0].messages.at(-1)
    workers[0].emit('message', { id: message.id, result: index })
    assert.equal(await pending[index], index)
  }
})

test('actual random worker preserves seeded selections and diagnostics across queue boundaries', async () => {
  const candidates = Array.from({ length: 2000 }, (_, id) => ({ id: id + 1, value: `素材-${id}`, groupId: id % 3 + 1, weight: id % 7 + 1 }))
  for (const allowRepeat of [false, true]) for (const weightMode of ['item', 'equal', 'groupRatio']) {
    const rule = { count: 20, seed: 'worker-parity', allowRepeat, weightMode, groupRatios: { 1: 1, 2: 2, 3: 3 } }
    const expected = generateRandomSelection(rule, candidates, {})
    const actual = await generateRandomSelectionAsync(rule, candidates, {})
    assert.ok(Number.isFinite(Date.parse(actual.meta.generatedAt)))
    actual.meta.generatedAt = expected.meta.generatedAt
    assert.deepEqual(actual, expected)
  }
})