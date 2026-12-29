import type { DisplayInput } from './displayEngine'
import type { DisplayWorkerResponse } from './displayRuntime'

type Subscriber = {
  onMessage: (message: DisplayWorkerResponse) => void
  onError: () => void
}

type SharedJob = {
  timer: number
  inputKey: string
  jobId: number
  messages: DisplayWorkerResponse[]
  subscribers: Set<Subscriber>
}

// 按批次续期，持续返回结果的长文档不受总处理时长限制。
const DISPLAY_STALL_MS = 60_000
const jobsByKey = new Map<string, SharedJob>()
const jobsById = new Map<number, SharedJob>()
let worker: Worker | null = null
let nextJobId = 0
let idleTimer: number | null = null

function closeWorkerWhenIdle() {
  if (jobsById.size || !worker) return
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  idleTimer = window.setTimeout(() => {
    // 空闲窗口内可能复用现有 Worker 启动新任务，到期时必须再次确认。
    if (jobsById.size) {
      idleTimer = null
      return
    }
    worker?.terminate()
    worker = null
    idleTimer = null
  }, 60_000)
}

function failAllJobs() {
  const failedJobs = [...jobsById.values()]
  jobsById.clear()
  jobsByKey.clear()
  if (worker) {
    worker.onmessage = null
    worker.onerror = null
    worker.onmessageerror = null
  }
  worker?.terminate()
  worker = null
  // 先释放旧任务，再通知订阅者；错误回调可能立即启动替代任务。
  for (const job of failedJobs) {
    window.clearTimeout(job.timer)
    job.messages.length = 0
    for (const subscriber of job.subscribers) subscriber.onError()
    job.subscribers.clear()
  }
  closeWorkerWhenIdle()
}

function displayWorker() {
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer)
    idleTimer = null
  }
  if (worker) return worker
  worker = new Worker(new URL('./displayWorker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<DisplayWorkerResponse>) => {
    const message = event.data
    const job = jobsById.get(message.jobId)
    if (!job) return
    window.clearTimeout(job.timer)
    if (message.done) {
      job.messages.length = 0
      jobsById.delete(job.jobId)
      jobsByKey.delete(job.inputKey)
    } else {
      job.timer = window.setTimeout(failAllJobs, DISPLAY_STALL_MS)
      job.messages.push(message)
    }
    for (const subscriber of job.subscribers) subscriber.onMessage(message)
    if (message.done) {
      job.subscribers.clear()
      closeWorkerWhenIdle()
    }
  }
  worker.onerror = failAllJobs
  worker.onmessageerror = failAllJobs
  return worker
}

export function subscribeDisplayWorker(
  inputKey: string,
  inputs: DisplayInput[],
  batchSize: number,
  subscriber: Subscriber,
) {
  let job = jobsByKey.get(inputKey)
  if (!job) {
    nextJobId += 1
    job = { timer: window.setTimeout(failAllJobs, DISPLAY_STALL_MS), inputKey, jobId: nextJobId, messages: [], subscribers: new Set() }
    jobsByKey.set(inputKey, job)
    jobsById.set(job.jobId, job)
    try {
      displayWorker().postMessage({ jobId: job.jobId, inputs, batchSize })
    } catch {
      window.clearTimeout(job.timer)
      jobsByKey.delete(inputKey)
      jobsById.delete(job.jobId)
      subscriber.onError()
      return { jobId: job.jobId, cancel() {} }
    }
  }
  job.subscribers.add(subscriber)
  const replay = [...job.messages]
  if (replay.length) queueMicrotask(() => {
    if (job?.subscribers.has(subscriber)) replay.forEach(subscriber.onMessage)
  })

  let cancelled = false
  return {
    jobId: job.jobId,
    cancel() {
      if (cancelled) return
      cancelled = true
      job?.subscribers.delete(subscriber)
      if (job?.subscribers.size) return
      job.messages.length = 0
      // 完成或失败后的清理不得删除同一 inputKey 的新一代任务。
      if (jobsById.get(job.jobId) !== job) return
      jobsByKey.delete(inputKey)
      jobsById.delete(job.jobId)
      window.clearTimeout(job.timer)
      worker?.postMessage({ type: 'cancel', jobId: job.jobId })
      closeWorkerWhenIdle()
    },
  }
}
