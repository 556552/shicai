import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { dataDir } from './config.mjs'

const DEFAULT_CONCURRENCY = 2
const DEFAULT_TIMEOUT_MS = 2 * 60 * 1000
const conversionConcurrency = boundedInteger(
  process.env.SOURCE_CONVERSION_CONCURRENCY,
  DEFAULT_CONCURRENCY,
  1,
  8,
)
const conversionTimeoutMs = boundedInteger(
  process.env.SOURCE_CONVERSION_TIMEOUT_MS,
  DEFAULT_TIMEOUT_MS,
  10_000,
  15 * 60 * 1000,
)
const snapshotRoot = path.resolve(
  process.env.SOURCE_SNAPSHOT_DIR || path.join(dataDir, 'source-snapshots'),
)
const allowedLocalRoots = `${process.env.CODE_REPOSITORY_ALLOWED_ROOTS ?? ''}`
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
const allowedRemoteHosts = `${process.env.CODE_REPOSITORY_ALLOWED_HOSTS ?? ''}`
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
const pendingByKey = new Map()
const queue = []
let activeConversions = 0

export function convertCodeRepository(payload) {
  const key = requestKey('code-repository', payload)
  const pending = pendingByKey.get(key)
  if (pending) return pending
  const task = new Promise((resolve, reject) => {
    queue.push({ key, payload, resolve, reject })
    drainQueue()
  }).finally(() => pendingByKey.delete(key))
  pendingByKey.set(key, task)
  return task
}

function drainQueue() {
  while (activeConversions < conversionConcurrency && queue.length) {
    const task = queue.shift()
    activeConversions += 1
    void runCodeRepositoryWorker(task.payload)
      .then(task.resolve, task.reject)
      .finally(() => {
        activeConversions -= 1
        drainQueue()
      })
  }
}

function runCodeRepositoryWorker(payload) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./code-repository-worker.mjs', import.meta.url), {
      workerData: {
        ...payload,
        snapshotRoot: path.join(snapshotRoot, 'code-repositories'),
        temporaryRoot: os.tmpdir(),
        allowedLocalRoots,
        allowedRemoteHosts,
      },
      resourceLimits: {
        maxOldGenerationSizeMb: 256,
        maxYoungGenerationSizeMb: 32,
        stackSizeMb: 8,
      },
    })
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      void worker.terminate()
      reject(new Error('代码仓库转换超时，请缩小仓库范围或调整转换服务限制'))
    }, conversionTimeoutMs)
    worker.once('message', (message) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void worker.terminate()
      if (message?.ok) resolve(message.result)
      else reject(conversionError(message?.error))
    })
    worker.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    worker.once('exit', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error(`代码仓库转换 Worker 异常退出（${code}）`))
    })
  })
}

function conversionError(value) {
  const error = new Error(`${value?.message ?? '代码仓库转换失败'}`)
  if (value?.code) error.code = value.code
  return error
}

function requestKey(kind, payload) {
  return createHash('sha256')
    .update(JSON.stringify({ kind, payload }))
    .digest('hex')
}

function boundedInteger(value, fallback, min, max) {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}
