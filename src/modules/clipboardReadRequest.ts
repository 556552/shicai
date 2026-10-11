const configuredTimeout = Number(import.meta.env.VITE_CLIPBOARD_READ_TIMEOUT_MS)
export const CLIPBOARD_READ_TIMEOUT_MS = Number.isFinite(configuredTimeout) && configuredTimeout > 0
  ? Math.min(120000, Math.max(1000, Math.trunc(configuredTimeout))) : 15000

export type ClipboardReadOptions = { signal?: AbortSignal; readTimeoutMs?: number; readStartedAt?: number }
export type ClipboardReader = Pick<Clipboard, 'read' | 'readText'> & { readStartedAt?: number; signal?: AbortSignal; cancel?: () => void }

/** 浏览器读取不能强制取消；统一总预算及时释放界面，signal 阻止迟到结果继续转换。 */
export async function withClipboardReadBudget<T>(action: (signal: AbortSignal) => Promise<T>, options: ClipboardReadOptions = {}, otherSignal?: AbortSignal): Promise<T> {
  const controller = new AbortController()
  const signals = [options.signal, otherSignal].filter((signal): signal is AbortSignal => Boolean(signal))
  const abort = () => controller.abort(signals.find((signal) => signal.aborted)?.reason)
  const timeout = Number.isFinite(options.readTimeoutMs) ? Math.min(120000, Math.max(1, Math.trunc(options.readTimeoutMs!))) : CLIPBOARD_READ_TIMEOUT_MS
  const startedAt = Number.isFinite(options.readStartedAt) ? Math.min(Date.now(), options.readStartedAt!) : Date.now()
  const remaining = timeout - (Date.now() - startedAt)
  signals.forEach((signal) => signal.addEventListener('abort', abort, { once: true }))
  let rejectAbort!: () => void
  const cancelled = new Promise<never>((_, reject) => { rejectAbort = () => {
    const reason: unknown = controller.signal.reason
    reject(reason instanceof Error || reason instanceof DOMException ? reason : new DOMException('已取消剪贴板读取', 'AbortError'))
  } })
  // 原生实现也可能同步取消后抛错，取消分支在 action 调用前就有拒绝处理。
  void cancelled.catch(() => undefined)
  controller.signal.addEventListener('abort', rejectAbort, { once: true })
  const expire = () => controller.abort(new DOMException('读取剪贴板超时，请重试或主动粘贴内容', 'TimeoutError'))
  const timer = globalThis.setTimeout(expire, Math.max(0, remaining))
  try {
    if (signals.some((signal) => signal.aborted)) abort()
    else if (remaining <= 0) expire()
    // Promise.race 立即处理取消分支，已取消时不再请求系统读取。
    const operation = controller.signal.aborted ? cancelled : action(controller.signal)
    const result = await Promise.race([operation, cancelled])
    // 页面后台或同步转换可能延迟 timer，恢复时仍按实际经过时间拒绝过期结果。
    if (!controller.signal.aborted && Date.now() - startedAt >= timeout) expire()
    controller.signal.throwIfAborted()
    return result
  } finally {
    globalThis.clearTimeout(timer)
    signals.forEach((signal) => signal.removeEventListener('abort', abort))
    controller.signal.removeEventListener('abort', rejectAbort)
  }
}

/** 在点击的同步调用栈取得原生 Promise；懒加载期间也计时并立即处理拒绝。 */
export function primeClipboardRead(source: ClipboardReader, options: ClipboardReadOptions = {}) {
  const controller = new AbortController()
  const readStartedAt = Date.now()
  const bounded = { ...options, signal: controller.signal, readStartedAt }
  let reader: ClipboardReader
  if (typeof source.read === 'function') {
    const snapshot = withClipboardReadBudget(() => source.read(), bounded, options.signal)
    void snapshot.catch(() => undefined)
    reader = { read: () => snapshot, readText: () => source.readText(), readStartedAt }
  } else {
    const snapshot = withClipboardReadBudget(() => typeof source.readText === 'function' ? source.readText() : Promise.reject(new Error('当前环境无法读取剪贴板，请使用粘贴导入')), bounded, options.signal)
    void snapshot.catch(() => undefined)
    reader = { read: () => Promise.resolve([]), readText: () => snapshot, readStartedAt }
  }
  const cancel = () => controller.abort()
  return { reader: { ...reader, signal: controller.signal, cancel }, cancel }
}