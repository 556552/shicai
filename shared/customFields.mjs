const FIELD_TYPES = new Set([
  'text',
  'textarea',
  'number',
  'date',
  'single_select',
  'multi_select',
  'boolean',
  'url',
  'image',
  'relation',
  'formula',
])
const FILTER_OPERATORS = new Set(['eq', 'neq', 'contains', 'not_contains', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty'])
const FILTER_OPERATOR_TOKENS = [['!=', 'neq'], ['>=', 'gte'], ['<=', 'lte'], ['!~', 'not_contains'], ['=', 'eq'], ['>', 'gt'], ['<', 'lt'], ['~', 'contains']]

export const EMPTY_MATERIAL_FIELD_SCHEMA = Object.freeze({ version: 1, fields: [] })

export function normalizeMaterialFieldSchema(value) {
  const source = isRecord(value) ? value : {}
  const seenIds = new Set()
  const seenNames = new Set()
  const fields = Array.isArray(source.fields)
    ? source.fields.flatMap((entry, index) => {
      if (!isRecord(entry)) return []
      const name = safeText(entry.name).trim().slice(0, 80)
      const type = FIELD_TYPES.has(entry.type) ? entry.type : 'text'
      if (!name) return []
      let id = normalizeFieldId(entry.id) || `field_${index + 1}`
      while (seenIds.has(id)) id = `${id}_${index + 1}`
      const normalizedName = name.toLocaleLowerCase()
      if (seenNames.has(normalizedName)) return []
      seenIds.add(id)
      seenNames.add(normalizedName)
      const options = uniqueTexts(entry.options, 100, 120)
      const definition = {
        id,
        name,
        type,
        description: safeText(entry.description).trim().slice(0, 500) || undefined,
        required: type === 'formula' ? false : Boolean(entry.required),
        options,
        relationGroupId: positiveInteger(entry.relationGroupId),
        relationTypeKey: /^[a-z][a-z0-9_-]{0,63}$/.test(safeText(entry.relationTypeKey).trim().toLowerCase())
          ? safeText(entry.relationTypeKey).trim().toLowerCase().slice(0, 64)
          : undefined,
        formula: type === 'formula' ? safeText(entry.formula).trim().slice(0, 1000) : undefined,
        precision: type === 'number' || type === 'formula' ? clampInteger(entry.precision, 0, 8, 2) : undefined,
        importAliases: uniqueTexts(entry.importAliases, 30, 80),
        searchable: entry.searchable !== false,
        filterable: entry.filterable !== false,
        sortable: entry.sortable !== false,
        groupable: entry.groupable !== false,
        randomEligible: entry.randomEligible !== false,
        showInList: entry.showInList !== false,
        exportable: entry.exportable !== false,
      }
      const defaultValue = normalizeCustomFieldValue(definition, entry.defaultValue)
      if (defaultValue !== null) definition.defaultValue = defaultValue
      return [Object.fromEntries(Object.entries(definition).filter(([, fieldValue]) =>
        fieldValue !== undefined && fieldValue !== null && (!Array.isArray(fieldValue) || fieldValue.length),
      ))]
    })
    : []
  return {
    version: 1,
    fields: fields.slice(0, 100),
    ...(safeText(source.displayTemplate).trim() ? { displayTemplate: safeText(source.displayTemplate).trim().slice(0, 2000) } : {}),
  }
}

export function normalizeCustomFieldValues(schemaValue, values, options = {}) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const source = isRecord(values) ? values : {}
  const normalized = {}
  for (const field of schema.fields) {
    if (field.type === 'formula') continue
    const raw = Object.hasOwn(source, field.id) ? source[field.id] : field.defaultValue
    const value = normalizeCustomFieldValue(field, raw)
    if (value !== null && value !== '' && (!Array.isArray(value) || value.length)) normalized[field.id] = value
    if (options.requireRequired && field.required && (value === null || value === '' || (Array.isArray(value) && !value.length))) {
      throw new Error(`自定义字段“${field.name}”不能为空`)
    }
  }
  return normalized
}

export function normalizeCustomFieldValue(field, value) {
  if (value === null || value === undefined || value === '') return null
  if (field.type === 'number') {
    const number = safeNumber(value)
    return number === null ? null : Math.max(-1_000_000_000_000, Math.min(1_000_000_000_000, number))
  }
  if (field.type === 'boolean') {
    if (typeof value === 'boolean') return value
    const text = safeText(value).trim().toLowerCase()
    if (['true', '1', 'yes', '是', '启用'].includes(text)) return true
    if (['false', '0', 'no', '否', '停用'].includes(text)) return false
    return null
  }
  if (field.type === 'multi_select') {
    const allowed = new Set(field.options ?? [])
    const values = Array.isArray(value) ? value : safeText(value).split(/[,，;；|]/)
    return uniqueTexts(values, 100, 120).filter((entry) => !allowed.size || allowed.has(entry))
  }
  if (field.type === 'relation') {
    const values = Array.isArray(value) ? value : safeText(value).split(/[,，;；|\s]+/)
    return [...new Set(values.map(positiveInteger).filter(Boolean))].slice(0, 500)
  }
  if (field.type === 'date') {
    const date = safeText(value).trim()
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(`${date}T00:00:00Z`)) ? date : null
  }
  const text = safeText(value).trim()
  if (field.type === 'single_select' && field.options?.length && !field.options.includes(text)) return null
  if (field.type === 'url' || field.type === 'image') return text.slice(0, 2000)
  return text.slice(0, field.type === 'textarea' ? 100_000 : 5000)
}

