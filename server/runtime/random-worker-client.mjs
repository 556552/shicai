import { Worker } from 'node:worker_threads'
import { generateRandomSelection } from '../random-engine.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

const WORKER_THRESHOLD = readNumberEnv('RANDOM_WORKER_THRESHOLD', 2_000, { integer: true, min: 100, max: 100_000 })
const WORKER_TIMEOUT_MS = readNumberEnv('RANDOM_WORKER_TIMEOUT_MS', 30_000, { integer: true, min: 1_000, max: 120_000 })
const WORKER_MAX_PENDING = readNumberEnv('RANDOM_WORKER_MAX_PENDING', 16, { integer: true, min: 1, max: 100 })

let worker = null
let nextRequestId = 1
const pending = new Map()

export function generateRandomSelectionAsync(rule, candidates, previous) {
  if (!Array.isArray(candidates) || candidates.length < WORKER_THRESHOLD) {
    return Promise.resolve(generateRandomSelection(rule, candidates, previous))
  }
  if (pending.size >= WORKER_MAX_PENDING) throw new Error('随机计算队列已满，请稍后重试')
  const currentWorker = ensureWorker()
  currentWorker.ref()
  const id = nextRequestId
  nextRequestId += 1
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id)
      reject(new Error('随机计算超时，请缩小候选范围'))
      if (!pending.size) void resetWorker(currentWorker)
    }, WORKER_TIMEOUT_MS)
    timeout.unref?.()
    pending.set(id, { reject, resolve, timeout, worker: currentWorker })
    try {
      currentWorker.postMessage({ id, rule, candidates, previous })
    } catch (error) {
      pending.delete(id)
      clearTimeout(timeout)
      if (!pending.size) currentWorker.unref()
      reject(error)
    }
  })
}

function ensureWorker() {
  if (worker) return worker
  const currentWorker = new Worker(new URL('./random-worker.mjs', import.meta.url))
  currentWorker.unref()
  currentWorker.on('message', ({ id, result, error }) => {
    const request = pending.get(id)
    if (!request || request.worker !== currentWorker) return
    pending.delete(id)
    clearTimeout(request.timeout)
    if (error) request.reject(new Error(error))
    else request.resolve(result)
    if (!pending.size) currentWorker.unref()
  })
  currentWorker.on('error', (error) => rejectWorkerRequests(currentWorker, error))
  currentWorker.on('exit', (code) => {
    rejectWorkerRequests(currentWorker, new Error(`随机计算工作线程已退出（${code}）`))
  })
  worker = currentWorker
  return currentWorker
}

function rejectWorkerRequests(currentWorker, error) {
  if (worker === currentWorker) worker = null
  for (const [id, request] of pending) {
    // 旧线程的 exit 可能晚于替代线程启动，只结束属于该线程的请求。
    if (request.worker !== currentWorker) continue
    pending.delete(id)
    clearTimeout(request.timeout)
    request.reject(error)
  }
}

async function resetWorker(currentWorker) {
  if (worker === currentWorker) worker = null
  await currentWorker.terminate().catch(() => undefined)
}
