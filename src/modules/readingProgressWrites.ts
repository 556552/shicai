import { callBackend } from '../backend'
import type { ReadingState } from './reading'
import { offlineQueueScope } from './offlineQueueScope'

type ProgressDraft = Pick<ReadingState, 'progress' | 'positionOffset' | 'positionLabel'> & { status?: ReadingState['status'] }
type ProgressOptions = { scope: string; signal?: AbortSignal; isCurrent?: () => boolean }
const writes = new Map<string, Promise<{ state: ReadingState }>>()

/** 手动阅读与朗读共用同一写入顺序，已发出的旧请求完成后才保存新位置。 */
export function saveReadingProgress(itemId: number, progress: ProgressDraft, options: ProgressOptions) {
  const key = `${options.scope}|reading=${itemId}`
  const previous = writes.get(key) ?? Promise.resolve()
  const write = previous.catch(() => undefined).then(() => {
    if (options.scope !== offlineQueueScope() || options.signal?.aborted || options.isCurrent?.() === false) {
      throw new DOMException('阅读进度已由更新的会话接管', 'AbortError')
    }
    return callBackend<{ state: ReadingState }>('save_reading_progress', { itemId, ...progress }, {
      offlineQueueScope: options.scope, signal: options.signal,
    })
  })
  writes.set(key, write)
  const clear = () => { if (writes.get(key) === write) writes.delete(key) }
  void write.then(clear, clear)
  return write
}