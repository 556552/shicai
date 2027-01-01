import { createCustomFieldEvaluator } from '../../shared/customFields.mjs'

// 只算本轮筛选与配额引用的根公式；依赖仍按完整定义解析，原始候选可安全复用。
export function withRandomFormulas(candidates, schemas, fieldIds) {
  const plans = new Map()
  for (const [groupId, schema] of schemas) {
    const fields = schema.fields.filter((field) => field.type === 'formula' && (!fieldIds || fieldIds.has(field.id)))
    if (fields.length) plans.set(groupId, { schema, fields })
  }
  if (!plans.size) return candidates
  return candidates.map((candidate) => {
    const plan = plans.get(Number(candidate.groupId))
    if (!plan) return candidate
    const evaluate = createCustomFieldEvaluator(candidate, plan.schema)
    const customFields = { ...candidate.customFields }
    for (const field of plan.fields) customFields[field.id] = evaluate(field)
    return { ...candidate, customFields }
  })
}