import { backendClientId, openServerEventStream } from './backend'
import { subscribeBackendInvalidations } from './backendInvalidations'
import { INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES } from './contracts/generatedCommands'
import type { ActionCounterState } from './modules/actionCounterTypes'

export type ServerResourceChange = {
  name: string
  version: number
  patch?: ServerResourcePatch
  scope?: {
    groupIds?: number[]
  }
}

export type ServerResourcePatch = {
  actionCounter?: ActionCounterState
  quoteClick?: {
    clickCount: number
    id: number
    lastClickedAt: string | null
  }
}

export type ServerInvalidation = {
  command: string
  eventId: number
  occurredAt: string
  reason: 'event' | 'snapshot' | 'restart'
  resources: ServerResourceChange[]
}

export type ParsedSseEvent = {
  data: string
  event: string
  id: string
  retry?: number
}

type ChangeListener = {
  resources: Set<string>
  callback: (event: ServerInvalidation) => void
}

export type InvalidationPayload = {
  type?: string
  eventId?: number
  occurredAt?: string
  command?: string
  sourceClientId?: string
  resources?: unknown
}

type SnapshotPayload = {
  heartbeatMs?: number
  type?: string
  instanceId?: string
  eventId?: number
  versions?: Record<string, number>
}

const CHANGE_EVENTS_ENABLED = !/^(0|false|no)$/i.test(String(import.meta.env.VITE_CHANGE_EVENTS_ENABLED ?? '1'))
const configuredFallbackPollMs = Number(import.meta.env.VITE_CHANGE_EVENTS_FALLBACK_POLL_MS)
export const CHANGE_EVENTS_FALLBACK_POLL_MS = Number.isFinite(configuredFallbackPollMs) && configuredFallbackPollMs > 0
  ? Math.max(60_000, Math.min(24 * 60 * 60_000, configuredFallbackPollMs))
  : 5 * 60_000
export const SSE_MAX_LINE_CHARS = 64 * 1024
export const SSE_MAX_EVENT_CHARS = 256 * 1024
export const SSE_STABLE_CONNECTION_MS = 30_000

const listeners = new Set<ChangeListener>()
const invalidationResponseCommands = new Set<string>(INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES)
const resourceVersions = new Map<string, number>()
let enabled = false
let streamGeneration = 0
let streamController: AbortController | null = null
let retryMs = 1000
let heartbeatMs = 20_000
let serverInstanceId = ''
let lastEventId = 0
let checkpointId = -1
let checkpointAt = 0

/** 首次、版本变化、断线和旧服务都照常刷新。即使版本稳定也定期校准，覆盖未发事件的外部写入。 */
export function createCheckpointFallback(refresh: () => void | Promise<unknown>, maxIntervalMs: number) {
  let previous = ''
  let refreshedAt = 0
  return () => {
    const now = Date.now()
    const confirmed = serverInstanceId && checkpointId === lastEventId && now >= checkpointAt && now - checkpointAt < heartbeatMs * 2
      ? `${serverInstanceId}:${lastEventId}` : ''
    if (confirmed && confirmed === previous && now >= refreshedAt && now - refreshedAt < maxIntervalMs) return
    previous = confirmed
    refreshedAt = now
    const result = refresh()
    const invalidate = () => { if (refreshedAt === now && previous === confirmed) previous = '' }
    if (result) void result.then((ok) => { if (ok === false) invalidate() }, invalidate)
  }
}

function validVersion(value: unknown) {
  const version = Math.floor(Number(value))
  return Number.isSafeInteger(version) && version >= 0 ? version : null
}

