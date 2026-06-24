import type { MaterialItemType } from './resultTypes'

export type ResultDisplayMode = 'auto' | 'card' | 'list' | 'table' | 'raw'
export type ResultItemDisplayMode = Exclude<ResultDisplayMode, 'auto'> | 'reader'
export type DisplayLayoutHint = 'compact' | 'balanced' | 'wide' | 'reader' | 'table' | 'media' | 'raw'
export type DisplayRiskFlag =
  | 'duplicate_body'
  | 'title_too_long'
  | 'body_too_long'
  | 'overflow_risk'
  | 'too_narrow'
  | 'low_structure_confidence'
  | 'important_text_clipped'
  | 'mixed_content'
  | 'missing'

export type MaterialGroupDisplayConfig = {
  defaultMode?: ResultDisplayMode
  preferReaderForLongText?: boolean
  forceRawWhenLowConfidence?: boolean
  actionWords?: string[]
  resultWords?: string[]
  fieldLabels?: string[]
}

export type DisplayKind =
  | 'plain'
  | 'structured'
  | 'table'
  | 'longText'
  | 'media'
  | 'mixed'
  | 'code'
  | 'missing'

export type DisplayField = {
  label: string
  value: string
  confidence: number
}

export type DisplayQuality = {
  score: number
  duplicated: boolean
  overflowRisk: boolean
  tooNarrow: boolean
  titleTooLong: boolean
  bodyTooLong: boolean
  lowStructureConfidence: boolean
  importantTextClipped: boolean
  reasons: string[]
  recommendedFallback?: Exclude<ResultDisplayMode, 'auto' | 'card'>
}

export type DisplayItem = {
  id: string
  index: number
  kind: DisplayKind
  preferredMode: ResultItemDisplayMode
  layoutHint: DisplayLayoutHint
  confidence: number
  riskFlags: DisplayRiskFlag[]
  title: string
  subtitle: string
  summary: string
  fields: DisplayField[]
  body: string
  rawText: string
  duplicateBody: boolean
  complexity: number
  quality: DisplayQuality
}

export type DisplayInput = {
  id: string
  index: number
  title?: string | null
  text?: string | null
  itemType?: MaterialItemType
  assetCount?: number
  missing?: boolean
  config?: MaterialGroupDisplayConfig | null
}

type TextMetrics = {
  normalized: string
  lines: string[]
  charCount: number
  lineCount: number
  tokenCount: number
  tabCount: number
  longSpaceCount: number
  cjkRatio: number
  punctuationRatio: number
  codeLike: boolean
  tableLike: boolean
}

const DEFAULT_ACTION_WORDS = [
  '新增',
  '编辑',
  '修改',
  '删除',
  '查看',
  '查询',
  '上传',
  '下载',
  '导入',
  '导出',
  '管理',
  '生成',
  '配置',
  '维护',
  '审批',
  '登录',
  '注册',
  '记录',
  '统计',
  '引用',
]

const DEFAULT_RESULT_WORDS = ['形成', '生成', '提升', '支撑', '满足', '保证', '完成', '实现', '沉淀']

export function buildDisplayItem(input: DisplayInput): DisplayItem {
  if (input.missing) {
    return buildMissingItem(input)
  }

  const rawText = normalizeLineBreaks(input.text ?? '')
  const title = normalizeInline(input.title ?? '')
  const config = normalizeDisplayConfig(input.config)
  const metrics = analyzeText(rawText)
  const kind = classifyDisplayKind(metrics, input.itemType, input.assetCount ?? 0, config)
  const fields = extractDisplayFields(rawText, kind, config)
  const bestTitle = displayTitle(title, rawText, kind, fields, input.itemType, input.assetCount ?? 0)
  const duplicateBody = isDuplicateBody(bestTitle, rawText, kind)
  const body = displayBody(rawText, bestTitle, kind, duplicateBody)
  const subtitle = displaySubtitle(kind, metrics, input.assetCount ?? 0)
  const summary = displaySummary(rawText, kind, fields, body)
  const complexity = displayComplexity(kind, metrics, fields.length, input.assetCount ?? 0)
  const quality = scoreDisplayQuality({
    title: bestTitle,
    body,
    rawText,
    kind,
    fields,
    duplicateBody,
    complexity,
  })
  const confidence = displayConfidence(kind, fields, quality)
  const riskFlags = displayRiskFlags(kind, quality, duplicateBody, input.assetCount ?? 0)
  const preferredMode = choosePreferredMode(kind, quality, metrics, fields, config)
  const layoutHint = chooseLayoutHint(kind, preferredMode, quality, metrics, input.assetCount ?? 0)

  return {
    id: input.id,
    index: input.index,
    kind,
    preferredMode,
    layoutHint,
    confidence,
    riskFlags,
    title: bestTitle,
    subtitle,
    summary,
    fields,
    body,
    rawText,
    duplicateBody,
    complexity,
    quality,
  }
}

