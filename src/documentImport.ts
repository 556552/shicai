import { seededShuffle } from './randomEngine'

export type DocumentSourceType = 'text' | 'markdown' | 'pdf-text' | 'pdf-ocr' | 'image-ocr'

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

export type SmartSeparatorOptions = Partial<Pick<DocumentSplitOptions, 'separator' | 'minChars' | 'maxChars' | 'smartMode'>>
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

export type SmartDocumentPreviewResult = {
  result: SmartSeparatorResult
  blocks: DocumentTextBlock[]
}

type RawDocumentBlock = Omit<DocumentTextBlock, 'id' | 'order'>
type SmartBoundaryCandidate = Pick<SmartSeparatorBlock, 'reason' | 'score' | 'lineNumber'>
type SmartTextPart = Pick<SmartSeparatorBlock, 'text' | 'reason' | 'score' | 'lineNumber'>

const DEFAULT_MIN_CHARS = 20
const DEFAULT_MAX_CHARS = 1600
const DEFAULT_SMART_SEPARATOR_MIN_CHARS = 0
const DEFAULT_SMART_SEPARATOR_MODE: SmartSeparatorMode = 'balanced'
const SMART_MODE_THRESHOLDS: Record<SmartSeparatorMode, number> = {
  conservative: 82,
  balanced: 68,
  aggressive: 45,
}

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

// 中文注释：是什么：splitDocumentText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitDocumentText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return sizedBlocks.map((block, index) => ({
    ...block,
    id: `doc-block-${index + 1}`,
    order: index,
  }))
}

// 中文注释：是什么：smartInsertSeparators 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 smartInsertSeparators 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
  }], minChars, maxChars)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：previewSmartDocumentText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 previewSmartDocumentText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：shuffleDocumentItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 shuffleDocumentItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function shuffleDocumentItems<T>(items: T[], seed: string) {
  const sourceItems = Array.isArray(items) ? items : []
  return seededShuffle(sourceItems, safeText(seed) || `${Date.now()}`)
}

// 中文注释：是什么：documentSourceType 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 documentSourceType 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function documentSourceType(fileName: string): DocumentSourceType {
  const name = safeText(fileName)
  if (/\.md(?:own)?$/i.test(name) || /\.markdown$/i.test(name)) return 'markdown'
  if (/\.pdf$/i.test(name)) return 'pdf-text'
  if (/\.(?:png|jpe?g|webp)$/i.test(name)) return 'image-ocr'
  return 'text'
}

// 中文注释：是什么：normalizeDocumentText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDocumentText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeDocumentText(content: string) {
  return safeText(content)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

// 中文注释：是什么：normalizeSplitOptions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSplitOptions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：normalizeSeparator 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSeparator 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeSeparator(separator: unknown) {
  return safeText(separator).trim() || DEFAULT_DOCUMENT_SPLIT_OPTIONS.separator
}

// 中文注释：是什么：normalizeSplitMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSplitMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：normalizeDocumentSourceType 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDocumentSourceType 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeDocumentSourceType(sourceType: unknown): DocumentSourceType | undefined {
  return sourceType === 'text' ||
    sourceType === 'markdown' ||
    sourceType === 'pdf-text' ||
    sourceType === 'pdf-ocr' ||
    sourceType === 'image-ocr'
    ? sourceType
    : undefined
}

// 中文注释：是什么：normalizeSmartMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSmartMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeSmartMode(mode: unknown): SmartSeparatorMode {
  return mode === 'conservative' || mode === 'balanced' || mode === 'aggressive'
    ? mode
    : DEFAULT_SMART_SEPARATOR_MODE
}

// 中文注释：是什么：splitRawBlocks 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitRawBlocks 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：detectSplitMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 detectSplitMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function detectSplitMode(text: string, fileName: string, sourceType: DocumentSourceType): DocumentSplitMode {
  if (sourceType === 'pdf-text' && text.includes('\f')) return 'page'
  if (sourceType === 'markdown' && markdownHeadingCount(text) >= 2) return 'heading'
  if (fileName.toLowerCase().endsWith('.md') && markdownHeadingCount(text) >= 1) return 'heading'
  if (/\n\s*\n/.test(text)) return 'blank'
  return 'fixed'
}

