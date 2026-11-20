export type ImportTarget = 'materials' | 'quotes'
export type ImportConflictStrategy = 'skip' | 'keep' | 'merge' | 'replace'
export type ImportExistingEntry = {
  id: number
  value: string
  tags?: string[]
  enabled?: boolean
  weight?: number
  pinned?: boolean
  revision?: number
}
export type ImportIncomingEntry = {
  value: string
  tags?: string[]
  enabled?: boolean
  weight?: number
  pinned?: boolean
}
export type ImportPreviewRow = {
  value: string
  status: 'new' | 'existing' | 'duplicate'
  tags?: string[]
  existingId?: number
  existingValue?: string
  existingTags?: string[]
  existingEnabled?: boolean
  existingWeight?: number
  existingPinned?: boolean
  existingRevision?: number
  enabled?: boolean
  weight?: number
  pinned?: boolean
}
export type ImportPreviewState = {
  target: ImportTarget
  groupId?: number
  fileName: string
  rows: ImportPreviewRow[]
  strategy: ImportConflictStrategy
}
export type ImportPreviewCounts = {
  newCount: number
  existingCount: number
  duplicateCount: number
}

const MAX_IMPORT_PREVIEW_WEIGHT = 1_000_000
const MAX_QUOTE_VALUE_BYTES = 65_535
const MEBIBYTE = 1024 * 1024

export type QuoteImportLimits = {
  maxEntries: number
  maxTextBytes: number
  maxTagsPerItem: number
  maxTotalTags: number
  maxValueBytes: number
}

// 具名读取让构建器只替换使用的配置，避免完整环境对象进入产物。
export const DEFAULT_QUOTE_IMPORT_LIMITS: Readonly<QuoteImportLimits> = Object.freeze({
  maxEntries: configuredQuoteImportLimit(import.meta.env.VITE_QUOTE_IMPORT_MAX_ENTRIES, 100_000, 1, 500_000),
  maxTextBytes: configuredQuoteImportLimit(import.meta.env.VITE_QUOTE_IMPORT_MAX_TEXT_BYTES, 32 * MEBIBYTE, 64 * 1024, 128 * MEBIBYTE),
  maxTagsPerItem: configuredQuoteImportLimit(import.meta.env.VITE_QUOTE_IMPORT_MAX_TAGS_PER_ITEM, 100, 1, 100),
  maxTotalTags: configuredQuoteImportLimit(import.meta.env.VITE_QUOTE_IMPORT_MAX_TOTAL_TAGS, 500_000, 1, 2_000_000),
  maxValueBytes: configuredQuoteImportLimit(import.meta.env.VITE_QUOTE_IMPORT_MAX_VALUE_BYTES, MAX_QUOTE_VALUE_BYTES, 1, MAX_QUOTE_VALUE_BYTES),
})

export function resolveQuoteImportLimits(overrides: Partial<QuoteImportLimits> = {}): QuoteImportLimits {
  return {
    maxEntries: normalizedQuoteImportLimit(overrides.maxEntries, DEFAULT_QUOTE_IMPORT_LIMITS.maxEntries, 500_000),
    maxTextBytes: normalizedQuoteImportLimit(overrides.maxTextBytes, DEFAULT_QUOTE_IMPORT_LIMITS.maxTextBytes, 128 * MEBIBYTE),
    maxTagsPerItem: normalizedQuoteImportLimit(overrides.maxTagsPerItem, DEFAULT_QUOTE_IMPORT_LIMITS.maxTagsPerItem, 100),
    maxTotalTags: normalizedQuoteImportLimit(overrides.maxTotalTags, DEFAULT_QUOTE_IMPORT_LIMITS.maxTotalTags, 2_000_000),
    maxValueBytes: normalizedQuoteImportLimit(overrides.maxValueBytes, DEFAULT_QUOTE_IMPORT_LIMITS.maxValueBytes, MAX_QUOTE_VALUE_BYTES),
  }
}

