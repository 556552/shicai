export type CustomFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'single_select'
  | 'multi_select'
  | 'boolean'
  | 'url'
  | 'image'
  | 'relation'
  | 'formula'

export type CustomFieldValue = string | number | boolean | string[] | number[] | null

export type CustomFieldDefinition = {
  id: string
  name: string
  type: CustomFieldType
  description?: string
  required?: boolean
  options?: string[]
  relationGroupId?: number | null
  relationTypeKey?: string | null
  formula?: string
  precision?: number
  defaultValue?: CustomFieldValue
  importAliases?: string[]
  searchable?: boolean
  filterable?: boolean
  sortable?: boolean
  groupable?: boolean
  randomEligible?: boolean
  showInList?: boolean
  exportable?: boolean
}

export type MaterialFieldSchema = {
  version: 1
  fields: CustomFieldDefinition[]
  displayTemplate?: string
}

export type CustomFieldOperator =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'not_contains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'empty'
  | 'not_empty'

export type CustomFieldFilter = {
  fieldId: string
  operator: CustomFieldOperator
  value?: CustomFieldValue
}

export type CustomFieldSort = {
  fieldId: string
  direction: 'asc' | 'desc'
}

export type CustomFieldQuota = {
  filter: CustomFieldFilter
  count: number
  label: string
}

type CustomFieldMaterial = {
  id?: number
  title?: string | null
  value?: string
  itemType?: string
  customFields?: Record<string, CustomFieldValue> | null
}

export const EMPTY_MATERIAL_FIELD_SCHEMA: MaterialFieldSchema = Object.freeze({
  version: 1,
  fields: [],
})

