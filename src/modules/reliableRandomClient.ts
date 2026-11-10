export type ReliableCandidate = { id: string; value: string; weight?: number; uniqueKey?: string; item?: Record<string, unknown> }
export type ReliableInput = {
  name: string
  candidates: ReliableCandidate[]
  count: number
  allowRepeat: boolean
  keyMode: 'id' | 'uniqueKey'
  maxWinsPerKey: number
  capacities?: Record<string, number>
  guarantee: { enabled: boolean; afterMisses: number; targetKeys: string[] }
}
export type ReliableSessionSummary = { id: number; name: string; round: number; closed: boolean }
export type ReliableSession = ReliableSessionSummary & { config: Omit<ReliableInput, 'name'> }
export type ReliableDrawSummary = { id: number; sessionId: number; round: number; guaranteed: boolean; createdAt: string; snapshotHash: string }
export type ReliableDraw = ReliableDrawSummary & { values: string[]; itemIds: string[]; selections: ReliableCandidate[] }
export type ReliablePage<T> = { items: T[]; hasMore: boolean }

export type ReliablePageQuery = { limit?: number; beforeId?: number }

/** 普通名单使用稳定行号；JSON 允许指定权重、容量身份及业务字段。 */
export function parseReliableCandidates(text: string, format: 'lines' | 'json'): ReliableCandidate[] {
  if (!text.trim()) throw new Error('请先填写候选名单')
  if (format === 'json') {
    const value: unknown = JSON.parse(text)
    if (!Array.isArray(value) || !value.length) throw new Error('候选 JSON 必须是非空数组')
    return value.map((entry: unknown, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`第 ${index + 1} 个候选格式不正确`)
      const candidate = entry as Record<string, unknown>
      if (typeof candidate.value !== 'string' || !candidate.value.trim()) throw new Error(`第 ${index + 1} 个候选缺少内容`)
      if (candidate.id !== undefined && typeof candidate.id !== 'string' && typeof candidate.id !== 'number') throw new Error(`第 ${index + 1} 个候选编号不正确`)
      const id = candidate.id === undefined ? String(index + 1) : String(candidate.id)
      if (!id.trim()) throw new Error(`第 ${index + 1} 个候选编号不正确`)
      if (candidate.weight !== undefined && (typeof candidate.weight !== 'number' || !Number.isFinite(candidate.weight) || candidate.weight < 0)) throw new Error(`第 ${index + 1} 个候选权重不正确`)
      if (candidate.uniqueKey !== undefined && (typeof candidate.uniqueKey !== 'string' || !candidate.uniqueKey)) throw new Error(`第 ${index + 1} 个候选唯一键不正确`)
      if (candidate.item !== undefined && (!candidate.item || typeof candidate.item !== 'object' || Array.isArray(candidate.item))) throw new Error(`第 ${index + 1} 个候选附加数据必须是对象`)
      return { id, value: candidate.value, weight: candidate.weight,
        uniqueKey: candidate.uniqueKey ?? id, item: candidate.item as Record<string, unknown> | undefined }
    })
  }
  return text.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean)
    .map((value, index) => ({ id: String(index + 1), uniqueKey: String(index + 1), value, weight: 1 }))
}

/** 简单身份可逗号分隔；包含空格或逗号的业务身份使用 JSON 数组。 */
export function parseReliableTargetKeys(text: string): string[] {
  if (!text.trim().startsWith('[')) return text.split(/[\s,，]+/).filter(Boolean)
  const value: unknown = JSON.parse(text)
  if (!Array.isArray(value) || value.some(key => typeof key !== 'string' || !key.trim())) throw new Error('必中目标 JSON 必须是非空身份组成的数组')
  return value as string[]
}

export function parseReliableCapacities(text: string): Record<string, number> | undefined {
  if (!text.trim()) return undefined
  const value: unknown = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('单项容量必须是 JSON 对象')
  if (Object.values(value).some(capacity => !Number.isSafeInteger(capacity) || (capacity as number) < 0)) throw new Error('单项容量必须是非负整数')
  return value as Record<string, number>
}

const REQUEST_STORAGE_KEY = 'random-token-studio-reliable-pending-v1'
type PendingCreate = { requestId: string; input: ReliableInput }
type PendingRequests = { create?: PendingCreate; draws: Record<string, string> }
type RequestStorage = Pick<Storage, 'getItem' | 'setItem'>

/** 请求发出前保存身份；错误响应或面板重开不会悄悄生成第二次抽取。 */
export function createReliableRequestStore(storage: RequestStorage, nextId: () => string = reliableRequestId) {
  let pending: PendingRequests = { draws: {} }
  try {
    const saved = storage.getItem(REQUEST_STORAGE_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as PendingRequests
      if (!parsed || typeof parsed !== 'object' || !parsed.draws || typeof parsed.draws !== 'object' || Array.isArray(parsed.draws)
        || Object.entries(parsed.draws).some(([id, requestId]) => !/^[1-9][0-9]*$/.test(id) || typeof requestId !== 'string' || !requestId)
        || (parsed.create && (typeof parsed.create.requestId !== 'string' || !parsed.create.input))) throw new Error('请求记录格式不正确')
      pending = parsed
    }
  } catch { throw new Error('无法读取上次请求，请恢复浏览器存储后重试') }
  function save(next: PendingRequests) {
    try { storage.setItem(REQUEST_STORAGE_KEY, JSON.stringify(next)) } catch { throw new Error('无法保存本次请求，请减少候选内容或恢复浏览器存储后重试') }
    pending = next
  }
  return {
    pendingCreate: () => pending.create,
    create(input: ReliableInput) {
      if (pending.create) {
        if (JSON.stringify(pending.create.input) !== JSON.stringify(input)) throw new Error('上次创建尚未确认，请先重试同一次创建')
        return pending.create
      }
      const request = { requestId: nextId(), input }
      save({ ...pending, create: request })
      return request
    },
    completeCreate(requestId: string) {
      if (pending.create?.requestId === requestId) save({ draws: pending.draws })
    },
    pendingDraw: (sessionId: number) => pending.draws[sessionId],
    draw(sessionId: number) {
      if (pending.draws[sessionId]) return pending.draws[sessionId]
      const requestId = nextId()
      save({ ...pending, draws: { ...pending.draws, [sessionId]: requestId } })
      return requestId
    },
    // 面板卸载后的迟到响应只能确认自身请求，不能清除新面板发出的下一轮。
    completeDraw(sessionId: number, requestId: string) {
      if (pending.draws[sessionId] !== requestId) return
      const draws = { ...pending.draws }
      delete draws[sessionId]
      save({ ...pending, draws })
    },
  }
}

/** LAN 的 HTTP 页面可能没有 randomUUID，getRandomValues 仍可提供请求唯一身份。 */
export function reliableRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  if (!globalThis.crypto?.getRandomValues) throw new Error('浏览器无法生成请求标识，请使用 HTTPS 或本地安全环境')
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

let browserRequests: ReturnType<typeof createReliableRequestStore> | undefined
export function reliableRequestStore() {
  return browserRequests ??= createReliableRequestStore(globalThis.sessionStorage)
}