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

// 中文注释：是什么：buildImportPreviewRows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildImportPreviewRows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function buildImportPreviewRows(
  values: string[],
  existingEntries: ImportExistingEntry[],
): ImportPreviewRow[] {
  const sourceValues = Array.isArray(values) ? values : []
  const sourceExistingEntries = Array.isArray(existingEntries) ? existingEntries : []
  const existing = new Map(
    sourceExistingEntries
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((entry) => entry && typeof entry === 'object')
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((entry) => [importIdentity(entry.value), entry] as const)
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter(([key]) => Boolean(key)),
  )
  const seen = new Set<string>()
  return sourceValues
    .map(parseImportLine)
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((entry) => entry.value)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：mergeTaggedText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeTaggedText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function mergeTaggedText(current: string, incoming: string) {
  const currentTags = new Set(taggedWords(current))
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const missingTags = taggedWords(incoming).filter((tag) => !currentTags.has(tag))
  return missingTags.length
    ? `${safeText(current).trim()} ${missingTags.map(
      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
      (tag) => `#${tag}`).join(' ')}`.trim()
    : safeText(current)
}

// 中文注释：是什么：importPreviewCounts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importPreviewCounts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function importPreviewCounts(rows: ImportPreviewRow[]): ImportPreviewCounts {
  const sourceRows = Array.isArray(rows) ? rows : []
  return sourceRows.reduce(
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：importAcceptedCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importAcceptedCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：importIdentity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importIdentity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importIdentity(value: unknown) {
  return safeText(value)
    .replace(/(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

// 中文注释：是什么：parseImportLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseImportLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function parseImportLine(rawValue: unknown) {
  const rawText = safeText(rawValue)
  const parts = rawText
    .split(/\t+/)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const missingTags = mergedTags.filter((tag) => !taggedWords(text).includes(tag))
  return {
    value: missingTags.length
      ? `${text} ${missingTags.map(
        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (tag) => `#${tag}`).join(' ')}`.trim()
      : text,
    enabled,
    weight,
  }
}

// 中文注释：是什么：taggedWords 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 taggedWords 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function taggedWords(...parts: unknown[]) {
  const text = parts.map(safeText).filter(Boolean).join('\n')
  const tags: string[] = []
  const pattern = /(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g
  let match = pattern.exec(text)
  while (match) {
    tags.push(match[2].toLowerCase())
    match = pattern.exec(text)
  }
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...new Set(tags.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, 'zh-Hans-CN'),
  )
}

// 中文注释：是什么：normalizeConflictStrategy 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeConflictStrategy 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeConflictStrategy(value: unknown): ImportConflictStrategy {
  return value === 'keep' || value === 'merge' || value === 'replace' || value === 'skip' ? value : 'skip'
}

// 中文注释：是什么：normalizeImportPreviewCounts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeImportPreviewCounts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeImportPreviewCounts(counts: unknown, rows: ImportPreviewRow[]): ImportPreviewCounts {
  if (!counts || typeof counts !== 'object') return importPreviewCounts(rows)
  const source = counts as Partial<Record<keyof ImportPreviewCounts, unknown>>
  return {
    newCount: safeCount(source.newCount),
    existingCount: safeCount(source.existingCount),
    duplicateCount: safeCount(source.duplicateCount),
  }
}

// 中文注释：是什么：safeCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeCount(value: unknown) {
  return Math.max(0, Math.floor(safeNumber(value) ?? 0))
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

// 中文注释：是什么：safeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}
