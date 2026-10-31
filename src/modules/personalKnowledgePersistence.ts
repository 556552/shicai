import { loadPersonalKnowledge, savePersonalKnowledge } from './backendHooks'
import { readLocalKnowledge, updateLocalKnowledge } from './localKnowledgeStorage'
import { offlineQueueScope, OFFLINE_QUEUE_SCOPE_CHANGED_EVENT } from './offlineQueueScope'
import type { PersonalKnowledgeKind, PersonalKnowledgeMode, PersonalKnowledgeResponse } from './personalKnowledgeTypes'

export type PersonalKnowledgeStorageStatus = { mode: PersonalKnowledgeMode; busy: boolean; error: string }
export type PersonalKnowledgeStorageControl = {
  getStatus: () => PersonalKnowledgeStorageStatus
  subscribeStatus: (listener: () => void) => () => void
  setMode: (mode: PersonalKnowledgeMode, options?: { mergeLocal?: boolean }) => Promise<void>
  refresh: () => Promise<void>
  captureWriteGuard: () => () => void
}

type KnowledgeEntry = { id: string }
type StorageOptions<T> = {
  kind: PersonalKnowledgeKind
  key: string
  read: (stored: unknown) => T
  serialize: (value: T) => unknown
  entries: (value: T) => readonly KnowledgeEntry[]
  fromEntries: (entries: unknown[]) => unknown
  onRefresh: () => Promise<void>
  onReset: () => void
}

