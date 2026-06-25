export type DocumentSourceType = 'text' | 'markdown' | 'pdf-text' | 'pdf-ocr' | 'image-ocr'
export type DocumentSplitMode = 'auto' | 'heading' | 'blank' | 'separator' | 'page' | 'fixed' | 'smart'
export type SmartSeparatorMode = 'conservative' | 'balanced' | 'aggressive'
export type SmartSeparatorConfidence = 'high' | 'medium' | 'low'

export type DocumentSplitOptions = {
  mode: DocumentSplitMode
  separator: string
  minChars: number
  maxChars: number
  smartMode?: SmartSeparatorMode
  sourceType?: DocumentSourceType
}

export type SmartSeparatorOptions = Partial<Pick<DocumentSplitOptions, 'separator' | 'minChars' | 'maxChars' | 'smartMode'>>

export type SmartSeparatorResult = {
  text: string
  blocks: string[]
  blockCount: number
  insertedCount: number
  separator: string
  mode: SmartSeparatorMode
  confidence: SmartSeparatorConfidence
  warning: string
  shortBlockCount: number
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
  targetGroupId?: number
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
const DEFAULT_SMART_SEPARATOR_MIN_CHARS = 0
const DEFAULT_SMART_SEPARATOR_MODE: SmartSeparatorMode = 'balanced'

export const DOCUMENT_IMPORT_ACCEPT =
  '.txt,.md,.markdown,.pdf,.png,.jpg,.jpeg,.webp,text/plain,text/markdown,application/pdf,image/png,image/jpeg,image/webp'

export const DEFAULT_DOCUMENT_SPLIT_OPTIONS: DocumentSplitOptions = {
  mode: 'auto',
  separator: '---',
  minChars: DEFAULT_MIN_CHARS,
  maxChars: DEFAULT_MAX_CHARS,
  smartMode: DEFAULT_SMART_SEPARATOR_MODE,
  sourceType: 'text',
}

export const DEFAULT_SMART_SEPARATOR_OPTIONS = {
  separator: DEFAULT_DOCUMENT_SPLIT_OPTIONS.separator,
  minChars: DEFAULT_SMART_SEPARATOR_MIN_CHARS,
  maxChars: DEFAULT_MAX_CHARS,
  smartMode: DEFAULT_SMART_SEPARATOR_MODE,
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

export function smartInsertSeparators(
  content: string,
  options: SmartSeparatorOptions = {},
): SmartSeparatorResult {
  const separator = normalizeSeparator(options.separator ?? DEFAULT_DOCUMENT_SPLIT_OPTIONS.separator)
  const smartMode = normalizeSmartMode(options.smartMode)
  const normalized = normalizeDocumentText(content)
  if (!normalized) {
    return {
      text: '',
      blocks: [],
      blockCount: 0,
      insertedCount: 0,
      separator,
      mode: smartMode,
      confidence: 'low',
      warning: '没有可分析的文本',
      shortBlockCount: 0,
    }
  }

  const minChars = clampInteger(
    Number(options.minChars ?? DEFAULT_SMART_SEPARATOR_MIN_CHARS),
    0,
    10000,
    DEFAULT_SMART_SEPARATOR_MIN_CHARS,
  )
  const maxChars = clampInteger(Number(options.maxChars ?? DEFAULT_MAX_CHARS), 80, 50000, DEFAULT_MAX_CHARS)
  const rawValues = splitSmartTextValues(normalized, separator, smartMode)
  const rawBlocks = buildRawBlocks(rawValues.length ? rawValues : [normalized], '智能分隔', 'text')
  const blocks = applyBlockSizeRules(rawBlocks, {
    mode: 'fixed',
    separator,
    minChars,
    maxChars,
    smartMode,
    sourceType: 'text',
  }).map((block) => block.text)
  const separatorCount = Math.max(0, blocks.length - 1)
  const insertedCount = Math.max(0, separatorCount - countExistingSeparatorLines(normalized, separator))
  const analysis = analyzeSmartSeparatorResult(blocks, smartMode, insertedCount)

  return {
    text: blocks.join(`\n${separator}\n`),
    blocks,
    blockCount: blocks.length,
    insertedCount,
    separator,
    mode: smartMode,
    ...analysis,
  }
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
  if (/\.(?:png|jpe?g|webp)$/i.test(fileName)) return 'image-ocr'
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

function normalizeSeparator(separator: string) {
  return separator.trim() || DEFAULT_DOCUMENT_SPLIT_OPTIONS.separator
}

function normalizeSmartMode(mode: unknown): SmartSeparatorMode {
  return mode === 'conservative' || mode === 'balanced' || mode === 'aggressive'
    ? mode
    : DEFAULT_SMART_SEPARATOR_MODE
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
  if (mode === 'smart') return splitBySmartText(text, sourceLabel, sourceType, options)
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

function splitBySmartText(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
  options: DocumentSplitOptions,
): RawDocumentBlock[] {
  return buildRawBlocks(
    splitSmartTextValues(text, options.separator, normalizeSmartMode(options.smartMode)),
    sourceLabel,
    sourceType,
  )
}

function splitSmartTextValues(text: string, separator: string, mode: SmartSeparatorMode) {
  const lines = text.split('\n')
  const blocks: string[] = []
  let current: string[] = []
  let inFence = false

  const flushCurrent = () => {
    const value = trimBlockLines(current)
    if (value) blocks.push(value)
    current = []
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    const insideFence = inFence
    const fenceLine = isFenceLine(trimmed)

    if (!insideFence && isSeparatorLine(trimmed, separator)) {
      flushCurrent()
      continue
    }

    if (!insideFence && !trimmed) {
      const next = nextMeaningfulLine(lines, index + 1)
      if (hasMeaningfulLine(current) && next && shouldSplitAtBlank(current, next.line, mode)) {
        flushCurrent()
        index = next.index - 1
        continue
      }
      if (current.length && current[current.length - 1] !== '') current.push('')
      continue
    }

    if (!insideFence && hasMeaningfulLine(current) && shouldSplitBeforeLine(trimmed, mode)) {
      flushCurrent()
    }

    current.push(line)
    if (fenceLine) inFence = !inFence
  }

  flushCurrent()
  return blocks
}

function shouldSplitAtBlank(currentLines: string[], nextLine: string, mode: SmartSeparatorMode) {
  if (mode === 'conservative') return false
  const trimmedNext = nextLine.trim()
  if (!trimmedNext || isContinuationLine(trimmedNext) || isProtectedInlineLine(trimmedNext)) return false
  if (mode === 'aggressive') return true
  return hasEnoughContentForBlankSplit(currentLines) || shouldSplitBeforeLine(trimmedNext, mode)
}

function shouldSplitBeforeLine(trimmedLine: string, mode: SmartSeparatorMode) {
  if (!trimmedLine || isContinuationLine(trimmedLine)) return false
  if (isProtectedInlineLine(trimmedLine) || isMarkdownTableLine(trimmedLine)) return false
  return isMarkdownHeadingLine(trimmedLine) ||
    isNumberedStartLine(trimmedLine) ||
    isQuestionStartLine(trimmedLine) ||
    (mode === 'aggressive' && isShortTitleLine(trimmedLine))
}

function isSeparatorLine(trimmedLine: string, separator: string) {
  if (trimmedLine === separator) return true
  return /^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmedLine)
}

function countExistingSeparatorLines(text: string, separator: string) {
  return text.split('\n').filter((line) => isSeparatorLine(line.trim(), separator)).length
}

function isFenceLine(trimmedLine: string) {
  return /^(```|~~~)/.test(trimmedLine)
}

function isMarkdownHeadingLine(trimmedLine: string) {
  return /^#{1,6}\s+\S/.test(trimmedLine)
}

function isNumberedStartLine(trimmedLine: string) {
  return /^(?:\d{1,3}[.]\s+|\d{1,3}[、)]\s*|[（(]\d{1,3}[）)]\s*|[（(][一二三四五六七八九十百]+[）)]\s*|第\s*\d{1,3}\s*(?:题|问|条|节|章)|[一二三四五六七八九十百]+[、.．]\s*)\S/.test(trimmedLine)
}

function isQuestionStartLine(trimmedLine: string) {
  return /^(?:Q\d*|问题[一二三四五六七八九十百\d]*|题目[一二三四五六七八九十百\d]*|案例[一二三四五六七八九十百\d]*|示例[一二三四五六七八九十百\d]*|素材[一二三四五六七八九十百\d]*|场景[一二三四五六七八九十百\d]*|业务场景|任务[一二三四五六七八九十百\d]*|材料[一二三四五六七八九十百\d]+|资料[一二三四五六七八九十百\d]+)\s*(?:[:：]|\s|$)/i.test(trimmedLine)
}

function isContinuationLine(trimmedLine: string) {
  return /^(?:答案|参考答案|解析|说明|选项|提示|要求|作答要求|答[:：]|A[.、．]|B[.、．]|C[.、．]|D[.、．]|[A-D][)]\s*)/i.test(trimmedLine)
}

function isProtectedInlineLine(trimmedLine: string) {
  return /^(?:https?:\/\/|www\.)/i.test(trimmedLine) ||
    /\bhttps?:\/\//i.test(trimmedLine) ||
    /^\d+(?:\.\d+)+\b/.test(trimmedLine) ||
    /^\d{4}[./-]\d{1,2}[./-]\d{1,2}\b/.test(trimmedLine)
}

function isMarkdownTableLine(trimmedLine: string) {
  return /^\|.+\|$/.test(trimmedLine) || /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/.test(trimmedLine)
}

function isShortTitleLine(trimmedLine: string) {
  const plain = trimmedLine.replace(/^#+\s+/, '').trim()
  return plain.length >= 2 &&
    plain.length <= 28 &&
    !/[。！？!?；;，,：:]$/.test(plain) &&
    !/^\s*[-*+]\s+/.test(plain) &&
    !isContinuationLine(plain) &&
    !isProtectedInlineLine(plain) &&
    !isMarkdownTableLine(plain)
}

function hasEnoughContentForBlankSplit(lines: string[]) {
  return trimBlockLines(lines).replace(/\s/g, '').length >= 24
}

function analyzeSmartSeparatorResult(
  blocks: string[],
  mode: SmartSeparatorMode,
  insertedCount: number,
): Pick<SmartSeparatorResult, 'confidence' | 'warning' | 'shortBlockCount'> {
  if (!blocks.length) return { confidence: 'low', warning: '没有可分析的文本', shortBlockCount: 0 }
  if (blocks.length === 1) {
    return { confidence: 'low', warning: '未识别到清晰分隔点，建议手动检查', shortBlockCount: 0 }
  }

  const shortBlockCount = blocks.filter((block) => block.replace(/\s/g, '').length < 12).length
  const shortRatio = shortBlockCount / blocks.length
  if (shortRatio >= 0.35 || (mode === 'aggressive' && blocks.length >= 12 && shortRatio >= 0.25)) {
    return { confidence: 'low', warning: '拆分结果可能过碎，建议检查预览后再应用', shortBlockCount }
  }
  if (insertedCount === 0) {
    return { confidence: 'medium', warning: '文本中已有分隔符，已按当前规则整理', shortBlockCount }
  }
  if (mode === 'aggressive') {
    return { confidence: 'medium', warning: '激进模式会拆出更多文本块，建议检查预览', shortBlockCount }
  }
  return { confidence: 'high', warning: '', shortBlockCount }
}

function nextMeaningfulLine(lines: string[], startIndex: number) {
  for (let index = startIndex; index < lines.length; index += 1) {
    if (lines[index].trim()) return { index, line: lines[index] }
  }
  return null
}

function hasMeaningfulLine(lines: string[]) {
  return lines.some((line) => line.trim())
}

function trimBlockLines(lines: string[]) {
  let start = 0
  let end = lines.length
  while (start < end && !lines[start].trim()) start += 1
  while (end > start && !lines[end - 1].trim()) end -= 1
  return lines.slice(start, end).join('\n').trim()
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
