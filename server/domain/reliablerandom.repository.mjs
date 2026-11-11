import { createHash, randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { readNumberEnv } from '../utils/numbers.mjs'
import { executeReliableDraw, initialReliableState, normalizeReliableConfig, supportsReliableAlgorithm } from '../runtime/reliable-random-algorithms.mjs'

// 已落盘 JSON 按 MEDIUMTEXT 硬上限读取，部署缩小写入预算不能改变历史请求的含义。
const HISTORY_JSON_MAX_BYTES = 16 * 1024 * 1024 - 1
const HISTORY_MAX_CANDIDATES = 1_000_000

export const RELIABLE_RANDOM_LIMITS = Object.freeze({
  candidates: readNumberEnv('RELIABLE_RANDOM_MAX_CANDIDATES', 5000, { integer: true, min: 1, max: 50_000 }),
  snapshotBytes: readNumberEnv('RELIABLE_RANDOM_SNAPSHOT_MAX_BYTES', 8 * 1024 * 1024, { integer: true, min: 1024, max: HISTORY_JSON_MAX_BYTES }),
  resultBytes: readNumberEnv('RELIABLE_RANDOM_RESULT_MAX_BYTES', 2 * 1024 * 1024, { integer: true, min: 1024, max: 8 * 1024 * 1024 }),
})
const SESSION_COLUMNS = 'id, request_id, request_hash, name, config_json, config_hash, state_json, round_number, closed, created_at_ms'
const DRAW_COLUMNS = 'id, session_id, request_id, round_number, algorithm, snapshot_hash, result_json, guaranteed, created_at_ms'

export function reliableRandomHash(value) {
  return createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex')
}

function jsonWithinBudget(value, maxBytes, label) {
  const json = JSON.stringify(value)
  if (Buffer.byteLength(json) > maxBytes) throw rejected(`${label}超过字节预算，请减少候选内容或生成数量`)
  return json
}

function requestId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{8,120}$/.test(value)) throw rejected('抽取请求标识必须为 8-120 位字母、数字或 . _ : -')
  // 幂等键统一小写，保证 MySQL 默认排序规则与 SQLite 具有相同语义。
  return value.toLowerCase()
}

function positiveId(value, label = '记录编号') {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id < 1) throw rejected(`${label}不正确`)
  return id
}

function paging(payload) {
  const limit = Number(payload.limit ?? 20)
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw rejected('每页记录数必须为 1-50')
  return { limit, beforeId: payload.beforeId == null ? null : positiveId(payload.beforeId, '历史游标') }
}

function rejected(value) {
  return Object.assign(value instanceof Error ? value : new Error(value), { statusCode: 400, code: 'RELIABLE_RANDOM_REJECTED' })
}

function conflict(message) {
  return Object.assign(new Error(message), { statusCode: 409, code: 'RELIABLE_RANDOM_CONFLICT' })
}

export function reliableRandomSessionFromRow(row, includeConfig = true) {
  const result = { id: Number(row.id), name: row.name, round: Number(row.round_number), closed: Boolean(Number(row.closed)),
    createdAt: new Date(Number(row.created_at_ms)).toISOString() }
  if (!includeConfig) return result
  if (reliableRandomHash(row.config_json) !== row.config_hash) throw new Error('会话配置摘要不匹配，已停止抽取')
  return { ...result, config: JSON.parse(row.config_json), state: JSON.parse(row.state_json) }
}

export function reliableRandomDrawFromRow(row) {
  return { id: Number(row.id), sessionId: Number(row.session_id), round: Number(row.round_number),
    algorithm: row.algorithm, guaranteed: Boolean(Number(row.guaranteed)), snapshotHash: row.snapshot_hash,
    createdAt: new Date(Number(row.created_at_ms)).toISOString(),
    ...(row.result_json === undefined ? {} : JSON.parse(row.result_json)) }
}

/** 重演仅使用记录自带的完整输入，绝不读取当前候选或会话状态。摘要校验不等同公证签名。 */
export function verifyReliableRandomSnapshot(snapshotJson, snapshotHash, resultJson) {
  if (reliableRandomHash(snapshotJson) !== snapshotHash) throw new Error('抽取快照摘要不匹配，不能重演')
  const snapshot = JSON.parse(snapshotJson)
  if (snapshot.version !== 1 || !supportsReliableAlgorithm(snapshot.algorithm)) throw new Error('不支持该历史抽取算法版本')
  const replayed = executeReliableDraw(snapshot.config, snapshot.beforeState, snapshot.seed, snapshot.algorithm)
  if (!isDeepStrictEqual(replayed, snapshot.expectedResult)
    || (resultJson !== undefined && !isDeepStrictEqual(replayed, JSON.parse(resultJson)))) throw new Error('历史重演结果不一致')
  return replayed
}