function normalizeResources(resources: unknown): ServerResourceChange[] {
  if (!Array.isArray(resources)) return []
  return resources.flatMap((resource) => {
    if (!resource || typeof resource !== 'object') return []
    const source = resource as ServerResourceChange
    const name = `${source.name ?? ''}`
    const version = validVersion(source.version)
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(name) || version === null) return []
    const groupIds = Array.isArray(source.scope?.groupIds)
      ? source.scope.groupIds
        .map((value) => Math.floor(Number(value)))
        .filter((value) => Number.isSafeInteger(value) && value > 0)
      : []
    const quoteClickId = Math.floor(Number(source.patch?.quoteClick?.id))
    const quoteClickCount = Math.floor(Number(source.patch?.quoteClick?.clickCount))
    const actionCounterSource = source.patch?.actionCounter
    const actionCounter = actionCounterSource
      && /^[a-z][a-z0-9_-]{0,39}$/.test(`${actionCounterSource.scopeType ?? ''}`)
      && Boolean(`${actionCounterSource.scopeKey ?? ''}`)
      && Array.isArray(actionCounterSource.actionWords)
      && actionCounterSource.actionWords.length > 0
      && Number.isSafeInteger(Math.floor(Number(actionCounterSource.clickCount)))
      && Math.floor(Number(actionCounterSource.clickCount)) >= 0
      && Number.isSafeInteger(Math.floor(Number(actionCounterSource.configRevision)))
      && Math.floor(Number(actionCounterSource.configRevision)) >= 0
      && Number.isSafeInteger(Math.floor(Number(actionCounterSource.counterEpoch)))
      && Math.floor(Number(actionCounterSource.counterEpoch)) >= 1
      ? {
          scopeType: `${actionCounterSource.scopeType}`,
          scopeKey: `${actionCounterSource.scopeKey}`,
          ...(typeof actionCounterSource.name === 'string' ? { name: actionCounterSource.name.slice(0, 120) } : {}),
          note: `${actionCounterSource.note ?? ''}`.slice(0, 2_000),
          actionWords: actionCounterSource.actionWords.map((word) => `${word}`.trim()).filter(Boolean).slice(0, 20),
          effectPreset: 'float' as const,
          animationEnabled: actionCounterSource.animationEnabled !== false,
          hapticEnabled: Boolean(actionCounterSource.hapticEnabled),
          clickCount: Math.floor(Number(actionCounterSource.clickCount)),
          lastClickedAtMs: actionCounterSource.lastClickedAtMs === null ? null : Math.max(0, Number(actionCounterSource.lastClickedAtMs) || 0),
          configRevision: Math.floor(Number(actionCounterSource.configRevision)),
          counterEpoch: Math.floor(Number(actionCounterSource.counterEpoch)),
          createdAtMs: actionCounterSource.createdAtMs === null ? null : Math.max(0, Number(actionCounterSource.createdAtMs) || 0),
          updatedAtMs: actionCounterSource.updatedAtMs === null ? null : Math.max(0, Number(actionCounterSource.updatedAtMs) || 0),
        }
      : null
    const quotePatch = name === 'quote-usage'
      && Number.isSafeInteger(quoteClickId) && quoteClickId > 0
      && Number.isSafeInteger(quoteClickCount) && quoteClickCount >= 0
      ? {
          quoteClick: {
            id: quoteClickId,
            clickCount: quoteClickCount,
            lastClickedAt: typeof source.patch?.quoteClick?.lastClickedAt === 'string'
              ? source.patch.quoteClick.lastClickedAt
              : null,
          },
        }
      : null
    const patch = name === 'action-counter' && actionCounter
      ? { actionCounter }
      : quotePatch
    return [{
      name,
      version,
      ...(groupIds.length ? { scope: { groupIds: [...new Set(groupIds)] } } : {}),
      ...(patch ? { patch } : {}),
    }]
  })
}

function dispatch(event: ServerInvalidation) {
  for (const listener of [...listeners]) {
    if (
      event.resources.some((resource) =>
        resource.name === '*'
        || listener.resources.has('*')
        || listener.resources.has(resource.name))
    ) {
      try {
        listener.callback(event)
      } catch (error) {
        // 一个页面订阅者出错不能让其他资源停止刷新，也不能打断 SSE 读取循环。
        console.error('[server-events] change listener failed', error)
      }
    }
  }
}

