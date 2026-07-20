// 中文注释：素材库冷启动就绪行为。本地 sidecar / SQLite 首次可能尚未开始监听，
// 用克制的退避重试代替红色报错门，让用户从冷启动到可用之间只看到平静的骨架屏。
// 中文注释：纯函数、不依赖 React，方便在 App 与单元测试中复用与验证。

export const LIBRARY_BOOTSTRAP_MAX_ATTEMPTS = 6

// 退避序列（毫秒）：200 → 400 → 800 → 1600 → 2000 → 2000，先快后稳并封顶，
// 让"沉睡"的本地服务在就绪后近乎瞬时进入，同时不会把冷启动拖成明显等待。
export function libraryBootstrapDelay(attempt: number): number {
  return Math.min(2000, 200 * 2 ** Math.max(0, attempt - 1))
}

export type LibraryBootstrapResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: unknown }

export type LibraryBootstrapDeps = {
  isCancelled: () => boolean
  maxAttempts?: number
  sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

// 中文注释：按退避重试地载入数据；成功返回数据，放弃时返回最后一次错误。
// 每次尝试前与每次等待后都检查取消标记，避免卸载后继续写入状态。
export async function loadWithLibraryBootstrap<T>(
  load: () => Promise<T>,
  deps: LibraryBootstrapDeps,
): Promise<LibraryBootstrapResult<T>> {
  const sleep = deps.sleep ?? defaultSleep
  const maxAttempts = Math.max(1, deps.maxAttempts ?? LIBRARY_BOOTSTRAP_MAX_ATTEMPTS)
  let lastError: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (deps.isCancelled()) return { ok: false, error: lastError }
    try {
      return { ok: true, data: await load() }
    } catch (error) {
      lastError = error
      if (attempt >= maxAttempts || deps.isCancelled()) return { ok: false, error }
      await sleep(libraryBootstrapDelay(attempt))
    }
  }
  return { ok: false, error: lastError }
}