// 中文注释：是什么：splitByPages 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitByPages 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitByPages(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
): RawDocumentBlock[] {
  return text
    .split(/\n*\f+\n*/)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((pageText, index) => ({
      title: `${sourceLabel} 第 ${index + 1} 页`,
      text: pageText.trim(),
      sourceLabel: `${sourceLabel} · 第 ${index + 1} 页`,
      sourceType,
      pageNumber: index + 1,
    }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((block) => block.text)
}

// 中文注释：是什么：splitByMarkdownHeadings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitByMarkdownHeadings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ? blocks.map((block) => ({
        title: block.title || sourceLabel,
        text: block.lines.join('\n').trim(),
        sourceLabel,
        sourceType,
      }))
    : splitByBlankLines(text, sourceLabel, sourceType)
}

// 中文注释：是什么：splitBySeparator 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitBySeparator 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：splitByBlankLines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitByBlankLines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitByBlankLines(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
): RawDocumentBlock[] {
  return buildRawBlocks(text.split(/\n\s*\n+/), sourceLabel, sourceType)
}

// 中文注释：是什么：splitBySmartText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitBySmartText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitBySmartText(
  text: string,
  sourceLabel: string,
  sourceType: DocumentSourceType,
  options: DocumentSplitOptions,
): RawDocumentBlock[] {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return previewSmartDocumentText(text, sourceLabel, { ...options, sourceType }).blocks.map((block) => ({
    title: block.title,
    text: block.text,
    sourceLabel,
    sourceType,
  }))
}

// 中文注释：是什么：splitSmartTextParts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitSmartTextParts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitSmartTextParts(text: string, separator: string, mode: SmartSeparatorMode): SmartTextPart[] {
  const lines = text.split('\n')
  const blocks: SmartTextPart[] = []
  let current: string[] = []
  let inFence = false
  let currentStartLine = 1
  let currentReason: SmartSeparatorBoundaryReason = 'start'
  let currentScore = 100

  // 中文注释：是什么：flushCurrent 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 flushCurrent 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
  }

  // 中文注释：是什么：startNextBlock 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 startNextBlock 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const startNextBlock = (candidate: SmartBoundaryCandidate, lineNumber: number) => {
    flushCurrent()
    currentReason = candidate.reason
    currentScore = candidate.score
    currentStartLine = lineNumber
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    const insideFence = inFence
    const fenceLine = isFenceLine(trimmed)

    if (!insideFence && isSeparatorLine(trimmed, separator)) {
      startNextBlock({
        reason: 'existing-separator',
        score: 100,
        lineNumber: index + 1,
      }, index + 2)
      continue
    }

    if (!insideFence && !trimmed) {
      const next = nextMeaningfulLine(lines, index + 1)
      const candidate = hasMeaningfulLine(current) && next
        ? blankBoundaryCandidate(current, next.line, next.index + 1, mode)
        : null
      if (candidate && next) {
        startNextBlock(candidate, next.index + 1)
        index = next.index - 1
        continue
      }
      if (current.length && current[current.length - 1] !== '') current.push('')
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
    if (fenceLine) inFence = !inFence
  }

  flushCurrent()
  return blocks
}

// 中文注释：是什么：blankBoundaryCandidate 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 blankBoundaryCandidate 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function blankBoundaryCandidate(
  currentLines: string[],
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
  if (mode === 'aggressive' && (hasEnoughContentForBlankSplit(currentLines) || isLikelyStandaloneTitle(trimmedNext))) {
    return { reason: 'blank-aggressive', score: 52, lineNumber }
  }
  if (mode === 'balanced' && hasEnoughContentForBlankSplit(currentLines) && isLikelyStandaloneTitle(trimmedNext)) {
    return { reason: 'blank-structured', score: 70, lineNumber }
  }
  return null
}

// 中文注释：是什么：lineBoundaryCandidate 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 lineBoundaryCandidate 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：baseLineBoundaryCandidate 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 baseLineBoundaryCandidate 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：isSeparatorLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isSeparatorLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isSeparatorLine(trimmedLine: string, separator: string) {
  if (trimmedLine === separator) return true
  return /^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmedLine)
}

// 中文注释：是什么：countExistingSeparatorLines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 countExistingSeparatorLines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function countExistingSeparatorLines(text: string, separator: string) {
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return text.split('\n').filter((line) => isSeparatorLine(line.trim(), separator)).length
}

