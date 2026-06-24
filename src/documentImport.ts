export type DocumentSourceType = 'text' | 'markdown' | 'pdf-text'
export type DocumentSplitMode = 'auto' | 'heading' | 'blank' | 'separator' | 'page' | 'fixed'

export type DocumentSplitOptions = {
  mode: DocumentSplitMode
  separator: string
  minChars: number
  maxChars: number
  sourceType?: DocumentSourceType
}

export type DocumentTextBlock = {
  id: string
  order: number
  title: string
  text: string
  sourceLabel: string
  sourceType: DocumentSourceType
  pageNumber?: number
}

export type DocumentImportDraft = {
  title: string
  text: string
  images: File[]
  sourceLabel?: string
  pageNumber?: number
  tags?: string[]
}

export type DocumentSaveResult = {
  ok: boolean
  savedCount: number
  cancelled?: boolean
  failedMessage?: string
}

type RawDocumentBlock = Omit<DocumentTextBlock, 'id' | 'order'>

const DEFAULT_MIN_CHARS = 20
const DEFAULT_MAX_CHARS = 1600

export const DOCUMENT_IMPORT_ACCEPT =
  '.txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf'

export const DEFAULT_DOCUMENT_SPLIT_OPTIONS: DocumentSplitOptions = {
  mode: 'auto',
  separator: '---',
  minChars: DEFAULT_MIN_CHARS,
  maxChars: DEFAULT_MAX_CHARS,
  sourceType: 'text',
}

export function splitDocumentText(
  content: string,
  fileName: string,
  options: DocumentSplitOptions = DEFAULT_DOCUMENT_SPLIT_OPTIONS,
) {
  const normalized = normalizeDocumentText(content)
  if (!normalized) return []

  const sourceType = options.sourceType ?? documentSourceType(fileName)
  const mode = options.mode === 'auto'
    ? detectSplitMode(normalized, fileName, sourceType)
    : options.mode
  const splitOptions = normalizeSplitOptions(options)
  const sourceLabel = trimmedFileName(fileName)
  const rawBlocks = splitRawBlocks(normalized, sourceLabel, sourceType, mode, splitOptions)
  const sizedBlocks = applyBlockSizeRules(rawBlocks, splitOptions)

  return sizedBlocks.map((block, index) => ({
    ...block,
    id: `doc-block-${index + 1}`,
    order: index,
  }))
}

export function shuffleDocumentItems<T>(items: T[], seed: string) {
  const random = createSeededRandom(seed || `${Date.now()}`)
  const next = [...items]
  for (let index = next.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1))
    const item = next[index]
    next[index] = next[target]
    next[target] = item
  }
  return next
}

export function documentSourceType(fileName: string): DocumentSourceType {
  if (/\.md(?:own)?$/i.test(fileName) || /\.markdown$/i.test(fileName)) return 'markdown'
  if (/\.pdf$/i.test(fileName)) return 'pdf-text'
  return 'text'
}

export function normalizeDocumentText(content: string) {
  return content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

function normalizeSplitOptions(options: DocumentSplitOptions) {
  const minChars = clampInteger(options.minChars, 0, 10000, DEFAULT_MIN_CHARS)
  const maxChars = clampInteger(options.maxChars, 80, 50000, DEFAULT_MAX_CHARS)
  return {
    ...options,
    minChars: Math.min(minChars, maxChars),
    maxChars,
  }
}

function splitRawBlocks(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
  mode: DocumentSplitMode,
  options: DocumentSplitOptions,
): RawDocumentBlock[] {
  if (mode === 'page') return splitByPages(text, sourceLabel, sourceType)
  if (mode === 'heading') return splitByMarkdownHeadings(text, sourceLabel, sourceType)
  if (mode === 'separator') {
    return splitBySeparator(text, sourceLabel, sourceType, options.separator)
  }
  if (mode === 'fixed') return buildRawBlocks([text], sourceLabel, sourceType)
  return splitByBlankLines(text, sourceLabel, sourceType)
}

function detectSplitMode(text: string, fileName: string, sourceType: DocumentSourceType): DocumentSplitMode {
  if (sourceType === 'pdf-text' && text.includes('\f')) return 'page'
  if (sourceType === 'markdown' && markdownHeadingCount(text) >= 2) return 'heading'
  if (fileName.toLowerCase().endsWith('.md') && markdownHeadingCount(text) >= 1) return 'heading'
  if (/\n\s*\n/.test(text)) return 'blank'
  return 'fixed'
}

function splitByPages(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
): RawDocumentBlock[] {
  return text
    .split(/\n*\f+\n*/)
    .map((pageText, index) => ({
      title: `${sourceLabel} 第 ${index + 1} 页`,
      text: pageText.trim(),
      sourceLabel: `${sourceLabel} · 第 ${index + 1} 页`,
      sourceType,
      pageNumber: index + 1,
    }))
    .filter((block) => block.text)
}

function splitByMarkdownHeadings(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
): RawDocumentBlock[] {
  const blocks: Array<{ title: string; lines: string[] }> = []
  let current: { title: string; lines: string[] } | null = null
  let inFence = false

  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    const heading = !inFence ? line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/) : null
    if (heading) {
      if (current?.lines.join('\n').trim()) blocks.push(current)
      current = { title: heading[1].trim(), lines: [line] }
      continue
    }
    if (!current) current = { title: sourceLabel, lines: [] }
    current.lines.push(line)
  }
  if (current?.lines.join('\n').trim()) blocks.push(current)

  return blocks.length
    ? blocks.map((block) => ({
        title: block.title || sourceLabel,
        text: block.lines.join('\n').trim(),
        sourceLabel,
        sourceType,
      }))
    : splitByBlankLines(text, sourceLabel, sourceType)
}

