import katex from 'katex'

const WORKER_IDLE_MS = 60_000
const WORKER_TIMEOUT_MS = 8_000
const WORKER_MAX_PENDING = 128
const WORKER_MAX_PENDING_CHARS = 1_000_000
export const KATEX_SYNC_MAX_CHARS = 200

const KATEX_MACROS = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\ce': '\\mathrm{#1}',
}

type PendingJob = {
  id: number
  tex: string
  display: boolean
  resolve: (html: string) => void
  reject: (error: Error) => void
  release?: () => void
}

type KatexWorkerResponse = { jobId: number; html: string | null; error?: string }

const pendingJobs: PendingJob[] = []
let activeJob: PendingJob | null = null
let pendingChars = 0
let worker: Worker | null = null
let nextJobId = 0
let activeTimer: number | null = null
let idleTimer: number | null = null

export function canUseKatexWorker() {
  return typeof Worker === 'function'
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

function terminateWorker() {
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  idleTimer = null
  if (!worker) return
  worker.onmessage = null
  worker.onerror = null
  worker.onmessageerror = null
  worker.terminate()
  worker = null
}

function finishJob(html: string | null, error?: string, deferNext = false) {
  const job = activeJob
  if (!job) return
  if (activeTimer !== null) window.clearTimeout(activeTimer)
  activeTimer = null
  activeJob = null
  job.release?.()
  pendingChars -= job.tex.length
  if (error || html === null) job.reject(new Error(error || '公式暂时无法渲染'))
  else job.resolve(html)
  // 一批组件同时卸载时先完成全部取消，避免逐个创建随后马上终止的线程。
  if (deferNext) queueMicrotask(startNextJob)
  else startNextJob()
}

function failActiveJob(reason: string) {
  // 超时只结束当前公式，重建线程后继续队列；不要把所有长公式转回主线程。
  terminateWorker()
  finishJob(null, reason, true)
}

function acquireWorker() {
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  idleTimer = null
  if (worker) return worker
  const current = new Worker(new URL('./katexRenderWorker.ts', import.meta.url), { type: 'module' })
  worker = current
  current.onmessage = (event: MessageEvent<KatexWorkerResponse>) => {
    const message = event.data
    if (worker !== current || message?.jobId !== activeJob?.id) return
    finishJob(message.html, message.error)
  }
  const fail = () => {
    if (worker === current) failActiveJob('公式渲染失败，请重试')
  }
  current.onerror = fail
  current.onmessageerror = fail
  return current
}

function startNextJob() {
  if (activeJob) return
  const job = pendingJobs.shift()
  if (!job) {
    if (worker) idleTimer = window.setTimeout(terminateWorker, WORKER_IDLE_MS)
    return
  }
  activeJob = job
  // 从实际派发时开始计时，排队时间不会误判为公式执行超时。
  activeTimer = window.setTimeout(() => failActiveJob('公式渲染超时，请重试'), WORKER_TIMEOUT_MS)
  try {
    acquireWorker().postMessage({ jobId: job.id, tex: job.tex, display: job.display })
  } catch {
    failActiveJob('当前无法启动公式渲染，请重试')
  }
}

function renderKatexViaWorker(tex: string, display: boolean, signal?: AbortSignal) {
  if (pendingJobs.length + Number(activeJob !== null) >= WORKER_MAX_PENDING
    || pendingChars + tex.length > WORKER_MAX_PENDING_CHARS) {
    return Promise.reject(new Error('待渲染公式较多，请稍后重试'))
  }
  return new Promise<string>((resolve, reject) => {
    const job: PendingJob = { id: ++nextJobId, tex, display, resolve, reject }
    const cancel = () => {
      if (activeJob === job) { failActiveJob('公式渲染已取消'); return }
      const index = pendingJobs.indexOf(job)
      if (index < 0) return
      pendingJobs.splice(index, 1)
      pendingChars -= tex.length
      job.release?.()
      reject(new Error('公式渲染已取消'))
    }
    if (signal) {
      signal.addEventListener('abort', cancel, { once: true })
      job.release = () => signal.removeEventListener('abort', cancel)
    }
    pendingChars += tex.length
    pendingJobs.push(job)
    startNextJob()
  })
}

export function renderKatexSource(tex: string, display: boolean, signal?: AbortSignal) {
  if (signal?.aborted) return Promise.reject(new Error('公式渲染已取消'))
  const fallback = (error: unknown): string => {
    if (signal?.aborted || tex.length >= KATEX_SYNC_MAX_CHARS) throw error
    return renderKatexOnMainThread(tex, display)
  }
  if (canUseKatexWorker()) return renderKatexViaWorker(tex, display, signal).catch(fallback)
  // 受限浏览器仍可显示短公式；长公式由调用方保留原文，避免同步阻塞。
  return Promise.reject(new Error('当前浏览器不支持后台公式渲染')).catch(fallback)
}