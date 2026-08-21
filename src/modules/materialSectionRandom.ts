import {
  smartInsertSeparators,
  type SmartSeparatorBlock,
  type SmartSeparatorConfidence,
  type SmartSeparatorMode,
} from '../documentImport'
import { readableMarkdownTitle } from '../markdownUtils'
import { generateRandomSelection, type RandomCandidate, type RandomSelectionResult } from '../randomEngine'
import { isSafeRegexPattern } from '../../shared/safeRegex.mjs'

export type MaterialSectionSplitMode = 'major' | 'all' | 'separator'
export type MaterialSectionExportFormat = 'txt' | 'json' | 'csv'

export type MaterialSection = {
  id: string
  title: string
  text: string
  startLine: number
  endLine: number
  reasonLabel: string
  confidence: SmartSeparatorConfidence
}

export type MaterialSectionAnalysis = {
  sections: MaterialSection[]
  confidence: SmartSeparatorConfidence
  warning: string
  headingLabel: string
}

export type MaterialSectionSplitOptions = {
  mode: MaterialSectionSplitMode
  smartMode: SmartSeparatorMode
  separator: string
  customHeadingRules?: MaterialSectionHeadingRule[]
}

export type MaterialSectionHeadingRule = {
  id: string
  name: string
  level: number
  pattern: string
}

export type MaterialSectionHeadingRuleParseResult = {
  rules: MaterialSectionHeadingRule[]
  errors: string[]
}

export type MaterialOutlineHeading = {
  text: string
  level: number
  lineNumber: number
}

export type MaterialSectionExport = {
  fileName: string
  content: string
}

type HeadingClassification = {
  family: string
  level: number
  label: string
}

type ClassifiedSection = {
  section: MaterialSection
  heading: HeadingClassification | null
  index: number
}

type CompiledHeadingRule = MaterialSectionHeadingRule & {
  expression: RegExp
}

type CustomSplitPart = Pick<SmartSeparatorBlock, 'text' | 'lineNumber' | 'reasonLabel' | 'confidence'>

const DEFAULT_SEPARATOR = '---'
const MAX_CUSTOM_HEADING_RULES = 20
const MAX_CUSTOM_HEADING_PATTERN_LENGTH = 240
const MAX_CUSTOM_HEADING_REGEX_INPUT_CHARS = 12_000

export function parseMaterialSectionHeadingRules(sourceText: string): MaterialSectionHeadingRuleParseResult {
  const rules: MaterialSectionHeadingRule[] = []
  const errors: string[] = []
  const lines = typeof sourceText === 'string' ? sourceText.replace(/\r\n?/g, '\n').split('\n') : []

  lines.forEach((sourceLine, index) => {
    const line = sourceLine.trim()
    if (!line) return
    if (rules.length >= MAX_CUSTOM_HEADING_RULES) {
      if (!errors.some((error) => error.includes('最多支持'))) errors.push(`最多支持 ${MAX_CUSTOM_HEADING_RULES} 条额外标题规则`)
      return
    }
    const firstSeparator = line.indexOf('|')
    const secondSeparator = firstSeparator >= 0 ? line.indexOf('|', firstSeparator + 1) : -1
    if (firstSeparator < 1 || secondSeparator < 0) {
      errors.push(`第 ${index + 1} 行格式应为“层级|名称|正则表达式”`)
      return
    }
    const level = Number(line.slice(0, firstSeparator).trim())
    const name = line.slice(firstSeparator + 1, secondSeparator).trim().slice(0, 40)
    const pattern = line.slice(secondSeparator + 1).trim()
    if (!Number.isInteger(level) || level < 1 || level > 6) {
      errors.push(`第 ${index + 1} 行层级必须是 1-6`)
      return
    }
    if (!name) {
      errors.push(`第 ${index + 1} 行缺少规则名称`)
      return
    }
    if (!pattern || pattern.length > MAX_CUSTOM_HEADING_PATTERN_LENGTH) {
      errors.push(`第 ${index + 1} 行正则表达式不能为空且不能超过 ${MAX_CUSTOM_HEADING_PATTERN_LENGTH} 个字符`)
      return
    }
    if (!isSafeRegexPattern(pattern, MAX_CUSTOM_HEADING_PATTERN_LENGTH)) {
      errors.push(`第 ${index + 1} 行正则表达式存在高风险重复匹配`)
      return
    }
    try {
      new RegExp(pattern, 'iu')
    } catch {
      errors.push(`第 ${index + 1} 行正则表达式无效`)
      return
    }
    rules.push({ id: `custom-heading-${index + 1}`, name, level, pattern })
  })

  return { rules, errors }
}

