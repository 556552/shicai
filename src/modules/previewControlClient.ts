import { libraryFileRequestContext } from '../backend'
import type { ResultMarkStore } from './resultFullscreenMarking'

export type PreviewControlStatus = { paused: boolean; markedCount: number; totalCount: number }
export type PreviewControlPairing = { protocolVersion: 1; serverURL: string; sessionId: string; pairingCode: string; expiresAt: number }
export type PreviewControlSession = PreviewControlPairing & { ownerToken: string; pairingExpiresAt: number }
export type PreviewControlCommand = { commandId: string; action: 'next' | 'undo' | 'pause' | 'resume'; issuedAt: number; expiresAt: number }
export type PreviewControlEvent = { event: string; data: unknown }
export type PreviewControlState = PreviewControlStatus & {
  phase: 'idle' | 'connecting' | 'waiting' | 'connected' | 'disconnected'
  paired: boolean
  pairing: PreviewControlPairing | null
  error: string
}
export type PreviewControlTransport = {
  create(this: void, previewId: string, count: number, signal: AbortSignal): Promise<PreviewControlSession>
  events(this: void, session: PreviewControlSession, signal: AbortSignal, onEvent: (event: PreviewControlEvent) => void): Promise<void>
  send(this: void, session: PreviewControlSession, action: 'ack' | 'update' | 'close', body: Record<string, unknown>, signal?: AbortSignal): Promise<void>
}

const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
const message = (error: unknown) => error instanceof Error ? error.message : '键盘助手连接失败，请重新配对'

