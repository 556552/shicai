type ImportWorkerResponse = { type?: string; message?: string } & Record<string, unknown>

type QueuedTask = {
  payload: Record<string, unknown>
  timeoutMs: number
  queueTimer: number
  resolve: (value: ImportWorkerResponse) => void
  reject: (error: Error) => void
}

type WorkerSlot = {
  worker: Worker
  task: QueuedTask | null
  taskTimer: number | null
  idleTimer: number | null
}

const MAX_WORKERS = 2
const MAX_QUEUED_TASKS = 64
const IDLE_TIMEOUT_MS = 60_000
const queue: QueuedTask[] = []
const slots: WorkerSlot[] = []

function supported() {
  return typeof Worker !== 'undefined' &&
    typeof createImageBitmap !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined'
}

function removeSlot(slot: WorkerSlot) {
  if (slot.taskTimer !== null) window.clearTimeout(slot.taskTimer)
  if (slot.idleTimer !== null) window.clearTimeout(slot.idleTimer)
  slot.worker.onmessage = null
  slot.worker.onerror = null
  slot.worker.onmessageerror = null
  slot.worker.terminate()
  const index = slots.indexOf(slot)
  if (index >= 0) slots.splice(index, 1)
}

function failSlot(slot: WorkerSlot, error: Error) {
  const task = slot.task
  slot.task = null
  removeSlot(slot)
  task?.reject(error)
  dispatch()
}

function completeSlot(slot: WorkerSlot, response: ImportWorkerResponse) {
  const task = slot.task
  if (!task) return
  if (slot.taskTimer !== null) window.clearTimeout(slot.taskTimer)
  slot.taskTimer = null
  slot.task = null
  if (response.type === 'error') task.reject(new Error(`${response.message || '图片 Worker 执行失败'}`))
  else task.resolve(response)
  slot.idleTimer = window.setTimeout(() => removeSlot(slot), IDLE_TIMEOUT_MS)
  dispatch()
}

function createSlot() {
  const worker = new Worker(new URL('../importWorker.ts', import.meta.url), { type: 'module' })
  const slot: WorkerSlot = { worker, task: null, taskTimer: null, idleTimer: null }
  worker.onmessage = (event: MessageEvent<ImportWorkerResponse>) => completeSlot(slot, event.data)
  worker.onerror = (event) => failSlot(
    slot,
    event.error instanceof Error ? event.error : new Error(event.message || '图片 Worker 执行失败'),
  )
  worker.onmessageerror = () => failSlot(slot, new Error('图片 Worker 响应无法读取'))
  slots.push(slot)
  return slot
}

function dispatch() {
  while (queue.length) {
    let slot: WorkerSlot | null
    try {
      slot = slots.find((entry) => !entry.task) ?? (slots.length < MAX_WORKERS ? createSlot() : null)
    } catch (error) {
      // CSP 或运行环境可能拒绝创建 Worker；释放排队载荷，让调用方立即回退。
      for (const task of queue.splice(0)) {
        window.clearTimeout(task.queueTimer)
        task.reject(error instanceof Error ? error : new Error('图片 Worker 创建失败'))
      }
      return
    }
    if (!slot) return
    const task = queue.shift()
    if (!task) return
    window.clearTimeout(task.queueTimer)
    if (slot.idleTimer !== null) window.clearTimeout(slot.idleTimer)
    slot.idleTimer = null
    slot.task = task
    slot.taskTimer = window.setTimeout(() => failSlot(slot, new Error('图片 Worker 执行超时')), task.timeoutMs)
    try {
      slot.worker.postMessage(task.payload)
    } catch (error) {
      failSlot(slot, error instanceof Error ? error : new Error('图片 Worker 请求失败'))
    }
  }
}

export function runImportImageWorker(
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<ImportWorkerResponse> | null {
  if (!supported()) return null
  return new Promise((resolve, reject) => {
    if (queue.length >= MAX_QUEUED_TASKS) {
      reject(new Error('图片处理队列繁忙，请等待当前任务完成后重试'))
      return
    }
    const normalizedTimeoutMs = Math.max(1000, timeoutMs)
    const task = {
      payload,
      timeoutMs: normalizedTimeoutMs,
      queueTimer: 0,
      resolve,
      reject,
    }
    // 排队时间也计入超时，避免未分配 Worker 的 File/rect 长期滞留。
    task.queueTimer = window.setTimeout(() => {
      const index = queue.indexOf(task)
      if (index < 0) return
      queue.splice(index, 1)
      reject(new Error('图片处理排队超时'))
    }, normalizedTimeoutMs)
    queue.push(task)
    dispatch()
  })
}

export function closeImportImageWorkerPool() {
  while (queue.length) {
    const task = queue.shift()
    if (!task) continue
    window.clearTimeout(task.queueTimer)
    task.reject(new Error('图片 Worker 池已关闭'))
  }
  for (const slot of [...slots]) {
    slot.task?.reject(new Error('图片 Worker 池已关闭'))
    slot.task = null
    removeSlot(slot)
  }
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', closeImportImageWorkerPool)
