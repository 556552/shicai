import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { SECURITY_HEADERS } from './config.mjs'
import { readJsonBody, sendJson } from './http.mjs'

const PREFIX = '/api/preview-control/'
const ACTIONS = new Set(['next', 'undo', 'pause', 'resume'])
const ROUTES = new Set(['create', 'pair', 'events', 'command', 'ack', 'close', 'status', 'update'])
const secret = () => randomBytes(32).toString('base64url')
const digest = (value) => createHash('sha256').update(value).digest()
const failure = (code, message, statusCode = 400) => Object.assign(new Error(message), { code, statusCode })

function textField(body, name, maxLength = 128) {
  const value = body?.[name]
  if (typeof value !== 'string' || !value.length || value.length > maxLength) throw failure('INVALID_REQUEST', `无效的 ${name}`)
  return value
}

function tokenMatches(value, expected) {
  return typeof value === 'string' && value.length <= 128 && expected && timingSafeEqual(digest(value), expected)
}

// 每个会话仅控制一次预览；凭据只进入 POST 请求体，进程重启或页面关闭后失效。
export function createPreviewControlService({
  clock = Date.now,
  clientKey = (req) => req.socket?.remoteAddress ?? 'unknown',
  sessionMs = 2 * 60 * 60 * 1000,
  pairingMs = 5 * 60 * 1000,
  commandMs = 3000,
  heartbeatMs = 15000,
  maxSessions = 64,
  maxCount = 1000000,
  maxCommands = 4096,
  maxRateBuckets = 1024,
  rateWindowMs = 60000,
  rateLimits = { create: 12, pair: 30, command: 600, status: 180, events: 30, update: 600, ack: 600, close: 30 },
} = {}) {
  const sessions = new Map()
  const rateBuckets = new Map()
  let stopped = false

  function status(session) {
    return { connected: Boolean(session.connection), paired: Boolean(session.deviceHash), paused: session.paused,
      markedCount: session.markedCount, totalCount: session.totalCount, expiresAt: session.expiresAt, serverTime: clock() }
  }

  function writeEvent(session, event, data) {
    const response = session.connection
    if (!response || response.destroyed || response.writableEnded) return false
    // 限制慢客户端的输出缓冲，避免其拖住控制会话或积累过期命令。
    if (response.writableLength > 64 * 1024) { response.destroy(); return false }
    response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    return true
  }

  function finishCommand(session, receipt, statusCode, result) {
    if (receipt.result) return
    clearTimeout(receipt.timer)
    receipt.result = { statusCode, body: result }
    if (session.pending === receipt) session.pending = null
    receipt.resolve(receipt.result)
  }

  function disconnect(session) {
    session.connection = null
    session.paused = true
    if (session.pending) finishCommand(session, session.pending, 409, {
      ok: false, commandId: session.pending.commandId, code: 'PREVIEW_DISCONNECTED', error: '预览已断开，请重新连接后继续', status: status(session),
    })
  }

  function revoke(session, code = 'SESSION_CLOSED') {
    const connection = session.connection
    disconnect(session)
    if (connection && !connection.destroyed) {
      connection.write(`event: status\ndata: ${JSON.stringify({ ...status(session), code })}\n\n`)
      connection.end()
    }
    clearTimeout(session.expiryTimer)
    sessions.delete(session.sessionId)
  }

  function rateLimit(route, req) {
    const now = clock()
    for (const [key, bucket] of rateBuckets) if (bucket.until <= now) rateBuckets.delete(key)
    const key = `${route}:${clientKey(req)}`
    let bucket = rateBuckets.get(key)
    if (!bucket) {
      if (rateBuckets.size >= maxRateBuckets) throw failure('RATE_LIMITED', '请求过于频繁，请稍后重试', 429)
      bucket = { count: 0, until: now + rateWindowMs }
      rateBuckets.set(key, bucket)
    }
    if (++bucket.count > (rateLimits[route] ?? 120)) throw failure('RATE_LIMITED', '请求过于频繁，请稍后重试', 429)
  }

  function getSession(body, tokenField) {
    const session = sessions.get(textField(body, 'sessionId'))
    if (!session) throw failure('SESSION_UNAVAILABLE', '控制会话不存在或已经结束', 404)
    if (session.expiresAt <= clock()) {
      revoke(session, 'SESSION_EXPIRED')
      throw failure('SESSION_EXPIRED', '控制会话已过期，请重新连接', 410)
    }
    const expected = tokenField === 'ownerToken' ? session.ownerHash : session.deviceHash
    if (tokenField && !tokenMatches(body[tokenField], expected)) throw failure('INVALID_TOKEN', '控制凭据无效', 401)
    return session
  }

  function updateStatus(session, value) {
    if (!value || typeof value.paused !== 'boolean' || !Number.isInteger(value.markedCount)
      || value.markedCount < 0 || value.markedCount > session.totalCount || value.totalCount !== session.totalCount) {
      throw failure('INVALID_STATUS', '预览状态无效')
    }
    session.paused = value.paused
    session.markedCount = value.markedCount
  }

  async function serve(req, res, url, requireScopedAccess) {
    if (!url.pathname.startsWith(PREFIX)) return false
    let authenticatedSession
    try {
      const route = url.pathname.slice(PREFIX.length)
      if (!ROUTES.has(route)) throw failure('NOT_FOUND', '控制接口不存在', 404)
      if (req.method !== 'POST') throw failure('METHOD_NOT_ALLOWED', '控制接口仅接受 POST 请求', 405)
      if (url.search) throw failure('INVALID_REQUEST', '控制凭据不能放入 URL')
      if (stopped) throw failure('SERVICE_UNAVAILABLE', '控制服务正在停止', 503)
      if (route === 'create' && !requireScopedAccess(req, res, 'load_app_data')) return true
      rateLimit(route, req)
      const body = await readJsonBody(req, 8192, res)
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw failure('INVALID_REQUEST', '控制请求必须为 JSON 对象')
      if (route === 'create') {
        for (const session of sessions.values()) if (session.expiresAt <= clock()) revoke(session, 'SESSION_EXPIRED')
        if (sessions.size >= maxSessions) throw failure('SESSION_LIMIT', '控制会话已达上限，请稍后重试', 429)
        const previewId = textField(body, 'previewId')
        if (!Number.isInteger(body.count) || body.count < 1 || body.count > maxCount) throw failure('INVALID_REQUEST', '预览数量无效')
        const ownerToken = secret()
        const pairingCode = randomBytes(16).toString('base64url')
        const sessionId = secret()
        const session = { sessionId, previewId, ownerHash: digest(ownerToken), pairingHash: digest(pairingCode), deviceHash: null,
          pairingExpiresAt: clock() + pairingMs, expiresAt: clock() + sessionMs, paused: true, markedCount: 0,
          totalCount: body.count, connection: null, pending: null, receipts: new Map() }
        session.expiryTimer = setTimeout(() => revoke(session, 'SESSION_EXPIRED'), sessionMs)
        session.expiryTimer.unref?.()
        sessions.set(sessionId, session)
        sendJson(res, 200, { protocolVersion: 1, sessionId, ownerToken, pairingCode, pairingExpiresAt: session.pairingExpiresAt, expiresAt: session.expiresAt })
        return true
      }

      const ownerRoute = ['events', 'ack', 'close', 'update'].includes(route)
      const session = getSession(body, route === 'pair' ? null : ownerRoute ? 'ownerToken' : 'deviceToken')
      if (route !== 'pair') authenticatedSession = session
      if (route === 'pair') {
        if (session.deviceHash || !session.pairingHash || session.pairingExpiresAt <= clock()) throw failure('PAIRING_UNAVAILABLE', '配对已使用或已过期，请在预览页重新连接', 409)
        if (!tokenMatches(body.pairingCode, session.pairingHash)) throw failure('INVALID_PAIRING_CODE', '配对码无效', 401)
        if (!session.connection) throw failure('PREVIEW_DISCONNECTED', '请先打开并连接预览页面', 409)
        const deviceToken = secret()
        session.deviceHash = digest(deviceToken)
        session.pairingHash = null
        writeEvent(session, 'status', status(session))
        sendJson(res, 200, { protocolVersion: 1, sessionId: session.sessionId, deviceToken, expiresAt: session.expiresAt })
      } else if (route === 'events') {
        if (session.connection) throw failure('PREVIEW_ALREADY_CONNECTED', '此预览已经连接', 409)
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no',
          ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin, 'access-control-allow-credentials': 'true' } : {}) })
        session.connection = res
        res.flushHeaders?.()
        writeEvent(session, 'ready', { protocolVersion: 1, sessionId: session.sessionId, ...status(session) })
        const heartbeat = setInterval(() => {
          if (session.expiresAt <= clock()) revoke(session, 'SESSION_EXPIRED')
          else writeEvent(session, 'status', status(session))
        }, heartbeatMs)
        heartbeat.unref?.()
        res.once('close', () => {
          clearInterval(heartbeat)
          if (session.connection === res) disconnect(session)
        })
      } else if (route === 'status') {
        sendJson(res, 200, status(session))
      } else if (route === 'update') {
        if (!session.connection) throw failure('PREVIEW_DISCONNECTED', '预览已断开', 409)
        updateStatus(session, body.status)
        writeEvent(session, 'status', status(session))
        sendJson(res, 200, { ok: true, status: status(session) })
      } else if (route === 'close') {
        revoke(session)
        sendJson(res, 200, { ok: true })
      } else if (route === 'ack') {
        const receipt = session.receipts.get(textField(body, 'commandId'))
        if (!receipt || receipt.expiresAt <= clock()) throw failure('COMMAND_EXPIRED', '控制命令已过期', 409)
        if (!receipt.result) {
          if (typeof body.ok !== 'boolean') throw failure('INVALID_REQUEST', '命令回执无效')
          updateStatus(session, body.status)
          const result = { ok: body.ok, commandId: receipt.commandId, status: status(session),
            ...(!body.ok ? { error: typeof body.error === 'string' ? body.error.slice(0, 200) : '预览未执行命令' } : {}) }
          finishCommand(session, receipt, 200, result)
          writeEvent(session, 'status', status(session))
        }
        sendJson(res, 200, { ok: true })
      } else if (route === 'command') {
        const commandId = textField(body, 'commandId')
        if (!ACTIONS.has(body.action)) throw failure('INVALID_ACTION', '控制动作无效')
        let receipt = session.receipts.get(commandId)
        if (receipt && receipt.action !== body.action) throw failure('COMMAND_ID_CONFLICT', '同一命令编号不能用于不同动作', 409)
        if (!receipt) {
          // 不淘汰已处理编号：达到容量后要求新会话，确保任何重试都不会再次推进。
          if (session.receipts.size >= maxCommands) throw failure('COMMAND_LIMIT', '本次控制已达上限，请在预览页重新连接', 429)
          const rejected = !session.connection ? ['PREVIEW_DISCONNECTED', '预览已断开，请重新连接后继续']
            : session.paused && ['next', 'undo'].includes(body.action) ? ['CONTROL_PAUSED', '控制已暂停，请先恢复']
              : session.pending ? ['COMMAND_BUSY', '上一条控制命令尚未确认'] : null
          if (rejected) {
            // 投递前拒绝也保留编号，恢复连接后重复请求仍不会补执行旧按键。
            receipt = { commandId, action: body.action, expiresAt: clock(), result: { statusCode: 409,
              body: { ok: false, commandId, code: rejected[0], error: rejected[1], status: status(session) } } }
            session.receipts.set(commandId, receipt)
          } else {
            const issuedAt = clock()
            receipt = { commandId, action: body.action, expiresAt: issuedAt + commandMs }
            receipt.promise = new Promise((resolve) => { receipt.resolve = resolve })
            session.receipts.set(commandId, receipt)
            session.pending = receipt
            receipt.timer = setTimeout(() => {
              session.paused = true
              finishCommand(session, receipt, 504, { ok: false, commandId, code: 'COMMAND_TIMEOUT',
                error: '预览未及时确认，已暂停控制；请核对进度后恢复', status: status(session) })
              writeEvent(session, 'status', { ...status(session), code: 'COMMAND_TIMEOUT' })
            }, commandMs)
            receipt.timer.unref?.()
            if (!writeEvent(session, 'command', { commandId, action: body.action, issuedAt, expiresAt: receipt.expiresAt })) disconnect(session)
          }
        }
        const result = receipt.result ?? await receipt.promise
        sendJson(res, result.statusCode, result.body)
      }
    } catch (error) {
      sendJson(res, error.statusCode ?? 500, { ok: false, code: error.code ?? 'INVALID_REQUEST', error: error.statusCode ? error.message : '控制请求处理失败',
        ...(authenticatedSession ? { status: status(authenticatedSession) } : {}) })
    }
    return true
  }

  return { serve, close() {
    stopped = true
    for (const session of sessions.values()) revoke(session)
    rateBuckets.clear()
  } }
}