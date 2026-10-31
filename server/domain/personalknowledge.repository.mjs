import { PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS } from '../../shared/personalKnowledgeCommandSchemas.mjs'
import { loadPersonalKnowledge, writePersonalKnowledge } from '../runtime/personal-knowledge.mjs'
import { withNamedLock } from '../utils/named-lock.mjs'

export function createPersonalKnowledgeRepository(ctx) {
  const { withConfiguredConn, withConfiguredReadConn } = ctx
  const withRead = withConfiguredReadConn ?? withConfiguredConn
  return {
    async load_personal_knowledge(payload) {
      const { kind } = PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS.load_personal_knowledge(payload)
      return withRead((conn) => loadPersonalKnowledge(conn, kind))
    },
    async save_personal_knowledge(payload) {
      const { kind, entries, expectedRevision } = PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS.save_personal_knowledge(payload)
      // 同类集合的首次创建也受锁保护，避免两个设备同时从空版本开始写入。
      return withConfiguredConn((conn) => withNamedLock(conn, `personal-knowledge:${kind}`, 5, async () => {
        await conn.beginTransaction()
        try {
          // 恢复流程也会写入集合；锁定读取使版本校验与写入共享行锁，不能使用旧的一致性快照。
          const current = await loadPersonalKnowledge(conn, kind, { forUpdate: true })
          if (current.revision !== expectedRevision) throw Object.assign(new Error('个人知识已在其他设备更新，本次修改未保存。请保留编辑内容，刷新后重新确认。'), {
            code: 'PERSONAL_KNOWLEDGE_CONFLICT', statusCode: 409,
            details: { kind, currentRevision: current.revision },
          })
          const result = await writePersonalKnowledge(conn, kind, entries)
          await conn.commit()
          return result
        } catch (error) {
          await conn.rollback()
          throw error
        }
      }))
    },
  }
}