/**
 * 中文注释：详情页只建立临时候选，不改写原素材；大标题模式会把较深层级重新并回所属正文。
 */
export function analyzeMaterialSections(
  sourceText: string,
  options: MaterialSectionSplitOptions,
): MaterialSectionAnalysis {
  const text = normalizeSourceText(sourceText)
  if (!text) {
    return { sections: [], confidence: 'low', warning: '当前素材没有可切分的文本正文', headingLabel: '' }
  }
  if (options.mode === 'separator') return analyzeCustomSeparator(text, options.separator)

  const customHeadingRules = compileHeadingRules(options.customHeadingRules)
  const smart = smartInsertSeparators(text, {
    separator: options.separator,
    minChars: 0,
    maxChars: 50_000,
    smartMode: options.smartMode,
    splitLongBlocks: false,
  })
  const parts = smart.blockDetails.flatMap((block) => splitSmartBlockByCustomHeadings(block, customHeadingRules))
  const sections = parts.map((part, index) =>
    materialSectionFromText(part.text, part.lineNumber, part.reasonLabel, part.confidence, index))
  if (options.mode === 'all' || sections.length < 2) {
    return {
      sections,
      confidence: smart.confidence,
      warning: smart.warning,
      headingLabel: options.mode === 'all' ? '全部识别边界' : '',
    }
  }

  const classified = sections.map((section, index): ClassifiedSection => ({
    section,
    heading: classifyHeading(firstMeaningfulLine(section.text), customHeadingRules),
    index,
  }))
  const majorHeading = chooseMajorHeading(classified)
  if (!majorHeading) {
    return {
      sections,
      confidence: smart.confidence,
      warning: ['未识别到重复且稳定的大标题层级，已按全部智能边界切分', smart.warning].filter(Boolean).join('；'),
      headingLabel: '智能边界',
    }
  }

  const merged = mergeByMajorHeading(classified, majorHeading)
  return {
    sections: merged,
    confidence: smart.confidence,
    warning: merged[0] && !matchesHeading(classified[0]?.heading, majorHeading)
      ? '检测到大标题前的前置内容，已单独列为候选，可取消勾选'
      : smart.warning,
    headingLabel: majorHeading.label,
  }
}

export function materialSectionRandomCandidates(sections: MaterialSection[]): RandomCandidate<MaterialSection>[] {
  return sections.map((section) => ({
    id: section.id,
    value: section.text,
    weight: 1,
    enabled: true,
    uniqueKey: section.id,
    itemType: 'text',
    item: section,
  }))
}

export function generateMaterialSectionSelection(
  sections: MaterialSection[],
  count: number,
  allowRepeat: boolean,
  seed = '',
): RandomSelectionResult<MaterialSection> {
  return generateRandomSelection(
    {
      count,
      allowRepeat,
      seed: seed.trim() || undefined,
      weightMode: 'equal',
      engine: 'client',
    },
    materialSectionRandomCandidates(sections),
  )
}