/** 只消费当前连接，不保留事件游标，也不重试动作，避免断线后补执行按键。 */
export function createPreviewControlController({ store, count, previewId, transport = createPreviewControlTransport(), now = Date.now }: {
  store: ResultMarkStore; count: number; previewId: string; transport?: PreviewControlTransport; now?: () => number
}) {
  let state: PreviewControlState = { phase: 'idle', paused: true, markedCount: store.getSnapshot().markedCount, totalCount: count, paired: false, pairing: null, error: '' }
  const listeners = new Set<() => void>()
  let unsubscribeStore: (() => void) | undefined
  let run: { abort: AbortController; session?: PreviewControlSession; offset: number; writes: Promise<void>; updatePending: boolean; readyTimer?: ReturnType<typeof setTimeout>; receipts: Map<string, { ok: boolean; error?: string }> } | undefined
  let handlingCommand = false
  const emit = (patch: Partial<PreviewControlState>) => { state = { ...state, ...patch }; listeners.forEach((notify) => notify()) }
  const status = (): PreviewControlStatus => ({ paused: state.paused, markedCount: store.getSnapshot().markedCount, totalCount: count })
  const terminate = (error = '') => {
    const previous = run
    run = undefined
    // 先发出关闭，再取消旧流；跨身份的关闭会由传输层身份租约拒绝。
    if (previous?.session) void transport.send(previous.session, 'close', {}).catch(() => undefined)
    clearTimeout(previous?.readyTimer)
    previous?.abort.abort()
    emit({ phase: error ? 'disconnected' : 'idle', paused: true, paired: false, pairing: null, error })
  }
  const write = (action: 'ack' | 'update', body: Record<string, unknown> = {}) => {
    const current = run
    if (!current?.session) return
    const session = current.session
    if (action === 'update' && current.updatePending) return
    if (action === 'update') current.updatePending = true
    // ACK 与本地点按同步共用顺序队列；发送时取最新状态，避免旧进度覆盖新进度。
    current.writes = current.writes.then(async () => {
      if (action === 'update') current.updatePending = false
      if (run === current) await transport.send(session, action, { ...body, status: status() }, current.abort.signal)
    }).catch((error: unknown) => { if (run === current) terminate(message(error)) })
  }
  const onStoreChange = () => {
    emit({ markedCount: store.getSnapshot().markedCount })
    if (!handlingCommand && (state.phase === 'waiting' || state.phase === 'connected')) write('update')
  }
  const onCommand = (value: unknown) => {
    const current = run
    if (!current?.session) return
    const command = record(value)
    if (typeof command.commandId !== 'string' || !command.commandId || command.commandId.length > 128) return
    let receipt = current.receipts.get(command.commandId)
    if (!receipt) {
      const timestamp = now() + current.offset
      let error: string | undefined
      if (!Number.isSafeInteger(command.issuedAt) || !Number.isSafeInteger(command.expiresAt) || (command.expiresAt as number) <= timestamp || (command.issuedAt as number) > timestamp + 1000) error = 'expired'
      else if (command.action === 'pause' || command.action === 'resume') emit({ paused: command.action === 'pause', error: '' })
      else if (command.action !== 'next' && command.action !== 'undo') error = 'invalid_action'
      else if (state.paused) error = 'paused'
      else {
        handlingCommand = true
        try {
          if (command.action === 'next' ? !store.markNext(count) : !store.undoLast()) error = command.action === 'next' ? 'complete' : 'nothing_to_undo'
        } finally { handlingCommand = false }
      }
      receipt = { ok: !error, ...(error ? { error } : {}) }
      // 服务端也有幂等保护；客户端保留有界回执防御重复帧。
      if (current.receipts.size === 256) current.receipts.delete(current.receipts.keys().next().value!)
      current.receipts.set(command.commandId, receipt)
    }
    write('ack', { commandId: command.commandId, ...receipt })
  }
  const start = async () => {
    terminate()
    const current = { abort: new AbortController(), offset: 0, writes: Promise.resolve(), updatePending: false, readyTimer: undefined as ReturnType<typeof setTimeout> | undefined, receipts: new Map<string, { ok: boolean; error?: string }>(), session: undefined as PreviewControlSession | undefined }
    run = current
    emit({ phase: 'connecting' })
    try {
      current.session = await transport.create(previewId, count, current.abort.signal)
      if (run !== current) { void transport.send(current.session, 'close', {}).catch(() => undefined); return }
      const { protocolVersion, serverURL, sessionId, pairingCode, pairingExpiresAt } = current.session
      const pairing: PreviewControlPairing = { protocolVersion, serverURL, sessionId, pairingCode, expiresAt: pairingExpiresAt }
      current.readyTimer = setTimeout(() => { if (run === current) terminate('键盘助手连接超时，请重新配对') }, 10_000)
      // 接收流 ready 后才展示配对码，否则助手可能在接收端尚未就绪时配对失败。
      void transport.events(current.session, current.abort.signal, ({ event, data }) => {
        if (run !== current) return
        if (event === 'command') { onCommand(data); return }
        if (event !== 'ready' && event !== 'status') return
        const remote = record(data)
        if (typeof remote.serverTime === 'number') current.offset = remote.serverTime - now()
        if (remote.code === 'COMMAND_TIMEOUT') emit({ paused: true, error: '指令确认超时，已暂停；请在助手中重新启用' })
        emit({ phase: remote.paired === true ? 'connected' : 'waiting', paired: remote.paired === true, pairing })
        if (event === 'ready') { clearTimeout(current.readyTimer); write('update') }
      }).then(() => { if (run === current) terminate('键盘助手连接已断开，请重新配对') }, (error: unknown) => { if (run === current) terminate(message(error)) })
    } catch (error) { if (run === current) terminate(message(error)) }
  }
  const setPaused = (paused: boolean) => {
    if (state.phase !== 'connected' && state.phase !== 'waiting') return
    emit({ paused, error: '' })
    write('update')
  }
  return {
    getSnapshot: () => state,
    subscribe: (notify: () => void) => {
      listeners.add(notify)
      unsubscribeStore ??= store.subscribeChanges(onStoreChange)
      if (state.markedCount !== store.getSnapshot().markedCount) onStoreChange()
      return () => {
        listeners.delete(notify)
        if (!listeners.size) { unsubscribeStore?.(); unsubscribeStore = undefined }
      }
    },
    start,
    stop: () => terminate(),
    pause: () => setPaused(true),
    resume: () => setPaused(false),
  }
}

/** 专用小消息解析器：逐行限制长度，不导入全局数据刷新和重放逻辑。 */
export function createPreviewControlParser(onEvent: (event: PreviewControlEvent) => void) {
  let line = '', name = '', data = ''
  const process = (raw: string) => {
    const value = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (!value) {
      if (data) onEvent({ event: name || 'message', data: JSON.parse(data) as unknown })
      name = ''; data = ''
    } else if (value.startsWith('event:')) name = value.slice(6).trim()
    else if (value.startsWith('data:')) {
      data += `${data ? '\n' : ''}${value.slice(5).replace(/^ /, '')}`
      if (data.length > 16_384) throw new Error('键盘助手消息超过限制')
    }
  }
  return {
    feed(chunk: string) {
      let offset = 0
      while (offset < chunk.length) {
        const end = chunk.indexOf('\n', offset)
        const part = chunk.slice(offset, end < 0 ? chunk.length : end)
        if (line.length + part.length > 16_384) throw new Error('键盘助手消息超过限制')
        line += part
        if (end < 0) return
        process(line); line = ''; offset = end + 1
      }
    },
  }
}

