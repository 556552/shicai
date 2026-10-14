/** 当前模块自己的加载失败不刷新外层草稿；其他 preload 错误仍由全局处理。 */
export async function loadDeferredModule<Module>(load: () => Promise<Module>): Promise<Module> {
  if (typeof window === 'undefined') return load()
  const preloadErrors = new Map<unknown, Set<Event>>()
  const captureError = (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload
    if (payload === undefined) return
    const events = preloadErrors.get(payload) ?? new Set<Event>()
    events.add(event)
    preloadErrors.set(payload, events)
  }
  window.addEventListener('vite:preloadError', captureError, true)
  try { return await load() }
  catch (error) {
    // StrictMode 等并发请求可能复用同一异常；取消每个匹配事件，不能覆盖较早的一次。
    for (const event of preloadErrors.get(error) ?? []) if (!event.defaultPrevented) event.preventDefault()
    throw error
  } finally {
    window.removeEventListener('vite:preloadError', captureError, true)
    preloadErrors.clear()
  }
}