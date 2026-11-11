import { isDeepStrictEqual } from 'node:util'
import { initialReliableState, normalizeReliableConfig } from './reliable-random-engine.mjs'
import { reliableRandomHash, verifyReliableRandomSnapshot } from '../domain/reliablerandom.repository.mjs'

const SESSION_COLUMNS = ['request_id', 'request_hash', 'name', 'config_json', 'config_hash', 'state_json', 'round_number', 'closed', 'created_at_ms']
const DRAW_COLUMNS = ['request_id', 'round_number', 'algorithm', 'snapshot_json', 'snapshot_hash', 'result_json', 'guaranteed', 'created_at_ms']
const MAX_JSON_BYTES = 16 * 1024 * 1024 - 1

export async function loadBackupReliableRandom(conn) {
  const [sessions] = await conn.query(`SELECT id, ${SESSION_COLUMNS.join(', ')} FROM reliable_random_sessions ORDER BY id`)
  const [draws] = await conn.query(`SELECT session_id, ${DRAW_COLUMNS.join(', ')} FROM reliable_random_draws ORDER BY session_id, round_number`)
  return { version: 1, sessions, draws }
}

function integer(value, min = 0) {
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < min) throw new Error('严格抽奖备份编号或计数无效')
  return number
}

function timestamp(value) {
  if (!Number.isFinite(new Date(integer(value)).getTime())) throw new Error('严格抽奖备份时间无效')
}

function requestId(value) {
  if (typeof value !== 'string' || !/^[a-z0-9._:-]{8,120}$/.test(value)) throw new Error('严格抽奖备份请求编号无效')
}

function json(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > MAX_JSON_BYTES) throw new Error('严格抽奖备份快照超过存储预算')
  return JSON.parse(value)
}

/** 先验完整历史链，再允许恢复写入；旧备份没有此领域时不触碰现有抽奖账本。 */
export function prepareReliableRandomRestore(backup) {
  const data = backup.reliableRandom
  if (data === undefined) return []
  if (!data || data.version !== 1 || !Array.isArray(data.sessions) || !Array.isArray(data.draws)) throw new Error('严格抽奖备份格式不正确')
  const sessions = new Map(), requests = new Set(), drawRequests = new Set()
  for (const row of data.sessions) {
    if (!row || typeof row !== 'object') throw new Error('严格抽奖备份会话无效')
    const id = integer(row.id, 1)
    requestId(row.request_id)
    if (sessions.has(id) || requests.has(row.request_id)) throw new Error('严格抽奖备份会话重复')
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 240) throw new Error('严格抽奖备份名称无效')
    const config = json(row.config_json), state = json(row.state_json)
    normalizeReliableConfig(config, { maxCandidates: 1_000_000 })
    if (reliableRandomHash(row.config_json) !== row.config_hash || reliableRandomHash({ name: row.name, config }) !== row.request_hash) throw new Error('严格抽奖备份配置摘要不一致')
    integer(row.round_number); timestamp(row.created_at_ms)
    if (![0, 1].includes(Number(row.closed))) throw new Error('严格抽奖备份关闭状态无效')
    sessions.set(id, { row, config, state, draws: [], cursor: initialReliableState() })
    requests.add(row.request_id)
  }
  for (const row of data.draws) {
    if (!row || typeof row !== 'object') throw new Error('严格抽奖备份历史无效')
    const session = sessions.get(integer(row.session_id, 1))
    requestId(row.request_id)
    if (!session || drawRequests.has(row.request_id)) throw new Error('严格抽奖备份历史来源缺失或请求重复')
    timestamp(row.created_at_ms)
    const snapshot = json(row.snapshot_json)
    json(row.result_json)
    const result = verifyReliableRandomSnapshot(row.snapshot_json, row.snapshot_hash, row.result_json)
    if (row.algorithm !== result.algorithm || integer(row.round_number, 1) !== result.nextState.round
      || Number(row.guaranteed) !== Number(result.guaranteed) || !isDeepStrictEqual(snapshot.config, session.config)) throw new Error('严格抽奖备份历史与会话不一致')
    session.draws.push({ row, snapshot, result })
    drawRequests.add(row.request_id)
  }
  for (const session of sessions.values()) {
    session.draws.sort((a, b) => Number(a.row.round_number) - Number(b.row.round_number))
    for (const draw of session.draws) {
      if (!isDeepStrictEqual(draw.snapshot.beforeState, session.cursor)) throw new Error('严格抽奖备份历史链不连续')
      session.cursor = draw.result.nextState
    }
    if (!isDeepStrictEqual(session.state, session.cursor) || Number(session.row.round_number) !== session.cursor.round) throw new Error('严格抽奖备份最终名额与历史不一致')
  }
  return [...sessions.values()]
}

