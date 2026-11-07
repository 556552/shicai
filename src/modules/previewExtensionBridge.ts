import type { ResultMarkStore } from './resultFullscreenMarking'

export const PREVIEW_EXTENSION_CHANNEL = 'shicai.preview-control.v1'
export type PreviewExtensionAction = 'status' | 'connect' | 'next' | 'undo' | 'pause' | 'resume' | 'disconnect'
export type PreviewExtensionState = { previewId: string; connected: boolean; paused: boolean; markedCount: number; totalCount: number }
type Envelope = { channel: typeof PREVIEW_EXTENSION_CHANNEL; source: 'page'; bridgeId: string; previewId: string; state: PreviewExtensionState }
export type PreviewExtensionMessage = Envelope & ({ kind: 'response'; requestId: string; ok: boolean; error?: string } | { kind: 'state' | 'closed' })
type Receipt = { action: string; previewId?: string; expiresAt: number; ok: boolean; error?: string }

const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
const actions = new Set<PreviewExtensionAction>(['status', 'connect', 'next', 'undo', 'pause', 'resume', 'disconnect'])
// 非安全上下文仍可正常打开本地预览；ID 只标识当前实例，不作为访问凭据。
const createPreviewId = () => typeof crypto.randomUUID === 'function' ? crypto.randomUUID()
  : Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, '0')).join('')

/** 仅控制这一轮预览的临时标记；不建立服务器连接，不保存或传输结果正文。 */
export function createPreviewExtensionBridge({ store, count, previewId = createPreviewId(), now = Date.now }: {
  store: ResultMarkStore; count: number; previewId?: string; now?: () => number
}) {
  let state: PreviewExtensionState = { previewId, connected: false, paused: true, markedCount: store.getSnapshot().markedCount, totalCount: count }
  const listeners = new Set<() => void>()
  const receipts = new Map<string, Receipt>()
  let connectedBridge = ''
  let mounted = false
  let publish: ((message: PreviewExtensionMessage) => void) | undefined
  const update = (patch: Partial<PreviewExtensionState>, kind: 'state' | 'closed' = 'state', bridgeId = connectedBridge) => {
    state = { ...state, ...patch }
    listeners.forEach((notify) => notify())
    if (bridgeId) publish?.({ channel: PREVIEW_EXTENSION_CHANNEL, source: 'page', kind, bridgeId, previewId, state })
  }
  const disconnect = () => {
    const bridgeId = connectedBridge
    connectedBridge = ''
    update({ connected: false, paused: true }, 'closed', bridgeId)
  }
  const setPaused = (paused: boolean) => { if (mounted && connectedBridge) update({ paused }) }
  return {
    getSnapshot: () => state,
    subscribe: (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify) } },
    mount(post: (message: PreviewExtensionMessage) => void) {
      mounted = true
      publish = post
      update({ markedCount: store.getSnapshot().markedCount })
      const unsubscribe = store.subscribeChanges(() => update({ markedCount: store.getSnapshot().markedCount }))
      return () => {
        mounted = false
        unsubscribe()
        disconnect()
        publish = undefined
        receipts.clear()
      }
    },
    request(value: unknown): PreviewExtensionMessage | null {
      if (!mounted || !value || typeof value !== 'object' || Array.isArray(value)) return null
      const request = value as Record<string, unknown>
      if (request.channel !== PREVIEW_EXTENSION_CHANNEL || request.source !== 'extension' || request.kind !== 'request'
        || !validId(request.requestId) || !validId(request.bridgeId)) return null
      const respond = (ok: boolean, error?: string): PreviewExtensionMessage => ({
        channel: PREVIEW_EXTENSION_CHANNEL, source: 'page', kind: 'response', requestId: request.requestId as string,
        bridgeId: request.bridgeId as string, previewId, ok, ...(error ? { error } : {}), state,
      })
      const timestamp = now()
      if (!Number.isSafeInteger(request.expiresAt) || (request.expiresAt as number) <= timestamp || (request.expiresAt as number) > timestamp + 3000) return respond(false, 'expired')
      if (typeof request.action !== 'string' || !actions.has(request.action as PreviewExtensionAction)
        || (request.previewId !== undefined && !validId(request.previewId))) return respond(false, 'invalid_request')
      const action = request.action as PreviewExtensionAction
      if (action !== 'status' && request.previewId !== previewId) return respond(false, 'preview_mismatch')
      for (const [key, receipt] of receipts) if (receipt.expiresAt <= timestamp) receipts.delete(key)
      const key = `${request.bridgeId}:${request.requestId}`
      const previous = receipts.get(key)
      if (previous) return previous.action !== action || previous.previewId !== request.previewId || previous.expiresAt !== request.expiresAt
        ? respond(false, 'request_conflict') : respond(previous.ok, previous.error)
      // 只保留尚未过期的请求，不淘汰有效回执；过量输入不能绕过去重再执行。
      if (receipts.size >= 1024) return respond(false, 'busy')
      let error: string | undefined
      if (action === 'connect') {
        if (connectedBridge && connectedBridge !== request.bridgeId) error = 'already_connected'
        else if (!connectedBridge) { connectedBridge = request.bridgeId; update({ connected: true, paused: true }) }
      } else if (action !== 'status') {
        if (!connectedBridge || connectedBridge !== request.bridgeId) error = 'not_connected'
        else if (action === 'disconnect') disconnect()
        else if (action === 'pause' || action === 'resume') setPaused(action === 'pause')
        else if (state.paused) error = 'paused'
        else if (action === 'next' ? !store.markNext(count) : !store.undoLast()) error = action === 'next' ? 'complete' : 'nothing_to_undo'
      }
      const receipt: Receipt = { action, previewId: request.previewId, expiresAt: request.expiresAt as number, ok: !error, ...(error ? { error } : {}) }
      receipts.set(key, receipt)
      return respond(receipt.ok, receipt.error)
    },
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    disconnect,
  }
}

/** 只接收当前窗口、当前站点的消息；卸载后旧标签页指令没有执行入口。 */
export function attachPreviewExtensionBridge(bridge: ReturnType<typeof createPreviewExtensionBridge>, target: Window = window) {
  const origin = target.location.origin
  const post = (message: PreviewExtensionMessage) => target.postMessage(message, origin)
  const release = bridge.mount(post)
  const onMessage = (event: MessageEvent<unknown>) => {
    if (event.source !== target || event.origin !== origin) return
    const response = bridge.request(event.data)
    if (response) post(response)
  }
  // 进入 BFCache 时组件可能不卸载；返回后保留标记，但必须重新显式绑定。
  const onPageHide = () => bridge.disconnect()
  target.addEventListener('message', onMessage)
  target.addEventListener('pagehide', onPageHide)
  return () => { target.removeEventListener('message', onMessage); target.removeEventListener('pagehide', onPageHide); release() }
}