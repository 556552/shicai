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
  const { jobId, inputs, batchSize = 100 } = event.data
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
      error: error instanceof Error ? error.message : 'display worker failed',
    } satisfies DisplayWorkerResponse)
  }
}
