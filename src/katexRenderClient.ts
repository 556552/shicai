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
    worker?.terminate()
    worker = null
    idleTimer = null
  }, WORKER_IDLE_MS)
}

function failAllJobs(reason: string) {
  for (const job of pendingJobs.values()) {
    window.clearTimeout(job.timer)
    job.reject(new Error(reason))
  }
  pendingJobs.clear()
  worker?.terminate()
  worker = null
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
      pendingJobs.delete(jobId)
      reject(new Error('katex worker timeout'))
    }, WORKER_TIMEOUT_MS)
    pendingJobs.set(jobId, { resolve, reject, timer })
    try {
      acquireWorker().postMessage({ jobId, tex, display })
    } catch (error) {
      pendingJobs.delete(jobId)
      window.clearTimeout(timer)
      workerUnavailable = true
      reject(error instanceof Error ? error : new Error('katex worker unavailable'))
    }
  })
}

export function renderKatexSource(tex: string, display: boolean) {
  if (canUseKatexWorker()) {
    return renderKatexViaWorker(tex, display).catch(() => renderKatexOnMainThread(tex, display))
  }
  return Promise.resolve(renderKatexOnMainThread(tex, display))
}