const FIELD_TYPES = new Set<CustomFieldType>([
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

const FILTER_OPERATOR_TOKENS: Array<[string, CustomFieldOperator]> = [
  ['!=', 'neq'],
  ['>=', 'gte'],
  ['<=', 'lte'],
  ['!~', 'not_contains'],
  ['=', 'eq'],
  ['>', 'gt'],
  ['<', 'lt'],
  ['~', 'contains'],
]
const FILTER_OPERATORS = new Set<CustomFieldOperator>(FILTER_OPERATOR_TOKENS.map(([, operator]) => operator).concat(['empty', 'not_empty']))

export function createCustomFieldId(name = 'field') {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'field'
  const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replaceAll('-', '').slice(0, 10)
    : Math.random().toString(36).slice(2, 12)
  return `${base}_${suffix}`
}

export function normalizeMaterialFieldSchema(value: unknown): MaterialFieldSchema {
  const source = isRecord(value) ? value : {}
  const seenIds = new Set<string>()
  const seenNames = new Set<string>()
  const fields = Array.isArray(source.fields)
    ? source.fields.flatMap((entry, index) => {
        if (!isRecord(entry)) return []
        const name = safeText(entry.name).trim().slice(0, 80)
        const type = FIELD_TYPES.has(entry.type as CustomFieldType) ? entry.type as CustomFieldType : 'text'
        if (!name) return []
        let id = normalizeFieldId(entry.id) || `field_${index + 1}`
        while (seenIds.has(id)) id = `${id}_${index + 1}`
        const normalizedName = name.toLocaleLowerCase()
        if (seenNames.has(normalizedName)) return []
        seenIds.add(id)
        seenNames.add(normalizedName)
        const options = uniqueTexts(entry.options, 100, 120)
        const relationGroupId = positiveInteger(entry.relationGroupId)
        const relationTypeKey = safeText(entry.relationTypeKey).trim().toLowerCase().slice(0, 64)
        const definition: CustomFieldDefinition = {
          id,
          name,
          type,
          description: safeText(entry.description).trim().slice(0, 500) || undefined,
          required: type === 'formula' ? false : Boolean(entry.required),
          options,
          relationGroupId,
          relationTypeKey: /^[a-z][a-z0-9_-]{0,63}$/.test(relationTypeKey) ? relationTypeKey : undefined,
          formula: type === 'formula' ? safeText(entry.formula).trim().slice(0, 1000) : undefined,
          precision: type === 'number' || type === 'formula'
            ? clampInteger(entry.precision, 0, 8, 2)
            : undefined,
          defaultValue: normalizeCustomFieldValue({ type, options }, entry.defaultValue),
          importAliases: uniqueTexts(entry.importAliases, 30, 80),
          searchable: entry.searchable !== false,
          filterable: entry.filterable !== false,
          sortable: entry.sortable !== false,
          groupable: entry.groupable !== false,
          randomEligible: entry.randomEligible !== false,
          showInList: entry.showInList !== false,
          exportable: entry.exportable !== false,
        }
        if (definition.defaultValue === null) delete definition.defaultValue
        if (!definition.options?.length) delete definition.options
        if (!definition.importAliases?.length) delete definition.importAliases
        if (!definition.formula) delete definition.formula
        if (!definition.relationGroupId) delete definition.relationGroupId
        if (!definition.relationTypeKey) delete definition.relationTypeKey
        return [definition]
      })
    : []
  return {
    version: 1,
    fields: fields.slice(0, 100),
    displayTemplate: safeText(source.displayTemplate).trim().slice(0, 2000) || undefined,
  }
}

export function normalizeCustomFieldValues(
  schemaValue: unknown,
  values: unknown,
): Record<string, CustomFieldValue> {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const source = isRecord(values) ? values : {}
  const normalized: Record<string, CustomFieldValue> = {}
  for (const field of schema.fields) {
    if (field.type === 'formula') continue
    const raw = Object.hasOwn(source, field.id) ? source[field.id] : field.defaultValue
    const value = normalizeCustomFieldValue(field, raw)
    if (value !== null && value !== '' && (!Array.isArray(value) || value.length)) normalized[field.id] = value
  }
  return normalized
}

export function normalizeCustomFieldFilters(value: unknown): CustomFieldFilter[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 100).flatMap((entry): CustomFieldFilter[] => {
    if (!isRecord(entry)) return []
    const fieldId = normalizeFieldId(entry.fieldId) || safeText(entry.fieldId).trim().slice(0, 80)
    const operator = FILTER_OPERATORS.has(entry.operator as CustomFieldOperator) ? entry.operator as CustomFieldOperator : 'eq'
    if (!fieldId) return []
    return [{
      fieldId,
      operator,
      ...(!['empty', 'not_empty'].includes(operator) ? { value: normalizeLooseFilterValue(entry.value) } : {}),
    }]
  })
}

export function normalizeCustomFieldValue(
  field: Pick<CustomFieldDefinition, 'type' | 'options'>,
  value: unknown,
): CustomFieldValue {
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
    return [...new Set(values.map(positiveInteger).filter((entry): entry is number => entry !== null))].slice(0, 500)
  }
  if (field.type === 'date') {
    const date = safeText(value).trim()
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN
    return Number.isFinite(parsed) ? date : null
  }
  const text = safeText(value).trim()
  if (field.type === 'single_select' && field.options?.length && !field.options.includes(text)) return null
  if (field.type === 'url' || field.type === 'image') return text.slice(0, 2000)
  return text.slice(0, field.type === 'textarea' ? 100_000 : 5000)
}

export function materialCustomFieldValue(
  item: CustomFieldMaterial,
  field: CustomFieldDefinition,
  schemaValue: unknown,
  visited = new Set<string>(),
): CustomFieldValue {
  if (field.type !== 'formula') return item.customFields?.[field.id] ?? field.defaultValue ?? null
  return createCustomFieldEvaluator(item, normalizeMaterialFieldSchema(schemaValue))(field, visited)
}

