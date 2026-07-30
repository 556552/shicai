import { MUTATION_REQUEST_TTL_DAYS } from './config.mjs'
import { createHash } from 'node:crypto'

export function normalizeClientRequestId(value) {
  const requestId = `${value ?? ''}`.trim()
  if (!requestId) return ''
  if (!/^[A-Za-z0-9._:-]{8,80}$/.test(requestId)) throw new Error('保存请求编号不正确')
  return requestId
}

export function mutationRequestHash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export async function mutationRequestAlreadyApplied(conn, { requestId, commandName, requestHash }) {
  if (!requestId) return false
  const [result] = await conn.execute(
    `INSERT IGNORE INTO mutation_requests (request_id, command_name, request_hash)
     VALUES (?, ?, ?)`,
    [requestId, commandName, requestHash],
  )
  if (Number(result.affectedRows ?? 0) > 0) {
    await conn.query(
      `DELETE FROM mutation_requests
       WHERE created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${MUTATION_REQUEST_TTL_DAYS} DAY)
       LIMIT 100`,
    )
    return false
  }

  const [rows] = await conn.execute(
    'SELECT command_name, request_hash FROM mutation_requests WHERE request_id = ? LIMIT 1',
    [requestId],
  )
  const stored = rows[0]
  if (!stored || stored.command_name !== commandName || stored.request_hash !== requestHash) {
    throw new Error('保存请求编号已被不同内容使用')
  }
  return true
}
