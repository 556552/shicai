import type { CustomFieldValue } from './customFields'
import { displayCustomFieldValue, findCustomField, materialCustomFieldValue, normalizeCustomFieldValue, normalizeMaterialFieldSchema } from './customFields'

export type CustomFieldImportEntry = {
  value: string
  title?: string | null
  enabled?: boolean
  weight?: number
  customFields: Record<string, CustomFieldValue>
}

export type CustomFieldColumnTarget = 'ignore' | 'value' | 'title' | 'enabled' | 'weight' | `field:${string}`

export type CustomFieldTable = {
  headers: string[]
  rows: string[][]
}

const NATIVE_ALIASES: Record<Exclude<CustomFieldColumnTarget, `field:${string}` | 'ignore'>, string[]> = {
  value: ['内容', '素材', '正文', 'value', 'content'],
  title: ['标题', '名称', '题目', 'title', 'name'],
  enabled: ['启用', '状态', 'enabled', 'active'],
  weight: ['权重', 'weight'],
}

export function parseDelimitedTable(text: string, delimiter?: string): CustomFieldTable {
  const source = text.replace(/^\uFEFF/, '')
  const separator = delimiter ?? detectDelimiter(source)
  const records: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (character === '"') {
      if (quoted && source[index + 1] === '"') {
        cell += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (character === separator && !quoted) {
      row.push(cell)
      cell = ''
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && source[index + 1] === '\n') index += 1
      row.push(cell)
      if (row.some((value) => value.trim())) records.push(row)
      row = []
      cell = ''
    } else {
      cell += character
    }
  }
  row.push(cell)
  if (row.some((value) => value.trim())) records.push(row)
  const headers = uniqueHeaders(records.shift() ?? [])
  return { headers, rows: records.map((record) => headers.map((_header, index) => record[index] ?? '')) }
}

export async function readCustomFieldTable(file: File): Promise<CustomFieldTable> {
  const extension = file.name.split('.').pop()?.toLocaleLowerCase()
  if (extension === 'xlsx' || extension === 'xls') {
    const { readSheet } = await import('read-excel-file/browser')
    const records = await readSheet(file)
    const rows = records.map((record) => record.map(cellText))
    const headers = uniqueHeaders(rows.shift() ?? [])
    return { headers, rows: rows.map((record) => headers.map((_header, index) => record[index] ?? '')) }
  }
  return parseDelimitedTable(await file.text(), extension === 'tsv' ? '\t' : undefined)
}

export function suggestCustomFieldMappings(headers: string[], schemaValue: unknown) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  return Object.fromEntries(headers.map((header) => {
    const key = header.trim().toLocaleLowerCase()
    for (const [target, aliases] of Object.entries(NATIVE_ALIASES)) {
      if (aliases.some((alias) => alias.toLocaleLowerCase() === key)) return [header, target]
    }
    const field = findCustomField(schema, header)
    return [header, field ? `field:${field.id}` : 'ignore']
  })) as Record<string, CustomFieldColumnTarget>
}

export function mapCustomFieldRows(
  table: CustomFieldTable,
  mappings: Record<string, CustomFieldColumnTarget>,
  schemaValue: unknown,
): CustomFieldImportEntry[] {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  return table.rows.flatMap((row) => {
    const entry: CustomFieldImportEntry = { value: '', customFields: {} }
    for (const [index, header] of table.headers.entries()) {
      const target = mappings[header] ?? 'ignore'
      const value = row[index]?.trim() ?? ''
      if (!value || target === 'ignore') continue
      if (target === 'value') entry.value = value
      else if (target === 'title') entry.title = value
      else if (target === 'enabled') entry.enabled = !['false', '0', '否', '停用'].includes(value.toLocaleLowerCase())
      else if (target === 'weight') entry.weight = Number.isFinite(Number(value)) ? Number(value) : 1
      else {
        const field = findCustomField(schema, target.slice(6))
        if (!field || field.type === 'formula') continue
        const normalized = normalizeCustomFieldValue(field, value)
        if (normalized !== null && normalized !== '') entry.customFields[field.id] = normalized
      }
    }
    if (!entry.value) entry.value = entry.title?.trim() ?? ''
    return entry.value ? [entry] : []
  })
}

export function exportCustomFieldCsv(items: Array<{
  id?: number
  title?: string | null
  value?: string
  enabled?: boolean
  weight?: number
  customFields?: Record<string, CustomFieldValue>
}>, schemaValue: unknown, includeHeader = true) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const fields = schema.fields.filter((field) => field.exportable !== false)
  const rows = [
    ...(includeHeader ? [['ID', '标题', '内容', '启用', '权重', ...fields.map((field) => field.name)]] : []),
    ...items.map((item) => [
      item.id ?? '',
      item.title ?? '',
      item.value ?? '',
      item.enabled === false ? '否' : '是',
      item.weight ?? 1,
      ...fields.map((field) => displayCustomFieldValue(materialCustomFieldValue(item, field, schema))),
    ]),
  ]
  return `${includeHeader ? '\uFEFF' : ''}${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`
}

function detectDelimiter(text: string) {
  const line = text.split(/\r?\n/, 1)[0] ?? ''
  const candidates = [',', '\t', '，', ';']
  return candidates.sort((left, right) => line.split(right).length - line.split(left).length)[0]
}

function uniqueHeaders(values: string[]) {
  const used = new Set<string>()
  return values.map((value, index) => {
    const base = value.trim() || `列 ${index + 1}`
    let name = base
    let suffix = 2
    while (used.has(name.toLocaleLowerCase())) name = `${base} ${suffix++}`
    used.add(name.toLocaleLowerCase())
    return name
  })
}

function cellText(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return scalarText(value)
}

function csvCell(value: unknown) {
  let text = scalarText(value)
  // 中文注释：避免导出的 CSV 被表格软件当作公式执行。
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

function scalarText(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') return String(value)
  return ''
}