// 调用方按素材库规范化一次字段定义，每条素材独立复用它的依赖结果。
export function createCustomFieldEvaluator(item: CustomFieldMaterial, schema: MaterialFieldSchema) {
  // 缓存只属于本次素材求值；循环路径的回退结果不能被其他根字段复用。
  const values = new Map<string, CustomFieldValue>()
  const cycleValues = new Map<string, CustomFieldValue>()
  let cycles = 0
  const evaluate = (field: CustomFieldDefinition, visited = new Set<string>()): CustomFieldValue => {
    if (field.type === 'formula' && visited.has(field.id)) { cycles += 1; return null }
    if (values.has(field.id)) return values.get(field.id)!
    if (field.type !== 'formula') {
      const value = item.customFields?.[field.id] ?? field.defaultValue ?? null
      values.set(field.id, value)
      return value
    }
    if (!field.formula) return null
    const pathKey = `${field.id}:${[...visited].sort().join(',')}`
    if (cycleValues.has(pathKey)) { cycles += 1; return cycleValues.get(pathKey)! }
    visited.add(field.id)
    const previousCycles = cycles
    const replaced = field.formula.replace(/\{([^{}]+)\}/g, (_match, token: string) => {
      const key = safeText(token).trim().toLocaleLowerCase()
      const referenced = schema.fields.find((candidate) => candidate.id.toLocaleLowerCase() === key
        || candidate.name.toLocaleLowerCase() === key
        || candidate.importAliases?.some((alias: string) => alias.toLocaleLowerCase() === key))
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

export function displayCustomFieldValue(value: CustomFieldValue) {
  if (value === null || value === undefined || value === '') return ''
  if (Array.isArray(value)) return value.join('、')
  if (typeof value === 'boolean') return value ? '是' : '否'
  return safeText(value)
}

export function materialCustomFieldEntries(
  item: CustomFieldMaterial,
  schemaValue: unknown,
  options: { listOnly?: boolean } = {},
) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const evaluate = createCustomFieldEvaluator(item, schema)
  return schema.fields
    .filter((field) => !options.listOnly || field.showInList !== false)
    .map((field) => ({
      field,
      value: evaluate(field),
    }))
    .filter((entry) => displayCustomFieldValue(entry.value))
}

export function findCustomField(schemaValue: unknown, fieldIdOrName: unknown) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const key = safeText(fieldIdOrName).trim().toLocaleLowerCase()
  return schema.fields.find((field) =>
    field.id.toLocaleLowerCase() === key ||
    field.name.toLocaleLowerCase() === key ||
    (field.importAliases ?? []).some((alias) => alias.toLocaleLowerCase() === key),
  ) ?? null
}

export function matchesCustomFieldFilters(
  item: CustomFieldMaterial,
  schemaValue: unknown,
  filters: CustomFieldFilter[] | null | undefined,
) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const evaluate = createCustomFieldEvaluator(item, schema)
  return (filters ?? []).every((filter) => {
    const field = findCustomField(schema, filter.fieldId)
    if (!field) return false
    return customFieldValueMatches(evaluate(field), filter)
  })
}

export function customFieldValueMatches(value: CustomFieldValue, filter: CustomFieldFilter) {
  const operator = filter.operator
  const expected = filter.value ?? null
  const empty = value === null || value === '' || (Array.isArray(value) && !value.length)
  if (operator === 'empty') return empty
  if (operator === 'not_empty') return !empty
  if (empty) return false

  const values = Array.isArray(value) ? value.map(safeText) : [safeText(value)]
  const expectedValues = Array.isArray(expected) ? expected.map(safeText) : [safeText(expected)]
  if (operator === 'contains') return expectedValues.some((entry) => values.some((valueEntry) => valueEntry.toLocaleLowerCase().includes(entry.toLocaleLowerCase())))
  if (operator === 'not_contains') return !expectedValues.some((entry) => values.some((valueEntry) => valueEntry.toLocaleLowerCase().includes(entry.toLocaleLowerCase())))
  if (operator === 'eq') return expectedValues.some((entry) => values.some((valueEntry) => valueEntry.toLocaleLowerCase() === entry.toLocaleLowerCase()))
  if (operator === 'neq') return !expectedValues.some((entry) => values.some((valueEntry) => valueEntry.toLocaleLowerCase() === entry.toLocaleLowerCase()))

  const left = safeNumber(Array.isArray(value) ? value[0] : value)
  const right = safeNumber(Array.isArray(expected) ? expected[0] : expected)
  const leftComparable = left ?? Date.parse(safeText(Array.isArray(value) ? value[0] : value))
  const rightComparable = right ?? Date.parse(safeText(Array.isArray(expected) ? expected[0] : expected))
  if (!Number.isFinite(leftComparable) || !Number.isFinite(rightComparable)) return false
  if (operator === 'gt') return leftComparable > rightComparable
  if (operator === 'gte') return leftComparable >= rightComparable
  if (operator === 'lt') return leftComparable < rightComparable
  if (operator === 'lte') return leftComparable <= rightComparable
  return false
}

export function compareMaterialCustomFields(
  left: CustomFieldMaterial,
  right: CustomFieldMaterial,
  schemaValue: unknown,
  sort: CustomFieldSort,
) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const field = findCustomField(schema, sort.fieldId)
  if (!field) return 0
  const leftValue = materialCustomFieldValue(left, field, schema)
  const rightValue = materialCustomFieldValue(right, field, schema)
  const leftNumber = safeNumber(Array.isArray(leftValue) ? leftValue[0] : leftValue)
  const rightNumber = safeNumber(Array.isArray(rightValue) ? rightValue[0] : rightValue)
  const direction = sort.direction === 'desc' ? -1 : 1
  if (leftNumber !== null && rightNumber !== null) return (leftNumber - rightNumber) * direction
  return displayCustomFieldValue(leftValue).localeCompare(displayCustomFieldValue(rightValue), 'zh-Hans-CN', {
    numeric: true,
    sensitivity: 'base',
  }) * direction
}

