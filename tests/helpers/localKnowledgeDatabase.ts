/** 只实现知识存储使用的 IndexedDB 接口；真实跨页面事务另由浏览器回归验证。 */
export function localKnowledgeTestDatabase() {
  const records = new Map<string, unknown>()
  let queue = Promise.resolve()
  let initialized = false
  let failWrites = false
  type Request = { result?: unknown; onupgradeneeded?: () => void; onsuccess?: () => void }
  const database = {
    createObjectStore: () => undefined,
    close: () => undefined,
    transaction: () => {
      let get: { key: string; request: Request } | undefined
      let aborted = false
      const writes = new Map<string, unknown>()
      const transaction = {
        oncomplete: undefined as (() => void) | undefined,
        onabort: undefined as (() => void) | undefined,
        onerror: undefined as (() => void) | undefined,
        error: null,
        abort: () => { aborted = true; transaction.onabort?.() },
        objectStore: () => ({
          get: (key: string) => { const request: Request = {}; get = { key, request }; return request },
          put: (value: unknown, key: string) => {
            if (failWrites) throw new DOMException('full', 'QuotaExceededError')
            writes.set(key, structuredClone(value))
          },
        }),
      }
      queue = queue.then(() => {
        if (get) { get.request.result = structuredClone(records.get(get.key)); get.request.onsuccess?.() }
        if (!aborted) {
          writes.forEach((value, key) => records.set(key, value))
          transaction.oncomplete?.()
        }
      })
      return transaction
    },
  }
  return {
    records,
    failWrites: () => { failWrites = true },
    idle: async () => { await queue },
    indexedDB: { open: () => {
      const request: Request = { result: database }
      queueMicrotask(() => {
        if (!initialized) { initialized = true; request.onupgradeneeded?.() }
        request.onsuccess?.()
      })
      return request
    } },
  }
}