import type { DisplayInput } from './displayEngine'
import type { DisplayWorkerResponse } from './displayRuntime'

type Subscriber = {
  onMessage: (message: DisplayWorkerResponse) => void
  onError: () => void
}

type SharedJob = {
  inputKey: string
  jobId: number
  messages: DisplayWorkerResponse[]
  subscribers: Set<Subscriber>
}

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
  for (const job of jobsById.values()) {
    for (const subscriber of job.subscribers) subscriber.onError()
    job.messages.length = 0
  }
  jobsById.clear()
  jobsByKey.clear()
  worker?.terminate()
  worker = null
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
    job.messages.push(message)
    for (const subscriber of job.subscribers) subscriber.onMessage(message)
    if (message.done) {
      job.messages.length = 0
      jobsById.delete(job.jobId)
      jobsByKey.delete(job.inputKey)
      closeWorkerWhenIdle()
    }
  }
  worker.onerror = failAllJobs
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
    job = { inputKey, jobId: nextJobId, messages: [], subscribers: new Set() }
    jobsByKey.set(inputKey, job)
    jobsById.set(job.jobId, job)
    try {
      displayWorker().postMessage({ jobId: job.jobId, inputs, batchSize })
    } catch {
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
      jobsByKey.delete(inputKey)
      jobsById.delete(job.jobId)
      worker?.postMessage({ type: 'cancel', jobId: job.jobId })
      closeWorkerWhenIdle()
    },
  }
}
