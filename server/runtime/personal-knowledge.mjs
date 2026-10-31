import { randomUUID } from 'node:crypto'
import { PERSONAL_KNOWLEDGE_MAX_BYTES, validatePersonalKnowledgeEntries, validatePersonalKnowledgeKind } from '../../shared/personalKnowledge.mjs'
import { MAX_JSON_BODY_BYTES } from './config.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

export const PERSONAL_KNOWLEDGE_SERVER_MAX_BYTES = Math.min(
  PERSONAL_KNOWLEDGE_MAX_BYTES,
  Math.max(1024, MAX_JSON_BODY_BYTES - 64 * 1024),
  readNumberEnv('PERSONAL_KNOWLEDGE_MAX_BYTES', PERSONAL_KNOWLEDGE_MAX_BYTES, { integer: true, min: 1024, max: PERSONAL_KNOWLEDGE_MAX_BYTES }),
)

export async function loadPersonalKnowledge(conn, kind, { forUpdate = false } = {}) {
  validatePersonalKnowledgeKind(kind)
  const [rows] = await conn.execute(`SELECT revision, entries_json, updated_at FROM personal_knowledge_collections WHERE kind = ?${forUpdate ? ' FOR UPDATE' : ''}`, [kind])
  const row = rows[0]
  if (!row) return { kind, revision: '', entries: [], updatedAt: null }
  const entries = validatePersonalKnowledgeEntries(kind, JSON.parse(row.entries_json))
  const updatedAt = row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at
  return { kind, revision: row.revision, entries, updatedAt }
}

// 调用方持有事务；恢复也生成全新修订号，旧页面不能在恢复后覆盖新数据集。
export async function writePersonalKnowledge(conn, kind, entries, { revision = randomUUID() } = {}) {
  validatePersonalKnowledgeEntries(kind, entries)
  const serialized = JSON.stringify(entries)
  if (Buffer.byteLength(serialized) > PERSONAL_KNOWLEDGE_SERVER_MAX_BYTES) throw new Error('个人知识超过当前服务容量上限，未保存任何内容')
  await conn.execute(`
    INSERT INTO personal_knowledge_collections (kind, revision, entries_json, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON DUPLICATE KEY UPDATE revision = VALUES(revision), entries_json = VALUES(entries_json), updated_at = CURRENT_TIMESTAMP
  `, [kind, revision, serialized])
  return loadPersonalKnowledge(conn, kind)
}