function analyzeCustomSeparator(text: string, separatorValue: string): MaterialSectionAnalysis {
  const separator = separatorValue.trim() || DEFAULT_SEPARATOR
  const parts: Array<{ text: string; startLine: number }> = []
  const current: string[] = []
  let startLine = 1
  let inFence = false

  const flush = () => {
    const value = trimBlockLines(current)
    if (value) parts.push({ text: value, startLine })
    current.length = 0
  }

  text.split('\n').forEach((line, index) => {
    const trimmed = line.trim()
    const fenceLine = /^(```|~~~)/.test(trimmed)
    if (!inFence && !fenceLine && trimmed === separator) {
      flush()
      startLine = index + 2
      return
    }
    if (!current.length && trimmed) startLine = index + 1
    current.push(line)
    if (fenceLine) inFence = !inFence
  })
  flush()

  const sections = parts.map((part, index) =>
    materialSectionFromText(part.text, part.startLine, '自定义分隔符', 'high', index))
  return {
    sections,
    confidence: sections.length > 1 ? 'high' : 'low',
    warning: sections.length > 1 ? '' : `未找到独立成行的分隔符“${separator}”`,
    headingLabel: `分隔符 ${separator}`,
  }
}

function materialSectionFromText(
  text: string,
  startLine: number,
  reasonLabel: string,
  confidence: SmartSeparatorConfidence,
  index: number,
): MaterialSection {
  const lineCount = Math.max(1, text.split('\n').length)
  return {
    id: `section-${startLine}-${startLine + lineCount - 1}-${index}`,
    title: displayHeading(firstMeaningfulLine(text)) || `第 ${index + 1} 段`,
    text,
    startLine,
    endLine: startLine + lineCount - 1,
    reasonLabel,
    confidence,
  }
}

function chooseMajorHeading(sections: ClassifiedSection[]): HeadingClassification | null {
  const grouped = new Map<string, {
    heading: HeadingClassification
    count: number
    firstIndex: number
  }>()
  sections.forEach(({ heading, index }) => {
    if (!heading) return
    const key = `${heading.family}:${heading.level}`
    const current = grouped.get(key)
    if (current) current.count += 1
    else grouped.set(key, { heading, count: 1, firstIndex: index })
  })
  const repeated = [...grouped.values()].filter((entry) => entry.count >= 2)
  if (!repeated.length) return null

  const minimumLevelByFamily = new Map<string, number>()
  repeated.forEach(({ heading }) => {
    minimumLevelByFamily.set(
      heading.family,
      Math.min(minimumLevelByFamily.get(heading.family) ?? heading.level, heading.level),
    )
  })
  repeated.sort((left, right) => {
    const leftRelativeLevel = left.heading.level - (minimumLevelByFamily.get(left.heading.family) ?? left.heading.level)
    const rightRelativeLevel = right.heading.level - (minimumLevelByFamily.get(right.heading.family) ?? right.heading.level)
    return leftRelativeLevel - rightRelativeLevel || left.firstIndex - right.firstIndex || left.count - right.count
  })
  return repeated[0]?.heading ?? null
}

function mergeByMajorHeading(
  sections: ClassifiedSection[],
  majorHeading: HeadingClassification,
): MaterialSection[] {
  const groups: ClassifiedSection[][] = []
  let current: ClassifiedSection[] = []

  sections.forEach((entry) => {
    const { heading } = entry
    if (matchesHeading(heading, majorHeading) && current.length) {
      groups.push(current)
      current = []
    }
    current.push(entry)
  })
  if (current.length) groups.push(current)

  return groups.map((group, index) => {
    const firstEntry = group[0]
    const lastEntry = group[group.length - 1]
    const first = firstEntry.section
    const last = lastEntry.section
    const text = group.map(({ section }) => section.text).join('\n\n')
    return {
      id: `section-${first.startLine}-${last.endLine}-${index}`,
      title: first.title,
      text,
      startLine: first.startLine,
      endLine: last.endLine,
      reasonLabel: matchesHeading(firstEntry.heading, majorHeading)
        ? `大标题 · ${majorHeading.label}`
        : '前置内容',
      confidence: first.confidence,
    }
  })
}

function matchesHeading(
  heading: HeadingClassification | null | undefined,
  expected: HeadingClassification,
) {
  return heading?.family === expected.family && heading.level === expected.level
}

function classifyHeading(
  sourceLine: string,
  customHeadingRules: CompiledHeadingRule[] = [],
): HeadingClassification | null {
  const line = normalizedHeadingLine(sourceLine)
  const customRule = matchingCustomHeadingRule(line, customHeadingRules)
  if (customRule) {
    return { family: 'custom-outline', level: customRule.level, label: `自定义 · ${customRule.name}` }
  }
  const markdown = line.match(/^(#{1,6})\s+(.+)$/)
  if (markdown) return { family: 'markdown', level: markdown[1].length, label: `Markdown H${markdown[1].length}` }

  // 显式 Markdown 标题之后再排除选项/算式，避免把 C. 577、12.5% 收进目录。
  if (isLatinChoiceOptionLine(line)) return null

  if (/^[零〇一二三四五六七八九十百千万两]+[、.．]\s*\S/.test(line)) {
    return { family: 'chinese-outline', level: 1, label: '中文大标题' }
  }
  if (/^[（(][零〇一二三四五六七八九十百千万两]+[）)]\s*\S/.test(line)) {
    return { family: 'chinese-outline', level: 2, label: '中文括号标题' }
  }

  const chapter = line.match(/^第\s*(?:\d{1,3}|[零〇一二三四五六七八九十百千万两]+)\s*(章|节|条)/)
  if (chapter) {
    const level = chapter[1] === '章' ? 1 : chapter[1] === '节' ? 2 : 3
    return { family: 'chapter-outline', level, label: `第…${chapter[1]}` }
  }
  if (/^第\s*(?:\d{1,3}|[零〇一二三四五六七八九十百千万两]+)\s*(?:题|问)/.test(line)) {
    return { family: 'question-outline', level: 1, label: '题目编号' }
  }

  const hierarchical = line.match(/^(\d{1,3}(?:[.．]\d{1,3})+)(?:[.．、)]?)\s+(\S.*)$/)
  if (hierarchical && !isMeasureLikeHeadingTitle(hierarchical[2].trim())) {
    return {
      family: 'arabic-outline',
      level: hierarchical[1].split(/[.．]/).length,
      label: '层级编号',
    }
  }
  if (isArabicOutlineLine(line)) {
    return { family: 'arabic-outline', level: 1, label: '数字标题' }
  }
  if (/^[（(]\d{1,3}[）)]\s*\S/.test(line)) {
    return { family: 'arabic-outline', level: 2, label: '括号数字标题' }
  }
  const roman = line.match(/^(?:([IVXLCDM]{1,8})[.．、)]\s+|[（(]([IVXLCDM]{1,8})[）)]\s*)(\S.*)$/i)
  if (roman) {
    const token = roman[1] || roman[2]
    const title = roman[3].trim()
    if (isPlausibleRomanHeadingToken(token) && !isOptionLikeHeadingTitle(title)) {
      return { family: 'roman-outline', level: 1, label: '罗马数字标题' }
    }
  }
  if (/^[①②③④⑤⑥⑦⑧⑨⑩]\s*\S/.test(line)) {
    return { family: 'circled-outline', level: 1, label: '带圈编号标题' }
  }
  if (/^(?:问题|题目|案例|示例|素材|场景|任务|材料|资料)[一二三四五六七八九十百\d]+\s*(?:[:：]|\s|$)/.test(line)) {
    return { family: 'named-outline', level: 1, label: '命名标题' }
  }
  return null
}

/** A-H 是常见选项字母，不含 I，避免误伤罗马第一章。 */
const LATIN_CHOICE_OPTION_LINE = /^(?:[A-H][.．、)]\s+|[（(][A-H][）)]\s*|[A-H][）)]\s+)\S/i
const SINGLE_LETTER_ROMAN_HEADINGS = new Set(['I', 'V', 'X'])
const WELL_FORMED_ROMAN_TOKEN = /^(?=[IVXLCDM]+$)M{0,4}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i

function isLatinChoiceOptionLine(line: string) {
  return LATIN_CHOICE_OPTION_LINE.test(line)
}

function isOptionLikeHeadingTitle(title: string) {
  if (/^\d+(?:[.．,，]\d+)*$/.test(title)) return true
  if (/^\d+(?:[.．]\d+)?\s*[%％]/.test(title)) return true
  return title.length <= 48 && /[=≈≠≤≥<>＋+×÷/／]/.test(title)
}

function isMeasureLikeHeadingTitle(title: string) {
  // “分”单独作单位；分级/分析这类标题不能被单位规则误伤。
  if (/^分(?:钟|\s|$|[0-9=≈<>％%])/.test(title)) return true
  return /^(?:倍|%|％|元|秒|分钟|小时|天|米|厘米|毫米)/.test(title)
    || /^(?:kg|g|mb|gb|kb)\b/i.test(title)
    || isOptionLikeHeadingTitle(title)
}

function isArabicOutlineLine(line: string) {
  // 12.5% / 33．3 是小数，点号后面直接跟数字就不能当“第 12 条”。
  if (/^\d{1,3}[.．]\d/.test(line)) return false
  return /^\d{1,3}(?:[.．、)]\s*|\s+)\S/.test(line)
}

function isPlausibleRomanHeadingToken(token: string) {
  const normalized = token.toUpperCase()
  if (!WELL_FORMED_ROMAN_TOKEN.test(normalized)) return false
  if (normalized.length === 1) return SINGLE_LETTER_ROMAN_HEADINGS.has(normalized)
  return true
}

/** 中文注释：目录只读取标题行，不复用章节合并结果，确保子标题层级和原始顺序完整保留。 */
export function extractMaterialOutlineHeadings(sourceText: string, maxHeadings = Number.POSITIVE_INFINITY): MaterialOutlineHeading[] {
  const lines = typeof sourceText === 'string' ? sourceText.replace(/\r\n?/g, '\n').split('\n') : []
  const headings: MaterialOutlineHeading[] = []
  let fence: { marker: string; length: number } | null = null
  const headingLimit = Number.isFinite(maxHeadings) ? Math.max(0, Math.floor(maxHeadings)) : Number.POSITIVE_INFINITY

  for (let index = 0; index < lines.length && headings.length < headingLimit; index += 1) {
    const line = lines[index]
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      const suffix = fenceMatch[2] ?? ''
      if (!fence) {
        if (marker === '`' && suffix.includes('`')) continue
        fence = { marker, length: fenceMatch[1].length }
      } else if (fence.marker === marker && fenceMatch[1].length >= fence.length && !suffix.trim()) {
        fence = null
      }
      continue
    }
    if (fence) continue
    // Markdown 的“1. 内容 / 1) 内容”是有序列表；仅保留 1.2、1、等不与列表语法冲突的数字标题。
    if (/^\s{0,3}\d{1,9}[.)]\s+\S/.test(line)) continue
    const heading = classifyHeading(line)
    if (!heading) continue
    const text = displayHeading(line)
    if (!text) continue
    headings.push({ text, level: Math.min(6, Math.max(1, heading.level)), lineNumber: index + 1 })
  }

  return headings
}

function normalizedHeadingLine(sourceLine: string) {
  let line = sourceLine.trim().replace(/^>\s*/, '')
  const wrapped = line.match(/^(?:\*\*|__)(.+?)(?:\*\*|__)$/)
  if (wrapped) line = wrapped[1].trim()
  return line
}

function displayHeading(sourceLine: string) {
  return readableMarkdownTitle(normalizedHeadingLine(sourceLine).replace(/\s+#+$/, ''))
}

function firstMeaningfulLine(text: string) {
  return text.split('\n').map((line) => line.trim()).find(Boolean) ?? ''
}

function trimBlockLines(lines: string[]) {
  let start = 0
  let end = lines.length
  while (start < end && !lines[start].trim()) start += 1
  while (end > start && !lines[end - 1].trim()) end -= 1
  return lines.slice(start, end).join('\n')
}

function normalizeSourceText(value: string) {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : ''
}

function compileHeadingRules(rules: MaterialSectionHeadingRule[] | undefined): CompiledHeadingRule[] {
  if (!Array.isArray(rules)) return []
  return rules.slice(0, MAX_CUSTOM_HEADING_RULES).flatMap((rule) => {
    if (!isSafeRegexPattern(rule.pattern, MAX_CUSTOM_HEADING_PATTERN_LENGTH)) return []
    try {
      return [{
        ...rule,
        level: Math.min(6, Math.max(1, Math.floor(Number(rule.level) || 1))),
        expression: new RegExp(rule.pattern, 'iu'),
      }]
    } catch {
      return []
    }
  })
}

function matchingCustomHeadingRule(line: string, rules: CompiledHeadingRule[]) {
  return rules.find((rule) => rule.expression.test(line.slice(0, MAX_CUSTOM_HEADING_REGEX_INPUT_CHARS))) ?? null
}

function splitSmartBlockByCustomHeadings(
  block: SmartSeparatorBlock,
  rules: CompiledHeadingRule[],
): CustomSplitPart[] {
  if (!rules.length) return [block]
  const lines = block.text.split('\n')
  const parts: CustomSplitPart[] = []
  let startIndex = 0
  let activeRule = matchingCustomHeadingRule(normalizedHeadingLine(lines[0] ?? ''), rules)
  let inFence = false

  const pushPart = (endIndex: number) => {
    const text = trimBlockLines(lines.slice(startIndex, endIndex))
    if (!text) return
    parts.push({
      text,
      lineNumber: block.lineNumber + startIndex,
      reasonLabel: activeRule ? `额外标题规则 · ${activeRule.name}` : block.reasonLabel,
      confidence: activeRule ? 'high' : block.confidence,
    })
  }

  lines.forEach((line, index) => {
    const trimmed = line.trim()
    const insideFence = inFence
    const fenceLine = /^(```|~~~)/.test(trimmed)
    const matchedRule = !insideFence && !fenceLine
      ? matchingCustomHeadingRule(normalizedHeadingLine(line), rules)
      : null
    if (matchedRule && index > startIndex) {
      pushPart(index)
      startIndex = index
      activeRule = matchedRule
    } else if (matchedRule && index === startIndex) {
      activeRule = matchedRule
    }
    if (fenceLine) inFence = !inFence
  })
  pushPart(lines.length)
  return parts
}

