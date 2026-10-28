import { measureDisplayTask } from './displayTelemetry'
import { createWorkerTaskQueue } from './workerTaskQueue'

type HighlightRequest = { source: string; language: string; theme: string }
type HighlightResponse = { jobId: number; html: string | null; error?: string }

const highlightViaWorker = createWorkerTaskQueue<HighlightRequest, HighlightResponse, string | null>({
  createWorker: () => new Worker(new URL('./codeHighlightWorker.ts', import.meta.url), { type: 'module' }),
  send: (worker, request, jobId) => worker.postMessage({ ...request, jobId }),
  result: (response) => response.error ? null : response.html,
  size: (request) => request.source.length,
  label: '代码高亮',
  timeoutMs: 8_000,
  maxPending: 128,
  maxSize: 1_000_000,
})

/** Worker 失败保留纯文本；受限浏览器只为有界短代码加载主线程高亮。 */
export function highlightCodeSource(source: string, language: string, theme: string, signal?: AbortSignal) {
  return measureDisplayTask('code-highlight', async () => {
    if (signal?.aborted) return null
    if (typeof Worker === 'function') {
      return highlightViaWorker({ source, language, theme }, signal).catch(() => null)
    }
    if (source.length > 20_000) return null
    const { highlightWithShiki } = await import('./codeHighlightEngine')
    if (signal?.aborted) return null
    return highlightWithShiki(source, language, theme)
  })
}