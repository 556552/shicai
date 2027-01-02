import { createWorkerTaskRunner } from '../utils/worker-task-runner.mjs'
import { generateRandomSelection } from '../random-engine.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

const WORKER_THRESHOLD = readNumberEnv('RANDOM_WORKER_THRESHOLD', 2_000, { integer: true, min: 100, max: 100_000 })
const WORKER_TIMEOUT_MS = readNumberEnv('RANDOM_WORKER_TIMEOUT_MS', 30_000, { integer: true, min: 1_000, max: 120_000 })
const WORKER_MAX_PENDING = readNumberEnv('RANDOM_WORKER_MAX_PENDING', 16, { integer: true, min: 1, max: 100 })

// 排队任务只在真正派发时计时；超时销毁所属线程后再继续，旧消息不会无限积压。
const runRandom = createWorkerTaskRunner(new URL('./random-worker.mjs', import.meta.url), {
  label: '随机计算', timeoutMs: WORKER_TIMEOUT_MS, maxPending: WORKER_MAX_PENDING,
  idleTimeoutMs: readNumberEnv('RANDOM_CANDIDATE_CACHE_TTL_MS', 60_000, { integer: true, min: 100, max: 60 * 60_000 }),
})

export function generateRandomSelectionAsync(rule, candidates, previous, bundle, compact = false) {
  // 小候选池仅在实际引用公式时排队，避免普通字段筛选受大任务阻塞。
  const needsFormulas = () => {
    if (!bundle?.schemas.size) return false
    const ids = new Set((rule.filters?.customFields ?? []).map((filter) => filter.fieldId))
    for (const quota of rule.quotas ?? []) for (const filter of quota.filters?.customFields ?? []) ids.add(filter.fieldId)
    return ids.size && [...bundle.schemas.values()].some((schema) =>
      schema.fields.some((field) => field.type === 'formula' && ids.has(field.id)))
  }
  if (!Array.isArray(candidates) || (candidates.length < WORKER_THRESHOLD && !needsFormulas())) {
    return Promise.resolve(generateRandomSelection(rule, candidates, previous, bundle))
  }
  // 只有通过数据库版本校验的候选对象可以复用，临时输入每次重新传递。
  if (bundle) return runRandom({ rule, previous, compact, useBundle: true }, { sharedInput: bundle })
  return runRandom({ rule, candidates, previous, compact })
}