export function normalizeCustomFieldFilters(value) {
  if (!Array.isArray(value)) return []
  return value.slice(0, 100).flatMap((entry) => {
    if (!isRecord(entry)) return []
    const fieldId = normalizeFieldId(entry.fieldId) || safeText(entry.fieldId).trim().slice(0, 80)
    const operator = FILTER_OPERATORS.has(entry.operator) ? entry.operator : 'eq'
    if (!fieldId) return []
    return [{
      fieldId,
      operator,
      ...(!['empty', 'not_empty'].includes(operator) ? { value: normalizeLooseFilterValue(entry.value) } : {}),
    }]
  })
}

export function materialCustomFieldValue(item, field, schemaValue, visited = new Set()) {
  if (field.type !== 'formula') return item?.customFields?.[field.id] ?? field.defaultValue ?? null
  return createCustomFieldEvaluator(item, normalizeMaterialFieldSchema(schemaValue))(field, visited)
}

// 调用方按素材库规范化一次字段定义，每条素材独立复用它的依赖结果。
export function createCustomFieldEvaluator(item, schema) {
  // 缓存只属于本次素材求值；循环路径的回退结果不能被其他根字段复用。
  const values = new Map()
  const cycleValues = new Map()
  let cycles = 0
  const evaluate = (field, visited = new Set()) => {
    if (field.type === 'formula' && visited.has(field.id)) { cycles += 1; return null }
    if (values.has(field.id)) return values.get(field.id)
    if (field.type !== 'formula') {
      const value = item?.customFields?.[field.id] ?? field.defaultValue ?? null
      values.set(field.id, value)
      return value
    }
    if (!field.formula) return null
    const pathKey = `${field.id}:${[...visited].sort().join(',')}`
    if (cycleValues.has(pathKey)) { cycles += 1; return cycleValues.get(pathKey) }
    visited.add(field.id)
    const previousCycles = cycles
    const replaced = field.formula.replace(/\{([^{}]+)\}/g, (_match, token) => {
      const key = safeText(token).trim().toLocaleLowerCase()
      const referenced = schema.fields.find((candidate) => candidate.id.toLocaleLowerCase() === key
        || candidate.name.toLocaleLowerCase() === key
        || candidate.importAliases?.some((alias) => alias.toLocaleLowerCase() === key))
      if (!referenced) return ''
      const value = evaluate(referenced, new Set(visited))
      return Array.isArray(value) ? value.join(', ') : safeText(value)
    })
    const arithmetic = evaluateArithmetic(replaced.replace(/^=\s*/, ''))
    const value = arithmetic !== null
      ? Number(arithmetic.toFixed(clampInteger(field.precision, 0, 8, 2)))
      : replaced.trim().slice(0, 5000) || null
    if (cycles === previousCycles) values.set(field.id, value)
    else cycleValues.set(pathKey, value)
    return value
  }
  return evaluate
}

