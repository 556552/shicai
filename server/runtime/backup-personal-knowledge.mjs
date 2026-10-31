import { randomUUID } from 'node:crypto'
import { PERSONAL_KNOWLEDGE_KINDS, validatePersonalKnowledgeKind, validatePersonalKnowledgeEntries } from '../../shared/personalKnowledge.mjs'

/** 备份只携带内容；运行中的修订号不迁移到其他工作区。 */
export function prepareBackupPersonalKnowledge(backup) {
  if (backup.personalKnowledge === undefined) return null
  if (!Array.isArray(backup.personalKnowledge) || backup.personalKnowledge.length > PERSONAL_KNOWLEDGE_KINDS.length) {
    throw new Error('备份个人知识集合格式不正确')
  }
  const kinds = new Set()
  return backup.personalKnowledge.map((source) => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('备份个人知识集合格式不正确')
    const kind = validatePersonalKnowledgeKind(source.kind)
    if (kinds.has(kind)) throw new Error('备份个人知识集合重复')
    kinds.add(kind)
    return { kind, entries: validatePersonalKnowledgeEntries(kind, source.entries) }
  })
}

export async function loadBackupPersonalKnowledge(conn) {
  const [rows] = await conn.query('SELECT kind, entries_json FROM personal_knowledge_collections ORDER BY kind')
  return prepareBackupPersonalKnowledge({ personalKnowledge: rows.map((row) => {
    let entries
    try { entries = JSON.parse(row.entries_json) } catch { throw new Error('服务端个人知识无法解析，未生成不完整备份') }
    return { kind: row.kind, entries }
  }) })
}

export async function restoreBackupPersonalKnowledge(conn, prepared) {
  const byKind = new Map((prepared ?? []).map((collection) => [collection.kind, collection.entries]))
  const rows = PERSONAL_KNOWLEDGE_KINDS.map((kind) => [kind, randomUUID(), JSON.stringify(byKind.get(kind) ?? [])])
  // 旧备份不拥有个人知识域：只轮换修订；显式集合则完整替换，缺省种类恢复为空。
  // 空集合也保留新修订，防止恢复前读取到“尚无集合”的客户端再次提交旧内容。
  await conn.query(`INSERT INTO personal_knowledge_collections (kind, revision, entries_json) VALUES ?
    ON DUPLICATE KEY UPDATE revision = VALUES(revision)${prepared === null ? '' : ', entries_json = VALUES(entries_json), updated_at = CURRENT_TIMESTAMP'}`, [rows])
}