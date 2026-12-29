type QueuedTask<Request, Result> = {
  id: number
  request: Request
  size: number
  resolve: (result: Result) => void
  reject: (error: Error) => void
  release?: () => void
}

type WorkerTaskQueueOptions<Request, Response, Result> = {
  createWorker: () => Worker
  send: (worker: Worker, request: Request, jobId: number) => void
  result: (response: Response) => Result
  size: (request: Request) => number
  label: string
  timeoutMs: number
  maxPending: number
  maxSize: number
}

/** 串行派发重任务；超时从派发开始，单任务失败/取消不会拖累后续队列。 */
export function createWorkerTaskQueue<Request, Response extends { jobId: number }, Result>(
  options: WorkerTaskQueueOptions<Request, Response, Result>,
) {
  const pending: QueuedTask<Request, Result>[] = []
  let active: QueuedTask<Request, Result> | null = null
  let worker: Worker | null = null
  let nextId = 0
  let queuedSize = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let idleTimer: ReturnType<typeof setTimeout> | undefined

  function terminate() {
    clearTimeout(idleTimer)
    idleTimer = undefined
    if (!worker) return
    worker.onmessage = null
    worker.onerror = null
    worker.onmessageerror = null
    worker.terminate()
    worker = null
  }

  function finish(result: Result | undefined, error?: Error) {
    const task = active
    if (!task) return
    clearTimeout(timer)
    timer = undefined
    active = null
    queuedSize -= task.size
    task.release?.()
    if (error) task.reject(error)
    else task.resolve(result as Result)
    // 同一轮卸载先取消完整批次，避免给马上取消的下一任务反复创建线程。
    queueMicrotask(startNext)
  }

  function fail(error: Error) {
    terminate()
    finish(undefined, error)
  }

  function startNext() {
    if (active) return
    const task = pending.shift()
    if (!task) {
      if (worker && idleTimer === undefined) idleTimer = setTimeout(terminate, 60_000)
      return
    }
    clearTimeout(idleTimer)
    idleTimer = undefined
    active = task
    timer = setTimeout(() => fail(new Error(`${options.label}超时，请重试`)), options.timeoutMs)
    try {
      if (!worker) {
        const current = options.createWorker()
        worker = current
        current.onmessage = (event: MessageEvent<Response>) => {
          if (worker !== current || event.data?.jobId !== active?.id) return
          try { finish(options.result(event.data)) }
          catch (error) { finish(undefined, error instanceof Error ? error : new Error(`${options.label}失败`)) }
        }
        current.onerror = current.onmessageerror = () => {
          if (worker === current) fail(new Error(`${options.label}失败，请重试`))
        }
      }
      options.send(worker, task.request, task.id)
    } catch (error) {
      fail(error instanceof Error ? error : new Error(`${options.label}无法启动，请重试`))
    }
  }

  return (request: Request, signal?: AbortSignal): Promise<Result> => {
    if (signal?.aborted) return Promise.reject(new DOMException('操作已取消', 'AbortError'))
    const size = options.size(request)
    if (!Number.isFinite(size) || size < 0) return Promise.reject(new Error('任务大小无效'))
    if (pending.length + Number(active !== null) >= options.maxPending || queuedSize + size > options.maxSize) {
      return Promise.reject(new Error(`${options.label}任务较多，请稍后重试`))
    }
    return new Promise<Result>((resolve, reject) => {
      const task: QueuedTask<Request, Result> = { id: ++nextId, request, size, resolve, reject }
      const abort = () => {
        const error = new DOMException('操作已取消', 'AbortError')
        if (active === task) { fail(error); return }
        const index = pending.indexOf(task)
        if (index < 0) return
        pending.splice(index, 1)
        queuedSize -= size
        task.release?.()
        reject(error)
      }
      if (signal) {
        signal.addEventListener('abort', abort, { once: true })
        task.release = () => signal.removeEventListener('abort', abort)
      }
      queuedSize += size
      pending.push(task)
      startNext()
    })
  }
}