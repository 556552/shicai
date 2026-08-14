import {
  buildDisplayItem,
  type DisplayInput,
  type DisplayItem,
} from './displayEngine'

type DisplayWorkerRequest = {
  type?: 'render'
  jobId: number
  inputs: DisplayInput[]
  batchSize?: number
}

type DisplayWorkerCancelRequest = { type: 'cancel'; jobId: number }

type DisplayWorkerResponse = {
  jobId: number
  start: number
  items: DisplayItem[]
  done: boolean
  error?: string
}

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<DisplayWorkerRequest | DisplayWorkerCancelRequest>) => void) | null
  postMessage: (message: DisplayWorkerResponse) => void
}

const cancelledJobs = new Set<number>()
const activeJobs = new Set<number>()

ctx.onmessage = (event: MessageEvent<DisplayWorkerRequest | DisplayWorkerCancelRequest>) => {
  const request = event.data && typeof event.data === 'object' ? event.data : {} as DisplayWorkerRequest
  const jobId = normalizeWorkerNumber(request.jobId, 0)
  if (request.type === 'cancel') {
    if (activeJobs.has(jobId)) cancelledJobs.add(jobId)
    return
  }
  void renderDisplayItems(request, jobId)
}

async function renderDisplayItems(request: DisplayWorkerRequest, jobId: number) {
  const inputs = Array.isArray(request.inputs) ? request.inputs : []
  const batchSize = Math.min(500, Math.max(1, normalizeWorkerNumber(request.batchSize, 100)))
  activeJobs.add(jobId)
  try {
    for (let start = 0; start < inputs.length; start += batchSize) {
      if (cancelledJobs.has(jobId)) return
      const slice = inputs.slice(start, start + batchSize)
      ctx.postMessage({
        jobId,
        start,
        // 正文已随输入复制到 Worker；返回时只传派生结果，主线程按索引重新挂接正文。
        items: slice.map((input) => ({ ...buildDisplayItem(input), body: '', rawText: '' })),
        done: start + batchSize >= inputs.length,
      } satisfies DisplayWorkerResponse)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    if (!inputs.length) {
      ctx.postMessage({ jobId, start: 0, items: [], done: true } satisfies DisplayWorkerResponse)
    }
  } catch (error) {
    ctx.postMessage({
      jobId,
      start: 0,
      items: [],
      done: true,
      error: error instanceof Error ? error.message : safeWorkerText(error) || 'display worker failed',
    } satisfies DisplayWorkerResponse)
  } finally {
    activeJobs.delete(jobId)
    cancelledJobs.delete(jobId)
  }
}

function normalizeWorkerNumber(value: unknown, fallback: number) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? Math.floor(number) : fallback
  } catch {
    return fallback
  }
}

function safeWorkerText(value: unknown) {
  if (value === null || value === undefined) return ''
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
    ? String(value)
    : ''
}