// 中文注释：是什么：isFenceLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isFenceLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isFenceLine(trimmedLine: string) {
  return /^(```|~~~)/.test(trimmedLine)
}

// 中文注释：是什么：isMarkdownHeadingLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isMarkdownHeadingLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isMarkdownHeadingLine(trimmedLine: string) {
  return /^#{1,6}\s+\S/.test(trimmedLine)
}

// 中文注释：是什么：isArabicNumberedLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isArabicNumberedLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isArabicNumberedLine(trimmedLine: string) {
  return /^(?:\d{1,3}[.]\s+|\d{1,3}．\s*|\d{1,3}[、)]\s*|[（(]\d{1,3}[）)]\s*)\S/.test(trimmedLine)
}

// 中文注释：是什么：isHierarchicalNumberedLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isHierarchicalNumberedLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isHierarchicalNumberedLine(trimmedLine: string) {
  const match = trimmedLine.match(/^(\d{1,2}(?:[.．]\d{1,2}){1,3})(?:[.．、)]?)\s+(.+)$/)
  if (!match) return false
  const title = match[2].trim()
  if (!title || isContinuationLine(title)) return false
  if (/^(?:倍|%|％|元|分|秒|分钟|小时|天|米|厘米|毫米)/.test(title)) return false
  if (/^(?:kg|g|mb|gb|kb)\b/i.test(title)) return false
  return title.length <= 80
}

// 中文注释：是什么：isRomanNumberedLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isRomanNumberedLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isRomanNumberedLine(trimmedLine: string) {
  return /^(?:[IVXLCDM]{1,8}[.．、)]\s+|[（(][IVXLCDM]{1,8}[）)]\s*)\S/i.test(trimmedLine)
}

// 中文注释：是什么：isChineseSectionLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isChineseSectionLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isChineseSectionLine(trimmedLine: string) {
  return /^(?:[（(][零〇一二三四五六七八九十百千万两]+[）)]\s*|第\s*(?:\d{1,3}|[零〇一二三四五六七八九十百千万两]+)\s*(?:题|问|条|节|章)|[零〇一二三四五六七八九十百千万两]+[、.．]\s*)\S/.test(trimmedLine)
}

// 中文注释：是什么：isCircledNumberedLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isCircledNumberedLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isCircledNumberedLine(trimmedLine: string) {
  return /^[①②③④⑤⑥⑦⑧⑨⑩]\s*\S/.test(trimmedLine)
}

// 中文注释：是什么：isLikelyOrderedListItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isLikelyOrderedListItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (isLikelyStandaloneTitle(previous) && currentLines.filter((line) => line.trim()).length <= 2) return true
  return content.length <= 36 && !/[。！？!?]$/.test(content)
}

// 中文注释：是什么：isNumberedListLikeLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isNumberedListLikeLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isNumberedListLikeLine(trimmedLine: string) {
  return isArabicNumberedLine(trimmedLine) ||
    isHierarchicalNumberedLine(trimmedLine) ||
    isRomanNumberedLine(trimmedLine) ||
    isChineseSectionLine(trimmedLine) ||
    isCircledNumberedLine(trimmedLine)
}

// 中文注释：是什么：isLikelyChineseOrderedListItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isLikelyChineseOrderedListItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：stripLeadingEnumerator 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stripLeadingEnumerator 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function stripLeadingEnumerator(line: string) {
  return line
    .replace(/^(?:\d{1,3}(?:[.．]\d{1,3}){0,3}[.．、)]?|[（(]\d{1,3}[）)]|[IVXLCDM]{1,8}[.．、)]|[（(][IVXLCDM]{1,8}[）)]|[①②③④⑤⑥⑦⑧⑨⑩]|[（(][零〇一二三四五六七八九十百千万两]+[）)]|[零〇一二三四五六七八九十百千万两]+[、.．])\s*/i, '')
    .trim()
}

// 中文注释：是什么：isOperationListHeading 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isOperationListHeading 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isOperationListHeading(line: string) {
  const text = stripLeadingEnumerator(line).replace(/[:：]$/, '').trim()
  return /(?:步骤|流程|操作|清单|列表|事项|注意点|检查项)$/.test(text)
}

// 中文注释：是什么：isActionStepContent 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isActionStepContent 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isActionStepContent(content: string) {
  return /^(?:打开|点击|选择|输入|填写|检查|保存|提交|确认|返回|进入|关闭|下载|上传|删除|刷新|查看|复制|粘贴|导入|导出|安装|启动|停止|运行|创建|新增|编辑|勾选|取消|切换|登录|退出)/.test(content)
}

// 中文注释：是什么：isQuestionStartLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isQuestionStartLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isQuestionStartLine(trimmedLine: string) {
  return /^(?:Q\d*|问题[一二三四五六七八九十百\d]*|题目[一二三四五六七八九十百\d]*|案例[一二三四五六七八九十百\d]*|示例[一二三四五六七八九十百\d]*|素材[一二三四五六七八九十百\d]*|场景[一二三四五六七八九十百\d]*|业务场景|任务[一二三四五六七八九十百\d]*|材料[一二三四五六七八九十百\d]+|资料[一二三四五六七八九十百\d]+)\s*(?:[:：]|\s|$)/i.test(trimmedLine)
}

// 中文注释：是什么：isContinuationLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isContinuationLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isContinuationLine(trimmedLine: string) {
  return /^(?:答案|参考答案|正确答案|解析|说明|选项|提示|要求|作答要求|答[:：]|[A-D][.、．]\s*|[（(][A-D][）)]\s*|[A-D][）)]\s*|[A-D]\s+)/i.test(trimmedLine)
}

// 中文注释：是什么：isProtectedInlineLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isProtectedInlineLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isProtectedInlineLine(trimmedLine: string) {
  return /^(?:https?:\/\/|www\.)/i.test(trimmedLine) ||
    /\bhttps?:\/\//i.test(trimmedLine) ||
    /^\d+(?:\.\d+)+\b/.test(trimmedLine) ||
    /^\d{4}[./-]\d{1,2}[./-]\d{1,2}\b/.test(trimmedLine)
}

// 中文注释：是什么：isMarkdownTableLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isMarkdownTableLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isMarkdownTableLine(trimmedLine: string) {
  return /^\|.+\|$/.test(trimmedLine) || /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/.test(trimmedLine)
}

// 中文注释：是什么：isLikelyStandaloneTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isLikelyStandaloneTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：hasEnoughContentForBlankSplit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hasEnoughContentForBlankSplit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hasEnoughContentForBlankSplit(lines: string[]) {
  return trimBlockLines(lines).replace(/\s/g, '').length >= 24
}

// 中文注释：是什么：analyzeSmartSeparatorResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 analyzeSmartSeparatorResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function analyzeSmartSeparatorResult(
  blocks: SmartSeparatorBlock[],
  mode: SmartSeparatorMode,
  insertedCount: number,
): Pick<SmartSeparatorResult, 'confidence' | 'warning' | 'shortBlockCount'> {
  if (!blocks.length) return { confidence: 'low', warning: '没有可分析的文本', shortBlockCount: 0 }
  if (blocks.length === 1) {
    return { confidence: 'low', warning: '未识别到清晰分隔点，建议手动检查', shortBlockCount: 0 }
  }

  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const shortBlockCount = blocks.filter((block) => block.text.replace(/\s/g, '').length < 12).length
  const shortRatio = shortBlockCount / blocks.length
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：applySmartBlockSizeRules 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 applySmartBlockSizeRules 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function applySmartBlockSizeRules(parts: SmartTextPart[], minChars: number, maxChars: number) {
  const merged = mergeShortSmartParts(parts, minChars)
  // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return merged.flatMap((part) => splitSmartPartToLimit(part, maxChars)).map((part) => ({
    ...part,
    reasonLabel: smartBoundaryReasonLabel(part.reason),
    confidence: smartBlockConfidence(part.score),
  }))
}

// 中文注释：是什么：mergeShortSmartParts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeShortSmartParts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mergeShortSmartParts(parts: SmartTextPart[], minChars: number) {
  if (minChars <= 0 || parts.length < 2) return parts
  const merged: SmartTextPart[] = []
  let pending: SmartTextPart | null = null

  for (const part of parts) {
    if (!pending) {
      pending = part
      continue
    }
    if (pending.text.length < minChars || part.text.length < minChars) {
      pending = {
        ...pending,
        text: `${pending.text}\n\n${part.text}`.trim(),
        score: Math.min(pending.score, part.score),
      }
      continue
    }
    merged.push(pending)
    pending = part
  }
  if (pending) merged.push(pending)
  return merged
}

// 中文注释：是什么：splitSmartPartToLimit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitSmartPartToLimit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitSmartPartToLimit(part: SmartTextPart, maxChars: number): SmartTextPart[] {
  if (part.text.length <= maxChars) return [part]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return splitTextToLimit(part.text, maxChars).map((text, index) => ({
    ...part,
    text,
    reason: index === 0 ? part.reason : 'length-limit',
    score: index === 0 ? part.score : 76,
  }))
}

// 中文注释：是什么：smartBlockConfidence 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 smartBlockConfidence 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function smartBlockConfidence(score: number): SmartSeparatorConfidence {
  if (score >= 82) return 'high'
  if (score >= 62) return 'medium'
  return 'low'
}

// 中文注释：是什么：smartBoundaryReasonLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 smartBoundaryReasonLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：nextMeaningfulLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 nextMeaningfulLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function nextMeaningfulLine(lines: string[], startIndex: number) {
  for (let index = startIndex; index < lines.length; index += 1) {
    if (lines[index].trim()) return { index, line: lines[index] }
  }
  return null
}

// 中文注释：是什么：hasMeaningfulLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hasMeaningfulLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hasMeaningfulLine(lines: string[]) {
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return lines.some((line) => line.trim())
}

// 中文注释：是什么：lastMeaningfulLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 lastMeaningfulLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function lastMeaningfulLine(lines: string[]) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim()
    if (line) return line
  }
  return ''
}

// 中文注释：是什么：trimBlockLines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 trimBlockLines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function trimBlockLines(lines: string[]) {
  let start = 0
  let end = lines.length
  while (start < end && !lines[start].trim()) start += 1
  while (end > start && !lines[end - 1].trim()) end -= 1
  return lines.slice(start, end).join('\n').trim()
}

// 中文注释：是什么：buildRawBlocks 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildRawBlocks 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function buildRawBlocks(
  values: string[],
  sourceLabel: string,
  sourceType: DocumentSourceType,
): RawDocumentBlock[] {
  return values
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((value) => value.trim())
    .filter(Boolean)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((value, index) => ({
      title: firstMeaningfulLine(value) || `${sourceLabel} #${index + 1}`,
      text: value,
      sourceLabel,
      sourceType,
    }))
}

