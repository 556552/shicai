export type ImportTarget = 'materials' | 'quotes'
export type ImportConflictStrategy = 'skip' | 'keep' | 'merge' | 'replace'
export type ImportExistingEntry = {
  id: number
  value: string
}
export type ImportPreviewRow = {
  value: string
  status: 'new' | 'existing' | 'duplicate'
  existingId?: number
  existingValue?: string
  enabled?: boolean
  weight?: number
}
export type ImportPreviewState = {
  target: ImportTarget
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

export function buildImportPreviewRows(
  values: string[],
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
    .map(parseImportLine)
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
      return {
        value: entry.value,
        status,
        existingId: matchedId === null ? undefined : matchedId,
        existingValue: safeText(matched?.value) || undefined,
        enabled: entry.enabled,
        weight: entry.weight,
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

function importIdentity(value: unknown) {
  return safeText(value)
    .replace(/(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function parseImportLine(rawValue: unknown) {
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
  const mergedTags = [...new Set([...taggedWords(text), ...tags])]
  const missingTags = mergedTags.filter((tag) => !taggedWords(text).includes(tag))
  return {
    value: missingTags.length
      ? `${text} ${missingTags.map(
        (tag) => `#${tag}`).join(' ')}`.trim()
      : text,
    enabled,
    weight,
  }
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
