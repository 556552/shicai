import { createWorkerTaskRunner } from '../utils/worker-task-runner.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

// 文件解析与搜索分块共用独立 CPU 队列，保持服务请求线程可响应；没有同步降级。
export const runDocumentTask = createWorkerTaskRunner(new URL('./document-task-worker.mjs', import.meta.url), {
  label: '文档处理',
  timeoutMs: readNumberEnv('DOCUMENT_WORKER_TIMEOUT_MS', 120_000, { integer: true, min: 1000, max: 600_000 }),
  maxPending: readNumberEnv('DOCUMENT_WORKER_MAX_PENDING', 4, { integer: true, min: 1, max: 32 }),
})