export function customFieldGroupLabel(
  item: CustomFieldMaterial,
  schemaValue: unknown,
  fieldId: string | null | undefined,
) {
  if (!fieldId) return ''
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const field = findCustomField(schema, fieldId)
  if (!field) return ''
  return displayCustomFieldValue(materialCustomFieldValue(item, field, schema)) || '未填写'
}

export function parseCustomFieldFilterText(
  text: string,
  schemaValue: unknown,
): CustomFieldFilter[] {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  return splitExpressions(text).flatMap((expression): CustomFieldFilter[] => {
    const emptyMatch = expression.match(/^(.+?)\s+(为空|不为空)$/)
    if (emptyMatch) {
      const field = findCustomField(schema, emptyMatch[1])
      return field ? [{ fieldId: field.id, operator: emptyMatch[2] === '为空' ? 'empty' as const : 'not_empty' as const }] : []
    }
    for (const [token, operator] of FILTER_OPERATOR_TOKENS) {
      const index = expression.indexOf(token)
      if (index <= 0) continue
      const field = findCustomField(schema, expression.slice(0, index))
      if (!field) return []
      const rawValue = expression.slice(index + token.length).trim()
      const value = normalizeCustomFieldValue(field, rawValue)
      return value === null ? [] : [{ fieldId: field.id, operator, value }]
    }
    return []
  })
}

export function parseCustomFieldQuotaText(
  text: string,
  schemaValue: unknown,
): CustomFieldQuota[] {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  return splitExpressions(text).flatMap((expression) => {
    const match = expression.match(/^(.*?)(?:[:：])\s*(\d+)$/)
    if (!match) return []
    const filters = parseCustomFieldFilterText(match[1], schema)
    const count = clampInteger(match[2], 1, 10_000, 0)
    if (!filters.length || !count) return []
    const field = findCustomField(schema, filters[0].fieldId)
    return [{
      filter: filters[0],
      count,
      label: `${field?.name ?? filters[0].fieldId}${operatorLabel(filters[0].operator)}${displayCustomFieldValue(filters[0].value ?? null)}`,
    }]
  })
}

