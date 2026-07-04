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

ctx.onmessage = /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (event: MessageEvent<DisplayWorkerRequest>) => {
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

// 中文注释：是什么：normalizeWorkerNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeWorkerNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeWorkerNumber(value: unknown, fallback: number) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? Math.floor(number) : fallback
  } catch {
    return fallback
  }
}

// 中文注释：是什么：safeWorkerText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeWorkerText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeWorkerText(value: unknown) {
  if (value === null || value === undefined) return ''
  try {
    return String(value)
  } catch {
    return ''
  }
}
