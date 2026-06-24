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

export function buildImportPreviewRows(
  values: string[],
  existingEntries: ImportExistingEntry[],
): ImportPreviewRow[] {
  const existing = new Map(
    existingEntries
      .map((entry) => [importIdentity(entry.value), entry] as const)
      .filter(([key]) => Boolean(key)),
  )
  const seen = new Set<string>()
  return values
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
      return {
        value: entry.value,
        status,
        existingId: matched?.id,
        existingValue: matched?.value,
        enabled: entry.enabled,
        weight: entry.weight,
      }
    })
}

export function mergeTaggedText(current: string, incoming: string) {
  const currentTags = new Set(taggedWords(current))
  const missingTags = taggedWords(incoming).filter((tag) => !currentTags.has(tag))
  return missingTags.length
    ? `${current.trim()} ${missingTags.map((tag) => `#${tag}`).join(' ')}`.trim()
    : current
}

export function importPreviewCounts(rows: ImportPreviewRow[]): ImportPreviewCounts {
  return rows.reduce(
    (counts, row) => {
      if (row.status === 'new') counts.newCount += 1
      if (row.status === 'existing') counts.existingCount += 1
      if (row.status === 'duplicate') counts.duplicateCount += 1
      return counts
    },
    { newCount: 0, existingCount: 0, duplicateCount: 0 },
  )
}

export function importAcceptedCount(
  preview: ImportPreviewState,
  counts = importPreviewCounts(preview.rows),
) {
  if (preview.strategy === 'keep') return preview.rows.length
  if (preview.strategy === 'merge' || preview.strategy === 'replace') {
    return counts.newCount + counts.existingCount
  }
  return counts.newCount
}

function importIdentity(value: string) {
  return value
    .replace(/(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function parseImportLine(rawValue: string) {
  const parts = rawValue
    .split(/\t+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const textParts: string[] = []
  const tags: string[] = []
  let enabled: boolean | undefined
  let weight: number | undefined

  for (const part of parts.length ? parts : [rawValue.trim()]) {
    const weightMatch = part.match(/^weight\s*=\s*(\d+(?:\.\d+)?)$/i)
    if (weightMatch) {
      weight = Number(weightMatch[1])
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
      ? `${text} ${missingTags.map((tag) => `#${tag}`).join(' ')}`.trim()
      : text,
    enabled,
    weight,
  }
}

function taggedWords(...parts: Array<string | null | undefined>) {
  const text = parts.filter(Boolean).join('\n')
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
