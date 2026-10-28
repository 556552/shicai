import { createWorkerTaskRunner } from '../utils/worker-task-runner.mjs'
import { generateRandomSelection } from '../random-engine.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

const WORKER_THRESHOLD = readNumberEnv('RANDOM_WORKER_THRESHOLD', 2_000, { integer: true, min: 100, max: 100_000 })
const WORKER_TIMEOUT_MS = readNumberEnv('RANDOM_WORKER_TIMEOUT_MS', 30_000, { integer: true, min: 1_000, max: 120_000 })
const WORKER_MAX_PENDING = readNumberEnv('RANDOM_WORKER_MAX_PENDING', 16, { integer: true, min: 1, max: 100 })

// 排队任务只在真正派发时计时；超时销毁所属线程后再继续，旧消息不会无限积压。
const runRandom = createWorkerTaskRunner(new URL('./random-worker.mjs', import.meta.url), {
  label: '随机计算', timeoutMs: WORKER_TIMEOUT_MS, maxPending: WORKER_MAX_PENDING,
})

export function generateRandomSelectionAsync(rule, candidates, previous) {
  if (!Array.isArray(candidates) || candidates.length < WORKER_THRESHOLD) {
    return Promise.resolve(generateRandomSelection(rule, candidates, previous))
  }
  return runRandom({ rule, candidates, previous })
}
