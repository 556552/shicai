import { parseDocxArchive, type ParsedDocxDocument } from './documentArchive'
import { createWorkerTaskQueue } from './workerTaskQueue'

type DocxRequest = { data: Uint8Array; fileName: string }
type DocxResponse = { jobId: number; parsed?: ParsedDocxDocument; error?: string }

const parseDocxViaWorker = createWorkerTaskQueue<DocxRequest, DocxResponse, ParsedDocxDocument>({
  createWorker: () => new Worker(new URL('./documentDocxWorker.ts', import.meta.url), { type: 'module' }),
  send: (worker, { data, fileName }, jobId) => {
    // 仅复制正在派发的文件，排队时不再持有第二份大二进制。
    const copy = data.slice()
    worker.postMessage({ jobId, data: copy.buffer, fileName }, [copy.buffer])
  },
  result: (response) => {
    if (response.error || !response.parsed) throw new Error(response.error || 'DOCX 解析没有返回内容')
    return response.parsed
  },
  size: ({ data }) => data.byteLength,
  label: 'DOCX 解析',
  timeoutMs: 30_000,
  maxPending: 4,
  maxSize: 64 * 1024 * 1024,
})

/** 无 Worker 的环境保留兼容路径；后台任务失败交给调用者重试，不将重任务移回主线程。 */
export async function parseDocxDocument(data: Uint8Array, fileName: string, signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('操作已取消', 'AbortError')
  return typeof Worker === 'function'
    ? parseDocxViaWorker({ data, fileName }, signal)
    : parseDocxArchive(data, fileName)
}