function splitBySeparator(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
  separator: string,
): RawDocumentBlock[] {
  const delimiter = separator.trim()
  if (!delimiter) return splitByBlankLines(text, sourceLabel, sourceType)
  return buildRawBlocks(text.split(delimiter), sourceLabel, sourceType)
}

function splitByBlankLines(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
): RawDocumentBlock[] {
  return buildRawBlocks(text.split(/\n\s*\n+/), sourceLabel, sourceType)
}

function buildRawBlocks(
  values: string[],
  sourceLabel: string,
  sourceType: DocumentSourceType,
): RawDocumentBlock[] {
  return values
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value, index) => ({
      title: firstMeaningfulLine(value) || `${sourceLabel} #${index + 1}`,
      text: value,
      sourceLabel,
      sourceType,
    }))
}

function applyBlockSizeRules(blocks: RawDocumentBlock[], options: DocumentSplitOptions) {
  const merged = mergeShortBlocks(blocks, options.minChars)
  return merged.flatMap((block) => splitLongBlock(block, options.maxChars))
}

function mergeShortBlocks(blocks: RawDocumentBlock[], minChars: number) {
  if (minChars <= 0 || blocks.length < 2) return blocks
  const merged: RawDocumentBlock[] = []
  let pending: RawDocumentBlock | null = null

  for (const block of blocks) {
    if (!pending) {
      pending = block
      continue
    }
    if (pending.text.length < minChars || block.text.length < minChars) {
      pending = {
        ...pending,
        text: `${pending.text}\n\n${block.text}`.trim(),
        sourceLabel: mergeSourceLabels(pending.sourceLabel, block.sourceLabel),
      }
      continue
    }
    merged.push(pending)
    pending = block
  }
  if (pending) merged.push(pending)
  return merged
}

function splitLongBlock(block: RawDocumentBlock, maxChars: number) {
  if (block.text.length <= maxChars) return [block]
  return splitTextToLimit(block.text, maxChars).map((text, index, parts) => ({
    ...block,
    title: parts.length > 1 ? `${block.title} (${index + 1}/${parts.length})` : block.title,
    text,
  }))
}

function splitTextToLimit(text: string, maxChars: number) {
  const parts: string[] = []
  let rest = text.trim()
  while (rest.length > maxChars) {
    const cutIndex = bestCutIndex(rest, maxChars)
    parts.push(rest.slice(0, cutIndex).trim())
    rest = rest.slice(cutIndex).trim()
  }
  if (rest) parts.push(rest)
  return parts
}

function bestCutIndex(text: string, maxChars: number) {
  const minCut = Math.floor(maxChars * 0.45)
  const search = text.slice(0, maxChars + 1)
  const candidates = ['\n\n', '\n', '。', '！', '？', '；', ';', '.', ',', '，']
    .map((mark) => {
      const index = search.lastIndexOf(mark)
      return index >= minCut ? index + mark.length : -1
    })
    .filter((index) => index > 0)
  return candidates.length ? Math.max(...candidates) : maxChars
}

function markdownHeadingCount(text: string) {
  return text
    .split('\n')
    .filter((line) => /^#{1,6}\s+\S/.test(line))
    .length
}

function firstMeaningfulLine(text: string) {
  return text
    .split('\n')
    .map((line) => line.replace(/^#{1,6}\s+/, '').trim())
    .find(Boolean)
    ?.slice(0, 120) ?? ''
}

function mergeSourceLabels(left: string, right: string) {
  if (left === right) return left
  return `${left} / ${right}`
}

function trimmedFileName(fileName: string) {
  return fileName.trim() || '导入文档'
}

function clampInteger(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function createSeededRandom(seed: string) {
  let state = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) {
    state ^= seed.charCodeAt(index)
    state = Math.imul(state, 0x01000193)
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000
  }
}