/** 两个知识工作区共用存储切换；本机原件从不被服务端快照覆盖。 */
export function createPersonalKnowledgeStorage<T>(options: StorageOptions<T>) {
  const modeKey = `${options.key}:storage-mode`
  const listeners = new Set<() => void>()
  const entryOrigins = new WeakMap<object, string>()
  let status: PersonalKnowledgeStorageStatus = { mode: readMode(), busy: false, error: '' }
  let revision = ''
  let pending = 0
  let serial = Promise.resolve()
  let subscription = 0
  let unsubscribeServer: (() => void) | undefined
  let readSequence = 0
  let observed: ReturnType<typeof context> | undefined

  function readMode(): PersonalKnowledgeMode {
    try { return window.localStorage.getItem(modeKey) === 'server' ? 'server' : 'local' } catch { return 'local' }
  }
  function updateStatus(patch: Partial<PersonalKnowledgeStorageStatus>) {
    const next = { ...status, ...patch }
    if (next.mode === status.mode && next.busy === status.busy && next.error === status.error) return
    status = next
    listeners.forEach((listener) => listener())
  }
  function identity(mode = readMode()) { return mode === 'local' ? 'local' : `server|${offlineQueueScope()}|${revision}` }
  function track(value: T, origin: string) {
    options.entries(value).forEach((entry) => entryOrigins.set(entry, origin))
    return value
  }
  function context(usesServer = readMode() === 'server') { return { mode: readMode(), scope: usesServer ? offlineQueueScope() : '', usesServer } }
  function assertContext(expected: ReturnType<typeof context>) {
    if (readMode() !== expected.mode || (expected.usesServer && offlineQueueScope() !== expected.scope)) {
      throw new Error('保存位置或工作区已变化，未继续应用本次操作。请保留编辑内容，重新打开知识后再试。')
    }
  }
  function observeContext() {
    const next = context()
    const changed = (observed && (observed.mode !== next.mode || observed.scope !== next.scope)) || status.mode !== next.mode
    observed = next
    if (changed) {
      readSequence += 1
      revision = ''
      updateStatus({ mode: next.mode, error: '' })
      options.onReset()
      connectServer()
    }
    return Boolean(changed)
  }
  async function report<R>(action: () => Promise<R>): Promise<R> {
    pending += 1
    updateStatus({ busy: true, error: '' })
    try { return await action() }
    catch (cause) {
      updateStatus({ error: cause instanceof Error ? cause.message : '个人知识同步失败，请保留编辑内容后重试。' })
      throw cause
    } finally { pending -= 1; updateStatus({ busy: pending > 0 }) }
  }
  function enqueue<R>(action: () => Promise<R>): Promise<R> {
    const result = serial.then(() => report(action))
    serial = result.then(() => undefined, () => undefined)
    return result
  }
  function validated(response: PersonalKnowledgeResponse) {
    if (response?.kind !== options.kind || typeof response.revision !== 'string' || response.revision.length > 100
      || !Array.isArray(response.entries) || (!response.revision && response.entries.length)) {
      throw new Error('服务端知识响应无效，未替换已有内容。')
    }
    return options.read(options.fromEntries(response.entries))
  }
  async function loadServer(scope: string) {
    const response = await loadPersonalKnowledge(options.kind, { offlineQueueScope: scope, maxAttempts: 1 })
    return { response, value: validated(response) }
  }
  async function saveServer(scope: string, expectedRevision: string, value: T) {
    const response = await savePersonalKnowledge(options.kind, expectedRevision, [...options.entries(value)], { offlineQueueScope: scope, maxAttempts: 1 })
    if (!response?.revision) throw new Error('服务端未确认知识保存版本，请刷新核对后重试。')
    return { response, value: validated(response) }
  }
  async function read(): Promise<T> {
    observeContext()
    const expected = context()
    const sequence = ++readSequence
    return report(async () => {
      if (expected.mode === 'local') {
        const value = await readLocalKnowledge(options.key, options.read)
        assertContext(expected)
        return track(value, 'local')
      }
      const loaded = await loadServer(expected.scope)
      assertContext(expected)
      if (sequence === readSequence) revision = loaded.response.revision
      return track(loaded.value, `server|${expected.scope}|${loaded.response.revision}`)
    })
  }
  function update(transform: (current: T) => T): Promise<T> {
    const expected = context()
    return enqueue(async () => {
      assertContext(expected)
      if (expected.mode === 'local') {
        const next = await updateLocalKnowledge(options.key, options.read, (current) => {
          assertContext(expected)
          return transform(current)
        }, options.serialize)
        assertContext(expected)
        return track(next, 'local')
      }
      const loaded = await loadServer(expected.scope)
      assertContext(expected)
      revision = loaded.response.revision
      const next = transform(loaded.value)
      // 保存前再次验证，超限或格式损坏时不发送写请求。
      options.read(options.serialize(next))
      const saved = await saveServer(expected.scope, revision, next)
      assertContext(expected)
      readSequence += 1
      revision = saved.response.revision
      return track(saved.value, identity())
    })
  }
  function assertEntryOrigin(entry: object | undefined) {
    if (entry && ((readMode() === 'server' && entryOrigins.get(entry) !== identity()) || (readMode() === 'local' && entryOrigins.get(entry)?.startsWith('server|')))) {
      throw new Error('知识集合已更新或保存位置已切换，本次修改未保存。请保留编辑内容，重新打开最新条目后再试。')
    }
  }
  function captureWriteGuard() {
    const expected = context(true)
    return () => assertContext(expected)
  }
  async function refresh() { await options.onRefresh() }
  function autoRefresh() { void refresh().catch(() => undefined) }
  function changedModeOrScope() {
    observed = context()
    readSequence += 1
    revision = ''
    updateStatus({ mode: readMode(), error: '' })
    options.onReset()
    connectServer()
    autoRefresh()
  }
  function storageChanged(event: StorageEvent) {
    if (event.key === modeKey || event.key === null) changedModeOrScope()
  }
  function scopeChanged() { if (readMode() === 'server') changedModeOrScope() }
  function connectServer() {
    const generation = ++subscription
    unsubscribeServer?.()
    unsubscribeServer = undefined
    if (!listeners.size || readMode() !== 'server') return
    void import('../serverEvents').then(({ subscribeServerChanges }) => {
      if (generation !== subscription || !listeners.size || readMode() !== 'server') return
      unsubscribeServer = subscribeServerChanges(['personal-knowledge'], autoRefresh)
    }).catch(() => undefined)
  }
  function subscribeStatus(listener: () => void) {
    listeners.add(listener)
    if (listeners.size === 1 && typeof window !== 'undefined') {
      const changed = observeContext()
      if (changed) autoRefresh()
      window.addEventListener('storage', storageChanged)
      window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, scopeChanged)
      connectServer()
    }
    return () => {
      listeners.delete(listener)
      if (!listeners.size && typeof window !== 'undefined') {
        window.removeEventListener('storage', storageChanged)
        window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, scopeChanged)
        subscription += 1
        unsubscribeServer?.()
        unsubscribeServer = undefined
      }
    }
  }
  function setMode(mode: PersonalKnowledgeMode, settings: { mergeLocal?: boolean } = {}): Promise<void> {
    const expected = context(true)
    return enqueue(async () => {
      assertContext(expected)
      if (mode === expected.mode) return
      if (mode === 'server') {
        const local = settings.mergeLocal === false ? null : await readLocalKnowledge(options.key, options.read)
        const loaded = await loadServer(expected.scope)
        assertContext(expected)
        const merged = new Map(options.entries(loaded.value).map((entry) => [entry.id, entry]))
        for (const entry of local === null ? [] : options.entries(local)) {
          const current = merged.get(entry.id)
          if (current && JSON.stringify(current) !== JSON.stringify(entry)) {
            throw new Error('本机与服务端存在同一条知识的不同版本，未合并、未切换保存位置。请先分别导出并处理冲突。')
          }
          if (!current) merged.set(entry.id, entry)
        }
        const value = options.read(options.fromEntries([...merged.values()]))
        // 没有新增内容时只读取，允许只读会话查看已同步知识。
        if (merged.size !== options.entries(loaded.value).length) await saveServer(expected.scope, loaded.response.revision, value)
        assertContext(expected)
      }
      // 切回本机只读取原本机集合；不会用云端内容覆盖它，也不会删除服务端数据。
      if (mode === 'local') await readLocalKnowledge(options.key, options.read)
      assertContext(expected)
      window.localStorage.setItem(modeKey, mode)
      observed = context()
      readSequence += 1
      revision = ''
      updateStatus({ mode, error: '' })
      options.onReset()
      connectServer()
      await refresh()
    })
  }
  function isCurrentSnapshot(value: T) {
    return options.entries(value).every((entry) => readMode() === 'local'
      ? !entryOrigins.get(entry)?.startsWith('server|')
      : entryOrigins.get(entry) === identity())
  }
  return { read, update, assertEntryOrigin, isCurrentSnapshot, observeContext, captureWriteGuard, getStatus: () => status, subscribeStatus, setMode, refresh }
}