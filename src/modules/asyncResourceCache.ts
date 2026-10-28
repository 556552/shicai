type ResourceEntry<Identity, Resource> = {
  identity: Identity
  promise: Promise<Resource>
  loaded?: { value: Resource }
}

/** 同源异步资源只加载一次；删除时使旧请求失效，迟到结果不能重新占用缓存。 */
export class AsyncResourceCache<Key, Identity, Resource> {
  private entries = new Map<Key, ResourceEntry<Identity, Resource>>()
  private dispose: (resource: Resource) => void | Promise<void>

  constructor(dispose: (resource: Resource) => void | Promise<void>) { this.dispose = dispose }

  get(key: Key) { return this.entries.get(key)?.loaded?.value }

  load(key: Key, identity: Identity, create: () => Promise<Resource>): Promise<Resource> {
    const current = this.entries.get(key)
    if (current && current.identity === identity) return current.promise
    this.delete(key)
    const entry = { identity } as ResourceEntry<Identity, Resource>
    entry.promise = Promise.resolve().then(() => {
      if (this.entries.get(key) !== entry) throw new DOMException('资源已释放', 'AbortError')
      return create()
    }).then((resource) => {
      if (this.entries.get(key) !== entry) {
        this.release(resource)
        throw new DOMException('资源已释放', 'AbortError')
      }
      entry.loaded = { value: resource }
      return resource
    }).catch((error: unknown) => {
      // 失败可以重试，但旧请求不得删掉同 key 后来创建的新一代。
      if (this.entries.get(key) === entry) this.entries.delete(key)
      throw error
    })
    this.entries.set(key, entry)
    return entry.promise
  }

  delete(key: Key) {
    const entry = this.entries.get(key)
    this.entries.delete(key)
    if (entry?.loaded) this.release(entry.loaded.value)
  }

  clear() { for (const key of this.entries.keys()) this.delete(key) }

  private release(resource: Resource) {
    // 卸载时销毁失败不能阻止其它资源回收，也不能产生未处理的拒绝。
    try { void Promise.resolve(this.dispose(resource)).catch(() => undefined) }
    catch { /* 同步销毁异常同样不影响剩余资源。 */ }
  }
}