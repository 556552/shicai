import { measureDisplayTask } from './displayTelemetry'

/*
 * 代码高亮的调用入口。
 *
 * 常规路径走 Worker，主线程只在 Worker 不可用或出错时兜底。兜底路径也用动态 import 拉引擎，否则 Shiki
 * 会被静态引用打进宿主分包，Worker 化省下的主线程时间就白费了一半。
 */

const WORKER_IDLE_MS = 60_000
// 单次高亮的等待上限。超时只结束这一条并关掉该 Worker，保留纯文本，避免整批打进主线程。
const WORKER_TIMEOUT_MS = 8_000

type PendingJob = {
  resolve: (html: string | null) => void
  reject: (error: Error) => void
  timer: number
}

type HighlightResponse = { jobId: number; html: string | null; error?: string }

const pendingJobs = new Map<number, PendingJob>()
let worker: Worker | null = null
let workerUnavailable = false
let nextJobId = 0
let idleTimer: number | null = null

function closeWorkerWhenIdle() {
  if (pendingJobs.size || !worker) return
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  idleTimer = window.setTimeout(() => {
    // 空闲窗口内可能又有新任务复用了这个 Worker，到期时必须再确认一次。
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
  worker = new Worker(new URL('./codeHighlightWorker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<HighlightResponse>) => {
    const message = event.data
    const job = pendingJobs.get(message?.jobId)
    if (!job) return
    pendingJobs.delete(message.jobId)
    window.clearTimeout(job.timer)
    if (message.error) job.reject(new Error(message.error))
    else job.resolve(message.html)
    closeWorkerWhenIdle()
  }
  worker.onerror = () => {
    // Worker 整体起不来（沙箱限制、CSP 等），本次会话不再重试，直接走主线程。
    workerUnavailable = true
    failAllJobs('code highlight worker error')
  }
  return worker
}

function highlightViaWorker(source: string, language: string, theme: string) {
  return new Promise<string | null>((resolve, reject) => {
    nextJobId += 1
    const jobId = nextJobId
    let assignedWorker: Worker | null = null
    const timer = window.setTimeout(() => {
      const job = pendingJobs.get(jobId)
      if (!job) return
      pendingJobs.delete(jobId)
      // 超时只结束当前任务；不设 workerUnavailable，也不把同批等待者打进主线程 Shiki。
      job.resolve(null)
      if (assignedWorker && worker === assignedWorker) terminateWorker()
    }, WORKER_TIMEOUT_MS)
    pendingJobs.set(jobId, { resolve, reject, timer })
    try {
      assignedWorker = acquireWorker()
      assignedWorker.postMessage({ jobId, source, language, theme })
    } catch (error) {
      workerUnavailable = true
      failAllJobs(error instanceof Error ? error.message : 'code highlight worker unavailable')
    }
  })
}

async function highlightOnMainThread(source: string, language: string, theme: string) {
  const { highlightWithShiki } = await import('./codeHighlightEngine')
  return highlightWithShiki(source, language, theme)
}

/**
 * 返回 Shiki 的 HTML；语言不在白名单内时返回 null。产物尚未净化，调用方必须再过一遍 DOMPurify。
 *
 * 埋点覆盖整条链路（含 Worker 往返），因为用户感知的是「代码多久变成彩色」，不是引擎单独跑了多久。
 */
export function highlightCodeSource(source: string, language: string, theme: string) {
  return measureDisplayTask('code-highlight', async () => {
    const canUseWorker = !workerUnavailable && typeof Worker === 'function'
    if (canUseWorker) {
      try {
        return await highlightViaWorker(source, language, theme)
      } catch {
        // Worker 硬失败才回退主线程；超时已经 resolve(null)，不会走进这里。
      }
    }
    return highlightOnMainThread(source, language, theme)
  })
}