export function createPreviewControlTransport(): PreviewControlTransport {
  type Context = Awaited<ReturnType<typeof libraryFileRequestContext>>
  const contexts = new WeakMap<PreviewControlSession, Context>()
  const request = async (context: Context, action: string, body: Record<string, unknown>, signal?: AbortSignal, stream = false) => {
    context.assertActive()
    signal?.throwIfAborted()
    const response = await fetch(`${context.apiBase.replace(/\/$/, '')}/api/preview-control/${action}`, {
      method: 'POST', headers: { ...context.headers, 'Content-Type': 'application/json' }, credentials: 'include', redirect: 'error', cache: 'no-store',
      body: JSON.stringify(body), signal: stream ? signal : AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(10_000)]),
    })
    try {
      context.assertActive(); signal?.throwIfAborted()
      if (!response.ok) {
        if (action === 'create' && response.status === 401) context.rejectAccess()
        throw new Error(response.status === 404 && action === 'create' ? '当前服务器尚未启用键盘助手，请更新服务端'
          : response.status === 404 || response.status === 410 ? '键盘助手会话已结束，请重新配对' : `键盘助手请求失败（${response.status}）`)
      }
      return response
    } catch (error) { void response.body?.cancel().catch(() => undefined); throw error }
  }
  const contextFor = (session: PreviewControlSession) => {
    const context = contexts.get(session)
    if (!context) throw new Error('键盘助手会话已失效')
    return context
  }
  return {
    async create(previewId, count, signal) {
      // 身份租约独立于当前流的 AbortSignal，关闭时仍可撤销当前身份的会话。
      const context = await libraryFileRequestContext()
      const response = await request(context, 'create', { previewId, count }, signal)
      const result = record(await response.json())
      context.assertActive(); signal.throwIfAborted()
      if (result.protocolVersion !== 1 || typeof result.sessionId !== 'string' || typeof result.ownerToken !== 'string' || typeof result.pairingCode !== 'string' || !Number.isSafeInteger(result.expiresAt) || !Number.isSafeInteger(result.pairingExpiresAt)) throw new Error('键盘助手会话响应无效')
      const session: PreviewControlSession = {
        protocolVersion: 1, sessionId: result.sessionId, ownerToken: result.ownerToken, pairingCode: result.pairingCode,
        expiresAt: result.expiresAt as number, pairingExpiresAt: result.pairingExpiresAt as number,
        serverURL: new URL(context.apiBase || '/', window.location.href).href.replace(/\/$/, ''),
      }
      contexts.set(session, context)
      return session
    },
    async events(session, signal, onEvent) {
      const context = contextFor(session)
      const response = await request(context, 'events', { sessionId: session.sessionId, ownerToken: session.ownerToken }, signal, true)
      if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
        void response.body?.cancel().catch(() => undefined)
        throw new Error('服务器未返回有效的键盘助手连接')
      }
      const reader = response.body.getReader()
      const cancel = () => { void reader.cancel().catch(() => undefined) }
      signal.addEventListener('abort', cancel, { once: true })
      const parser = createPreviewControlParser((event) => { context.assertActive(); signal.throwIfAborted(); onEvent(event) })
      const decoder = new TextDecoder()
      try {
        while (!signal.aborted) {
          const chunk = await reader.read()
          context.assertActive(); signal.throwIfAborted()
          if (chunk.done) return
          parser.feed(decoder.decode(chunk.value, { stream: true }))
        }
      } finally { signal.removeEventListener('abort', cancel); await reader.cancel().catch(() => undefined); reader.releaseLock() }
    },
    async send(session, action, body, signal) {
      const context = contextFor(session)
      const response = await request(context, action, { ...body, sessionId: session.sessionId, ownerToken: session.ownerToken }, signal)
      // 回执内容不参与本地状态计算，释放响应体即可。
      await response.body?.cancel()
      context.assertActive(); signal?.throwIfAborted()
    },
  }
}