export function matchesCustomFieldFilters(item, schemaValue, filters) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const evaluate = createCustomFieldEvaluator(item, schema)
  return normalizeCustomFieldFilters(filters).every((filter) => {
    const field = findCustomField(schema, filter.fieldId)
    if (!field) return false
    return customFieldValueMatches(evaluate(field), filter)
  })
}

export function compareMaterialCustomFields(left, right, schemaValue, sort) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const field = findCustomField(schema, sort?.fieldId)
  if (!field) return 0
  const leftValue = materialCustomFieldValue(left, field, schema)
  const rightValue = materialCustomFieldValue(right, field, schema)
  const leftNumber = safeNumber(Array.isArray(leftValue) ? leftValue[0] : leftValue)
  const rightNumber = safeNumber(Array.isArray(rightValue) ? rightValue[0] : rightValue)
  const direction = sort?.direction === 'desc' ? -1 : 1
  if (leftNumber !== null && rightNumber !== null) return (leftNumber - rightNumber) * direction
  return displayCustomFieldValue(leftValue).localeCompare(displayCustomFieldValue(rightValue), 'zh-Hans-CN', {
    numeric: true,
    sensitivity: 'base',
  }) * direction
}

export function materialFieldSearchText(item, schemaValue) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const evaluate = createCustomFieldEvaluator(item, schema)
  return schema.fields
    .filter((field) => field.searchable !== false)
    .map((field) => displayCustomFieldValue(evaluate(field)))
    .filter(Boolean)
    .join(' ')
}

export function customFieldGroupLabel(item, schemaValue, fieldId) {
  const field = findCustomField(schemaValue, fieldId)
  return field ? displayCustomFieldValue(materialCustomFieldValue(item, field, schemaValue)) || '未填写' : ''
}

export function renderMaterialFieldTemplate(template, item, schemaValue, index = 0) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const evaluate = createCustomFieldEvaluator(item, schema)
  const values = new Map()
  for (const field of schema.fields) {
    const value = displayCustomFieldValue(evaluate(field))
    values.set(field.id.toLocaleLowerCase(), value)
    values.set(field.name.toLocaleLowerCase(), value)
  }
  return (safeText(template) || '{内容}').replace(/\{([^{}]+)\}/g, (token, rawKey) => {
    const key = safeText(rawKey).trim().toLocaleLowerCase()
    if (key === '序号' || key === 'index') return String(index + 1)
    if (['内容', 'content', 'value', '原文'].includes(key)) return safeText(item?.value)
    if (key === '标题' || key === 'title') return safeText(item?.title)
    if (key === '类型' || key === 'type') return safeText(item?.itemType)
    if (key === 'id') return safeText(item?.id)
    return values.get(key) ?? token
  })
}

