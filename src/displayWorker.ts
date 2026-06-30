import {
  buildDisplayItem,
  type DisplayInput,
  type DisplayItem,
} from './displayEngine'

type DisplayWorkerRequest = {
  jobId: number
  inputs: DisplayInput[]
  batchSize?: number
}

type DisplayWorkerResponse = {
  jobId: number
  start: number
  items: DisplayItem[]
  done: boolean
  error?: string
}

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<DisplayWorkerRequest>) => void) | null
  postMessage: (message: DisplayWorkerResponse) => void
}

ctx.onmessage = (event: MessageEvent<DisplayWorkerRequest>) => {
  const request = event.data && typeof event.data === 'object' ? event.data : {} as DisplayWorkerRequest
  const jobId = normalizeWorkerNumber(request.jobId, 0)
  const inputs = Array.isArray(request.inputs) ? request.inputs : []
  const batchSize = Math.min(500, Math.max(1, normalizeWorkerNumber(request.batchSize, 100)))
  try {
    for (let start = 0; start < inputs.length; start += batchSize) {
      const slice = inputs.slice(start, start + batchSize)
      ctx.postMessage({
        jobId,
        start,
        items: slice.map(buildDisplayItem),
        done: start + batchSize >= inputs.length,
      } satisfies DisplayWorkerResponse)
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
  try {
    return String(value)
  } catch {
    return ''
  }
}