/** 调用者持有恢复事务。只合并一致的历史前缀，绝不让旧备份撤销已经确认的中奖或重新打开会话。 */
export async function restoreBackupReliableRandom(conn, sessions) {
  const lock = conn.driver === 'sqlite' ? '' : ' FOR UPDATE'
  for (const session of sessions) {
    const source = session.row
    const [rows] = await conn.execute(`SELECT id, request_hash, state_json, round_number, closed FROM reliable_random_sessions WHERE request_id = ?${lock}`, [source.request_id])
    let current = rows[0]
    if (!current) {
      const [inserted] = await conn.execute(`INSERT INTO reliable_random_sessions (${SESSION_COLUMNS.join(', ')}) VALUES (${SESSION_COLUMNS.map(() => '?').join(', ')})`, SESSION_COLUMNS.map((column) => source[column]))
      current = { id: inserted.insertId, round_number: 0, closed: Number(source.closed) }
    } else if (current.request_hash !== source.request_hash) throw new Error('现有抽奖会话与备份配置冲突，恢复已取消')
    // 与会话保持同一次当前读，避免恢复事务此前建立的旧快照遗漏刚提交的中奖。
    const [existing] = await conn.execute(`SELECT request_id, round_number, snapshot_hash FROM reliable_random_draws WHERE session_id = ? ORDER BY round_number${lock}`, [current.id])
    if (existing.length !== Number(current.round_number)) throw new Error('现有抽奖会话历史不完整，恢复已取消')
    for (let index = 0; index < Math.min(existing.length, session.draws.length); index += 1) {
      const saved = existing[index], restored = session.draws[index].row
      if (Number(saved.round_number) !== index + 1 || saved.request_id !== restored.request_id || saved.snapshot_hash !== restored.snapshot_hash) throw new Error('现有抽奖历史与备份分叉，恢复已取消')
    }
    if (existing.length < session.draws.length && current.state_json !== undefined
      && !isDeepStrictEqual(JSON.parse(current.state_json), session.draws[existing.length].snapshot.beforeState)) throw new Error('现有抽奖名额与备份不一致，恢复已取消')
    // 每条完整快照可能很大，逐条参数化写入避免拼接产生超大 SQL 包。
    for (const draw of session.draws.slice(existing.length)) {
      await conn.execute(`INSERT INTO reliable_random_draws (session_id, ${DRAW_COLUMNS.join(', ')}) VALUES (?, ${DRAW_COLUMNS.map(() => '?').join(', ')})`, [current.id, ...DRAW_COLUMNS.map((column) => draw.row[column])])
    }
    const closed = Number(current.closed) || Number(source.closed)
    if (existing.length <= session.draws.length) {
      await conn.execute('UPDATE reliable_random_sessions SET state_json = ?, round_number = ?, closed = ? WHERE id = ?', [source.state_json, source.round_number, closed, current.id])
    } else {
      await conn.execute('UPDATE reliable_random_sessions SET closed = ? WHERE id = ?', [closed, current.id])
    }
  }
}