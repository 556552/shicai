import { randomUUID } from 'node:crypto'
import { PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS } from '../../shared/personalKnowledgeCommandSchemas.mjs'
import { decodePersonalKnowledgeSnapshot, preparePersonalKnowledgePayload } from '../runtime/command-payload-validation.mjs'
import { withNamedLock } from '../utils/named-lock.mjs'

const updatedAt = (value) => value instanceof Date ? value.toISOString() : value

export function createPersonalKnowledgeRepository(ctx) {
  const { withConfiguredConn, withConfiguredReadConn } = ctx
  const withRead = withConfiguredReadConn ?? withConfiguredConn
  return {
    async load_personal_knowledge(payload) {
      const { kind } = PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS.load_personal_knowledge(payload)
      const row = await withRead(async (conn) => {
        const [rows] = await conn.execute('SELECT revision, entries_json, updated_at FROM personal_knowledge_collections WHERE kind = ?', [kind])
        return rows[0]
      })
      if (!row) return { kind, revision: '', entries: [], updatedAt: null }
      // 完整集合的 JSON 解析和校验在归还连接后执行。
      const entries = await decodePersonalKnowledgeSnapshot(kind, row.entries_json)
      return { kind, revision: row.revision, entries, updatedAt: updatedAt(row.updated_at) }
    },
    async save_personal_knowledge(payload) {
      const prepared = await preparePersonalKnowledgePayload(payload)
      const { kind, entries, expectedRevision } = prepared.payload
      const snapshot = await withRead(async (conn) => {
        const [rows] = await conn.execute('SELECT revision, entries_json FROM personal_knowledge_collections WHERE kind = ?', [kind])
        return rows[0]
      })
      // 保留旧流程对已存内容的完整性校验；损坏集合不能被旧页面悄悄覆盖。
      if (snapshot) await decodePersonalKnowledgeSnapshot(kind, snapshot.entries_json, true)
      // 同类集合的首次创建也受锁保护，避免两个设备同时从空版本开始写入。
      return withConfiguredConn((conn) => withNamedLock(conn, `personal-knowledge:${kind}`, 5, async () => {
        await conn.beginTransaction()
        try {
          // 版本比较只需要窄行；恢复流程也写集合，必须保留当前读和行锁。
          const [rows] = await conn.execute('SELECT revision FROM personal_knowledge_collections WHERE kind = ? FOR UPDATE', [kind])
          const currentRevision = rows[0]?.revision ?? ''
          if (currentRevision !== expectedRevision || currentRevision !== (snapshot?.revision ?? '')) throw Object.assign(new Error('个人知识已在其他设备更新，本次修改未保存。请保留编辑内容，刷新后重新确认。'), {
            code: 'PERSONAL_KNOWLEDGE_CONFLICT', statusCode: 409,
            details: { kind, currentRevision },
          })
          const revision = randomUUID()
          await conn.execute(`INSERT INTO personal_knowledge_collections (kind, revision, entries_json, updated_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            ON DUPLICATE KEY UPDATE revision = VALUES(revision), entries_json = VALUES(entries_json), updated_at = CURRENT_TIMESTAMP`, [kind, revision, prepared.serialized])
          const [saved] = await conn.execute('SELECT updated_at FROM personal_knowledge_collections WHERE kind = ?', [kind])
          await conn.commit()
          return { kind, revision, entries, updatedAt: updatedAt(saved[0].updated_at) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      }))
    },
  }
}