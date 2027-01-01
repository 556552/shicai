import { Worker } from 'node:worker_threads'

/** 有界串行计算队列：只给运行中的任务计时，故障隔离到所属线程，排队任务可继续。 */
export function createWorkerTaskRunner(url, {
  label, timeoutMs, maxPending, idleTimeoutMs,
  createWorker = (entry) => new Worker(entry),
  setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  let worker = null
  let active = null
  let sharedInputRef, idleTimer
  let retiring = false
  let nextId = 0
  const queue = []

  function finish(error, result) {
    const job = active
    if (!job) return
    active = null
    clearTimer(job.timer)
    job.signal?.removeEventListener('abort', job.abort)
    if (error) job.reject(error)
    else job.resolve(result)
    if (!queue.length && worker) {
      const current = worker
      current.unref()
      if (idleTimeoutMs) {
        idleTimer = setTimer(() => { if (!active) retire(current) }, idleTimeoutMs)
        idleTimer.unref?.()
      }
    }
    pump()
  }

  function retire(current, error) {
    // 旧线程的 error/exit 可以迟到，不能影响已经接管队列的新线程。
    if (worker !== current) return
    worker = null
    sharedInputRef = undefined
    if (idleTimer) clearTimer(idleTimer)
    retiring = true
    // 等待旧线程真正退出再放行，连续超时也不能累计仍存活的线程。
    Promise.resolve(current.terminate()).catch(() => undefined).finally(() => { retiring = false; pump() })
    finish(error)
  }

  function acquire() {
    if (worker) return worker
    const current = createWorker(url)
    worker = current
    current.on('message', (message) => {
      if (worker !== current || active?.id !== message?.id) return
      finish(message.error ? new Error(message.error) : null, message.result)
    })
    current.on('error', (error) => retire(current, error))
    current.on('exit', (code) => retire(current, new Error(`${label}工作线程已退出（${code}）`)))
    return current
  }

  function pump() {
    if (active || retiring || !queue.length) return
    if (idleTimer) clearTimer(idleTimer)
    active = queue.shift()
    let current
    try {
      current = acquire()
      current.ref()
      const id = active.id
      active.timer = setTimer(() => {
        if (active?.id === id) retire(current, new Error(`${label}超时，请缩小输入后重试`))
      }, timeoutMs)
      active.timer.unref?.()
      // 仅跨任务共享调用方声明的不可变输入。派发时判定，克隆失败和线程重启都不会错用旧输入。
      const sharedInput = active.sharedInput
      const message = { id, payload: active.payload }
      if (sharedInput && sharedInputRef?.deref() !== sharedInput) message.sharedInput = sharedInput
      current.postMessage(message, active.transferList)
      if (message.sharedInput) sharedInputRef = new WeakRef(sharedInput)
    } catch (error) {
      // 不可克隆的输入只失败本次调用；其他排队任务仍由同一入口处理。
      finish(error)
    }
  }

  const run = (payload, { signal, transferList = [], sharedInput } = {}) => {
    if (signal?.aborted) return Promise.reject(signal.reason)
    if (queue.length + Number(Boolean(active)) >= maxPending) {
      return Promise.reject(new Error(`${label}队列已满，请稍后重试`))
    }
    return new Promise((resolve, reject) => {
      const job = { id: ++nextId, payload, resolve, reject, signal, transferList, sharedInput, abort: null }
      job.abort = () => {
        if (active === job) { retire(worker, signal.reason); return }
        const index = queue.indexOf(job)
        if (index < 0) return
        queue.splice(index, 1)
        signal.removeEventListener('abort', job.abort)
        reject(signal.reason)
      }
      signal?.addEventListener('abort', job.abort, { once: true })
      queue.push(job)
      pump()
    })
  }
  run.close = () => {
    const error = new Error(`${label}已关闭`)
    for (const job of queue.splice(0)) {
      job.signal?.removeEventListener('abort', job.abort)
      job.reject(error)
    }
    if (worker) retire(worker, error)
  }
  return run
}