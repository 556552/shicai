import { parseDocxArchive, type ParsedDocxDocument } from './documentArchive'

const WORKER_IDLE_MS = 60_000
const WORKER_TIMEOUT_MS = 30_000

type PendingJob = {
  resolve: (parsed: ParsedDocxDocument) => void
  reject: (error: Error) => void
  timer: number
}

type DocxWorkerResponse = {
  jobId: number
  parsed?: ParsedDocxDocument
  error?: string
}

const pendingJobs = new Map<number, PendingJob>()
let worker: Worker | null = null
let workerUnavailable = false
let nextJobId = 0
let idleTimer: number | null = null

function closeWorkerWhenIdle() {
  if (pendingJobs.size || !worker) return
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  idleTimer = window.setTimeout(() => {
    if (pendingJobs.size) {
      idleTimer = null
      return
    }
    terminateWorker()
  }, WORKER_IDLE_MS)
}

function terminateWorker() {
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer)
    idleTimer = null
  }
  const currentWorker = worker
  worker = null
  if (!currentWorker) return
  currentWorker.onmessage = null
  currentWorker.onerror = null
  currentWorker.terminate()
}

function failAllJobs(reason: string) {
  for (const job of pendingJobs.values()) {
    window.clearTimeout(job.timer)
    job.reject(new Error(reason))
  }
  pendingJobs.clear()
  terminateWorker()
}

function acquireWorker() {
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer)
    idleTimer = null
  }
  if (worker) return worker
  worker = new Worker(new URL('./documentDocxWorker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<DocxWorkerResponse>) => {
    const message = event.data
    const job = pendingJobs.get(message?.jobId)
    if (!job) return
    pendingJobs.delete(message.jobId)
    window.clearTimeout(job.timer)
    if (message.error || !message.parsed) job.reject(new Error(message.error || 'docx worker empty'))
    else job.resolve(message.parsed)
    closeWorkerWhenIdle()
  }
  worker.onerror = () => {
    workerUnavailable = true
    failAllJobs('docx worker error')
  }
  return worker
}

function parseDocxViaWorker(data: Uint8Array, fileName: string) {
  return new Promise<ParsedDocxDocument>((resolve, reject) => {
    nextJobId += 1
    const jobId = nextJobId
    const timer = window.setTimeout(() => {
      if (!pendingJobs.has(jobId)) return
      workerUnavailable = true
      failAllJobs('docx worker timeout')
    }, WORKER_TIMEOUT_MS)
    pendingJobs.set(jobId, { resolve, reject, timer })
    try {
      const copy = data.slice()
      acquireWorker().postMessage({ jobId, data: copy.buffer, fileName }, [copy.buffer])
    } catch (error) {
      workerUnavailable = true
      failAllJobs(error instanceof Error ? error.message : 'docx worker unavailable')
    }
  })
}

/** DOCX 解压 + 正则解析走 Worker；不可用时回退主线程，避免导入直接失败。 */
export async function parseDocxDocument(data: Uint8Array, fileName: string) {
  const canUseWorker = !workerUnavailable && typeof Worker === 'function'
  if (canUseWorker) {
    try {
      return await parseDocxViaWorker(data, fileName)
    } catch {
      // Worker 超时或沙箱限制时落到主线程，内容仍要能导入。
    }
  }
  return parseDocxArchive(data, fileName)
}