// 中文注释：是什么：applyBlockSizeRules 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 applyBlockSizeRules 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function applyBlockSizeRules(blocks: RawDocumentBlock[], options: DocumentSplitOptions) {
  const merged = mergeShortBlocks(blocks, options.minChars)
  // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return merged.flatMap((block) => splitLongBlock(block, options.maxChars))
}

// 中文注释：是什么：mergeShortBlocks 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeShortBlocks 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：splitLongBlock 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitLongBlock 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitLongBlock(block: RawDocumentBlock, maxChars: number) {
  if (block.text.length <= maxChars) return [block]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return splitTextToLimit(block.text, maxChars).map((text, index, parts) => ({
    ...block,
    title: parts.length > 1 ? `${block.title} (${index + 1}/${parts.length})` : block.title,
    text,
  }))
}

// 中文注释：是什么：splitTextToLimit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitTextToLimit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：bestCutIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 bestCutIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function bestCutIndex(text: string, maxChars: number) {
  const minCut = Math.floor(maxChars * 0.45)
  const search = text.slice(0, maxChars + 1)
  const candidates = ['\n\n', '\n', '。', '！', '？', '；', ';', '.', ',', '，']
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((mark) => {
      const index = search.lastIndexOf(mark)
      return index >= minCut ? index + mark.length : -1
    })
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((index) => index > 0)
  return candidates.length ? Math.max(...candidates) : maxChars
}

// 中文注释：是什么：markdownHeadingCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 markdownHeadingCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function markdownHeadingCount(text: string) {
  return text
    .split('\n')
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((line) => /^#{1,6}\s+\S/.test(line))
    .length
}

// 中文注释：是什么：firstMeaningfulLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 firstMeaningfulLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function firstMeaningfulLine(text: string) {
  return text
    .split('\n')
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((line) => line.replace(/^#{1,6}\s+/, '').trim())
    .find(Boolean)
    ?.slice(0, 120) ?? ''
}

// 中文注释：是什么：mergeSourceLabels 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeSourceLabels 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mergeSourceLabels(left: string, right: string) {
  if (left === right) return left
  return `${left} / ${right}`
}

// 中文注释：是什么：trimmedFileName 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 trimmedFileName 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function trimmedFileName(fileName: string) {
  return safeText(fileName).trim() || '导入文档'
}

// 中文注释：是什么：clampInteger 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clampInteger 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clampInteger(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

// 中文注释：是什么：safeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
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