function applySnapshot(payload: SnapshotPayload) {
  const nextInstanceId = `${payload.instanceId ?? ''}`
  if (!nextInstanceId || !payload.versions || typeof payload.versions !== 'object') return
  if (payload.heartbeatMs && Number.isFinite(payload.heartbeatMs)) heartbeatMs = Math.max(1000, Math.min(600_000, payload.heartbeatMs))
  const firstSnapshot = !serverInstanceId
  const serverRestarted = Boolean(serverInstanceId && serverInstanceId !== nextInstanceId)
  const changedResources: ServerResourceChange[] = []
  for (const [name, rawVersion] of Object.entries(payload.versions)) {
    const version = validVersion(rawVersion)
    if (version === null || !/^[a-z][a-z0-9-]{0,63}$/.test(name)) continue
    if (!firstSnapshot && version > (resourceVersions.get(name) ?? 0)) {
      changedResources.push({ name, version })
    }
  }
  resourceVersions.clear()
  Object.entries(payload.versions).forEach(([name, rawVersion]) => {
    const version = validVersion(rawVersion)
    if (version !== null && /^[a-z][a-z0-9-]{0,63}$/.test(name)) resourceVersions.set(name, version)
  })
  checkpointId = -1
  serverInstanceId = nextInstanceId
  const snapshotEventId = validVersion(payload.eventId)
  if (snapshotEventId !== null) lastEventId = snapshotEventId
  if (serverRestarted) {
    dispatch({
      command: '',
      eventId: lastEventId,
      occurredAt: new Date().toISOString(),
      reason: 'restart',
      resources: [{ name: '*', version: 0 }],
    })
  } else if (changedResources.length) {
    dispatch({
      command: '',
      eventId: lastEventId,
      occurredAt: new Date().toISOString(),
      reason: 'snapshot',
      resources: changedResources,
    })
  }
}

export function applyServerInvalidation(payload: InvalidationPayload, includeSourceClient = false) {
  const resources = normalizeResources(payload.resources)
  const changedResources = resources.filter((resource) => resource.version > (resourceVersions.get(resource.name) ?? 0))
  resources.forEach((resource) => resourceVersions.set(
    resource.name,
    Math.max(resource.version, resourceVersions.get(resource.name) ?? 0),
  ))
  const nextEventId = validVersion(payload.eventId)
  if (nextEventId !== null) lastEventId = Math.max(lastEventId, nextEventId)
  // 增量响应不再携带 AppData；允许自身 SSE 与 HTTP 响应中先到的一方触发刷新，另一方按版本去重。
  const suppressSourceClient = !includeSourceClient
    && payload.sourceClientId === backendClientId()
    && !invalidationResponseCommands.has(`${payload.command ?? ''}`)
  if (!changedResources.length || suppressSourceClient) return
  dispatch({
    command: `${payload.command ?? ''}`,
    eventId: nextEventId ?? lastEventId,
    occurredAt: `${payload.occurredAt ?? ''}` || new Date().toISOString(),
    reason: 'event',
    resources: changedResources,
  })
}

// 中文注释：V2 写响应直接携带同一资源失效事件；即使 SSE 尚未连上，也会走完全相同的刷新链路。
subscribeBackendInvalidations((payload) => applyServerInvalidation(payload, true))

function handleParsedEvent(event: ParsedSseEvent) {
  if (event.retry !== undefined) retryMs = Math.max(1000, Math.min(30_000, event.retry))
  if (event.id) {
    const parsedId = validVersion(event.id)
    if (parsedId !== null) lastEventId = Math.max(lastEventId, parsedId)
  }
  if (!event.data) return
  let payload: unknown
  try {
    payload = JSON.parse(event.data)
  } catch {
    return
  }
  if (event.event === 'checkpoint') {
    checkpointId = Number.isSafeInteger(payload) ? Number(payload) : -1
    checkpointAt = Date.now()
    return
  }
  if (!payload || typeof payload !== 'object') return
  if (event.event === 'snapshot') applySnapshot(payload)
  else if (event.event === 'invalidate') applyServerInvalidation(payload)
}

