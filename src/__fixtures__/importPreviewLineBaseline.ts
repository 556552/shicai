// 标签扫描复用前的原始行解析实现，保留为输出和元数据的差分基线。
import type { ImportIncomingEntry } from '../importPreview'

const MAX_IMPORT_PREVIEW_WEIGHT = 1_000_000

export function parseImportLine(rawValue: unknown): ImportIncomingEntry {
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