export function resolveResultDisplayMode(
  requestedMode: ResultDisplayMode,
  items: DisplayItem[],
  totalCount = items.length,
): Exclude<ResultDisplayMode, 'auto'> {
  if (requestedMode !== 'auto') return requestedMode
  if (!items.length) return 'card'

  const lowQualityCount = items.filter((item) => item.quality.score < 60).length
  if (lowQualityCount >= Math.max(3, items.length * 0.35)) return 'raw'
  if (totalCount >= 1000) return 'list'
  if (items.some((item) => item.kind === 'table')) return 'table'
  if (totalCount >= 120 && items.every((item) => item.kind === 'plain')) return 'list'
  return 'card'
}

export function visibleRawText(item: DisplayItem) {
  return item.rawText || item.title || item.summary
}

export function displayModeLabel(mode: ResultDisplayMode) {
  if (mode === 'auto') return '自动'
  if (mode === 'card') return '卡片'
  if (mode === 'list') return '清单'
  if (mode === 'table') return '表格'
  return '原文'
}

export function normalizeDisplayConfig(
  config: MaterialGroupDisplayConfig | null | undefined = {},
): Required<MaterialGroupDisplayConfig> {
  return {
    defaultMode: isResultDisplayMode(config?.defaultMode) ? config.defaultMode : 'auto',
    preferReaderForLongText: config?.preferReaderForLongText !== false,
    forceRawWhenLowConfidence: Boolean(config?.forceRawWhenLowConfidence),
    actionWords: normalizeWordList(config?.actionWords, DEFAULT_ACTION_WORDS),
    resultWords: normalizeWordList(config?.resultWords, DEFAULT_RESULT_WORDS),
    fieldLabels: Array.isArray(config?.fieldLabels)
      ? config.fieldLabels.map((label) => normalizeInline(`${label ?? ''}`)).filter(Boolean).slice(0, 12)
      : [],
  }
}

function isResultDisplayMode(value: unknown): value is ResultDisplayMode {
  return value === 'auto' || value === 'card' || value === 'list' || value === 'table' || value === 'raw'
}

function normalizeWordList(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) return fallback
  const words = value
    .map((word) => normalizeInline(`${word ?? ''}`))
    .filter(Boolean)
    .slice(0, 80)
  return words.length ? words : fallback
}

function buildMissingItem(input: DisplayInput): DisplayItem {
  const quality: DisplayQuality = {
    score: 60,
    duplicated: false,
    overflowRisk: false,
    tooNarrow: false,
    titleTooLong: false,
    bodyTooLong: false,
    lowStructureConfidence: false,
    importantTextClipped: false,
    reasons: ['missing'],
    recommendedFallback: 'raw',
  }

  return {
    id: input.id,
    index: input.index,
    kind: 'missing',
    preferredMode: 'raw',
    layoutHint: 'raw',
    confidence: 0,
    riskFlags: ['missing'],
    title: '素材已缺失',
    subtitle: '历史记录中的素材已不存在',
    summary: '',
    fields: [],
    body: '',
    rawText: '',
    duplicateBody: false,
    complexity: 1,
    quality,
  }
}

function analyzeText(text: string): TextMetrics {
  const normalized = normalizeLineBreaks(text).trim()
  const lines = normalized.split('\n').map((line) => line.trim()).filter(Boolean)
  const charCount = normalized.length
  const tokenCount = normalized ? normalized.split(/\s+/).filter(Boolean).length : 0
  const cjkCount = (normalized.match(/[\u4e00-\u9fa5]/g) ?? []).length
  const punctuationCount = (normalized.match(/[，。；、,.|:：;()[\]{}]/g) ?? []).length
  const tabCount = (normalized.match(/\t/g) ?? []).length
  const longSpaceCount = (normalized.match(/[^\S\r\n]{2,}/g) ?? []).length

  return {
    normalized,
    lines,
    charCount,
    lineCount: lines.length,
    tokenCount,
    tabCount,
    longSpaceCount,
    cjkRatio: charCount ? cjkCount / charCount : 0,
    punctuationRatio: charCount ? punctuationCount / charCount : 0,
    codeLike: isCodeLike(normalized, lines),
    tableLike: isTableLike(normalized, lines, tabCount, longSpaceCount),
  }
}