export function mergeMaterialFieldSchemas(targetValue, sourceValue) {
  const target = normalizeMaterialFieldSchema(targetValue)
  const source = normalizeMaterialFieldSchema(sourceValue)
  const fields = [...target.fields]
  const idMap = {}
  for (const sourceField of source.fields) {
    const sameIdIndex = fields.findIndex((field) => field.id === sourceField.id)
    const sameId = fields[sameIdIndex]
    if (sameId && compatibleMaterialFields(sameId, sourceField)) {
      fields[sameIdIndex] = mergeCompatibleMaterialFields(sameId, sourceField)
      idMap[sourceField.id] = sameId.id
      continue
    }
    const compatibleIndex = fields.findIndex((field) =>
      field.name.toLocaleLowerCase() === sourceField.name.toLocaleLowerCase() &&
      compatibleMaterialFields(field, sourceField),
    )
    const compatible = fields[compatibleIndex]
    if (compatible) {
      fields[compatibleIndex] = mergeCompatibleMaterialFields(compatible, sourceField)
      idMap[sourceField.id] = compatible.id
      continue
    }
    let field = sameId
      ? { ...sourceField, id: nextMergedFieldId(sourceField.id, fields) }
      : sourceField
    if (fields.some((entry) => entry.name.toLocaleLowerCase() === sourceField.name.toLocaleLowerCase())) {
      const baseName = `${sourceField.name}（合并）`.slice(0, 80)
      let name = baseName
      let index = 2
      while (fields.some((entry) => entry.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        name = `${baseName} ${index}`.slice(0, 80)
        index += 1
      }
      field = { ...sourceField, name }
    }
    fields.push(field)
    idMap[sourceField.id] = field.id
  }
  return {
    schema: normalizeMaterialFieldSchema({
      ...target,
      fields,
      displayTemplate: target.displayTemplate || source.displayTemplate,
    }),
    idMap,
  }
}

function compatibleMaterialFields(left, right) {
  if (left.type !== right.type) return false
  if (left.type === 'relation') {
    return positiveInteger(left.relationGroupId) === positiveInteger(right.relationGroupId)
      && safeText(left.relationTypeKey || 'related') === safeText(right.relationTypeKey || 'related')
  }
  if (left.type === 'formula') {
    return safeText(left.formula).trim() === safeText(right.formula).trim()
  }
  return true
}

function mergeCompatibleMaterialFields(target, source) {
  return {
    ...target,
    options: [...new Set([...(target.options ?? []), ...(source.options ?? [])])].slice(0, 100),
    importAliases: [...new Set([...(target.importAliases ?? []), ...(source.importAliases ?? [])])].slice(0, 30),
  }
}

function nextMergedFieldId(sourceId, fields) {
  const used = new Set(fields.map((field) => field.id))
  const base = `${sourceId || 'field'}_merged`.slice(0, 64)
  if (!used.has(base)) return base
  for (let index = 2; index <= 9999; index += 1) {
    const suffix = `_${index}`
    const candidate = `${base.slice(0, 64 - suffix.length)}${suffix}`
    if (!used.has(candidate)) return candidate
  }
  throw new Error('自定义字段冲突过多，无法生成唯一字段 ID')
}

export function remapCustomFieldValues(values, idMap) {
  const source = isRecord(values) ? values : {}
  return Object.fromEntries(Object.entries(source).map(([fieldId, value]) => [idMap?.[fieldId] ?? fieldId, value]))
}

export function findCustomField(schemaValue, fieldIdOrName) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const key = safeText(fieldIdOrName).trim().toLocaleLowerCase()
  return schema.fields.find((field) =>
    field.id.toLocaleLowerCase() === key ||
    field.name.toLocaleLowerCase() === key ||
    (field.importAliases ?? []).some((alias) => alias.toLocaleLowerCase() === key),
  ) ?? null
}

export function displayCustomFieldValue(value) {
  if (value === null || value === undefined || value === '') return ''
  if (Array.isArray(value)) return value.join('、')
  if (typeof value === 'boolean') return value ? '是' : '否'
  return safeText(value)
}

export function parseCustomFieldFilterText(text, schemaValue) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  return safeText(text).split(/[\n,，;；]+/).map((entry) => entry.trim()).filter(Boolean).flatMap((expression) => {
    const emptyMatch = expression.match(/^(.+?)\s+(为空|不为空)$/)
    if (emptyMatch) {
      const field = findCustomField(schema, emptyMatch[1])
      return field ? [{ fieldId: field.id, operator: emptyMatch[2] === '为空' ? 'empty' : 'not_empty' }] : []
    }
    for (const [token, operator] of FILTER_OPERATOR_TOKENS) {
      const index = expression.indexOf(token)
      if (index <= 0) continue
      const field = findCustomField(schema, expression.slice(0, index))
      if (!field) return []
      const value = normalizeCustomFieldValue(field, expression.slice(index + token.length).trim())
      return value === null ? [] : [{ fieldId: field.id, operator, value }]
    }
    return []
  })
}

