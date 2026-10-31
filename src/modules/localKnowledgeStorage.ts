const DATABASE_NAME = 'random-token-studio-local-knowledge-v1'
const COLLECTION_STORE = 'collections'

/** IndexedDB 是唯一写入源；第一次访问时在同一事务中接收既有 localStorage 内容。 */
export async function updateLocalKnowledge<T>(
  key: string,
  read: (value: unknown) => T,
  update: (current: T) => T,
  serialize: (value: T) => unknown,
): Promise<T> {
  const next = await transactLocalKnowledge(key, (value) => {
    const result = update(read(value))
    return { result, stored: serialize(result) }
  }, true)
  // 这里只广播一个短版本号；正文不再双写到 localStorage，避免跨进程缓存覆盖最新内容。
  try { window.localStorage.setItem(`${key}:revision`, globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`) } catch { /* 存储事件不可用时，其他页面在回到前台时重新读取。 */ }
  return next
}

export function readLocalKnowledge<T>(key: string, read: (value: unknown) => T): Promise<T> {
  return transactLocalKnowledge(key, (stored) => ({ result: read(stored), stored }))
}

/** 容错展示可以恢复有效条目；持久化和导出必须拒绝会截断、丢弃或重建身份的内容。 */
export function assertLocalKnowledgeCollection(
  stored: unknown,
  field: string,
  entries: readonly { id: string }[],
  allowLegacyArray = false,
  message = '原有本机知识格式损坏、超限或版本不兼容，未覆盖已有内容。请先保留原始存储副本后修复数据。',
) {
  if (stored == null) return
  const state = stored as Record<string, unknown>
  const source = allowLegacyArray && Array.isArray(stored) ? stored : state[field]
  const invalid = () => new Error(message)
  if (typeof stored !== 'object' || (!Array.isArray(stored) && state.version !== undefined && state.version !== 1)
    || !Array.isArray(source) || source.length !== entries.length) throw invalid()
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  for (const value of source) {
    if (!value || typeof value !== 'object') throw invalid()
    const candidate = value as Record<string, unknown>
    const normalized = byId.get(typeof candidate.id === 'string' ? candidate.id.trim() : '')
    // 比较正文和身份字段；集合排序与可选选中项不影响完整性。
    if (!normalized || Object.entries(normalized).some(([key, next]) => !preservesKnowledgeValue(candidate[key], next, key))) throw invalid()
  }
}

function preservesKnowledgeValue(previous: unknown, next: unknown, key: string) {
  // 保留旧版的补默认值、去首尾空白和列表去重兼容；不允许截断正文或丢掉非空值。
  if (previous == null) return true
  if (typeof previous === 'string' && typeof next === 'string') {
    const value = previous.trim()
    return !value || value === next || ((key === 'createdAt' || key === 'updatedAt') && new Date(value).getTime() === new Date(next).getTime())
  }
  if (Array.isArray(previous) && Array.isArray(next) && previous.every((item) => typeof item === 'string')) {
    const values = [...new Set(previous.map((item) => item.trim()).filter(Boolean))]
    return !values.length || JSON.stringify(values) === JSON.stringify(next)
  }
  return JSON.stringify(previous) === JSON.stringify(next)
}

export function assertKnowledgeEntryUnchanged(current: unknown, expected: unknown) {
  if (JSON.stringify(current) !== JSON.stringify(expected)) {
    throw new Error('这条知识已在其他页面修改或删除，本次修改未保存。请保留编辑内容，重新打开最新条目后再试。')
  }
}

function transactLocalKnowledge<T>(key: string, transform: (stored: unknown) => { result: T; stored: unknown }, write = false): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
      reject(new Error('当前浏览器无法安全保存本机知识，请开启本地存储后重试；编辑内容仍保留。'))
      return
    }
    const request = indexedDB.open(DATABASE_NAME, 1)
    let settled = false
    request.onupgradeneeded = () => { request.result.createObjectStore(COLLECTION_STORE) }
    request.onerror = () => reject(new Error('无法打开本机知识存储，本次修改未保存。', { cause: request.error }))
    request.onblocked = () => { settled = true; reject(new Error('本机知识存储被旧页面占用，请关闭旧页面后重试。')) }
    request.onsuccess = () => {
      const db = request.result
      if (settled) { db.close(); return }
      let result: T
      let failure: Error | undefined
      const transaction = db.transaction(COLLECTION_STORE, 'readwrite')
      transaction.oncomplete = () => { db.close(); resolve(result) }
      transaction.onabort = transaction.onerror = () => {
        db.close()
        reject(failure ?? new Error('本机存储不可用或空间不足，本次修改未保存。请保留编辑内容，释放空间后重试。', { cause: transaction.error }))
      }
      const store = transaction.objectStore(COLLECTION_STORE)
      const saved = store.get(key)
      saved.onsuccess = () => {
        try {
          // 所有读改写都在同库 readwrite 事务内；不能把本机缓存当成跨标签页权威快照。
          let stored: unknown = saved.result
          if (stored === undefined) {
            try { stored = JSON.parse(window.localStorage.getItem(key) ?? 'null') }
            catch (cause) { throw new Error('无法读取原有本机知识，未覆盖已有内容。请检查存储权限后重试。', { cause }) }
          }
          const next = transform(stored)
          result = next.result
          if (write || saved.result === undefined) store.put(next.stored, key)
        } catch (cause) {
          failure = cause instanceof DOMException
            ? new Error('本机存储不可用或空间不足，本次修改未保存。请保留编辑内容，释放空间后重试。', { cause })
            : cause instanceof Error ? cause : new Error('本机知识保存失败。', { cause })
          transaction.abort()
        }
      }
    }
  })
}

/** 导入与导出共用字节预算，避免中文等多字节正文生成无法恢复的备份。 */
export function serializeLocalKnowledgeBackup(value: unknown, maxBytes: number) {
  const content = JSON.stringify(value)
  if (typeof content !== 'string') throw new Error('本机知识内容无法导出。')
  if (new TextEncoder().encode(content).byteLength > maxBytes) {
    throw new Error(`知识备份超过 ${Math.floor(maxBytes / 1024 / 1024)} MiB 的导入导出上限，未生成文件；现有知识已保留。`)
  }
  return content
}

export function localKnowledgeBackup(kind: string, entries: readonly unknown[]) {
  return { format: 'shicai-local-knowledge', version: 1, kind, entries }
}

export function localKnowledgeBackupEntries(value: unknown, kind: string): unknown[] {
  if (!value || typeof value !== 'object') throw new Error('请选择本功能导出的知识 JSON 文件。')
  const backup = value as Record<string, unknown>
  if (backup.format !== 'shicai-local-knowledge' || backup.version !== 1 || backup.kind !== kind || !Array.isArray(backup.entries)) {
    throw new Error('知识文件类型或版本不匹配，未导入任何内容。')
  }
  return backup.entries
}