function classifyDisplayKind(
  metrics: TextMetrics,
  itemType: MaterialItemType = 'text',
  assetCount = 0,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
): DisplayKind {
  if (itemType === 'image' || itemType === 'gallery') return 'media'
  if (itemType === 'mixed' || assetCount > 0) return metrics.charCount ? 'mixed' : 'media'
  if (!metrics.charCount) return 'plain'
  if (metrics.codeLike) return 'code'
  if (metrics.tableLike) return 'table'
  if (isQuestionAnswerBlock(metrics.lines)) return 'longText'

  const fields = splitLikelyFields(metrics.normalized, config)
  const keyValueLineCount = metrics.lines.filter(isKeyValueLine).length
  const configuredFieldSignal = config.fieldLabels.length >= 3 && fields.length >= 3
  const hasStrongStructureSignal =
    /^\d+[\s.、-]/.test(metrics.normalized) ||
    keyValueLineCount >= 3 ||
    configuredFieldSignal ||
    fields.some((field) => config.actionWords.some((word) => field.includes(word))) ||
    fields.some((field) => config.resultWords.some((word) => field.includes(word)))
  const isLongNarrative =
    metrics.charCount > 650 ||
    (metrics.charCount > 420 && metrics.lineCount >= 3) ||
    (metrics.charCount > 260 && metrics.lineCount > 8)
  if (isLongNarrative) return 'longText'
  if (metrics.charCount > 320 && metrics.lineCount <= 2 && !hasStrongStructureSignal) return 'longText'
  if (
    configuredFieldSignal ||
    (fields.length >= 5 && (hasStrongStructureSignal || metrics.cjkRatio > 0.25)) ||
    (fields.length >= 4 && hasStrongStructureSignal)
  ) {
    return 'structured'
  }

  if (metrics.charCount > 180 || metrics.lineCount > 4) return 'longText'
  return 'plain'
}

function extractDisplayFields(
  text: string,
  kind: DisplayKind,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
): DisplayField[] {
  if (!text.trim()) return []
  if (kind === 'code' || kind === 'longText' || kind === 'plain' || kind === 'media') return []

  const values =
    kind === 'table'
      ? splitTableFields(text)
      : splitLikelyFields(text, config)

  return values.slice(0, 8).map((value, index) => {
    const keyValue = keyValueField(value)
    return {
      label: keyValue?.label ?? inferFieldLabel(value, index, values, config),
      value: keyValue?.value ?? value,
      confidence: inferFieldConfidence(value, index, values, kind, config),
    }
  })
}

function displayTitle(
  explicitTitle: string,
  text: string,
  kind: DisplayKind,
  fields: DisplayField[],
  itemType: MaterialItemType = 'text',
  assetCount = 0,
) {
  if (explicitTitle) return clampText(explicitTitle, 120)
  if (kind === 'media') return assetCount > 1 || itemType === 'gallery' ? `图片组 ${assetCount} 张` : '图片素材'
  if (kind === 'structured' || kind === 'table') {
    const id = fields.find((field) => field.label === '编号')?.value
    const module = fields.find((field) => field.label === '模块')?.value
    if (id && module) return clampText(`${id} ${module}`, 120)
    if (module) return clampText(module, 120)
  }

  const firstLine = firstMeaningfulLine(text)
  return clampText(firstLine || '未命名素材', kind === 'plain' ? 120 : 100)
}

function displayBody(text: string, title: string, kind: DisplayKind, duplicateBody: boolean) {
  const normalized = normalizeLineBreaks(text).trim()
  if (kind === 'structured') return ''
  if (!normalized) return ''
  if (kind === 'table' || kind === 'code') return normalized

  const lines = normalized.split('\n')
  if (duplicateBody && kind === 'longText') return lines.slice(1).join('\n').trim()
  if (duplicateBody) return ''
  if (normalizeInline(lines[0] ?? '') === normalizeInline(title)) {
    return lines.slice(1).join('\n').trim()
  }
  return normalized
}

function displaySummary(text: string, kind: DisplayKind, fields: DisplayField[], body: string) {
  if (kind === 'structured' || kind === 'table') {
    const useful = fields
      .filter((field) => field.label !== '编号' && field.label !== '模块')
      .map((field) => field.value)
      .slice(0, 3)
    return clampText(useful.join(' · '), 140)
  }
  return clampText(firstMeaningfulLine(body || text), 140)
}

