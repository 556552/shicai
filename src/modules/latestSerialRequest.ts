type SerialRequestResult<T> = { ok: true; value: T } | { ok: false; error: unknown }

// 在途请求完成后只运行最新的待处理请求；取消只丢弃结果，不假定后端支持中止。
export function createLatestSerialRequest<T>() {
  let version = 0
  let current: Promise<void> | null = null
  return {
    invalidate() { version += 1 },
    async run(action: () => Promise<T>): Promise<SerialRequestResult<T> | undefined> {
      const request = ++version
      if (current) await current
      if (version !== request) return undefined
      const operation = Promise.resolve().then(action)
      const settled = operation.then(() => undefined, () => undefined)
      current = settled
      try {
        const value = await operation
        return version === request ? { ok: true, value } : undefined
      } catch (error) {
        return version === request ? { ok: false, error } : undefined
      } finally {
        if (current === settled) current = null
      }
    },
  }
}