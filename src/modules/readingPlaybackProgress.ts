import { saveReadingProgress } from './readingProgressWrites'
import { READING_TTS_PROGRESS_SAVE_INTERVAL_MS } from './appRuntimeConstants'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'

type ProgressChannel = { generation: number; tail: Promise<void> }
const channels = new Map<string, ProgressChannel>()

/** 朗读进度跟随会话保存，不依赖阅读面板挂载；同一会话只允许一笔在途写入。 */
export function createReadingPlaybackProgress(itemId: number, textLength: number, onError: (message: string) => void) {
  const scope = offlineQueueScope()
  const key = `${scope}|reading=${itemId}`
  const channel = channels.get(key) ?? { generation: 0, tail: Promise.resolve() }
  const generation = ++channel.generation
  channels.set(key, channel)
  const controller = new AbortController()
  let pending: number | null = null
  let lastOffset = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let saving = false
  let finished = false
  let failed = false
  let released = false
  let superseded = false
  const clearTimer = () => { if (timer !== null) clearTimeout(timer); timer = null }
  const valid = () => !superseded && !controller.signal.aborted && scope === offlineQueueScope() && generation === channel.generation && channels.get(key) === channel
  const detach = () => {
    window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, cancel)
    if (!saving && (!failed || released) && generation === channel.generation && channels.get(key) === channel) channels.delete(key)
  }
  const cancel = () => {
    clearTimer(); pending = null; failed = false; controller.abort(); detach()
  }
  async function save() {
    clearTimer()
    if (saving || pending === null || !valid()) return
    const offset = pending
    pending = null
    saving = true
    try {
      const progress = textLength ? offset / textLength : 0
      // 同素材重启也等待上一会话已发出的写入；旧会话尚未发出的进度由 generation 作废。
      const write = channel.tail.catch(() => undefined).then(async () => {
        if (!valid()) return
        await saveReadingProgress(itemId, {
          progress, positionOffset: offset,
          positionLabel: `朗读至 ${Math.round(progress * 100)}%`,
          status: progress >= 0.98 ? 'read' : 'reading',
        }, { signal: controller.signal, scope, isCurrent: valid })
      })
      channel.tail = write
      await write
      failed = false
      if (valid()) onError('')
    } catch (error) {
      failed = valid()
      if (failed) onError(error instanceof Error ? error.message : String(error))
    } finally {
      saving = false
      if (pending !== null && valid()) void save()
      else if (finished || !valid()) detach()
    }
  }
  function update(offset: number, flush = false) {
    if (!valid()) return
    lastOffset = Math.min(textLength, Math.max(0, Math.floor(offset)))
    pending = lastOffset
    if (flush) void save()
    else if (timer === null && !saving) timer = setTimeout(() => { void save() }, READING_TTS_PROGRESS_SAVE_INTERVAL_MS)
  }
  window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, cancel)
  return {
    update,
    // 新朗读接管后不再保留旧错误提示，但允许它已发送的最后进度正常完成。
    release(discardPending = false) {
      released = true
      // 手动阅读接管后，旧 pending 不能在新位置之后补写；在途请求不取消，继续保持写入顺序。
      if (discardPending) { superseded = true; clearTimer(); pending = null }
      if (finished && !saving) detach()
    },
    retry: () => update(lastOffset, true),
    finish(offset: number) { finished = true; update(offset, true); if (!saving) detach() },
    cancel,
  }
}