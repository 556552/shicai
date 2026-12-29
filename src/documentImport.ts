import {
  nextMarkdownFence,
  type MarkdownFence,
  isLatinChoiceOptionLine,
  isLoneLiangSectionLine,
  isMeasureLikeHeadingTitle,
  isPlausibleRomanHeadingToken,
  isValueLikeHeadingBody,
  shouldRejectHierarchicalHeading,
} from './headingLineGuards'
import { seededShuffle } from './randomEngine'

export type DocumentSourceType =
  | 'text'
  | 'markdown'
  | 'docx'
  | 'epub'
  | 'html'
  | 'url'
  | 'code-repository'
  | 'pdf-text'
  | 'pdf-ocr'
  | 'image-ocr'

export type DocumentSplitMode = 'auto' | 'heading' | 'blank' | 'separator' | 'page' | 'fixed' | 'smart'
export type SmartSeparatorMode = 'conservative' | 'balanced' | 'aggressive'
export type SmartSeparatorConfidence = 'high' | 'medium' | 'low'
export type SmartSeparatorBoundaryReason =
  | 'start'
  | 'existing-separator'
  | 'markdown-heading'
  | 'numbered-title'
  | 'question-title'
  | 'blank-structured'
  | 'blank-aggressive'
  | 'length-limit'

export type DocumentSplitOptions = {
  mode: DocumentSplitMode
  separator: string
  minChars: number
  maxChars: number
  smartMode?: SmartSeparatorMode
  sourceType?: DocumentSourceType
}

export type SmartSeparatorOptions = Partial<Pick<DocumentSplitOptions, 'separator' | 'minChars' | 'maxChars' | 'smartMode'>> & {
  // 标题分段场景可关闭按长度二次切分，默认保持既有导入行为。
  splitLongBlocks?: boolean
}
export type SmartDocumentPreviewOptions = SmartSeparatorOptions & Pick<Partial<DocumentSplitOptions>, 'sourceType'>

export type SmartSeparatorResult = {
  text: string
  blocks: string[]
  blockDetails: SmartSeparatorBlock[]
  blockCount: number
  insertedCount: number
  separator: string
  mode: SmartSeparatorMode
  confidence: SmartSeparatorConfidence
  warning: string
  shortBlockCount: number
}

export type SmartSeparatorBlock = {
  text: string
  reason: SmartSeparatorBoundaryReason
  reasonLabel: string
  score: number
  confidence: SmartSeparatorConfidence
  lineNumber: number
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
  sourceMeta?: Record<string, unknown>
}

export type DocumentSaveResult = {
  ok: boolean
  savedCount: number
  queuedCount?: number
  cancelled?: boolean
  failedMessage?: string
}

export async function saveDocumentDraftBatches<T>(
  drafts: T[],
  batchSize: number,
  saveBatch: (batch: T[], acceptedBeforeBatch: number, totalCount: number) => Promise<DocumentSaveResult>,
  afterBatch?: () => Promise<void>,
): Promise<DocumentSaveResult> {
  if (!drafts.length) return { ok: false, savedCount: 0 }
  const safeBatchSize = Math.max(1, Math.floor(batchSize) || 1)
  let savedCount = 0
  let queuedCount = 0
  // 中文注释：已保存与仅入队分开统计，进度使用两者之和，避免把暂存误报成落库成功。
  for (let offset = 0; offset < drafts.length; offset += safeBatchSize) {
    const acceptedBeforeBatch = savedCount + queuedCount
    const result = await saveBatch(drafts.slice(offset, offset + safeBatchSize), acceptedBeforeBatch, drafts.length)
    savedCount += result.savedCount
    queuedCount += result.queuedCount ?? 0
    if (!result.ok) return { ...result, savedCount, queuedCount: queuedCount || undefined }
    await afterBatch?.()
  }
  return { ok: true, savedCount, queuedCount: queuedCount || undefined }
}

export type SmartDocumentPreviewResult = {
  result: SmartSeparatorResult
  blocks: DocumentTextBlock[]
}

type RawDocumentBlock = Omit<DocumentTextBlock, 'id' | 'order'>
type SmartBoundaryCandidate = Pick<SmartSeparatorBlock, 'reason' | 'score' | 'lineNumber'>
type SmartTextPart = Pick<SmartSeparatorBlock, 'text' | 'reason' | 'score' | 'lineNumber'>

