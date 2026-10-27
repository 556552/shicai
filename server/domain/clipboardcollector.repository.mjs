import { randomUUID, randomBytes } from 'node:crypto'
import { validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'
import { normalizeSourceArtifact } from '../runtime/source-artifacts.mjs'
import { CLIPBOARD_COLLECTOR_LIMITS, captureDigest, collectorError, collectorSecretMatches, collectorToken } from '../runtime/clipboard-collector.mjs'
import { CLIPBOARD_LIMITS, emptyClipboardState, pruneClipboardHistory, storedClipboardState } from './clipboard.repository.mjs'

const day = 86400000
const iso = (value) => new Date(Number(value)).toISOString()
const unauthenticated = () => collectorError('CLIPBOARD_COLLECTOR_UNAUTHORIZED', '剪贴板助手设备身份已失效，请重新连接', 401)
function deviceView(device) {
  return { id: device.id, label: device.label, platform: device.platform, agentVersion: device.agent_version, status: device.status,
    pairedAt: iso(device.paired_at_ms), lastSeenAt: iso(device.last_seen_at_ms), accessExpiresAt: iso(device.access_expires_at_ms), refreshExpiresAt: iso(device.refresh_expires_at_ms) }
}
async function transaction(conn, action) {
  await conn.beginTransaction()
  try { const result = await action(); await conn.commit(); return result } catch (error) { await conn.rollback().catch(() => undefined); throw error }
}
async function workspace(conn, scope, lock = false, includeState = false) {
  // 摘要、鉴权和心跳不需要传输可能很大的历史正文；写入事务仍读取完整状态。
  const [[row]] = await conn.execute(`SELECT scope_uid, revision, pending_count${includeState ? ', state_json' : ''} FROM clipboard_states WHERE id = 1${lock ? ' FOR UPDATE' : ''}`)
  if (!row) throw collectorError('CLIPBOARD_WORKSPACE_UNAVAILABLE', '剪贴板工作区尚未初始化', 503)
  if (scope && row.scope_uid !== scope) throw collectorError('CLIPBOARD_SCOPE_CHANGED', '工作区已切换或恢复，请先处理旧队列并重新配对', 409, { scope: row.scope_uid })
  return row
}
async function deviceRow(conn, id, lock = false) {
  const [[device]] = await conn.execute(`SELECT * FROM clipboard_collector_devices WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [id])
  return device
}
async function authenticate(conn, payload, token, refresh = false, lock = false) {
  const device = await deviceRow(conn, payload.deviceId, lock)
  const now = Date.now()
  const valid = collectorSecretMatches(refresh ? device?.refresh_token_hash : device?.access_token_hash, token)
  if (!device || !valid || device.status !== 'active' || device.scope_uid !== payload.scope || Number(refresh ? device.refresh_expires_at_ms : device.access_expires_at_ms) <= now) throw unauthenticated()
  return device
}
async function issueAccess(conn, device, limits, nativeLimits) {
  const accessToken = collectorToken()
  const accessExpiresAtMs = Math.min(Date.now() + nativeLimits.accessTokenTtlMs, Number(device.refresh_expires_at_ms))
  await conn.execute('UPDATE clipboard_collector_devices SET access_token_hash = ?, access_expires_at_ms = ?, last_seen_at_ms = ? WHERE id = ?', [captureDigest(accessToken), accessExpiresAtMs, Date.now(), device.id])
  const updated = { ...device, access_expires_at_ms: accessExpiresAtMs, last_seen_at_ms: Date.now() }
  return { protocolVersion: 1, device: deviceView(updated), scope: device.scope_uid, accessToken, accessExpiresAt: iso(accessExpiresAtMs), refreshExpiresAt: iso(device.refresh_expires_at_ms), limits }
}
function requestToken(req) {
  const header = req?.headers?.['x-clipboard-token']
  return Array.isArray(header) ? header[0] : header ?? ''
}
function checkedRecord(capture, payload, limits, enforceQuota = true) {
  const bytes = Buffer.from(capture.recordJsonBase64, 'base64')
  if (bytes.toString('base64') !== capture.recordJsonBase64 || captureDigest(bytes) !== capture.captureHash) throw collectorError('CLIPBOARD_HASH_MISMATCH', '采集数据校验失败，请保留本机原文并重试')
  if (enforceQuota && bytes.length > limits.maxRecordBytes) throw collectorError('CLIPBOARD_RECORD_TOO_LARGE', '单条剪贴板内容超过容量上限，请保留本机原文', 413)
  let input
  try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { throw collectorError('CLIPBOARD_CAPTURE_INVALID', '采集原始数据无法读取') }
  const id = `native:${payload.deviceId}:${capture.eventId}`
  if (input?.id !== id || input.status !== 'pending' || input.materialId !== null || input.captureMode !== 'native-clipboard' || input.normalizationVersion !== 0) throw collectorError('CLIPBOARD_CAPTURE_INVALID', '采集身份或初始状态不正确')
  if (input.sourceArtifact?.schemaVersion !== 2 || input.sourceArtifact.sourceKind !== 'clipboard' || input.sourceArtifact.captureMode !== 'native-clipboard'
    || !Number.isFinite(Date.parse(input.sourceArtifact.capturedAt)) || Date.parse(input.sourceArtifact.capturedAt) !== Date.parse(input.capturedAt)
    || !Array.isArray(input.sourceArtifact.parts) || !input.sourceArtifact.parts.some((part) => part?.role === 'original')
    || input.sourceArtifact.parts.some((part) => !/^[a-f0-9]{64}$/i.test(part?.sha256 ?? ''))) throw collectorError('CLIPBOARD_CAPTURE_INVALID', '采集原始来源或校验摘要不完整')
  const temporary = emptyClipboardState(limits)
  temporary.records = [{ ...input, captureMeta: { deviceId: payload.deviceId, eventId: capture.eventId, captureHash: capture.captureHash } }]
  const [record] = validateClipboardState(temporary).records
  // 校验每个原始 part 的字节长度和 SHA；保留输入原文，不额外生成重复正文。
  if (record.sourceArtifact) normalizeSourceArtifact(record.sourceArtifact, record.text, [])
  if (enforceQuota && Buffer.byteLength(JSON.stringify(record)) > limits.maxRecordBytes) throw collectorError('CLIPBOARD_RECORD_TOO_LARGE', '单条剪贴板内容超过容量上限，请保留本机原文', 413)
  return record
}

function checkCaptureTime(record, nativeLimits, now) {
  const captured = Date.parse(record.capturedAt)
  if (captured < now - nativeLimits.maxQueueAgeDays * day) throw collectorError('CLIPBOARD_CAPTURE_EXPIRED', '本机采集队列超过自动上传有效期，请手动确认保存', 409)
  if (captured > now + 5 * 60000) throw collectorError('CLIPBOARD_CAPTURE_CLOCK_INVALID', '本机时间不正确，请校准后重试')
}

export function createClipboardCollectorRepository(ctx) {
  const withConn = ctx.withConfiguredConn
  const withRead = ctx.withConfiguredReadConn ?? withConn
  const clipboardLimits = 'clipboardLimits' in ctx ? ctx.clipboardLimits : CLIPBOARD_LIMITS
  const nativeLimits = { ...CLIPBOARD_COLLECTOR_LIMITS, ...('clipboardCollectorLimits' in ctx ? ctx.clipboardCollectorLimits : {}) }
  nativeLimits.receiptRetentionDays = Math.max(nativeLimits.receiptRetentionDays, nativeLimits.maxQueueAgeDays + 1)
  const readOnly = 'accessReadOnly' in ctx ? ctx.accessReadOnly : () => false
  const limits = { ...clipboardLimits, maxBatchRecords: nativeLimits.maxBatchRecords, maxBatchBytes: nativeLimits.maxBatchBytes, maxQueueAgeDays: nativeLimits.maxQueueAgeDays }
  return {
    async create_clipboard_collector_pairing(payload) {
      return withConn((conn) => transaction(conn, async () => {
        const row = await workspace(conn, null, true)
        const now = Date.now()
        await conn.execute('DELETE FROM clipboard_collector_pairings WHERE expires_at_ms < ?', [now - day])
        const [[count]] = await conn.execute('SELECT COUNT(*) AS total FROM clipboard_collector_pairings WHERE scope_uid = ? AND expires_at_ms > ? AND device_id IS NULL', [row.scope_uid, now])
        if (Number(count.total) >= 10) throw collectorError('CLIPBOARD_PAIRING_LIMIT', '待连接设备过多，请等待配对码到期', 429)
        const id = randomUUID()
        const pairingCode = randomBytes(18).toString('hex').toUpperCase().match(/.{1,4}/g).join('-')
        const expiresAtMs = now + payload.expiresInMinutes * 60000
        await conn.execute('INSERT INTO clipboard_collector_pairings (id, scope_uid, label, platform, code_hash, expires_at_ms) VALUES (?, ?, ?, ?, ?, ?)', [id, row.scope_uid, payload.deviceLabel, payload.platform, captureDigest(pairingCode.replaceAll('-', '')), expiresAtMs])
        return { protocolVersion: 1, pairing: { id, deviceLabel: payload.deviceLabel, platform: payload.platform, scope: row.scope_uid, expiresAt: iso(expiresAtMs) }, pairingCode, limits }
      }))
    },
    async list_clipboard_collector_devices() {
      return withRead(async (conn) => {
        const row = await workspace(conn)
        const [devices] = await conn.execute('SELECT * FROM clipboard_collector_devices WHERE scope_uid = ? ORDER BY paired_at_ms DESC LIMIT 1000', [row.scope_uid])
        return { protocolVersion: 1, scope: row.scope_uid, devices: devices.map(deviceView), limits }
      })
    },
    async revoke_clipboard_collector_device(payload) {
      return withConn((conn) => transaction(conn, async () => {
        const row = await workspace(conn, null, true)
        const device = await deviceRow(conn, payload.deviceId, true)
        if (!device || device.scope_uid !== row.scope_uid) throw collectorError('CLIPBOARD_DEVICE_NOT_FOUND', '剪贴板助手设备不存在', 404)
        await conn.execute("UPDATE clipboard_collector_devices SET status = 'revoked', access_token_hash = NULL, refresh_token_hash = NULL, revoked_at_ms = ? WHERE id = ?", [Date.now(), device.id])
        return { revoked: true, device: deviceView({ ...device, status: 'revoked' }) }
      }))
    },
    async claim_clipboard_collector_pairing(payload) {
      const claimHash = captureDigest(JSON.stringify(payload))
      const assertPairing = async (conn, lock = false) => {
        const [[pair]] = await conn.execute(`SELECT * FROM clipboard_collector_pairings WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [payload.pairingId])
        const codeValid = collectorSecretMatches(pair?.code_hash, payload.pairingCode)
        if (!pair || !codeValid || Number(pair.expires_at_ms) + (pair.device_id ? day : 0) <= Date.now() || pair.device_id && pair.claim_hash !== claimHash) throw collectorError('CLIPBOARD_PAIRING_INVALID', '配对码无效或已使用，请重新生成', 401)
        return pair
      }
      await withRead((conn) => assertPairing(conn))
      return withConn((conn) => transaction(conn, async () => {
        const row = await workspace(conn, null, true)
        const pair = await assertPairing(conn, true)
        if (pair.scope_uid !== row.scope_uid) throw collectorError('CLIPBOARD_SCOPE_CHANGED', '配对工作区已变化，请重新生成配对码', 409)
        let device = await deviceRow(conn, payload.deviceId, true)
        if (pair.device_id) {
          if (pair.device_id !== payload.deviceId || !device || device.status !== 'active' || Number(device.refresh_expires_at_ms) <= Date.now() || !collectorSecretMatches(device.refresh_token_hash, payload.refreshToken)) throw unauthenticated()
        } else {
          if (device) throw collectorError('CLIPBOARD_DEVICE_ID_CONFLICT', '设备编号已使用，请重新连接', 409)
          const [[count]] = await conn.execute("SELECT COUNT(*) AS total FROM clipboard_collector_devices WHERE scope_uid = ? AND status = 'active'", [row.scope_uid])
          if (Number(count.total) >= nativeLimits.maxDevices) throw collectorError('CLIPBOARD_DEVICE_LIMIT', '连接设备数量已达上限，请先撤销旧设备', 409)
          const now = Date.now()
          await conn.execute("INSERT INTO clipboard_collector_devices (id, scope_uid, label, platform, agent_version, status, refresh_token_hash, access_expires_at_ms, refresh_expires_at_ms, paired_at_ms, last_seen_at_ms) VALUES (?, ?, ?, ?, ?, 'active', ?, 0, ?, ?, ?)", [payload.deviceId, row.scope_uid, pair.label, pair.platform, payload.agentVersion, captureDigest(payload.refreshToken), now + nativeLimits.refreshTokenTtlMs, now, now])
          await conn.execute('UPDATE clipboard_collector_pairings SET device_id = ?, claim_hash = ? WHERE id = ?', [payload.deviceId, claimHash, pair.id])
          device = await deviceRow(conn, payload.deviceId)
        }
        return issueAccess(conn, device, limits, nativeLimits)
      }))
    },
    async refresh_clipboard_collector_token(payload) {
      await withRead(async (conn) => { await workspace(conn, payload.scope); await authenticate(conn, payload, payload.refreshToken, true) })
      return withConn((conn) => transaction(conn, async () => {
        await workspace(conn, payload.scope, true)
        const device = await authenticate(conn, payload, payload.refreshToken, true, true)
        return issueAccess(conn, device, limits, nativeLimits)
      }))
    },
    async clipboard_collector_status(payload, req) {
      const token = requestToken(req)
      const result = await withRead(async (conn) => {
        const row = await workspace(conn, payload.scope)
        const device = await authenticate(conn, payload, token)
        return { protocolVersion: 1, scope: row.scope_uid, revision: Number(row.revision), pendingCount: Number(row.pending_count), device: deviceView(device), limits }
      })
      const now = Date.now()
      const version = payload.agentVersion
      const versionChanged = version !== undefined && version !== result.device.agentVersion
      // 心跳最多每分钟更新设备行，升级版本可立即更新；旧助手不覆盖新版本，只读模式完全不写。
      if (!readOnly() && (versionChanged || now - Date.parse(result.device.lastSeenAt) >= 60000)) {
        const versionSet = version === undefined ? '' : ', agent_version = ?'
        const versionCondition = version === undefined ? '' : ' OR agent_version <> ?'
        const [updated] = await withConn((conn) => conn.execute(`UPDATE clipboard_collector_devices SET last_seen_at_ms = ?${versionSet} WHERE id = ? AND scope_uid = ? AND status = 'active' AND access_token_hash = ? AND access_expires_at_ms > ? AND (last_seen_at_ms <= ?${versionCondition})`, [now, ...(version === undefined ? [] : [version]), payload.deviceId, payload.scope, captureDigest(token), now, now - 60000, ...(version === undefined ? [] : [version])]))
        if (updated.affectedRows) {
          result.device.lastSeenAt = iso(now)
          if (version !== undefined) result.device.agentVersion = version
        }
      }
      return result
    },
    async append_clipboard_captures(payload, req) {
      const token = requestToken(req)
      const key = [payload.scope, payload.deviceId, payload.batchId]
      const requestHash = captureDigest(JSON.stringify(payload))
      const readReceipt = async (conn) => {
        const [[receipt]] = await conn.execute('SELECT request_hash, result_json FROM clipboard_ingest_receipts WHERE scope_uid = ? AND device_id = ? AND batch_id = ?', key)
        if (receipt && receipt.request_hash !== requestHash) throw collectorError('CLIPBOARD_BATCH_ID_CONFLICT', '上传批次编号对应不同内容，请保留本机原文', 409)
        return receipt
      }
      const eventIds = payload.captures.map((capture) => capture.eventId)
      const placeholders = eventIds.map(() => '?').join(', ')
      const readEvents = async (conn) => {
        const [events] = await conn.execute(`SELECT event_id, capture_hash, record_id FROM clipboard_capture_events WHERE scope_uid = ? AND device_id = ? AND event_id IN (${placeholders})`, [payload.scope, payload.deviceId, ...eventIds])
        return new Map(events.map((event) => [event.event_id, event]))
      }
      const preflight = await withRead(async (conn) => {
        await workspace(conn, payload.scope)
        await authenticate(conn, payload, token)
        const receipt = await readReceipt(conn)
        return { receipt, events: receipt ? new Map() : await readEvents(conn) }
      })
      const knownReceipt = preflight.receipt
      const knownEvent = (capture) => preflight.events.get(capture.eventId)?.capture_hash === capture.captureHash
      // 已持久化的批次/事件不能因管理员后来缩小额度而失去 ACK；事务内仍重新检查身份与墓碑。
      if (!knownReceipt && !payload.captures.every(knownEvent) && (payload.captures.length > nativeLimits.maxBatchRecords || Buffer.byteLength(JSON.stringify(payload)) > nativeLimits.maxBatchBytes)) throw collectorError('CLIPBOARD_BATCH_TOO_LARGE', '上传批次超过容量上限，请拆分批次', 413)
      // Base64/JSON/原始工件的静态完整性校验放在写租约外；回执仍在锁内重读，防恢复竞争。
      const parsed = knownReceipt ? null : payload.captures.map((capture) => checkedRecord(capture, payload, clipboardLimits, !knownEvent(capture)))
      return withConn((conn) => transaction(conn, async () => {
        const row = await workspace(conn, payload.scope, true, true)
        await authenticate(conn, payload, token, false, true)
        const receipt = await readReceipt(conn)
        if (receipt) return JSON.parse(receipt.result_json)
        if (!parsed) throw collectorError('CLIPBOARD_RECEIPT_EXPIRED', '上传回执已过期，请手动确认本机原文', 409)
        const now = Date.now()
        const stored = storedClipboardState(JSON.parse(row.state_json), clipboardLimits)
        const state = pruneClipboardHistory(stored, clipboardLimits, now)
        const currentIds = new Set(state.records.map((record) => record.id))
        const byEvent = await readEvents(conn)
        const outcomes = payload.captures.map((capture, index) => {
          const event = byEvent.get(capture.eventId)
          if (event && event.capture_hash !== capture.captureHash) throw collectorError('CLIPBOARD_CAPTURE_ID_CONFLICT', '采集事件编号对应不同原文，请保留本机原文', 409)
          if (!event) {
            if (knownEvent(capture)) throw collectorError('CLIPBOARD_RECEIPT_EXPIRED', '上传回执已过期，请手动确认本机原文', 409)
            // 已持久化事件只返回回执；年龄限制用于拒绝未知旧内容，不阻塞 ACK 丢失后的重试。
            checkCaptureTime(parsed[index], nativeLimits, now)
            if (currentIds.has(parsed[index].id)) throw collectorError('CLIPBOARD_CAPTURE_ID_CONFLICT', '采集记录编号已占用', 409)
            state.records.unshift(parsed[index])
          }
          return { eventId: capture.eventId, captureHash: capture.captureHash, recordId: event?.record_id ?? parsed[index].id, status: event ? currentIds.has(event.record_id) ? 'duplicate' : 'consumed' : 'accepted' }
        })
        const newEvents = payload.captures.filter((capture) => !byEvent.has(capture.eventId))
        if (newEvents.length && (state.records.length > Math.min(state.preferences.maxRecords, clipboardLimits.maxRecords) || Buffer.byteLength(JSON.stringify(state)) > Math.min(state.preferences.maxBytes, clipboardLimits.maxBytes))) throw collectorError('CLIPBOARD_WORKSPACE_FULL', '剪贴板历史容量已满，请在网页清理；本机队列仍保留', 409)
        // 回执和事件墓碑共用过期窗口；未知过期队列由 checkCaptureTime 拒绝，清理后也不会复活历史。
        const cutoff = now - nativeLimits.receiptRetentionDays * day
        await conn.execute('DELETE FROM clipboard_ingest_receipts WHERE created_at_ms < ? LIMIT 1000', [cutoff])
        await conn.execute('DELETE FROM clipboard_capture_events WHERE received_at_ms < ? LIMIT 1000', [cutoff])
        const [[receiptCount]] = await conn.execute('SELECT COUNT(*) AS total FROM clipboard_ingest_receipts WHERE scope_uid = ?', [payload.scope])
        if (Number(receiptCount.total) >= nativeLimits.maxLedgerEntries) throw collectorError('CLIPBOARD_LEDGER_FULL', '采集回执容量已满，请保留本机队列', 409)
        const [[ledger]] = await conn.execute('SELECT COUNT(*) AS total FROM clipboard_capture_events WHERE scope_uid = ?', [payload.scope])
        if (Number(ledger.total) + newEvents.length > nativeLimits.maxLedgerEntries) throw collectorError('CLIPBOARD_LEDGER_FULL', '采集回执容量已满，请稍后重试并保留本机队列', 409)
        if (newEvents.length) {
          const values = newEvents.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')
          await conn.execute(`INSERT INTO clipboard_capture_events (scope_uid, device_id, event_id, capture_hash, record_id, received_at_ms) VALUES ${values}`, newEvents.flatMap((capture) => [payload.scope, payload.deviceId, capture.eventId, capture.captureHash, `native:${payload.deviceId}:${capture.eventId}`, now]))
        }
        const revision = Number(row.revision) + (newEvents.length ? 1 : 0)
        if (newEvents.length) await conn.execute('UPDATE clipboard_states SET revision = ?, pending_count = ?, state_json = ? WHERE id = 1', [revision, state.records.filter((record) => record.status === 'pending').length, JSON.stringify(state)])
        await conn.execute('UPDATE clipboard_collector_devices SET last_seen_at_ms = ? WHERE id = ?', [now, payload.deviceId])
        const result = { protocolVersion: 1, scope: payload.scope, deviceId: payload.deviceId, batchId: payload.batchId, revision, outcomes }
        await conn.execute('INSERT INTO clipboard_ingest_receipts (scope_uid, device_id, batch_id, request_hash, result_json, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)', [...key, requestHash, JSON.stringify(result), now])
        return result
      }))
    },
  }
}