export function createQuoteImportBudget(overrides: Partial<QuoteImportLimits> = {}) {
  const limits = resolveQuoteImportLimits(overrides)
  let entryCount = 0
  let textBytes = 0
  let tagCount = 0

  return {
    limits,
    addEntry(value: string, tags: unknown[], label: string) {
      entryCount += 1
      if (entryCount > limits.maxEntries) throw new Error(`语录导入条目超过上限 ${limits.maxEntries}`)
      const valueBytes = quoteImportTextByteLength(value)
      if (valueBytes > limits.maxValueBytes) {
        throw new Error(`${label}内容超过 ${limits.maxValueBytes} 字节`)
      }
      if (tags.length > limits.maxTagsPerItem) {
        throw new Error(`${label}标签超过上限 ${limits.maxTagsPerItem}`)
      }
      tagCount += tags.length
      if (tagCount > limits.maxTotalTags) throw new Error(`语录导入标签总数超过上限 ${limits.maxTotalTags}`)
      textBytes += valueBytes
      for (const tag of tags) textBytes += quoteImportTextByteLength(safeText(tag))
      if (textBytes > limits.maxTextBytes) throw new Error(`语录导入文本超过上限 ${limits.maxTextBytes} 字节`)
    },
  }
}

export function buildImportPreviewRows(
  values: Array<string | ImportIncomingEntry>,
  existingEntries: ImportExistingEntry[],
): ImportPreviewRow[] {
  const sourceValues = Array.isArray(values) ? values : []
  const sourceExistingEntries = Array.isArray(existingEntries) ? existingEntries : []
  const existing = new Map(
    sourceExistingEntries
      .filter((entry) => entry && typeof entry === 'object')
      .map((entry) => [importIdentity(entry.value), entry] as const)
      .filter(([key]) => Boolean(key)),
  )
  const seen = new Set<string>()
  return sourceValues
    .map(normalizeImportEntry)
    .filter((entry) => entry.value)
    .map((entry) => {
      const key = importIdentity(entry.value)
      const matched = existing.get(key)
      const status: ImportPreviewRow['status'] = matched
        ? 'existing'
        : seen.has(key)
          ? 'duplicate'
          : 'new'
      seen.add(key)
      const matchedId = safeNumber(matched?.id)
      const matchedWeight = safeNumber(matched?.weight)
      const matchedRevision = Math.trunc(safeNumber(matched?.revision) ?? 0)
      return {
        value: entry.value,
        status,
        tags: entry.tags,
        existingId: matchedId === null ? undefined : matchedId,
        existingValue: safeText(matched?.value) || undefined,
        existingTags: Array.isArray(matched?.tags) ? normalizeTags(matched.tags) : undefined,
        existingEnabled: typeof matched?.enabled === 'boolean' ? matched.enabled : undefined,
        existingWeight: matchedWeight === null ? undefined : matchedWeight,
        existingPinned: typeof matched?.pinned === 'boolean' ? matched.pinned : undefined,
        existingRevision: matchedRevision > 0 ? matchedRevision : undefined,
        enabled: entry.enabled,
        weight: entry.weight,
        pinned: entry.pinned,
      }
    })
}