const DEFAULT_MIN_CHARS = 20
const DEFAULT_MAX_CHARS = 1600
// 阅读模式尽量保持完整长文，仅为服务端单条文本契约预留校验余量时才分卷。
const READING_BLOCK_MAX_CHARS = 180_000
const DEFAULT_SMART_SEPARATOR_MIN_CHARS = 0
const DEFAULT_SMART_SEPARATOR_MODE: SmartSeparatorMode = 'balanced'
const SMART_MODE_THRESHOLDS: Record<SmartSeparatorMode, number> = {
  conservative: 82,
  balanced: 68,
  aggressive: 45,
}

export const DOCUMENT_IMPORT_ACCEPT =
  '.txt,.md,.markdown,.csv,.tsv,.json,.xlsx,.docx,.epub,.html,.htm,.pdf,.png,.jpg,.jpeg,.webp,text/plain,text/markdown,text/csv,text/tab-separated-values,text/html,application/json,application/xhtml+xml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip,application/pdf,image/png,image/jpeg,image/webp'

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

  const splitOptions = normalizeSplitOptions(options)
  const sourceType = splitOptions.sourceType ?? documentSourceType(fileName)
  const mode = splitOptions.mode === 'auto'
    ? detectSplitMode(normalized, fileName, sourceType)
    : splitOptions.mode
  const sourceLabel = trimmedFileName(fileName)
  const rawBlocks = splitRawBlocks(normalized, sourceLabel, sourceType, mode, splitOptions)
  const sizedBlocks = mode === 'smart' ? rawBlocks : applyBlockSizeRules(rawBlocks, splitOptions)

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
  const safeOptions = options && typeof options === 'object' ? options : {}
  const separator = normalizeSeparator(safeOptions.separator ?? DEFAULT_DOCUMENT_SPLIT_OPTIONS.separator)
  const smartMode = normalizeSmartMode(safeOptions.smartMode)
  const normalized = normalizeDocumentText(content)
  if (!normalized) {
    return {
      text: '',
      blocks: [],
      blockDetails: [],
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
    safeNumber(safeOptions.minChars) ?? DEFAULT_SMART_SEPARATOR_MIN_CHARS,
    0,
    10000,
    DEFAULT_SMART_SEPARATOR_MIN_CHARS,
  )
  const maxChars = clampInteger(safeNumber(safeOptions.maxChars) ?? DEFAULT_MAX_CHARS, 80, 50000, DEFAULT_MAX_CHARS)
  const rawParts = splitSmartTextParts(normalized, separator, smartMode)
  const blockDetails = applySmartBlockSizeRules(rawParts.length ? rawParts : [{
    text: normalized,
    reason: 'start',
    score: 100,
    lineNumber: 1,
  }], minChars, maxChars, safeOptions.splitLongBlocks !== false)
  const blocks = blockDetails.map((block) => block.text)
  const separatorCount = Math.max(0, blocks.length - 1)
  const insertedCount = Math.max(0, separatorCount - countExistingSeparatorLines(normalized, separator))
  const analysis = analyzeSmartSeparatorResult(blockDetails, smartMode, insertedCount)

  return {
    text: blocks.join(`\n${separator}\n`),
    blocks,
    blockDetails,
    blockCount: blocks.length,
    insertedCount,
    separator,
    mode: smartMode,
    ...analysis,
  }
}

export function previewSmartDocumentText(
  content: string,
  fileName: string,
  options: SmartDocumentPreviewOptions = {},
): SmartDocumentPreviewResult {
  const safeOptions = options && typeof options === 'object' ? options : {}
  const result = smartInsertSeparators(content, safeOptions)
  const sourceLabel = trimmedFileName(fileName)
  const sourceType = normalizeDocumentSourceType(safeOptions.sourceType) ?? documentSourceType(fileName)
  return {
    result,
    blocks: result.blockDetails.map((block, index) => ({
      id: `doc-block-${index + 1}`,
      order: index,
      title: firstMeaningfulLine(block.text) || `${sourceLabel} #${index + 1}`,
      text: block.text,
      sourceLabel,
      sourceType,
    })),
  }
}

