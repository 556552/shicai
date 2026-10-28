/** 预热与请求取消分离：等待者可退出，仍有界完成共享初始化，再串行执行可取消任务。 */
export function createPreparedWorkerQueue(runWorker, { label, maxPending, prepare }) {
  const queue = []
  let active = null
  let closed = false

  function settle(job, method, value) {
    if (job.settled) return
    job.settled = true
    job.release?.()
    job[method](value)
  }

  async function pump() {
    if (active || closed || !queue.length) return
    const job = queue.shift()
    active = job
    try {
      // 每次先命中工作线程自身的初始化缓存；线程重建后无需维护易过期的 ready 标记。
      await runWorker(prepare(job.payload))
      if (!job.settled && !closed) {
        const result = await runWorker(job.payload, { signal: job.signal })
        settle(job, 'resolve', result)
      }
    } catch (error) {
      settle(job, 'reject', error)
    } finally {
      active = null
      void pump()
    }
  }

  const run = (payload, { signal } = {}) => {
    if (closed) return Promise.reject(new Error(`${label}已关闭`))
    if (signal?.aborted) return Promise.reject(signal.reason)
    if (queue.length + Number(Boolean(active && !active.settled)) >= maxPending) {
      return Promise.reject(new Error(`${label}队列已满，请稍后重试`))
    }
    return new Promise((resolve, reject) => {
      const job = { payload, signal, resolve, reject, settled: false }
      if (signal) {
        const cancel = () => {
          const index = queue.indexOf(job)
          if (index >= 0) queue.splice(index, 1)
          settle(job, 'reject', signal.reason)
        }
        signal.addEventListener('abort', cancel, { once: true })
        job.release = () => signal.removeEventListener('abort', cancel)
      }
      queue.push(job)
      void pump()
    })
  }
  run.close = () => {
    if (closed) return
    closed = true
    const error = new Error(`${label}已关闭`)
    if (active) settle(active, 'reject', error)
    for (const job of queue.splice(0)) settle(job, 'reject', error)
    runWorker.close()
  }
  return run
}