import { createWorkerTaskRunner } from '../utils/worker-task-runner.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

// 解析不占用 HTTP 事件循环；排队容量包含当前任务，断连会取消排队或终止所属线程。
export const renderLibraryReading = createWorkerTaskRunner(new URL('./library-reading-worker.mjs', import.meta.url), {
  label: '文件阅读处理',
  timeoutMs: readNumberEnv('LIBRARY_FILE_READING_TIMEOUT_MS', 30_000, { integer: true, min: 1_000, max: 120_000 }),
  maxPending: readNumberEnv('LIBRARY_FILE_READING_MAX_PENDING', 4, { integer: true, min: 1, max: 32 }),
})