function displaySubtitle(kind: DisplayKind, metrics: TextMetrics, assetCount: number) {
  const parts = [kindLabel(kind)]
  if (metrics.charCount) parts.push(`${metrics.lineCount || 1} 行 / ${metrics.charCount} 字符`)
  if (assetCount) parts.push(`${assetCount} 张图片`)
  return parts.join(' · ')
}

function displayComplexity(kind: DisplayKind, metrics: TextMetrics, fieldCount: number, assetCount: number) {
  const kindWeight = kind === 'plain' ? 1 : kind === 'structured' || kind === 'table' ? 2 : 3
  return Math.min(
    10,
    kindWeight + Math.ceil(metrics.charCount / 180) + Math.ceil(fieldCount / 4) + Math.ceil(assetCount / 4),
  )
}

function scoreDisplayQuality(input: {
  title: string
  body: string
  rawText: string
  kind: DisplayKind
  fields: DisplayField[]
  duplicateBody: boolean
  complexity: number
}): DisplayQuality {
  const titleTooLong = input.title.length > 90
  const bodyTooLong = input.body.length > 260
  const lowStructureConfidence =
    (input.kind === 'structured' || input.kind === 'table') &&
    input.fields.length > 0 &&
    input.fields.reduce((total, field) => total + field.confidence, 0) / input.fields.length < 0.55
  const overflowRisk = input.rawText.length > 420 || input.complexity >= 7
  const tooNarrow = input.rawText.length > 180 && input.fields.length < 2
  const importantTextClipped = bodyTooLong && input.fields.length === 0
  const reasons: string[] = []

  let score = 100
  if (titleTooLong) {
    score -= 10
    reasons.push('title_too_long')
  }
  if (bodyTooLong) {
    score -= 12
    reasons.push('body_too_long')
  }
  if (lowStructureConfidence) {
    score -= 16
    reasons.push('low_structure_confidence')
  }
  if (overflowRisk) {
    score -= 10
    reasons.push('overflow_risk')
  }
  if (tooNarrow) {
    score -= 8
    reasons.push('too_narrow')
  }
  if (importantTextClipped) {
    score -= 14
    reasons.push('important_text_clipped')
  }
  if (input.duplicateBody) score -= 0

  const recommendedFallback =
    score < 60
      ? 'raw'
      : score < 75 && (input.kind === 'structured' || input.kind === 'table')
        ? 'table'
        : score < 75
          ? 'list'
          : undefined

  return {
    score: Math.max(0, Math.min(100, score)),
    duplicated: input.duplicateBody,
    overflowRisk,
    tooNarrow,
    titleTooLong,
    bodyTooLong,
    lowStructureConfidence,
    importantTextClipped,
    reasons,
    recommendedFallback,
  }
}

function displayConfidence(kind: DisplayKind, fields: DisplayField[], quality: DisplayQuality) {
  if (kind === 'missing') return 0
  const fieldConfidence = fields.length
    ? fields.reduce((total, field) => total + field.confidence, 0) / fields.length
    : kind === 'structured' || kind === 'table'
      ? 0.55
      : 0.82
  const qualityConfidence = quality.score / 100
  return Math.max(0, Math.min(1, (fieldConfidence * 0.55) + (qualityConfidence * 0.45)))
}

function displayRiskFlags(
  kind: DisplayKind,
  quality: DisplayQuality,
  duplicateBody: boolean,
  assetCount: number,
): DisplayRiskFlag[] {
  const flags: DisplayRiskFlag[] = []
  if (kind === 'missing') flags.push('missing')
  if (duplicateBody) flags.push('duplicate_body')
  if (quality.titleTooLong) flags.push('title_too_long')
  if (quality.bodyTooLong) flags.push('body_too_long')
  if (quality.overflowRisk) flags.push('overflow_risk')
  if (quality.tooNarrow) flags.push('too_narrow')
  if (quality.lowStructureConfidence) flags.push('low_structure_confidence')
  if (quality.importantTextClipped) flags.push('important_text_clipped')
  if (kind === 'mixed' || assetCount > 0) flags.push('mixed_content')
  return flags
}

