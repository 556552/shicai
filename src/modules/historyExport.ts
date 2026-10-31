import type { GenerationHistory } from './appSupport'
import { historySourceName } from './appSupport'

const configuredLimit = (value: unknown, fallback: number, max: number) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.min(max, Math.max(1, Math.floor(number))) : fallback
}
export const HISTORY_EXPORT_CONCURRENCY = configuredLimit(import.meta.env.VITE_HISTORY_EXPORT_CONCURRENCY, 4, 16)
export const HISTORY_EXPORT_MAX_BYTES = configuredLimit(import.meta.env.VITE_HISTORY_EXPORT_MAX_BYTES, 24 * 1024 * 1024, 256 * 1024 * 1024)

/** 并发只保留固定数量的响应；超限明确失败，绝不悄悄截断历史正文。 */
export async function collectHistoryExport(
  entries: readonly GenerationHistory[],
  read: (id: number, options: { signal: AbortSignal }) => Promise<string>,
  options: { signal?: AbortSignal; concurrency?: number; maxBytes?: number } = {},
) {
  const controller = new AbortController()
  const abort = () => controller.abort(options.signal?.reason)
  options.signal?.addEventListener('abort', abort, { once: true })
  if (options.signal?.aborted) abort()
  const { signal } = controller
  const maxBytes = configuredLimit(options.maxBytes, HISTORY_EXPORT_MAX_BYTES, 256 * 1024 * 1024)
  const concurrency = configuredLimit(options.concurrency, HISTORY_EXPORT_CONCURRENCY, 16)
  const separator = '\n\n---\n\n'
  const encoder = new TextEncoder()
  const blocks: string[] = []
  let next = 0, bytes = 0
  try {
    signal.throwIfAborted()
    await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, async () => {
      while (next < entries.length) {
        signal.throwIfAborted()
        const index = next++
        const entry = entries[index]
        const text = await read(entry.id, { signal })
        signal.throwIfAborted()
        const block = [`# ${historySourceName(entry)} · ${entry.createdAt}`, `数量：${entry.countRequested} · ${entry.allowRepeat ? '允许重复' : '不重复'} · 格式：${entry.outputFormat}`, '', text].join('\n')
        bytes += encoder.encode(block).byteLength + (index ? separator.length : 0)
        if (bytes > maxBytes) throw new Error(`历史导出超过 ${maxBytes} 字节上限，请缩小筛选范围后重试；原历史内容未改变`)
        blocks[index] = block
      }
    }).map((job) => job.catch((error) => { controller.abort(error); throw error })))
    signal.throwIfAborted()
    return blocks.join(separator)
  } finally {
    controller.abort()
    options.signal?.removeEventListener('abort', abort)
  }
}