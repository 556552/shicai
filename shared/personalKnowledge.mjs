// 个人扩展保留原始字段，不截断或修补数据；同步和备份共用同一校验边界。
export const PERSONAL_KNOWLEDGE_MAX_BYTES = 24 * 1024 * 1024
export const PERSONAL_KNOWLEDGE_KINDS = Object.freeze(['ai', 'exam'])
const AI_TEXT = { id: 120, title: 160, category: 60, summary: 500, body: 80_000, sourceLabel: 120, sourceUrl: 2_000 }
const EXAM_TEXT = { id: 100, title: 120, categoryId: 60, summary: 1_200, boundary: 1_200, rationale: 1_200, sourceNote: 1_000 }
const EXAM_LISTS = { aliases: [12, 80], steps: [20, 500], keywords: [24, 60], formats: [7, 20], evidenceIds: [0, 0] }
export const PERSONAL_KNOWLEDGE_EXAM_CATEGORY_IDS = Object.freeze(['literacy', 'blueprint', 'diagnosis', 'retrieval', 'spacing', 'interleaving', 'feedback', 'explanation', 'simulation', 'pacing', 'guessing', 'review', 'objective', 'quantitative', 'written', 'anxiety', 'wellbeing', 'metacognition', 'formats', 'equity', 'myths'])
const EXAM_CATEGORIES = new Set(PERSONAL_KNOWLEDGE_EXAM_CATEGORY_IDS)
const EXAM_FORMATS = new Set(['通用', '选择题', '主观题', '数理题', '开卷', '口试/实操', '机考'])

export function validatePersonalKnowledgeKind(value) {
  if (!PERSONAL_KNOWLEDGE_KINDS.includes(value)) throw new Error('个人知识类型不正确')
  return value
}

function validateText(value, field, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error(`个人知识字段 ${field} 无效或超限，未保存任何内容`)
}

function validateList(value, field, maxCount, maxLength) {
  if (!Array.isArray(value) || value.length > maxCount || new Set(value).size !== value.length) throw new Error(`个人知识字段 ${field} 无效或超限`)
  for (const item of value) validateText(item, field, maxLength, true)
}

export function validatePersonalKnowledgeEntryFields(kind, entries) {
  validatePersonalKnowledgeKind(kind)
  const maximum = kind === 'ai' ? 2_000 : 500
  if (!Array.isArray(entries) || entries.length > maximum) throw new Error(`个人知识最多保存 ${maximum} 条`)
  const ids = new Set()
  const textFields = kind === 'ai' ? AI_TEXT : EXAM_TEXT
  const lists = kind === 'ai' ? { tags: [16, 32] } : EXAM_LISTS
  const allowedFields = new Set([...Object.keys(textFields), ...Object.keys(lists), 'createdAt', 'updatedAt', ...(kind === 'exam' ? ['classic', 'evidenceLevel', 'origin'] : [])])
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).some((field) => !allowedFields.has(field))) throw new Error('个人知识包含无效字段或较新版本的内容，请升级后重试')
    for (const [field, max] of Object.entries(textFields)) validateText(entry[field], field, max, ['id', 'title', 'summary', 'category', 'categoryId', 'body'].includes(field))
    if (!entry.id.startsWith(kind === 'ai' ? 'custom:' : 'custom-') || ids.has(entry.id)) throw new Error('个人知识编号无效或重复')
    ids.add(entry.id)
    for (const [field, [count, length]] of Object.entries(lists)) validateList(entry[field], field, count, length)
    for (const field of ['createdAt', 'updatedAt']) {
      validateText(entry[field], field, 40, true)
      if (!Number.isFinite(Date.parse(entry[field]))) throw new Error('个人知识时间格式不正确')
    }
    if (kind === 'ai' && entry.sourceUrl) {
      let url
      try { url = new URL(entry.sourceUrl) } catch { throw new Error('个人知识来源链接不正确') }
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error('个人知识来源链接需要使用 http 或 https')
    }
    if (kind === 'exam' && (!EXAM_CATEGORIES.has(entry.categoryId) || !entry.steps.length || !entry.formats.length || entry.formats.some((format) => !EXAM_FORMATS.has(format)) || entry.classic !== false || entry.origin !== 'custom' || entry.evidenceLevel !== 'limited')) throw new Error('应试个人扩展的内容或证据状态不正确')
  }
  return entries
}

export function validatePersonalKnowledgeEntries(kind, entries) {
  validatePersonalKnowledgeEntryFields(kind, entries)
  // 字节上限包含现有 JSON 导出封套，保证同步成功的集合仍可独立导出、导入。
  const transfer = { format: 'shicai-local-knowledge', version: 1, kind, entries }
  if (new TextEncoder().encode(JSON.stringify(transfer)).byteLength > PERSONAL_KNOWLEDGE_MAX_BYTES) throw new Error('个人知识集合超过 24 MiB 上限，未保存任何内容')
  return entries
}