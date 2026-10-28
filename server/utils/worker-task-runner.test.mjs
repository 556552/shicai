import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { createWorkerTaskRunner } from './worker-task-runner.mjs'

function harness(maxPending = 3, delayedTermination = false) {
  const workers = []
  const terminations = []
  const timers = new Set()
  class FakeWorker extends EventEmitter {
    constructor() { super(); this.messages = []; workers.push(this) }
    ref() { this.referenced = true }
    unref() { this.referenced = false }
    postMessage(message) { this.messages.push(message) }
    async terminate() {
      this.terminated = true
      if (delayedTermination) await new Promise((resolve) => terminations.push(resolve))
      this.exited = true
    }
  }
  const run = createWorkerTaskRunner(new URL('../runtime/competition-worker.mjs', import.meta.url), {
    label: '测试计算', maxPending, timeoutMs: 100,
    createWorker: () => new FakeWorker(),
    setTimer: (callback) => { const timer = { callback, unref() {} }; timers.add(timer); return timer },
    clearTimer: (timer) => timers.delete(timer),
  })
  const reply = (worker, value, error) => worker.emit('message', { id: worker.messages.at(-1).id, result: value, error })
  return { run, workers, timers, reply, terminations }
}

test('worker queue is bounded and queued tasks do not start timeout clocks', async () => {
  const { run, workers, timers, reply } = harness(2)
  const first = run('first')
  const second = run('second')
  await assert.rejects(run('overflow'), /队列已满/)
  assert.equal(workers[0].messages.length, 1)
  assert.equal(timers.size, 1)
  reply(workers[0], 'one')
  assert.equal(await first, 'one')
  assert.equal(workers[0].messages[1].payload, 'second')
  reply(workers[0], 'two')
  assert.equal(await second, 'two')
  assert.equal(timers.size, 0)
  assert.equal(workers[0].referenced, false)
})

test('a timed out task retires only its worker and preserves queued work', async () => {
  const { run, workers, timers, reply } = harness()
  const first = run('slow').catch((error) => error.message)
  const second = run('next')
  timers.values().next().value.callback()
  assert.match(await first, /超时/)
  await nextTurn()
  assert.equal(workers[0].terminated, true)
  assert.equal(workers[1].messages[0].payload, 'next')
  workers[0].emit('error', new Error('late error'))
  workers[0].emit('exit', 1)
  reply(workers[0], 'late result')
  reply(workers[1], 'recovered')
  assert.equal(await second, 'recovered')
})

test('normal exit settles unfinished work and starts the next task on a new worker', async () => {
  const { run, workers, reply } = harness()
  const first = run('exiting').catch((error) => error.message)
  const second = run('next')
  workers[0].emit('exit', 0)
  assert.match(await first, /已退出/)
  await nextTurn()
  reply(workers[1], 'ok')
  assert.equal(await second, 'ok')
})

test('a domain error does not restart the worker or fail the rest of the queue', async () => {
  const { run, workers, reply } = harness()
  const first = run('invalid').catch((error) => error.message)
  const second = run('valid')
  reply(workers[0], undefined, 'bad input')
  assert.equal(await first, 'bad input')
  assert.equal(workers.length, 1)
  reply(workers[0], 'valid output')
  assert.equal(await second, 'valid output')
})

test('cancellation removes queued work and retires only an active cancelled worker', async () => {
  const { run, workers, reply } = harness()
  const firstAbort = new AbortController(), queuedAbort = new AbortController()
  const first = run('active', { signal: firstAbort.signal }).catch((error) => error.message)
  const cancelled = run('cancelled', { signal: queuedAbort.signal }).catch((error) => error.message)
  const next = run('next')
  queuedAbort.abort(new Error('queued abort'))
  assert.equal(await cancelled, 'queued abort')
  firstAbort.abort(new Error('active abort'))
  assert.equal(await first, 'active abort')
  await nextTurn()
  assert.equal(workers[0].terminated, true)
  assert.deepEqual(workers[1].messages.map((message) => message.payload), ['next'])
  reply(workers[1], 'ok')
  assert.equal(await next, 'ok')
  run.close()
})

test('repeated cancellation waits for termination and never overlaps live workers', async () => {
  const { run, workers, reply, terminations } = harness(3, true)
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const activeAbort = new AbortController(), queuedAbort = new AbortController()
    const active = run('active', { signal: activeAbort.signal }).catch((error) => error.message)
    const cancelled = run('cancelled', { signal: queuedAbort.signal }).catch((error) => error.message)
    const next = run('next')
    activeAbort.abort(new Error('active abort'))
    queuedAbort.abort(new Error('queued abort'))
    assert.equal(await active, 'active abort')
    assert.equal(await cancelled, 'queued abort')
    await nextTurn()
    assert.equal(workers.length, iteration + 1)
    assert.equal(workers.filter((worker) => !worker.exited).length, 1)
    terminations.shift()()
    await nextTurn()
    assert.equal(workers.filter((worker) => !worker.exited).length, 1)
    assert.deepEqual(workers.at(-1).messages.map((message) => message.payload), ['next'])
    reply(workers.at(-1), 'ok')
    assert.equal(await next, 'ok')
  }
  run.close()
  terminations.shift()()
  await nextTurn()
  assert.equal(workers.filter((worker) => !worker.exited).length, 0)
})

test('retiring workers retain the execution slot until termination completes', async () => {
  let releaseExit, timeout
  const workers = []
  class FakeWorker extends EventEmitter {
    constructor() { super(); workers.push(this) }
    ref() {}
    unref() {}
    postMessage(message) { this.message = message }
    terminate() { return new Promise((resolve) => { releaseExit = resolve }) }
  }
  const run = createWorkerTaskRunner('fake', { label: '测试', maxPending: 2, timeoutMs: 10,
    createWorker: () => new FakeWorker(), setTimer: (callback) => { timeout = callback; return {} }, clearTimer() {} })
  const first = run('slow').catch((error) => error.message)
  const next = run('next')
  timeout(); await first
  assert.equal(workers.length, 1)
  releaseExit(); await new Promise((resolve) => setImmediate(resolve))
  assert.equal(workers.length, 2)
  workers[1].emit('message', { id: workers[1].message.id, result: 'ok' })
  assert.equal(await next, 'ok')
})

test('cancelled queued jobs are removed without restarting the active worker', async () => {
  const { run, workers, reply } = harness()
  const first = run('active')
  const controller = new AbortController()
  const next = run('cancelled', { signal: controller.signal })
  controller.abort(new Error('cancelled job'))
  await assert.rejects(next, /cancelled job/)
  reply(workers[0], 'ok'); await first
  assert.equal(workers[0].messages.length, 1)
  assert.equal(workers[0].terminated, undefined)
})