import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { dataDir } from './config.mjs'

const DEFAULT_CONCURRENCY = 2
const DEFAULT_TIMEOUT_MS = 2 * 60 * 1000
const DEFAULT_QUEUE_LIMIT = 32
const DEFAULT_QUEUE_TIMEOUT_MS = 2 * 60 * 1000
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
const conversionQueueLimit = boundedInteger(process.env.SOURCE_CONVERSION_QUEUE_LIMIT, DEFAULT_QUEUE_LIMIT, 1, 1_000)
const conversionQueueTimeoutMs = boundedInteger(
  process.env.SOURCE_CONVERSION_QUEUE_TIMEOUT_MS,
  DEFAULT_QUEUE_TIMEOUT_MS,
  1_000,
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
  if (queue.length >= conversionQueueLimit) {
    return Promise.reject(new Error(`代码仓库转换队列已满（${conversionQueueLimit} 项），请稍后重试`))
  }
  const task = new Promise((resolve, reject) => {
    const queued = { key, payload, resolve, reject, timeoutId: null }
    queued.timeoutId = setTimeout(() => {
      const index = queue.indexOf(queued)
      if (index < 0) return
      queue.splice(index, 1)
      reject(new Error('代码仓库转换排队超时，请稍后重试'))
    }, conversionQueueTimeoutMs)
    queued.timeoutId.unref?.()
    queue.push(queued)
    drainQueue()
  }).finally(() => pendingByKey.delete(key))
  pendingByKey.set(key, task)
  return task
}

function drainQueue() {
  while (activeConversions < conversionConcurrency && queue.length) {
    const task = queue.shift()
    clearTimeout(task.timeoutId)
    activeConversions += 1
    void runCodeRepositoryWorker(task.payload)
      .then(task.resolve, task.reject)
      .finally(() => {
        activeConversions -= 1
        drainQueue()
      })
  }
}

async function runCodeRepositoryWorker(payload) {
  const root = path.join(snapshotRoot, 'code-repositories')
  await mkdir(root, { recursive: true })
  // 临时目录由父线程拥有，硬终止不会跳过清理；与最终快照同盘保证原子发布。
  const directory = await mkdtemp(path.join(root, '.work-'))
  let worker
  const children = new Set()
  const stopChildren = async () => {
    const pids = [...children]
    children.clear()
    await Promise.all(pids.map(async (pid) => {
      // Windows 没有 POSIX 进程组，必须连同 Git 启动的网络子进程一起停止。
      if (process.platform === 'win32') {
        await new Promise((resolve) => execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5_000 }, resolve))
      } else {
        try { process.kill(-pid, 'SIGKILL') } catch { /* 子进程可能已经退出。 */ }
      }
    }))
  }
  try {
    return await new Promise((resolve, reject) => {
      worker = new Worker(new URL('./code-repository-worker.mjs', import.meta.url), {
        workerData: { ...payload, snapshotRoot: root, temporaryRoot: directory, snapshotStagingRoot: directory,
          allowedLocalRoots, allowedRemoteHosts },
        resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32, stackSizeMb: 8 },
      })
      let settled = false
      const finish = (error, result) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (error) reject(error)
        else resolve(result)
      }
      const timer = setTimeout(() => finish(new Error('代码仓库转换超时，请缩小仓库范围或调整转换服务限制')), conversionTimeoutMs)
      worker.on('message', (message) => {
        if (message?.type === 'child') {
          if (Number.isSafeInteger(message.pid) && message.pid > 0) {
            if (message.active) children.add(message.pid)
            else children.delete(message.pid)
          }
          return
        }
        finish(message?.ok ? null : conversionError(message?.error), message?.result)
      })
      worker.once('error', (error) => finish(error))
      worker.once('exit', (code) => finish(new Error(`代码仓库转换 Worker 异常退出（${code}）`)))
    })
  } finally {
    await stopChildren()
    if (worker) await worker.terminate().catch(() => undefined)
    await stopChildren()
    await rm(directory, { recursive: true, force: true })
  }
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
