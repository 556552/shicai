import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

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
  const source = await readFile(new URL('./random-worker-client.mjs', import.meta.url), 'utf8')
  const body = source.slice(source.indexOf('const WORKER_THRESHOLD'))
    .replace('export function ', 'function ')
    .replaceAll('import.meta.url', JSON.stringify(import.meta.url))
  const generate = new Function('Worker', 'generateRandomSelection', 'readNumberEnv', 'setTimeout', 'clearTimeout',
    `${body}\nreturn generateRandomSelectionAsync`)(
    FakeWorker, () => 'inline', (_name, fallback) => fallback,
    (callback) => { const timer = { callback, unref() {} }; timers.add(timer); return timer },
    (timer) => timers.delete(timer),
  )
  return { workers, timers, generate: () => generate({}, Array(2000).fill('candidate'), []) }
}

test('a retired random worker cannot reject requests owned by its replacement', async () => {
  const { workers, generate } = await workerHarness()
  const first = generate().catch((error) => error.message)
  workers[0].emit('error', new Error('worker failure'))
  assert.equal(await first, 'worker failure')
  const second = generate().catch((error) => error.message)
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
  workers[0].emit('exit', 1)
  workers[1].emit('message', { id: workers[1].messages[0].id, result: 'after timeout' })
  assert.equal(await second, 'after timeout')
})