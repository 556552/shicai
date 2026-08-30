import katex from 'katex'

const WORKER_IDLE_MS = 60_000
const WORKER_TIMEOUT_MS = 8_000

const KATEX_MACROS = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\ce': '\\mathrm{#1}',
}

type PendingJob = {
  resolve: (html: string) => void
  reject: (error: Error) => void
  timer: number
}

type KatexWorkerResponse = { jobId: number; html: string | null; error?: string }

const pendingJobs = new Map<number, PendingJob>()
let worker: Worker | null = null
let workerUnavailable = false
let nextJobId = 0
let idleTimer: number | null = null

export function canUseKatexWorker() {
  return !workerUnavailable && typeof Worker === 'function'
}

export function renderKatexOnMainThread(tex: string, display: boolean) {
  return katex.renderToString(tex, {
    output: 'htmlAndMathml',
    strict: 'ignore',
    throwOnError: false,
    trust: false,
    displayMode: display,
    macros: KATEX_MACROS,
  })
}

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
  worker = new Worker(new URL('./katexRenderWorker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<KatexWorkerResponse>) => {
    const message = event.data
    const job = pendingJobs.get(message?.jobId)
    if (!job) return
    pendingJobs.delete(message.jobId)
    window.clearTimeout(job.timer)
    if (message.error || !message.html) job.reject(new Error(message.error || 'katex worker empty'))
    else job.resolve(message.html)
    closeWorkerWhenIdle()
  }
  worker.onerror = () => {
    workerUnavailable = true
    failAllJobs('katex worker error')
  }
  return worker
}

function renderKatexViaWorker(tex: string, display: boolean) {
  return new Promise<string>((resolve, reject) => {
    nextJobId += 1
    const jobId = nextJobId
    const timer = window.setTimeout(() => {
      if (!pendingJobs.has(jobId)) return
      workerUnavailable = true
      failAllJobs('katex worker timeout')
    }, WORKER_TIMEOUT_MS)
    pendingJobs.set(jobId, { resolve, reject, timer })
    try {
      acquireWorker().postMessage({ jobId, tex, display })
    } catch (error) {
      workerUnavailable = true
      failAllJobs(error instanceof Error ? error.message : 'katex worker unavailable')
    }
  })
}

export function renderKatexSource(tex: string, display: boolean) {
  if (canUseKatexWorker()) {
    return renderKatexViaWorker(tex, display).catch(() => renderKatexOnMainThread(tex, display))
  }
  return Promise.resolve(renderKatexOnMainThread(tex, display))
}