function choosePreferredMode(
  kind: DisplayKind,
  quality: DisplayQuality,
  metrics: TextMetrics,
  fields: DisplayField[],
  config: Required<MaterialGroupDisplayConfig>,
): ResultItemDisplayMode {
  if (config.defaultMode !== 'auto') return config.defaultMode
  if (config.forceRawWhenLowConfidence && quality.score < 55) return 'raw'
  if (kind === 'missing') return 'raw'
  if (kind === 'code') return 'raw'
  if (kind === 'table') return 'table'
  if (kind === 'media' || kind === 'mixed') return 'card'
  if (kind === 'longText') return config.preferReaderForLongText ? 'reader' : 'card'
  if (kind === 'structured') {
    if (quality.lowStructureConfidence && metrics.charCount > 220) return 'reader'
    return fields.length >= 4 ? 'table' : 'card'
  }
  if (metrics.charCount > 220 || metrics.lineCount > 5) return 'reader'
  return 'card'
}

function chooseLayoutHint(
  kind: DisplayKind,
  preferredMode: ResultItemDisplayMode,
  quality: DisplayQuality,
  metrics: TextMetrics,
  assetCount: number,
): DisplayLayoutHint {
  if (preferredMode === 'raw') return 'raw'
  if (preferredMode === 'reader' || kind === 'longText') return 'reader'
  if (preferredMode === 'table' || kind === 'table') return 'table'
  if (kind === 'media' || kind === 'mixed' || assetCount > 0) return 'media'
  if (quality.overflowRisk || metrics.charCount > 260) return 'wide'
  if (metrics.charCount < 80 && metrics.lineCount <= 2) return 'compact'
  return 'balanced'
}

function isDuplicateBody(title: string, text: string, kind: DisplayKind) {
  if (!title || !text.trim()) return false
  if (kind === 'structured') return true
  if (kind === 'code' || kind === 'table') return false
  if (kind === 'longText') {
    const lines = normalizeLineBreaks(text).split('\n').map((line) => line.trim()).filter(Boolean)
    return lines.length > 1 && normalizeInline(lines[0]) === normalizeInline(title)
  }
  const firstLine = firstMeaningfulLine(text)
  return normalizeInline(firstLine) === normalizeInline(title) || textSimilarity(title, text) > 0.72
}

function splitTableFields(text: string) {
  const lines = normalizeLineBreaks(text).split('\n').map((line) => line.trim()).filter(Boolean)
  const firstDataLine = lines.find((line) => !/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line)) ?? ''
  if (firstDataLine.includes('\t')) return compactParts(firstDataLine.split('\t'))
  if (firstDataLine.includes('|')) return compactParts(firstDataLine.split('|'))
  if (firstDataLine.includes(',')) return compactParts(firstDataLine.split(','))
  return compactParts(firstDataLine.split(/[^\S\r\n]{2,}/))
}

function splitLikelyFields(
  text: string,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
) {
  const lines = normalizeLineBreaks(text).split('\n').map((line) => line.trim()).filter(Boolean)
  const keyValueLines = lines.filter(isKeyValueLine)
  if (keyValueLines.length >= 3) return keyValueLines

  const line = firstMeaningfulLine(text)
  if (!line) return []
  if (line.includes('\t')) return compactParts(line.split('\t'))
  if (/[^\S\r\n]{2,}/.test(line)) return compactParts(line.split(/[^\S\r\n]{2,}/))

  const whitespaceParts = compactParts(line.split(/\s+/))
  if (config.fieldLabels.length >= whitespaceParts.length && whitespaceParts.length >= 3) return whitespaceParts
  if (whitespaceParts.length >= 4) return mergeShortFieldParts(whitespaceParts, config)

  const punctuationParts = compactParts(line.split(/[，,；;|]/))
  return punctuationParts.length >= 3 ? punctuationParts : whitespaceParts
}

function isKeyValueLine(line: string) {
  return /^[^:=：]{1,18}\s*[:：=]\s*\S/.test(line.trim())
}

function keyValueField(value: string) {
  const match = value.match(/^([^:=：]{1,18})\s*[:：=]\s*(.+)$/)
  if (!match) return null
  return {
    label: normalizeInline(match[1]),
    value: normalizeInline(match[2]),
  }
}

function isQuestionAnswerBlock(lines: string[]) {
  if (lines.length < 2) return false
  const firstLines = lines.slice(0, 4).join('\n')
  return /(^|\n)\s*(问题|问|Q)[:：]/i.test(firstLines) && /(^|\n)\s*(答案|答|A)[:：]/i.test(firstLines)
}

function mergeShortFieldParts(parts: string[], config: Required<MaterialGroupDisplayConfig>) {
  const result: string[] = []
  for (const part of parts) {
    const previous = result[result.length - 1]
    if (
      previous &&
      previous.length <= 2 &&
      part.length <= 4 &&
      !/^\d+/.test(previous) &&
      !config.actionWords.some((word) => part.includes(word))
    ) {
      result[result.length - 1] = `${previous} ${part}`
    } else {
      result.push(part)
    }
  }
  return result
}