export function readingDocumentBlocks(
  content: string,
  fileName: string,
  sourceType: DocumentSourceType,
  title = '',
) {
  const normalized = normalizeDocumentText(content)
  if (!normalized) return []
  const sourceLabel = trimmedFileName(fileName)
  const resolvedTitle = safeText(title).trim() || firstMeaningfulLine(normalized) || sourceLabel
  return splitTextToLimit(normalized, READING_BLOCK_MAX_CHARS).map((text, index, parts) => ({
    id: `doc-block-${index + 1}`,
    order: index,
    title: parts.length > 1 ? `${resolvedTitle} (${index + 1}/${parts.length})` : resolvedTitle,
    text,
    sourceLabel: parts.length > 1 ? `${sourceLabel} · 第 ${index + 1}/${parts.length} 卷` : sourceLabel,
    sourceType,
  }))
}

export function shuffleDocumentItems<T>(items: T[], seed: string) {
  const sourceItems = Array.isArray(items) ? items : []
  return seededShuffle(sourceItems, safeText(seed) || `${Date.now()}`)
}

export function documentSourceType(fileName: string): DocumentSourceType {
  const name = safeText(fileName)
  if (/\.md(?:own)?$/i.test(name) || /\.markdown$/i.test(name)) return 'markdown'
  if (/\.docx$/i.test(name)) return 'docx'
  if (/\.epub$/i.test(name)) return 'epub'
  if (/\.html?$/i.test(name)) return 'html'
  if (/\.pdf$/i.test(name)) return 'pdf-text'
  if (/\.(?:png|jpe?g|webp)$/i.test(name)) return 'image-ocr'
  return 'text'
}