export function customFieldValueMatches(value, filter) {
  const expected = filter.value ?? null
  const empty = value === null || value === '' || (Array.isArray(value) && !value.length)
  if (filter.operator === 'empty') return empty
  if (filter.operator === 'not_empty') return !empty
  if (empty) return false
  const values = Array.isArray(value) ? value.map(safeText) : [safeText(value)]
  const expectedValues = Array.isArray(expected) ? expected.map(safeText) : [safeText(expected)]
  if (filter.operator === 'contains') return expectedValues.some((entry) => values.some((current) => current.toLocaleLowerCase().includes(entry.toLocaleLowerCase())))
  if (filter.operator === 'not_contains') return !expectedValues.some((entry) => values.some((current) => current.toLocaleLowerCase().includes(entry.toLocaleLowerCase())))
  if (filter.operator === 'eq') return expectedValues.some((entry) => values.some((current) => current.toLocaleLowerCase() === entry.toLocaleLowerCase()))
  if (filter.operator === 'neq') return !expectedValues.some((entry) => values.some((current) => current.toLocaleLowerCase() === entry.toLocaleLowerCase()))
  const left = safeNumber(Array.isArray(value) ? value[0] : value) ?? Date.parse(safeText(Array.isArray(value) ? value[0] : value))
  const right = safeNumber(Array.isArray(expected) ? expected[0] : expected) ?? Date.parse(safeText(Array.isArray(expected) ? expected[0] : expected))
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false
  if (filter.operator === 'gt') return left > right
  if (filter.operator === 'gte') return left >= right
  if (filter.operator === 'lt') return left < right
  if (filter.operator === 'lte') return left <= right
  return false
}

function evaluateArithmetic(expression) {
  if (!/^[\d+\-*/().\s]+$/.test(expression) || !/\d/.test(expression)) return null
  const tokens = expression.match(/\d+(?:\.\d+)?|[()+\-*/]/g)
  if (!tokens?.length) return null
  let index = 0
  const parseExpression = () => {
    let value = parseTerm()
    if (value === null) return null
    while (tokens[index] === '+' || tokens[index] === '-') {
      const operator = tokens[index++]
      const right = parseTerm()
      if (right === null) return null
      value = operator === '+' ? value + right : value - right
    }
    return value
  }
  const parseTerm = () => {
    let value = parseFactor()
    if (value === null) return null
    while (tokens[index] === '*' || tokens[index] === '/') {
      const operator = tokens[index++]
      const right = parseFactor()
      if (right === null || (operator === '/' && right === 0)) return null
      value = operator === '*' ? value * right : value / right
    }
    return value
  }
  const parseFactor = () => {
    if (tokens[index] === '-') {
      index += 1
      const value = parseFactor()
      return value === null ? null : -value
    }
    if (tokens[index] === '(') {
      index += 1
      const value = parseExpression()
      if (tokens[index] !== ')') return null
      index += 1
      return value
    }
    const value = Number(tokens[index])
    if (!Number.isFinite(value)) return null
    index += 1
    return value
  }
  const value = parseExpression()
  return value !== null && index === tokens.length && Number.isFinite(value) ? value : null
}

function normalizeLooseFilterValue(value) {
  if (Array.isArray(value)) return value.slice(0, 100).map((entry) => normalizeLooseFilterValue(entry))
  if (typeof value === 'boolean' || typeof value === 'number') return value
  return safeText(value).trim().slice(0, 5000)
}

function normalizeFieldId(value) {
  return safeText(value).trim().replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64)
}

function uniqueTexts(value, maxItems, maxLength) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((entry) => safeText(entry).trim().slice(0, maxLength)).filter(Boolean))].slice(0, maxItems)
}

function clampInteger(value, min, max, fallback) {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}

function positiveInteger(value) {
  const number = Math.floor(Number(value))
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

function safeNumber(value) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function safeText(value) {
  if (value === null || value === undefined) return ''
  if (['string', 'number', 'boolean', 'bigint'].includes(typeof value)) return String(value)
  return ''
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