/** 识别石才语录库 v1 归档；其他 JSON 继续交给通用文本导入兼容层。 */
export function parseQuoteLibraryArchive(
  content: unknown,
  fileName = '',
  limitOverrides: Partial<QuoteImportLimits> = {},
): ImportIncomingEntry[] | null {
  const text = safeText(content)
  if (!/\S/.test(text) || (!/\.json$/i.test(safeText(fileName)) && !/^\s*\{/.test(text))) return null
  const budget = createQuoteImportBudget(limitOverrides)
  if (quoteImportTextByteLength(text) > budget.limits.maxTextBytes) {
    throw new Error(`语录库 JSON 超过上限 ${budget.limits.maxTextBytes} 字节`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const archive = parsed as Record<string, unknown>
  if (archive.format !== 'shicai.quote-library') return null
  if (archive.version !== 1) throw new Error('不支持该语录库 JSON 版本')
  if (!Array.isArray(archive.items)) throw new Error('语录库 JSON 缺少条目列表')
  if (archive.items.length > budget.limits.maxEntries) {
    throw new Error(`语录库 JSON 条目超过上限 ${budget.limits.maxEntries}`)
  }
  return archive.items.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`语录库 JSON 第 ${index + 1} 条格式不正确`)
    }
    const source = item as Record<string, unknown>
    const value = typeof source.value === 'string' ? source.value : ''
    if (!value.trim()) throw new Error(`语录库 JSON 第 ${index + 1} 条内容为空`)
    if (source.tags !== undefined && !Array.isArray(source.tags)) {
      throw new Error(`语录库 JSON 第 ${index + 1} 条标签格式不正确`)
    }
    const tags = source.tags ?? []
    budget.addEntry(value, tags as unknown[], `语录库 JSON 第 ${index + 1} 条`)
    if (source.enabled !== undefined && typeof source.enabled !== 'boolean') {
      throw new Error(`语录库 JSON 第 ${index + 1} 条启用状态不正确`)
    }
    if (source.pinned !== undefined && typeof source.pinned !== 'boolean') {
      throw new Error(`语录库 JSON 第 ${index + 1} 条置顶状态不正确`)
    }
    const weight = source.weight === undefined ? 1 : safeNumber(source.weight)
    if (weight === null || weight < 0 || weight > MAX_IMPORT_PREVIEW_WEIGHT) {
      throw new Error(`语录库 JSON 第 ${index + 1} 条权重不正确`)
    }
    return {
      value,
      tags: normalizeTags(tags as unknown[]),
      enabled: source.enabled === undefined ? true : source.enabled,
      weight: Math.round(weight * 1000) / 1000,
      pinned: source.pinned === true,
    }
  })
}

export function mergeTaggedText(current: string, incoming: string) {
  const currentTags = new Set(taggedWords(current))
  const missingTags = taggedWords(incoming).filter((tag) => !currentTags.has(tag))
  return missingTags.length
    ? `${safeText(current).trim()} ${missingTags.map(
      (tag) => `#${tag}`).join(' ')}`.trim()
    : safeText(current)
}

export function importPreviewCounts(rows: ImportPreviewRow[]): ImportPreviewCounts {
  const sourceRows = Array.isArray(rows) ? rows : []
  return sourceRows.reduce(
    (counts, row) => {
      const status = row && typeof row === 'object'
        ? (row as Partial<ImportPreviewRow>).status
        : undefined
      if (status === 'new') counts.newCount += 1
      if (status === 'existing') counts.existingCount += 1
      if (status === 'duplicate') counts.duplicateCount += 1
      return counts
    },
    { newCount: 0, existingCount: 0, duplicateCount: 0 },
  )
}

export function importAcceptedCount(
  preview: ImportPreviewState,
  counts?: ImportPreviewCounts,
) {
  const sourcePreview = preview && typeof preview === 'object'
    ? preview
    : { target: 'materials' as const, fileName: '', rows: [], strategy: 'skip' as const }
  const sourceRows = Array.isArray(sourcePreview.rows) ? sourcePreview.rows : []
  const sourceCounts = normalizeImportPreviewCounts(counts, sourceRows)
  const strategy = normalizeConflictStrategy(sourcePreview.strategy)
  if (strategy === 'keep') return sourceRows.length
  if (strategy === 'merge' || strategy === 'replace') {
    return sourceCounts.newCount + sourceCounts.existingCount
  }
  return sourceCounts.newCount
}

export function normalizeImportEntry(value: string | ImportIncomingEntry) {
  return typeof value === 'string' ? parseImportLine(value) : normalizeIncomingEntry(value)
}