export function materialSectionExport(
  sections: MaterialSection[],
  format: MaterialSectionExportFormat,
  materialId: number,
  materialTitle: string,
  meta: Record<string, unknown> = {},
): MaterialSectionExport {
  const exportedAt = new Date().toISOString()
  const stamp = exportedAt.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, '').replace('T', '-')
  const fileName = `material-${materialId}-random-${stamp}.${format}`
  if (format === 'json') {
    return {
      fileName,
      content: JSON.stringify({
        version: 1,
        exportedAt,
        material: { id: materialId, title: materialTitle },
        generation: meta,
        results: sections.map((section, index) => ({
          index: index + 1,
          id: section.id,
          title: section.title,
          startLine: section.startLine,
          endLine: section.endLine,
          text: section.text,
        })),
      }, null, 2),
    }
  }
  if (format === 'csv') {
    const rows = [
      ['序号', '标题', '起始行', '结束行', '正文'],
      ...sections.map((section, index) =>
        [index + 1, section.title, section.startLine, section.endLine, section.text]),
    ]
    return { fileName, content: `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\n')}` }
  }
  return {
    fileName,
    content: sections.map((section) => section.text).join('\n\n---\n\n'),
  }
}

function csvCell(value: unknown) {
  const text = typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : value == null ? '' : JSON.stringify(value) ?? ''
  const safeText = /^[=+\-@]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safeText) ? `"${safeText.replace(/"/g, '""')}"` : safeText
}