export function normalizeDocumentText(content: string) {
  const text = safeText(content)
  if (!text) return ''
  // 读取阶段已经归一化过的正文，拆分/预览再进来时走快路径，避免再复制一份等大字符串。
  if (
    text.charCodeAt(0) !== 0xFEFF
    && !text.includes('\r')
    && !text.includes('\u00a0')
    && !/[ \t]\n/.test(text)
    && text === text.trim()
  ) {
    return text
  }
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

function normalizeSplitOptions(options: DocumentSplitOptions) {
  const source = options && typeof options === 'object' ? options : DEFAULT_DOCUMENT_SPLIT_OPTIONS
  const minChars = clampInteger(safeNumber(source.minChars) ?? DEFAULT_MIN_CHARS, 0, 10000, DEFAULT_MIN_CHARS)
  const maxChars = clampInteger(safeNumber(source.maxChars) ?? DEFAULT_MAX_CHARS, 80, 50000, DEFAULT_MAX_CHARS)
  return {
    ...DEFAULT_DOCUMENT_SPLIT_OPTIONS,
    ...source,
    mode: normalizeSplitMode(source.mode),
    minChars: Math.min(minChars, maxChars),
    maxChars,
    separator: normalizeSeparator(source.separator),
    smartMode: normalizeSmartMode(source.smartMode),
    sourceType: normalizeDocumentSourceType(source.sourceType),
  }
}

function normalizeSeparator(separator: unknown) {
  return safeText(separator).trim() || DEFAULT_DOCUMENT_SPLIT_OPTIONS.separator
}

function normalizeSplitMode(mode: unknown): DocumentSplitMode {
  return mode === 'auto' ||
    mode === 'heading' ||
    mode === 'blank' ||
    mode === 'separator' ||
    mode === 'page' ||
    mode === 'fixed' ||
    mode === 'smart'
    ? mode
    : DEFAULT_DOCUMENT_SPLIT_OPTIONS.mode
}

function normalizeDocumentSourceType(sourceType: unknown): DocumentSourceType | undefined {
  return sourceType === 'text' ||
    sourceType === 'markdown' ||
    sourceType === 'docx' ||
    sourceType === 'epub' ||
    sourceType === 'html' ||
    sourceType === 'url' ||
    sourceType === 'code-repository' ||
    sourceType === 'pdf-text' ||
    sourceType === 'pdf-ocr' ||
    sourceType === 'image-ocr'
    ? sourceType
    : undefined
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
  if (isMarkdownSourceType(sourceType) && markdownHeadingCount(text) >= 2) return 'heading'
  if (fileName.toLowerCase().endsWith('.md') && markdownHeadingCount(text) >= 1) return 'heading'
  if (/\n\s*\n/.test(text)) return 'blank'
  return 'fixed'
}

function isMarkdownSourceType(sourceType: DocumentSourceType) {
  return sourceType === 'markdown' ||
    sourceType === 'docx' ||
    sourceType === 'epub' ||
    sourceType === 'html' ||
    sourceType === 'url'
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
  let fence: MarkdownFence | null = null

  for (const line of text.split('\n')) {
    const insideFence = fence !== null
    fence = nextMarkdownFence(line, fence)
    const heading = !insideFence && !fence ? line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/) : null
    if (heading) {
      // 中文注释：判空复用 hasMeaningfulLine，避免为了「拼完再 trim 看是否为空」而把整块正文
      // 多物化一遍字符串；命中首个非空行即短路，与 lines.join('\n').trim() 的真假值完全等价。
      if (current && hasMeaningfulLine(current.lines)) blocks.push(current)
      current = { title: heading[1].trim(), lines: [line] }
      continue
    }
    if (!current) current = { title: sourceLabel, lines: [] }
    current.lines.push(line)
  }
  if (current && hasMeaningfulLine(current.lines)) blocks.push(current)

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
  if (!/^ {0,3}(?:```|~~~)/m.test(text)) return buildRawBlocks(text.split(/\n\s*\n+/), sourceLabel, sourceType)

  // 自动模式也会走空行拆分，代码围栏内的空行必须保留在原段。
  const blocks: string[] = []
  const lines = text.split('\n')
  let fence: MarkdownFence | null = null
  let start = 0
  lines.forEach((line, index) => {
    fence = nextMarkdownFence(line, fence)
    if (fence || line.trim()) return
    if (index > start) blocks.push(lines.slice(start, index).join('\n'))
    start = index + 1
  })
  blocks.push(lines.slice(start).join('\n'))
  return buildRawBlocks(blocks, sourceLabel, sourceType)
}

function splitBySmartText(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
  options: DocumentSplitOptions,
): RawDocumentBlock[] {
  return previewSmartDocumentText(text, sourceLabel, { ...options, sourceType }).blocks.map((block) => ({
    title: block.title,
    text: block.text,
    sourceLabel,
    sourceType,
  }))
}

function splitSmartTextParts(text: string, separator: string, mode: SmartSeparatorMode): SmartTextPart[] {
  const lines = text.split('\n')
  const blocks: SmartTextPart[] = []
  let current: string[] = []
  let fence: MarkdownFence | null = null
  let currentStartLine = 1
  let currentReason: SmartSeparatorBoundaryReason = 'start'
  let currentScore = 100
  let currentContentChars = 0

  const flushCurrent = () => {
    const value = trimBlockLines(current)
    if (value) {
      blocks.push({
        text: value,
        reason: currentReason,
        score: currentScore,
        lineNumber: currentStartLine,
      })
    }
    current = []
    currentContentChars = 0
  }

  const startNextBlock = (candidate: SmartBoundaryCandidate, lineNumber: number) => {
    flushCurrent()
    currentReason = candidate.reason
    currentScore = candidate.score
    currentStartLine = lineNumber
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    const insideFence = fence !== null
    const nextFence = nextMarkdownFence(line, fence)

    if (!insideFence && isSeparatorLine(trimmed, separator)) {
      startNextBlock({
        reason: 'existing-separator',
        score: 100,
        lineNumber: index + 1,
      }, index + 2)
      continue
    }

    if (!insideFence && !trimmed) {
      if (!currentContentChars) continue
      const next = nextMeaningfulLine(lines, index + 1)
      const candidate = hasMeaningfulLine(current) && next
        ? blankBoundaryCandidate(current, currentContentChars, next.line, next.index + 1, mode)
        : null
      if (candidate && next) {
        startNextBlock(candidate, next.index + 1)
        index = next.index - 1
        continue
      }
      if (current.length && current[current.length - 1] !== '') current.push('')
      // 连续空行只保留一个，直接跳到下一条有效行，避免为同一空行段反复向后扫描。
      if (next) index = next.index - 1
      continue
    }

    const candidate = !insideFence && hasMeaningfulLine(current)
      ? lineBoundaryCandidate(trimmed, index + 1, current, mode)
      : null
    if (candidate) {
      startNextBlock(candidate, index + 1)
    }

    if (!hasMeaningfulLine(current)) currentStartLine = index + 1
    current.push(line)
    currentContentChars += line.replace(/\s/g, '').length
    fence = nextFence
  }

  flushCurrent()
  return blocks
}

function blankBoundaryCandidate(
  currentLines: string[],
  currentContentChars: number,
  nextLine: string,
  lineNumber: number,
  mode: SmartSeparatorMode,
): SmartBoundaryCandidate | null {
  const trimmedNext = nextLine.trim()
  if (!trimmedNext || isContinuationLine(trimmedNext) || isProtectedInlineLine(trimmedNext)) return null
  const direct = lineBoundaryCandidate(trimmedNext, lineNumber, currentLines, mode)
  if (direct && direct.score >= SMART_MODE_THRESHOLDS[mode]) {
    return {
      ...direct,
      reason: direct.reason === 'markdown-heading' ? direct.reason : 'blank-structured',
      score: Math.max(direct.score - 4, SMART_MODE_THRESHOLDS[mode]),
    }
  }
  if (mode === 'aggressive' && (currentContentChars >= 24 || isLikelyStandaloneTitle(trimmedNext))) {
    return { reason: 'blank-aggressive', score: 52, lineNumber }
  }
  if (mode === 'balanced' && currentContentChars >= 24 && isLikelyStandaloneTitle(trimmedNext)) {
    return { reason: 'blank-structured', score: 70, lineNumber }
  }
  return null
}

function lineBoundaryCandidate(
  trimmedLine: string,
  lineNumber: number,
  currentLines: string[],
  mode: SmartSeparatorMode,
): SmartBoundaryCandidate | null {
  if (!trimmedLine || isContinuationLine(trimmedLine)) return null
  if (isMarkdownTableLine(trimmedLine)) return null
  if (isProtectedInlineLine(trimmedLine) && !isHierarchicalNumberedLine(trimmedLine)) return null

  const candidate = baseLineBoundaryCandidate(trimmedLine, lineNumber, currentLines)
  if (!candidate || candidate.score < SMART_MODE_THRESHOLDS[mode]) return null
  return candidate
}

function baseLineBoundaryCandidate(
  trimmedLine: string,
  lineNumber: number,
  currentLines: string[],
): SmartBoundaryCandidate | null {
  if (isMarkdownHeadingLine(trimmedLine)) {
    return { reason: 'markdown-heading', score: 92, lineNumber }
  }
  if (isQuestionStartLine(trimmedLine)) {
    return { reason: 'question-title', score: 88, lineNumber }
  }
  if (isChineseSectionLine(trimmedLine) || isCircledNumberedLine(trimmedLine)) {
    if (isLikelyChineseOrderedListItem(trimmedLine, currentLines)) {
      return { reason: 'numbered-title', score: 36, lineNumber }
    }
    return { reason: 'numbered-title', score: 84, lineNumber }
  }
  if (isHierarchicalNumberedLine(trimmedLine) || isRomanNumberedLine(trimmedLine)) {
    if (isLikelyOrderedListItem(trimmedLine, currentLines)) {
      return { reason: 'numbered-title', score: 36, lineNumber }
    }
    return { reason: 'numbered-title', score: 84, lineNumber }
  }
  if (isArabicNumberedLine(trimmedLine)) {
    if (isLikelyOrderedListItem(trimmedLine, currentLines)) {
      return { reason: 'numbered-title', score: 36, lineNumber }
    }
    return { reason: 'numbered-title', score: 78, lineNumber }
  }
  return null
}

function isSeparatorLine(trimmedLine: string, separator: string) {
  if (trimmedLine === separator) return true
  return /^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmedLine)
}

function countExistingSeparatorLines(text: string, separator: string) {
  let fence: MarkdownFence | null = null
  let count = 0
  for (const line of text.split('\n')) {
    const insideFence = fence !== null
    fence = nextMarkdownFence(line, fence)
    if (!insideFence && !fence && isSeparatorLine(line.trim(), separator)) count += 1
  }
  return count
}

function isMarkdownHeadingLine(trimmedLine: string) {
  return /^#{1,6}\s+\S/.test(trimmedLine)
}

function isArabicNumberedLine(trimmedLine: string) {
  if (/^\d{1,3}[.．]\d/.test(trimmedLine)) return false
  const match = trimmedLine.match(/^(?:\d{1,3}[.]\s+|\d{1,3}．\s*|\d{1,3}[、)]\s*|[（(]\d{1,3}[）)]\s*)(\S.*)$/)
  if (!match) return false
  const title = match[1].trim()
  return !isValueLikeHeadingBody(title) && !isMeasureLikeHeadingTitle(title)
}

function isHierarchicalNumberedLine(trimmedLine: string) {
  const match = trimmedLine.match(/^(\d{1,2}(?:[.．]\d{1,2}){1,3})(?:[.．、)]?)\s+(.+)$/)
  if (!match) return false
  const title = match[2].trim()
  if (!title || isContinuationLine(title) || shouldRejectHierarchicalHeading(match[1], title)) return false
  return title.length <= 80
}

function isRomanNumberedLine(trimmedLine: string) {
  if (isLatinChoiceOptionLine(trimmedLine)) return false
  const match = trimmedLine.match(/^(?:([IVXLCDM]{1,8})[.．、)]\s+|[（(]([IVXLCDM]{1,8})[）)]\s*)(\S.*)$/i)
  if (!match) return false
  const token = match[1] || match[2]
  const title = match[3].trim()
  return isPlausibleRomanHeadingToken(token) && !isValueLikeHeadingBody(title)
}

function isChineseSectionLine(trimmedLine: string) {
  if (isLoneLiangSectionLine(trimmedLine)) return false
  return /^(?:[（(][零〇一二三四五六七八九十百千万两]+[）)]\s*|第\s*(?:\d{1,3}|[零〇一二三四五六七八九十百千万两]+)\s*(?:题|问|条|节|章)|[零〇一二三四五六七八九十百千万两]+[、.．]\s*)\S/.test(trimmedLine)
}

function isCircledNumberedLine(trimmedLine: string) {
  const match = trimmedLine.match(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*(\S.*)$/)
  return Boolean(match && !isValueLikeHeadingBody(match[1]) && !isMeasureLikeHeadingTitle(match[1]))
}

function isLikelyOrderedListItem(trimmedLine: string, currentLines: string[]) {
  const structuredNumber = isHierarchicalNumberedLine(trimmedLine) || isRomanNumberedLine(trimmedLine)
  const content = stripLeadingEnumerator(trimmedLine)
  if (/^(?:第?\s*(?:\d{1,3}|[零〇一二三四五六七八九十百千万两]+)\s*(?:题|问)|题目|问题|材料|资料|案例|示例|Q\d*)/i.test(content)) {
    return false
  }
  if (/[？?]$/.test(content)) return false

  const previous = lastMeaningfulLine(currentLines)
  if (!previous) return false
  if (isNumberedListLikeLine(previous) && !/[？?]$/.test(previous)) return true
  if (/[:：]$/.test(previous)) return true
  if (structuredNumber) return false
  if (isLikelyStandaloneTitle(previous) && hasAtMostMeaningfulLines(currentLines, 2)) return true
  return content.length <= 36 && !/[。！？!?]$/.test(content)
}

function isNumberedListLikeLine(trimmedLine: string) {
  return isArabicNumberedLine(trimmedLine) ||
    isHierarchicalNumberedLine(trimmedLine) ||
    isRomanNumberedLine(trimmedLine) ||
    isChineseSectionLine(trimmedLine) ||
    isCircledNumberedLine(trimmedLine)
}

function isLikelyChineseOrderedListItem(trimmedLine: string, currentLines: string[]) {
  const content = stripLeadingEnumerator(trimmedLine)
  if (!content || isQuestionStartLine(content)) return false
  if (/[。！？!?]$/.test(content) || content.length > 36) return false

  const previous = lastMeaningfulLine(currentLines)
  if (!previous) return false
  if (isNumberedListLikeLine(previous)) return true
  if (/[:：]$/.test(previous)) return true
  if (isOperationListHeading(previous) && isActionStepContent(content)) return true
  return false
}

function stripLeadingEnumerator(line: string) {
  return line
    .replace(/^(?:\d{1,3}(?:[.．]\d{1,3}){0,3}[.．、)]?|[（(]\d{1,3}[）)]|[IVXLCDM]{1,8}[.．、)]|[（(][IVXLCDM]{1,8}[）)]|[①②③④⑤⑥⑦⑧⑨⑩]|[（(][零〇一二三四五六七八九十百千万两]+[）)]|[零〇一二三四五六七八九十百千万两]+[、.．])\s*/i, '')
    .trim()
}

function isOperationListHeading(line: string) {
  const text = stripLeadingEnumerator(line).replace(/[:：]$/, '').trim()
  return /(?:步骤|流程|操作|清单|列表|事项|注意点|检查项)$/.test(text)
}

function isActionStepContent(content: string) {
  return /^(?:打开|点击|选择|输入|填写|检查|保存|提交|确认|返回|进入|关闭|下载|上传|删除|刷新|查看|复制|粘贴|导入|导出|安装|启动|停止|运行|创建|新增|编辑|勾选|取消|切换|登录|退出)/.test(content)
}

function isQuestionStartLine(trimmedLine: string) {
  return /^(?:Q\d*|问题[一二三四五六七八九十百\d]*|题目[一二三四五六七八九十百\d]*|案例[一二三四五六七八九十百\d]*|示例[一二三四五六七八九十百\d]*|素材[一二三四五六七八九十百\d]*|场景[一二三四五六七八九十百\d]*|业务场景|任务[一二三四五六七八九十百\d]*|材料[一二三四五六七八九十百\d]+|资料[一二三四五六七八九十百\d]+)\s*(?:[:：]|\s|$)/i.test(trimmedLine)
}

function isContinuationLine(trimmedLine: string) {
  return /^(?:答案|参考答案|正确答案|解析|说明|选项|提示|要求|作答要求|答[:：]|[A-H][.、．]\s*|[（(][A-H][）)]\s*|[A-H][）)]\s*|[A-H]\s+)/i.test(trimmedLine)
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

function isLikelyStandaloneTitle(trimmedLine: string) {
  const plain = trimmedLine.replace(/^#{1,6}\s+/, '').trim()
  return plain.length >= 2 &&
    plain.length <= 32 &&
    !/[。！？!?；;，,：:]$/.test(plain) &&
    !/^\s*[-*+]\s+/.test(plain) &&
    !isContinuationLine(plain) &&
    !isProtectedInlineLine(plain) &&
    !isMarkdownTableLine(plain)
}

function analyzeSmartSeparatorResult(
  blocks: SmartSeparatorBlock[],
  mode: SmartSeparatorMode,
  insertedCount: number,
): Pick<SmartSeparatorResult, 'confidence' | 'warning' | 'shortBlockCount'> {
  if (!blocks.length) return { confidence: 'low', warning: '没有可分析的文本', shortBlockCount: 0 }
  if (blocks.length === 1) {
    return { confidence: 'low', warning: '未识别到清晰分隔点，建议手动检查', shortBlockCount: 0 }
  }

  const shortBlockCount = blocks.filter((block) => block.text.replace(/\s/g, '').length < 12).length
  const shortRatio = shortBlockCount / blocks.length
  const weakBoundaryCount = blocks.slice(1).filter((block) => block.score < SMART_MODE_THRESHOLDS.balanced).length
  if (shortRatio >= 0.35 || (mode === 'aggressive' && blocks.length >= 12 && shortRatio >= 0.25)) {
    return { confidence: 'low', warning: '拆分结果可能过碎，建议检查预览后再应用', shortBlockCount }
  }
  if (weakBoundaryCount >= Math.max(2, Math.floor(blocks.length * 0.4))) {
    return { confidence: 'low', warning: '部分分隔点依据较弱，建议检查预览', shortBlockCount }
  }
  if (insertedCount === 0) {
    return { confidence: 'medium', warning: '文本中已有分隔符，已按当前规则整理', shortBlockCount }
  }
  if (mode === 'aggressive') {
    return { confidence: 'medium', warning: '激进模式会拆出更多文本块，建议检查预览', shortBlockCount }
  }
  return { confidence: 'high', warning: '', shortBlockCount }
}

function applySmartBlockSizeRules(parts: SmartTextPart[], minChars: number, maxChars: number, splitLongBlocks = true) {
  const merged = mergeShortSmartParts(parts, minChars)
  const sized = splitLongBlocks ? merged.flatMap((part) => splitSmartPartToLimit(part, maxChars)) : merged
  return sized.map((part) => ({
    ...part,
    reasonLabel: smartBoundaryReasonLabel(part.reason),
    confidence: smartBlockConfidence(part.score),
  }))
}

// 拆分阶段已裁掉每块首尾空白，先按累计长度分组，避免合并一条就复制整块正文。
function groupShortTextBlocks<T extends { text: string }>(blocks: T[], minChars: number) {
  const groups: T[][] = []
  let current: T[] | undefined
  let length = 0
  for (const block of blocks) {
    if (!current || (length >= minChars && block.text.length >= minChars)) {
      current = []
      groups.push(current)
      length = 0
    }
    length += (current.length ? 2 : 0) + block.text.length
    current.push(block)
  }
  return groups
}

export function mergeShortSmartParts(parts: SmartTextPart[], minChars: number) {
  if (minChars <= 0 || parts.length < 2) return parts
  return groupShortTextBlocks(parts, minChars).map((group) => group.length === 1 ? group[0] : ({
    ...group[0],
    text: group.map((part) => part.text).join('\n\n').trim(),
    score: group.reduce((score, part) => Math.min(score, part.score), group[0].score),
  }))
}

function splitSmartPartToLimit(part: SmartTextPart, maxChars: number): SmartTextPart[] {
  if (part.text.length <= maxChars) return [part]
  return splitTextToLimit(part.text, maxChars).map((text, index) => ({
    ...part,
    text,
    reason: index === 0 ? part.reason : 'length-limit',
    score: index === 0 ? part.score : 76,
  }))
}

function smartBlockConfidence(score: number): SmartSeparatorConfidence {
  if (score >= 82) return 'high'
  if (score >= 62) return 'medium'
  return 'low'
}

function smartBoundaryReasonLabel(reason: SmartSeparatorBoundaryReason) {
  if (reason === 'existing-separator') return '已有分隔符'
  if (reason === 'markdown-heading') return 'Markdown 标题'
  if (reason === 'numbered-title') return '编号标题'
  if (reason === 'question-title') return '题目/材料标题'
  if (reason === 'blank-structured') return '空行与标题结构'
  if (reason === 'blank-aggressive') return '激进空行拆分'
  if (reason === 'length-limit') return '超过最大字数'
  return '文本开始'
}

function nextMeaningfulLine(lines: string[], startIndex: number) {
  for (let index = startIndex; index < lines.length; index += 1) {
    if (lines[index].trim()) return { index, line: lines[index] }
  }
  return null
}

// 只需知道是否超过上限，命中后立即结束，不为每个编号项扫描全部已有行。
function hasAtMostMeaningfulLines(lines: string[], maximum: number) {
  let count = 0
  for (const line of lines) {
    if (line.trim() && ++count > maximum) return false
  }
  return true
}

function hasMeaningfulLine(lines: string[]) {
  return lines.some((line) => line.trim())
}

function lastMeaningfulLine(lines: string[]) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim()
    if (line) return line
  }
  return ''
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

export function mergeShortBlocks(blocks: RawDocumentBlock[], minChars: number) {
  if (minChars <= 0 || blocks.length < 2) return blocks
  return groupShortTextBlocks(blocks, minChars).map((group) => group.length === 1 ? group[0] : ({
    ...group[0],
    text: group.map((block) => block.text).join('\n\n').trim(),
    sourceLabel: group.reduce((label, block) => mergeSourceLabels(label, block.sourceLabel), group[0].sourceLabel),
  }))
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
  const search = text.slice(0, maxChars)
  const candidates = ['\n\n', '\n', '。', '！', '？', '；', ';', '.', ',', '，']
    .map((mark) => {
      const index = search.lastIndexOf(mark)
      return index >= minCut ? index + mark.length : -1
    })
    .filter((index) => index > 0)
  const cut = candidates.length ? Math.max(...candidates) : maxChars
  // 字数上限按 UTF-16 计量，但不能把 emoji 等字符的代理对拆到两条素材。
  return /[\uD800-\uDBFF]/.test(text.charAt(cut - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(cut)) ? cut - 1 : cut
}

function markdownHeadingCount(text: string) {
  let count = 0
  let fence: MarkdownFence | null = null
  for (const line of text.split('\n')) {
    const insideFence = fence !== null
    fence = nextMarkdownFence(line, fence)
    // 自动选择模式与实际标题拆分使用同一围栏语义，示例代码不算正文标题。
    if (!insideFence && !fence && /^#{1,6}\s+\S/.test(line)) count += 1
  }
  return count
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
  return safeText(fileName).trim() || '导入文档'
}

function clampInteger(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}
