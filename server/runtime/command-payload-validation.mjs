import { validatePersonalKnowledgeSaveFields } from '../../shared/personalKnowledgeCommandSchemas.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { runDocumentTask } from './document-task-client.mjs'
import { encodePersonalKnowledge, decodePersonalKnowledge } from './personal-knowledge-codec.mjs'
import { PERSONAL_KNOWLEDGE_SERVER_MAX_BYTES } from './personal-knowledge.mjs'

const WORKER_CHARACTER_THRESHOLD = 64 * 1024
const preparedKnowledge = new WeakMap()

function largeCollection(entries) {
  if (!Array.isArray(entries)) return false
  let length = 0
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    for (const value of Object.values(entry)) {
      if (typeof value === 'string') length += value.length
      else if (Array.isArray(value)) for (const text of value) length += text.length
      if (length >= WORKER_CHARACTER_THRESHOLD) return true
    }
    if (length >= WORKER_CHARACTER_THRESHOLD) return true
  }
  return false
}

export async function preparePersonalKnowledgePayload(payload) {
  const existing = payload && preparedKnowledge.get(payload)
  if (existing) return existing
  const validated = validatePersonalKnowledgeSaveFields(payload)
  // 已验证字段只有原始值和短字符串数组，浅拷贝可安全复用不可变的长正文字符串。
  const snapshot = { ...validated, entries: validated.entries.map((entry) => Object.freeze(Object.fromEntries(
    Object.entries(entry).map(([key, value]) => [key, Array.isArray(value) ? Object.freeze([...value]) : value]),
  ))) }
  Object.freeze(snapshot.entries)
  Object.freeze(snapshot)
  const serialized = largeCollection(snapshot.entries)
    ? await runDocumentTask({ operation: 'knowledge-encode', payload: snapshot, maxBytes: PERSONAL_KNOWLEDGE_SERVER_MAX_BYTES })
    : encodePersonalKnowledge(snapshot, PERSONAL_KNOWLEDGE_SERVER_MAX_BYTES).serialized
  // 只缓存新建且冻结的服务端快照；调用者原始对象的后续编辑仍需重新校验。
  const prepared = { payload: snapshot, serialized }
  preparedKnowledge.set(prepared.payload, prepared)
  return prepared
}

export async function decodePersonalKnowledgeSnapshot(kind, serialized, validateOnly = false) {
  return serialized.length >= WORKER_CHARACTER_THRESHOLD
    ? runDocumentTask({ operation: 'knowledge-decode', kind, serialized, validateOnly })
    : decodePersonalKnowledge(kind, serialized)
}

export async function validateServerCommandPayload(command, payload) {
  return command === 'save_personal_knowledge'
    ? (await preparePersonalKnowledgePayload(payload)).payload
    : validateCommandPayload(command, payload)
}