export function importIdentity(value: unknown) {
  return safeText(value)
    .replace(/(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function parseImportLine(rawValue: unknown): ImportIncomingEntry {
  const rawText = safeText(rawValue)
  const parts = rawText
    .split(/\t+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const textParts: string[] = []
  const tags: string[] = []
  let enabled: boolean | undefined
  let weight: number | undefined

  for (const part of parts.length ? parts : [rawText.trim()]) {
    const weightMatch = part.match(/^weight\s*=\s*(\d+(?:\.\d+)?)$/i)
    if (weightMatch) {
      const parsedWeight = safeNumber(weightMatch[1])
      weight = parsedWeight === null ? undefined : Math.min(MAX_IMPORT_PREVIEW_WEIGHT, parsedWeight)
      continue
    }
    const enabledMatch = part.match(/^(enabled|启用)\s*=\s*(true|false|1|0|是|否)$/i)
    if (enabledMatch) {
      enabled = /^(true|1|是)$/i.test(enabledMatch[2])
      continue
    }
    const partTags = taggedWords(part)
    if (partTags.length && part.replace(/(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g, '').trim() === '') {
      tags.push(...partTags)
      continue
    }
    textParts.push(part)
  }

  const text = textParts.join('\t').trim()
  // 正文标签只扫描一次；仅补充标签列中尚未出现的项，保留跨列的首次出现顺序。
  const textTags = new Set(taggedWords(text))
  const missingTags = [...new Set(tags)].filter((tag) => !textTags.has(tag))
  return {
    value: missingTags.length
      ? `${text} ${missingTags.map(
        (tag) => `#${tag}`).join(' ')}`.trim()
      : text,
    enabled,
    weight,
  }
}

function normalizeIncomingEntry(value: unknown): ImportIncomingEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { value: '' }
  const source = value as Partial<ImportIncomingEntry>
  const weight = safeNumber(source.weight)
  return {
    value: safeText(source.value),
    ...(Array.isArray(source.tags) ? { tags: normalizeTags(source.tags) } : {}),
    ...(typeof source.enabled === 'boolean' ? { enabled: source.enabled } : {}),
    ...(weight === null ? {} : { weight: Math.max(0, Math.min(MAX_IMPORT_PREVIEW_WEIGHT, weight)) }),
    ...(typeof source.pinned === 'boolean' ? { pinned: source.pinned } : {}),
  }
}

function normalizeTags(value: unknown[]) {
  const tags = value.map(safeText).map((tag) => tag.replace(/^#+/, '').trim().toLowerCase())
  if (tags.some((tag) => !/^[A-Za-z0-9_\-\u4e00-\u9fa5]{1,32}$/.test(tag))) {
    throw new Error('语录库 JSON 包含格式不正确的标签')
  }
  return [...new Set(tags)]
}

function taggedWords(...parts: unknown[]) {
  const text = parts.map(safeText).filter(Boolean).join('\n')
  const tags: string[] = []
  const pattern = /(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g
  let match = pattern.exec(text)
  while (match) {
    tags.push(match[2].toLowerCase())
    match = pattern.exec(text)
  }
  return [...new Set(tags.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, 'zh-Hans-CN'),
  )
}

function normalizeConflictStrategy(value: unknown): ImportConflictStrategy {
  return value === 'keep' || value === 'merge' || value === 'replace' || value === 'skip' ? value : 'skip'
}

function normalizeImportPreviewCounts(counts: unknown, rows: ImportPreviewRow[]): ImportPreviewCounts {
  if (!counts || typeof counts !== 'object') return importPreviewCounts(rows)
  const source = counts as Partial<Record<keyof ImportPreviewCounts, unknown>>
  return {
    newCount: safeCount(source.newCount),
    existingCount: safeCount(source.existingCount),
    duplicateCount: safeCount(source.duplicateCount),
  }
}

function safeCount(value: unknown) {
  return Math.max(0, Math.floor(safeNumber(value) ?? 0))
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
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

export function quoteImportTextByteLength(value: string) {
  let bytes = 0
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x7f) {
      bytes += 1
    } else if (code <= 0x7ff) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        index += 1
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return bytes
}

function configuredQuoteImportLimit(configuredValue: unknown, fallback: number, minimum: number, maximum: number) {
  const value = Number(configuredValue)
  if (!Number.isFinite(value) || value <= 0) return fallback
  return Math.min(maximum, Math.max(minimum, Math.trunc(value)))
}

function normalizedQuoteImportLimit(value: unknown, fallback: number, maximum: number) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return fallback
  return Math.min(maximum, Math.max(1, Math.trunc(number)))
}
