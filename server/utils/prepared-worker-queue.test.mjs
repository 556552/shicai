import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate as nextTurn } from 'node:timers/promises'
import test from 'node:test'
import { createWorkerTaskRunner } from './worker-task-runner.mjs'
import { createPreparedWorkerQueue } from './prepared-worker-queue.mjs'

function harness(maxPending = 3) {
  const workers = [], timers = new Set()
  class ModelWorker extends EventEmitter {
    constructor() { super(); this.messages = []; this.ready = false; workers.push(this) }
    ref() {}
    unref() {}
    async terminate() { this.terminated = true }
    postMessage(message) {
      this.messages.push(message)
      if (message.payload.warmup) {
        if (this.ready) queueMicrotask(() => this.emit('message', { id: message.id, result: null }))
      } else assert.equal(this.ready, true, 'inference must never initialize a cold worker under the request deadline')
    }
  }
  const options = { label: '假模型', maxPending }
  const worker = createWorkerTaskRunner(new URL('./prepared-worker-queue.test.mjs', import.meta.url), {
    ...options, timeoutMs: 100, createWorker: () => new ModelWorker(),
    setTimer: (callback) => { const timer = { callback, unref() {} }; timers.add(timer); return timer },
    clearTimer: (timer) => timers.delete(timer),
  })
  const run = createPreparedWorkerQueue(worker, { ...options, prepare: ({ operation }) => ({ operation, warmup: true }) })
  const reply = (worker, result, error) => worker.emit('message', { id: worker.messages.at(-1).id, result, error })
  const ready = (worker) => { worker.ready = true; reply(worker, null) }
  return { run, workers, timers, reply, ready }
}

const request = { operation: 'rerank', texts: ['document'], query: 'query' }

test('a cancelled short-deadline request leaves bounded shared initialization available to the next request', async () => {
  const { run, workers, timers, ready, reply } = harness()
  const controller = new AbortController()
  const first = run(request, { signal: controller.signal }).catch((error) => error.message)
  assert.equal(workers[0].messages[0].payload.warmup, true)
  assert.equal(timers.size, 1)
  controller.abort(new Error('short deadline'))
  assert.equal(await first, 'short deadline')
  assert.equal(workers[0].terminated, undefined)
  const second = run(request)
  ready(workers[0])
  await nextTurn()
  assert.equal(workers.length, 1)
  assert.deepEqual(workers[0].messages.map(({ payload }) => Boolean(payload.warmup)), [true, true, false])
  reply(workers[0], [0.9])
  assert.deepEqual(await second, [0.9])
  run.close()
})

test('queued requests rewarm a replacement worker after inference cancellation', async () => {
  const { run, workers, ready, reply } = harness()
  const firstAbort = new AbortController(), secondAbort = new AbortController()
  const first = run(request, { signal: firstAbort.signal }).catch((error) => error.message)
  const second = run(request, { signal: secondAbort.signal }).catch((error) => error.message)
  const third = run(request)
  ready(workers[0])
  await nextTurn()
  firstAbort.abort(new Error('inference abort'))
  assert.equal(await first, 'inference abort')
  await nextTurn()
  assert.equal(workers[0].terminated, true)
  assert.equal(workers[1].messages.length, 1)
  assert.equal(workers[1].messages[0].payload.warmup, true)
  secondAbort.abort(new Error('second deadline'))
  assert.equal(await second, 'second deadline')
  assert.equal(workers[1].terminated, undefined)
  ready(workers[1])
  await nextTurn()
  reply(workers[1], [0.8])
  assert.deepEqual(await third, [0.8])
  assert.equal(workers.length, 2)
  run.close()
})

test('initialization has its own timeout and later queued work can recover', async () => {
  const { run, workers, timers, ready, reply } = harness()
  const first = run(request).catch((error) => error.message)
  const second = run(request)
  timers.values().next().value.callback()
  assert.match(await first, /超时/)
  await nextTurn()
  assert.equal(workers[0].terminated, true)
  ready(workers[1])
  await nextTurn()
  reply(workers[1], [0.7])
  assert.deepEqual(await second, [0.7])
  run.close()
})

test('waiting requests are bounded, cancellation releases capacity, and close prevents later dispatch', async () => {
  const { run, workers, ready } = harness(2)
  const controller = new AbortController()
  const first = run(request).catch((error) => error.message)
  const second = run(request, { signal: controller.signal }).catch((error) => error.message)
  await assert.rejects(run(request), /队列已满/)
  controller.abort(new Error('queued abort'))
  assert.equal(await second, 'queued abort')
  const replacement = run(request).catch((error) => error.message)
  run.close()
  assert.match(await first, /已关闭/)
  assert.match(await replacement, /已关闭/)
  ready(workers[0])
  await nextTurn()
  assert.equal(workers[0].messages.length, 1)
  assert.equal(workers.length, 1)
  await assert.rejects(run(request), /已关闭/)
})