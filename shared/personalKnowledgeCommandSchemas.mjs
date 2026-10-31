import { plainObject } from './commandSchemaUtils.mjs'
import { validatePersonalKnowledgeEntries, validatePersonalKnowledgeKind } from './personalKnowledge.mjs'

export const PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS = {
  load_personal_knowledge(payload) {
    const source = plainObject(payload)
    return { kind: validatePersonalKnowledgeKind(source.kind) }
  },
  save_personal_knowledge(payload) {
    const source = plainObject(payload)
    const kind = validatePersonalKnowledgeKind(source.kind)
    if (typeof source.expectedRevision !== 'string' || (source.expectedRevision !== '' && !/^[a-f0-9-]{36}$/i.test(source.expectedRevision))) throw new Error('请先读取个人知识的最新版本再保存')
    return { kind, expectedRevision: source.expectedRevision, entries: validatePersonalKnowledgeEntries(kind, source.entries) }
  },
}