export function createSseParser(onEvent: (event: ParsedSseEvent) => void) {
  let buffer = ''
  let eventName = ''
  let eventId = ''
  let retry: number | undefined
  let dataLines: string[] = []
  let dataChars = 0

  const dispatchEvent = () => {
    if (dataLines.length || retry !== undefined) {
      onEvent({
        data: dataLines.join('\n'),
        event: eventName || 'message',
        id: eventId,
        ...(retry !== undefined ? { retry } : {}),
      })
    }
    eventName = ''
    retry = undefined
    dataLines = []
    dataChars = 0
  }

  const processLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (!line) {
      dispatchEvent()
      return
    }
    if (line.startsWith(':')) return
    const separator = line.indexOf(':')
    const field = separator < 0 ? line : line.slice(0, separator)
    const value = separator < 0 ? '' : line.slice(separator + 1).replace(/^ /, '')
    if (field === 'event') eventName = value
    else if (field === 'data') {
      const nextDataChars = dataChars + value.length + (dataLines.length ? 1 : 0)
      if (nextDataChars > SSE_MAX_EVENT_CHARS) throw new Error('SSE event exceeds the client limit')
      dataChars = nextDataChars
      dataLines.push(value)
    }
    else if (field === 'id' && !value.includes('\0')) eventId = value
    else if (field === 'retry' && /^\d+$/.test(value)) retry = Number(value)
  }

  return {
    feed(chunk: string) {
      let chunkOffset = 0
      while (chunkOffset < chunk.length) {
        const lineBreak = chunk.indexOf('\n', chunkOffset)
        const chunkEnd = lineBreak < 0 ? chunk.length : lineBreak
        const linePart = chunk.slice(chunkOffset, chunkEnd)
        if (buffer.length + linePart.length > SSE_MAX_LINE_CHARS) {
          throw new Error('SSE line exceeds the client limit')
        }
        buffer += linePart
        if (lineBreak < 0) return
        processLine(buffer)
        buffer = ''
        chunkOffset = lineBreak + 1
      }
    },
    finish() {
      if (buffer) processLine(buffer)
      buffer = ''
      dispatchEvent()
    },
  }
}

export async function readEventStream(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const parser = createSseParser(handleParsedEvent)
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  let timer: ReturnType<typeof setTimeout> | undefined
  signal.addEventListener('abort', cancel, { once: true })
  try {
    if (signal.aborted) { cancel(); return }
    while (!signal.aborted) {
      // 心跳注释同样算作活动；连续错过三次才释放半开连接。
      timer = setTimeout(cancel, Math.max(30_000, heartbeatMs * 3))
      const result = await reader.read()
      clearTimeout(timer)
      if (signal.aborted) return
      if (result.done) break
      parser.feed(decoder.decode(result.value, { stream: true }))
    }
    parser.feed(decoder.decode())
    parser.finish()
  } catch (error) {
    // 解析预算超限时主动取消响应体，确保旧 HTTP 连接先关闭再进入退避重连。
    await reader.cancel(error).catch(() => undefined)
    throw error
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    checkpointId = -1
    reader.releaseLock()
  }
}

function reconnectDelay(attempt: number) {
  const delay = retryMs * (2 ** Math.min(5, Math.max(0, attempt - 1)))
  return Math.round(Math.min(30_000, delay) * (0.9 + Math.random() * 0.1))
}

export function nextReconnectAttempt(attempt: number, connectedMs: number) {
  return connectedMs >= SSE_STABLE_CONNECTION_MS ? 1 : Math.max(0, attempt) + 1
}

function waitForReconnect(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = window.setTimeout(finish, ms)
    if (signal.aborted) finish()
    else signal.addEventListener('abort', finish, { once: true })
  })
}

async function runEventStream(generation: number) {
  let attempt = 0
  while (enabled && generation === streamGeneration) {
    const controller = new AbortController()
    streamController = controller
    let connectedAt = 0
    try {
      const body = await openServerEventStream(controller.signal, lastEventId)
      connectedAt = Date.now()
      await readEventStream(body, controller.signal)
    } catch {
      if (controller.signal.aborted || !enabled || generation !== streamGeneration) return
    }
    attempt = nextReconnectAttempt(attempt, connectedAt ? Date.now() - connectedAt : 0)
    await waitForReconnect(reconnectDelay(attempt), controller.signal)
  }
}

export function setServerEventsEnabled(nextEnabled: boolean) {
  const next = Boolean(nextEnabled && CHANGE_EVENTS_ENABLED)
  if (enabled === next) return
  enabled = next
  streamGeneration += 1
  streamController?.abort()
  streamController = null
  if (!enabled) {
    retryMs = 1000
    heartbeatMs = 20_000
    serverInstanceId = ''
    lastEventId = 0
    resourceVersions.clear()
    return
  }
  void runEventStream(streamGeneration)
}

export function subscribeServerChanges(
  resources: readonly string[],
  callback: (event: ServerInvalidation) => void,
) {
  const listener = { resources: new Set(resources), callback }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