async function loadSession(conn, id, lock = false) {
  const [rows] = await conn.execute(`SELECT ${SESSION_COLUMNS} FROM reliable_random_sessions
    WHERE id = ? AND OCTET_LENGTH(config_json) <= ? AND OCTET_LENGTH(state_json) <= ? LIMIT 1${lock && conn.driver !== 'sqlite' ? ' FOR UPDATE' : ''}`,
  [id, HISTORY_JSON_MAX_BYTES, HISTORY_JSON_MAX_BYTES])
  if (!rows[0]) throw new Error('抽取会话不存在或超过读取预算')
  return rows[0]
}

async function previousDraw(conn, key, sessionId) {
  const [rows] = await conn.execute(`SELECT ${DRAW_COLUMNS} FROM reliable_random_draws
    WHERE request_id = ? AND OCTET_LENGTH(result_json) <= ? LIMIT 1`, [key, HISTORY_JSON_MAX_BYTES])
  if (!rows[0]) return null
  if (Number(rows[0].session_id) !== sessionId) throw conflict('同一请求标识不能用于不同的抽取会话')
  return reliableRandomDrawFromRow(rows[0])
}

export function createReliableRandomRepository(ctx) {
  const withReadConn = ctx.withConfiguredReadConn ?? ctx.withConfiguredConn
  const limits = { ...RELIABLE_RANDOM_LIMITS, ...ctx.reliableRandomLimits }
  async function createdRequest(conn, key, hash) {
    const [rows] = await conn.execute(`SELECT ${SESSION_COLUMNS} FROM reliable_random_sessions
      WHERE request_id = ? AND OCTET_LENGTH(config_json) <= ? AND OCTET_LENGTH(state_json) <= ? LIMIT 1`, [key, HISTORY_JSON_MAX_BYTES, HISTORY_JSON_MAX_BYTES])
    if (!rows[0]) return null
    if (rows[0].request_hash !== hash) throw conflict('同一请求标识不能用于不同的名称或抽取配置')
    return reliableRandomSessionFromRow(rows[0])
  }

  return {
    async create_reliable_random_session(payload) {
      const key = requestId(payload.requestId)
      const name = typeof payload.input?.name === 'string' ? payload.input.name.trim() : ''
      if (!name || name.length > 240) throw rejected('抽取会话名称必须为 1-240 个字符')
      if (payload.input?.seed !== undefined || payload.seed !== undefined) throw rejected('严格抽取的随机种子由服务端生成')
      let config
      try { config = normalizeReliableConfig(payload.input, { maxCandidates: HISTORY_MAX_CANDIDATES }) } catch (error) { throw rejected(error) }
      const hash = reliableRandomHash({ name, config })
      return ctx.withConfiguredConn(async (conn) => {
        const existing = await createdRequest(conn, key, hash)
        if (existing) return existing
        // 仅新会话应用当前预算；旧请求仍须先核对完整规范化配置的摘要。
        if (config.candidates.length > limits.candidates) throw rejected(`候选数量必须为 1 至 ${limits.candidates}`)
        const configJson = jsonWithinBudget(config, limits.snapshotBytes, '候选配置')
        const configHash = reliableRandomHash(configJson)
        const createdAt = Date.now(), stateJson = JSON.stringify(initialReliableState())
        try {
          const [inserted] = await conn.execute(`INSERT INTO reliable_random_sessions
            (request_id, request_hash, name, config_json, config_hash, state_json, round_number, closed, created_at_ms)
            VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`, [key, hash, name, configJson, configHash, stateJson, createdAt])
          return reliableRandomSessionFromRow({ id: inserted.insertId, name, config_json: configJson, config_hash: configHash,
            state_json: stateJson, round_number: 0, closed: 0, created_at_ms: createdAt })
        } catch (error) {
          if (error?.code !== 'ER_DUP_ENTRY') throw error
          const previous = await createdRequest(conn, key, hash)
          if (!previous) throw error
          return previous
        }
      })
    },

    async list_reliable_random_sessions(payload = {}) {
      const { limit, beforeId } = paging(payload)
      return withReadConn(async (conn) => {
        const [rows] = await conn.execute(`SELECT id, name, round_number, closed, created_at_ms FROM reliable_random_sessions
          ${beforeId === null ? '' : 'WHERE id < ?'} ORDER BY id DESC LIMIT ?`, beforeId === null ? [limit + 1] : [beforeId, limit + 1])
        return { items: rows.slice(0, limit).map(row => reliableRandomSessionFromRow(row, false)), hasMore: rows.length > limit }
      })
    },

    async get_reliable_random_session(payload) {
      return withReadConn(async (conn) => reliableRandomSessionFromRow(await loadSession(conn, positiveId(payload.id))))
    },

    async draw_reliable_random(payload) {
      const sessionId = positiveId(payload.sessionId, '抽取会话编号'), key = requestId(payload.requestId)
      if (payload.seed !== undefined) throw rejected('严格抽取的随机种子由服务端生成')
      return ctx.withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          // MySQL 行锁跨进程共享，SQLite 既有 BEGIN IMMEDIATE 串行写入；历史与占额一次提交。
          const row = await loadSession(conn, sessionId, true)
          const existing = await previousDraw(conn, key, sessionId)
          if (existing) { await conn.commit(); return existing }
          if (Number(row.closed)) throw conflict('该抽取会话已关闭，历史仍可重演')
          const session = reliableRandomSessionFromRow(row)
          if (session.state.round !== session.round) throw new Error('抽取会话轮次状态不一致')
          const seed = randomBytes(32).toString('hex')
          let result
          // 引擎拒绝发生在写入前，可让客户端安全修正输入或换用新的请求标识。
          try { result = executeReliableDraw(session.config, session.state, seed) } catch (error) { throw rejected(error) }
          const resultJson = jsonWithinBudget(result, limits.resultBytes, '抽取结果')
          const snapshotJson = jsonWithinBudget({ version: 1, algorithm: result.algorithm, config: session.config,
            beforeState: session.state, seed, expectedResult: result }, limits.snapshotBytes, '完整重演快照')
          const stateJson = jsonWithinBudget(result.nextState, limits.snapshotBytes, '抽取状态')
          const snapshotHash = reliableRandomHash(snapshotJson), createdAt = Date.now()
          const [inserted] = await conn.execute(`INSERT INTO reliable_random_draws
            (session_id, request_id, round_number, algorithm, snapshot_json, snapshot_hash, result_json, guaranteed, created_at_ms)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [sessionId, key, result.nextState.round, result.algorithm, snapshotJson, snapshotHash,
            resultJson, result.guaranteed ? 1 : 0, createdAt])
          await conn.execute('UPDATE reliable_random_sessions SET state_json = ?, round_number = ? WHERE id = ?', [stateJson, result.nextState.round, sessionId])
          await conn.commit()
          return reliableRandomDrawFromRow({ id: inserted.insertId, session_id: sessionId, round_number: result.nextState.round,
            algorithm: result.algorithm, result_json: resultJson, snapshot_hash: snapshotHash, guaranteed: result.guaranteed ? 1 : 0, created_at_ms: createdAt })
        } catch (error) {
          await conn.rollback()
          if (error?.code !== 'ER_DUP_ENTRY') throw error
          const existing = await previousDraw(conn, key, sessionId)
          if (!existing) throw error
          return existing
        }
      })
    },

    async list_reliable_random_draws(payload) {
      const sessionId = positiveId(payload.sessionId, '抽取会话编号'), { limit, beforeId } = paging(payload)
      return withReadConn(async (conn) => {
        const [rows] = await conn.execute(`SELECT id, session_id, round_number, algorithm, snapshot_hash, guaranteed, created_at_ms
          FROM reliable_random_draws WHERE session_id = ?${beforeId === null ? '' : ' AND id < ?'} ORDER BY id DESC LIMIT ?`,
        beforeId === null ? [sessionId, limit + 1] : [sessionId, beforeId, limit + 1])
        return { items: rows.slice(0, limit).map(reliableRandomDrawFromRow), hasMore: rows.length > limit }
      })
    },

    async replay_reliable_random_draw(payload) {
      const id = positiveId(payload.id)
      return withReadConn(async (conn) => {
        const [rows] = await conn.execute(`SELECT ${DRAW_COLUMNS}, snapshot_json FROM reliable_random_draws
          WHERE id = ? AND OCTET_LENGTH(snapshot_json) <= ? AND OCTET_LENGTH(result_json) <= ? LIMIT 1`, [id, HISTORY_JSON_MAX_BYTES, HISTORY_JSON_MAX_BYTES])
        const row = rows[0]
        if (!row) throw new Error('抽取历史不存在或超过重演读取预算')
        const result = verifyReliableRandomSnapshot(row.snapshot_json, row.snapshot_hash, row.result_json)
        if (result.algorithm !== row.algorithm || result.nextState.round !== Number(row.round_number)
          || Number(row.guaranteed) !== Number(result.guaranteed)) throw new Error('抽取历史版本、轮次或必中标记不一致')
        return { verified: true, draw: reliableRandomDrawFromRow(row), result }
      })
    },

    async close_reliable_random_session(payload) {
      const id = positiveId(payload.id)
      return ctx.withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const row = await loadSession(conn, id, true)
          await conn.execute('UPDATE reliable_random_sessions SET closed = 1 WHERE id = ?', [id])
          await conn.commit()
          return reliableRandomSessionFromRow({ ...row, closed: 1 })
        } catch (error) { await conn.rollback(); throw error }
      })
    },
  }
}