export function renderMaterialFieldTemplate(
  template: string,
  item: CustomFieldMaterial,
  schemaValue: unknown,
  index = 0,
  maxLength?: number,
) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const evaluate = createCustomFieldEvaluator(item, schema)
  const fieldValues = new Map<string, string>()
  for (const field of schema.fields) {
    const value = displayCustomFieldValue(evaluate(field))
    fieldValues.set(field.id.toLocaleLowerCase(), value)
    fieldValues.set(field.name.toLocaleLowerCase(), value)
  }
  const resolve = (token: string, rawKey: string) => {
    const key = rawKey.trim().toLocaleLowerCase()
    if (key === '序号' || key === 'index') return String(index + 1)
    if (key === '内容' || key === 'content' || key === 'value' || key === '原文') return safeText(item.value)
    if (key === '标题' || key === 'title') return safeText(item.title)
    if (key === '类型' || key === 'type') return safeText(item.itemType)
    if (key === 'id') return safeText(item.id)
    return fieldValues.get(key) ?? token
  }
  const source = template || '{内容}'
  if (maxLength === undefined) return source.replace(/\{([^{}]+)\}/g, resolve)
  // 按片段计费后才拼接，模板重复占位符不能把有界正文放大成超大字符串。
  const parts: string[] = []
  let length = 0
  let cursor = 0
  const append = (value: string) => {
    length += value.length
    if (length > maxLength) throw new Error('生成结果过长，请减少生成数量或缩短输出模板')
    if (value) parts.push(value)
  }
  for (const match of source.matchAll(/\{([^{}]+)\}/g)) {
    append(source.slice(cursor, match.index))
    append(resolve(match[0], match[1]))
    cursor = match.index + match[0].length
  }
  append(source.slice(cursor))
  return parts.join('')
}

export function materialFieldSearchText(item: CustomFieldMaterial, schemaValue: unknown) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const evaluate = createCustomFieldEvaluator(item, schema)
  return schema.fields
    .filter((field) => field.searchable !== false)
    .map((field) => displayCustomFieldValue(evaluate(field)))
    .filter(Boolean)
    .join(' ')
}

function splitExpressions(text: string) {
  return text.split(/[\n,，;；]+/).map((entry) => entry.trim()).filter(Boolean)
}

function normalizeLooseFilterValue(value: unknown): CustomFieldValue {
  if (Array.isArray(value)) return value.slice(0, 100).map((entry) => safeText(entry).trim().slice(0, 5000))
  if (typeof value === 'boolean' || typeof value === 'number') return value
  return safeText(value).trim().slice(0, 5000)
}

function operatorLabel(operator: CustomFieldOperator) {
  return {
    eq: '=',
    neq: '≠',
    contains: '包含',
    not_contains: '不包含',
    gt: '>',
    gte: '≥',
    lt: '<',
    lte: '≤',
    empty: '为空',
    not_empty: '不为空',
  }[operator]
}

function evaluateArithmetic(expression: string) {
  if (!/^[\d+\-*/().\s]+$/.test(expression) || !/\d/.test(expression)) return null
  const tokens = expression.match(/\d+(?:\.\d+)?|[()+\-*/]/g)
  if (!tokens?.length) return null
  let index = 0
  const parseExpression = (): number | null => {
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
  const parseTerm = (): number | null => {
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
  const parseFactor = (): number | null => {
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

function normalizeFieldId(value: unknown) {
  return safeText(value).trim().replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64)
}

function uniqueTexts(value: unknown, maxItems: number, maxLength: number) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((entry) => safeText(entry).trim().slice(0, maxLength)).filter(Boolean))].slice(0, maxItems)
}

function clampInteger(value: unknown, min: number, max: number, fallback: number) {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}

function positiveInteger(value: unknown) {
  const number = Math.floor(Number(value))
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  return ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