function inferFieldLabel(
  value: string,
  index: number,
  values: string[],
  config: Required<MaterialGroupDisplayConfig>,
) {
  const keyValue = keyValueField(value)
  if (keyValue?.label) return keyValue.label
  const configuredLabel = config.fieldLabels[index]
  if (configuredLabel) return configuredLabel
  if (/^\d+([.、-]\d+)*$/.test(value)) return '编号'
  if (index === 0 && /^\d+/.test(value)) return '编号'
  if (index <= 1 && value.length <= 12 && !config.actionWords.some((word) => value.includes(word))) return '模块'
  if (config.actionWords.some((word) => value.includes(word))) return '动作'
  if (config.resultWords.some((word) => value.includes(word))) return value.includes('支撑') ? '价值' : '结果'
  if (index === values.length - 1) return '结果'
  return index <= 3 ? '对象' : `字段 ${index + 1}`
}

function inferFieldConfidence(
  value: string,
  index: number,
  values: string[],
  kind: DisplayKind,
  config: Required<MaterialGroupDisplayConfig>,
) {
  if (keyValueField(value)) return 0.86
  if (config.fieldLabels[index]) return 0.9
  if (/^\d+([.、-]\d+)*$/.test(value)) return 0.95
  if (config.actionWords.some((word) => value.includes(word))) return 0.82
  if (config.resultWords.some((word) => value.includes(word))) return 0.78
  if (index <= 1 && value.length <= 12) return 0.72
  if (kind === 'table' && values.length >= 3) return 0.68
  return 0.52
}

function isCodeLike(text: string, lines: string[]) {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (/^[{[]/.test(trimmed)) {
    try {
      JSON.parse(trimmed)
      return true
    } catch {
      // Continue with syntax heuristics.
    }
  }
  return /(^|\n)\s*(import|export|const|let|function|class|SELECT|INSERT|UPDATE|DELETE|CREATE)\b/i.test(text) ||
    lines.some((line) => /^\[?\d{4}-\d{2}-\d{2}/.test(line) && /\b(INFO|WARN|ERROR|DEBUG)\b/i.test(line)) ||
    lines.some((line) => /[{}()[\];]|=>|<\/?[a-z][\s>]/i.test(line)) && lines.length > 1
}

function isTableLike(text: string, lines: string[], tabCount: number, longSpaceCount: number) {
  if (tabCount >= 1) return true
  if (lines.length >= 2 && lines[0]?.includes('|') && /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[1] ?? '')) {
    return true
  }
  if (longSpaceCount >= 2) return true
  const csvColumns = compactParts(firstMeaningfulLine(text).split(',')).length
  return csvColumns >= 4
}

function textSimilarity(left: string, right: string) {
  const normalizedLeft = normalizeInline(left)
  const normalizedRight = normalizeInline(right)
  if (!normalizedLeft || !normalizedRight) return 0
  if (normalizedRight.includes(normalizedLeft) && normalizedLeft.length / normalizedRight.length > 0.62) return 0.8

  const leftTokens = new Set(normalizedLeft.split(/\s+/).filter(Boolean))
  const rightTokens = new Set(normalizedRight.split(/\s+/).filter(Boolean))
  if (!leftTokens.size || !rightTokens.size) return 0
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length
  return intersection / Math.max(leftTokens.size, rightTokens.size)
}

function kindLabel(kind: DisplayKind) {
  if (kind === 'structured') return '结构化'
  if (kind === 'table') return '表格'
  if (kind === 'longText') return '长文本'
  if (kind === 'media') return '图片'
  if (kind === 'mixed') return '图文'
  if (kind === 'code') return '代码'
  if (kind === 'missing') return '缺失'
  return '文本'
}

function firstMeaningfulLine(text: string) {
  return normalizeLineBreaks(text).split('\n').map((line) => line.trim()).find(Boolean) ?? ''
}

function normalizeLineBreaks(text: string) {
  return text.replace(/\r\n|\r/g, '\n')
}

function normalizeInline(text: string) {
  return normalizeLineBreaks(text).replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim()
}

function compactParts(parts: string[]) {
  return parts.map((part) => normalizeInline(part)).filter(Boolean)
}

function clampText(text: string, maxLength: number) {
  const normalized = normalizeInline(text)
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized
}
