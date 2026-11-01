import { PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS } from '../../shared/personalKnowledgeCommandSchemas.mjs'
import { validatePersonalKnowledgeEntries } from '../../shared/personalKnowledge.mjs'

// 纯数据编解码同时供小载荷和文档 Worker 使用，字段与传输封套预算只保留一套规则。
export function encodePersonalKnowledge(payload, maxBytes) {
  const validated = PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS.save_personal_knowledge(payload)
  const serialized = JSON.stringify(validated.entries)
  if (Buffer.byteLength(serialized) > maxBytes) throw new Error('个人知识超过当前服务容量上限，未保存任何内容')
  return { payload: validated, serialized }
}

export function decodePersonalKnowledge(kind, serialized) {
  return validatePersonalKnowledgeEntries(kind, JSON.parse(serialized))
}