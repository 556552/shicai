import { plainObject } from './commandSchemaUtils.mjs'
import { validatePersonalKnowledgeEntries, validatePersonalKnowledgeEntryFields, validatePersonalKnowledgeKind } from './personalKnowledge.mjs'

export const PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS = {
  load_personal_knowledge(payload) {
    const source = plainObject(payload)
    return { kind: validatePersonalKnowledgeKind(source.kind) }
  },
  save_personal_knowledge(payload) {
    const source = validatePersonalKnowledgeSaveFields(payload)
    return { ...source, entries: validatePersonalKnowledgeEntries(source.kind, source.entries) }
  },
}

// 服务端可先拒绝无效形状，再把大集合的字节校验和序列化交给有界队列。
export function validatePersonalKnowledgeSaveFields(payload) {
  const source = plainObject(payload)
  const kind = validatePersonalKnowledgeKind(source.kind)
  if (typeof source.expectedRevision !== 'string' || (source.expectedRevision !== '' && !/^[a-f0-9-]{36}$/i.test(source.expectedRevision))) throw new Error('请先读取个人知识的最新版本再保存')
  return { kind, expectedRevision: source.expectedRevision, entries: validatePersonalKnowledgeEntryFields(kind, source.entries) }
}