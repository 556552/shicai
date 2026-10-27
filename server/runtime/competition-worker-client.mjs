import { createWorkerTaskRunner } from '../utils/worker-task-runner.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

// 数值计算和快照装配共用一条有界队列；不持数据库租约，也不在失败时同步回退。
export const computeCompetitionRunAsync = createWorkerTaskRunner(new URL('./competition-worker.mjs', import.meta.url), {
  label: '模拟排行榜计算',
  timeoutMs: readNumberEnv('COMPETITION_WORKER_TIMEOUT_MS', 30_000, { integer: true, min: 1_000, max: 120_000 }),
  maxPending: readNumberEnv('COMPETITION_WORKER_MAX_PENDING', 4, { integer: true, min: 1, max: 32 }),
})