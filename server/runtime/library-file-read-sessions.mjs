import { createHash, randomBytes } from 'node:crypto'
import { LIBRARY_FILE_READ_SESSION_TTL_MS, LIBRARY_FILE_READ_SESSION_LIMIT, LIBRARY_FILE_READ_SESSIONS_PER_FILE } from './library-file-config.mjs'
import { withNamedLock } from '../utils/named-lock.mjs'
import { httpError } from '../utils/errors.mjs'

export async function createLibraryFileReadSessionsSchema(conn) {
  await conn.query(`CREATE TABLE IF NOT EXISTS library_file_read_sessions (
    token_hash CHAR(64) NOT NULL,
    file_id BIGINT UNSIGNED NOT NULL,
    expires_at TIMESTAMP(3) NOT NULL,
    PRIMARY KEY (token_hash),
    KEY idx_library_read_file_expiry (file_id, expires_at),
    KEY idx_library_read_expiry (expires_at),
    CONSTRAINT fk_library_read_file FOREIGN KEY (file_id) REFERENCES library_files(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
}

const valid = (token) => /^[A-Za-z0-9_-]{43}$/.test(token || '')
const hash = (token) => createHash('sha256').update(token).digest('hex')
const timestamp = (milliseconds) => new Date(milliseconds).toISOString().slice(0, 23).replace('T', ' ')

// 已鉴权详情请求续同一个短期 token，跨端 iframe/媒体 URL 不因续期导航；DB 让重启与多实例共享有效期。
export async function renewLibraryReadSession(conn, fileId, previous = '') {
  const now = timestamp(Date.now()), expires = timestamp(Date.now() + LIBRARY_FILE_READ_SESSION_TTL_MS)
  if (valid(previous)) {
    // 已有行（含过期行）仍计入物理配额；原子续期不新增占用，也不返回已被清理的 token。
    const [renewed] = await conn.execute('UPDATE library_file_read_sessions SET expires_at = ? WHERE token_hash = ? AND file_id = ?', [expires, hash(previous), fileId])
    if (Number(renewed.affectedRows) > 0) return previous
  }
  return withNamedLock(conn, 'library-file-read-sessions', 5, async () => {
    let token = valid(previous) ? previous : randomBytes(32).toString('base64url')
    const [[existing]] = await conn.execute('SELECT file_id FROM library_file_read_sessions WHERE token_hash = ? LIMIT 1', [hash(token)])
    if (Number(existing?.file_id) === Number(fileId)) {
      const [renewed] = await conn.execute('UPDATE library_file_read_sessions SET expires_at = ? WHERE token_hash = ? AND file_id = ?', [expires, hash(token), fileId])
      if (Number(renewed.affectedRows) > 0) return token
    }
    if (existing) token = randomBytes(32).toString('base64url')
    // 先回收当前文件的过期槽位，避免全局旧记录积压导致已无人阅读的文件持续返回 429。
    await conn.execute(`DELETE FROM library_file_read_sessions WHERE file_id = ? AND expires_at <= ? LIMIT ${LIBRARY_FILE_READ_SESSIONS_PER_FILE}`, [fileId, now])
    const [expired] = await conn.query('SELECT token_hash FROM library_file_read_sessions WHERE expires_at <= ? ORDER BY expires_at ASC LIMIT 100', [now])
    // SELECT 后其他请求可能已续期，删除时重新核对到期时间。
    if (expired.length) await conn.query(`DELETE FROM library_file_read_sessions WHERE token_hash IN (${expired.map(() => '?').join(',')}) AND expires_at <= ?`, [...expired.map((entry) => entry.token_hash), now])
    const [[count]] = await conn.query('SELECT COUNT(*) AS total_count, SUM(CASE WHEN file_id = ? THEN 1 ELSE 0 END) AS file_count FROM library_file_read_sessions', [fileId])
    if (Number(count.total_count) >= LIBRARY_FILE_READ_SESSION_LIMIT || Number(count.file_count) >= LIBRARY_FILE_READ_SESSIONS_PER_FILE) throw httpError('文件阅读连接达到容量限制，请稍后重试', 429)
    await conn.execute('INSERT INTO library_file_read_sessions (token_hash, file_id, expires_at) VALUES (?, ?, ?)', [hash(token), fileId, expires])
    return token
  })
}

export async function libraryReadSessionAllows(url, withConnection) {
  const fileId = /^\/api\/library-files\/(\d+)\//.exec(url.pathname)?.[1]
  const token = `${url.searchParams.get('ticket') || ''}`.replace(/^session\./, '')
  if (!fileId || !url.searchParams.get('ticket')?.startsWith('session.') || !valid(token)) return false
  return withConnection(async (conn) => {
    const [[session]] = await conn.execute('SELECT file_id FROM library_file_read_sessions WHERE token_hash = ? AND file_id = ? AND expires_at > ? LIMIT 1', [hash(token), Number(fileId), timestamp(Date.now())])
    return Boolean(session)
  })
}